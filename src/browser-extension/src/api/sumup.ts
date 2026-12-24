/**
 * Client für die Sales- und Payouts-API von SumUp (siehe doc/API-Anmerkungen.md).
 *
 * Feldnamen abgeglichen mit der offiziellen OpenAPI-Beschreibung
 * (https://github.com/sumup/sumup-openapi, Pfade /v1.0/merchants/{merchant_code}/sales…
 * und …/payouts). Der API-Schlüssel braucht die Berechtigungen "sales.read"
 * (Umsätze) bzw. "payouts.read" (Auszahlungen).
 */
import { HttpError, request } from '../shared/http';
import type { HttpRequest, HttpResponse } from '../shared/messages';

const BASE_URL = 'https://api.sumup.com/v1.0/merchants';

/** Höchste Seitengröße der Sales-API. */
const PAGE_LIMIT = 25;

/** Kanäle, aus denen Umsätze übernommen werden (Kassen-App und Solo-Terminal). */
export const SALES_CHANNELS = ['POS', 'SOLO'];

/** Betrag in kleinster Einheit gemäß Sale.currency.scale. */
type MinorAmount = number;

export interface SaleItemFeature {
  name: string;
  value_type?: string;
  value: string;
}

export interface SaleItem {
  id: string;
  /** CATALOG, CUSTOM, FEE, DEPOSIT, GIFT_CARD oder weitere. */
  type: string;
  name: string;
  quantity: number;
  price: {
    unit_amount: MinorAmount;
    total_gross_amount: MinorAmount;
    total_gross_amount_final: MinorAmount;
  };
  features?: SaleItemFeature[];
}

export interface SalePayment {
  method?: string;
  type?: string;
  status?: string;
  amount?: MinorAmount;
}

export interface Sale {
  id: string;
  currency: { code: string; scale: number };
  name?: string;
  items: SaleItem[];
  price: { gross_amount: MinorAmount; cart_discounts?: unknown[] };
  source?: { channel?: string };
  payments: SalePayment[];
  created_at: string;
  closed_at: string;
}

export interface SaleSearchItem {
  id: string;
  total_amount: MinorAmount;
  created_at: string;
  closed_at: string;
  name?: string;
}

/** Auszahlung oder Abzug (GET …/payouts). Beträge in Euro (Hauptwährungseinheit). */
export interface Payout {
  id: number;
  /** PAYOUT oder ein Abzug (CHARGE_BACK_DEDUCTION, REFUND_DEDUCTION, …). */
  type: string;
  amount: number;
  /** Datum der Auszahlung, YYYY-MM-DD. */
  date: string;
  currency: string;
  fee: number;
  /** SUCCESSFUL oder FAILED. */
  status: string;
  /** Text, der auch im Buchungstext des Girokontos steht (enthält "PID<nummer>"). */
  reference: string;
  transaction_code: string;
}

export class SumUpClient {
  constructor(
    private readonly token: string,
    private readonly merchantCode: string,
  ) {}

  private url(path: string): string {
    return `${BASE_URL}/${encodeURIComponent(this.merchantCode)}/${path}`;
  }

  /**
   * Alle Verkäufe der Kanäle `channels`, die ab `start` (ISO 8601) angelegt
   * wurden, mit dem Zahlungsstatus `paymentStatus` (PAID oder CHARGED_BACK),
   * neueste zuerst. Die Suche liefert nur Zusammenfassungen ohne Zeilen.
   */
  async searchSales(
    start: string,
    paymentStatus: 'PAID' | 'CHARGED_BACK',
    channels: string[] = SALES_CHANNELS,
    progress?: (count: number) => void,
  ): Promise<SaleSearchItem[]> {
    const result: SaleSearchItem[] = [];
    let token: string | undefined;
    do {
      const res = await this.send({
        url: this.url('sales/search'),
        method: 'POST',
        body: {
          kind: 'json',
          value: {
            start_date: start,
            payment_statuses: [paymentStatus],
            sales_channels: channels,
            pagination_limit: PAGE_LIMIT,
            ...(token ? { pagination_token: token } : {}),
          },
        },
      });
      const body = res.body as { items?: SaleSearchItem[]; pagination_token?: string } | null;
      if (!Array.isArray(body?.items)) throw new Error(`Unerwartete Antwort von SumUp: ${JSON.stringify(res.body)}`);
      result.push(...body.items);
      progress?.(result.length);
      token = body.pagination_token || undefined;
    } while (token);
    return result;
  }

  /** Eine Seite der Verkaufsliste (neueste Aktivität zuerst) mit allen Zeilen. */
  async listSalesPage(token?: string): Promise<{ sales: Sale[]; next: string | undefined }> {
    const query = new URLSearchParams({ pagination_limit: String(PAGE_LIMIT) });
    if (token) query.set('pagination_token', token);
    const res = await this.send({ url: `${this.url('sales')}?${query}` });
    const body = res.body as { items?: Sale[]; pagination_token?: string } | null;
    if (!Array.isArray(body?.items)) throw new Error(`Unerwartete Antwort von SumUp: ${JSON.stringify(res.body)}`);
    return { sales: body.items, next: body.pagination_token || undefined };
  }

  async getSale(id: string): Promise<Sale> {
    const res = await this.send({ url: this.url(`sales/${encodeURIComponent(id)}`) });
    const sale = res.body as Sale | null;
    if (!sale || !Array.isArray(sale.items)) throw new Error(`Unerwartete Antwort von SumUp: ${JSON.stringify(res.body)}`);
    return sale;
  }

  /**
   * Holt die vollständigen Verkäufe zu `ids`: zuerst seitenweise aus der
   * Liste (25 je Aufruf); was dort nach einigen Seiten ohne Treffer noch
   * fehlt, einzeln.
   */
  async loadSales(ids: string[], progress?: (found: number) => void): Promise<Sale[]> {
    const wanted = new Set(ids);
    const found = new Map<string, Sale>();
    let token: string | undefined;
    let pagesWithoutHit = 0;
    while (found.size < wanted.size && pagesWithoutHit < 4) {
      const page = await this.listSalesPage(token);
      let hit = false;
      for (const sale of page.sales) {
        if (wanted.has(sale.id) && !found.has(sale.id)) {
          found.set(sale.id, sale);
          hit = true;
        }
      }
      pagesWithoutHit = hit ? 0 : pagesWithoutHit + 1;
      progress?.(found.size);
      token = page.next;
      if (!token) break;
    }
    for (const id of wanted) {
      if (found.has(id)) continue;
      found.set(id, await this.getSale(id));
      progress?.(found.size);
    }
    return ids.map((id) => found.get(id)!);
  }

  /** Auszahlungen und Abzüge mit Auszahlungsdatum von `start` bis `end` (jeweils YYYY-MM-DD, einschließlich). */
  async listPayouts(start: string, end: string): Promise<Payout[]> {
    const query = new URLSearchParams({ start_date: start, end_date: end, format: 'json', limit: '9999', order: 'asc' });
    const res = await this.send({ url: this.url(`payouts?${query}`) });
    if (!Array.isArray(res.body)) throw new Error(`Unerwartete Antwort von SumUp: ${JSON.stringify(res.body).slice(0, 300)}`);
    return res.body as Payout[];
  }

  /** Führt den Request aus; bei HTTP 429 wird gewartet und wiederholt. */
  private async send(req: Omit<HttpRequest, 'headers'>): Promise<HttpResponse> {
    for (let attempt = 0; ; attempt++) {
      const res = await request(
        { ...req, headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' } },
        { allowErrorStatus: true },
      );
      if (res.status === 429 && attempt < 5) {
        const retryAfter = Number(res.headers?.['retry-after']);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * (attempt + 1));
        continue;
      }
      if (res.ok) return res;
      if (res.status === 401) {
        throw new HttpError('SumUp hat das Token abgelehnt (HTTP 401). Bitte das SumUp-Token in den Einstellungen prüfen.', res);
      }
      if (res.status === 403) {
        throw new HttpError(
          'SumUp verweigert den Zugriff (HTTP 403). Das Token braucht die Berechtigungen „sales.read“ und „payouts.read“, und der Merchant-Code in den Einstellungen muss zum Token passen.',
          res,
        );
      }
      if (res.status === 404) {
        throw new HttpError(`SumUp kennt den Merchant-Code „${this.merchantCode}“ nicht (HTTP 404). Bitte die Einstellungen prüfen.`, res);
      }
      const body = res.body as { title?: string; detail?: string } | null;
      throw new HttpError(
        `${req.method ?? 'GET'} ${req.url} fehlgeschlagen: HTTP ${res.status}` +
          (body?.detail || body?.title ? ` – ${body.detail ?? body.title}` : ''),
        res,
      );
    }
  }
}

/** Betrag eines Verkaufs in Cent (die API liefert ihn gemäß `currency.scale`). */
export function toCentsScaled(value: MinorAmount, scale: number): number {
  return Math.round(value * 10 ** (2 - scale));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
