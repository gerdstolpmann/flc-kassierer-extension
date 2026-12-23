/**
 * Client für die Invoices- und Settlements-API von Mollie (siehe doc/API-Anmerkungen.md).
 *
 * Die Invoices-API liefert die Rechnungen, die Mollie dem Verein stellt
 * (Transaktionsgebühren). Sie verlangt ein Organisations-Token
 * (Organization Access Token) mit der Berechtigung "invoices.read";
 * ein API-Schlüssel (live_…/test_…) genügt nicht.
 *
 * Feldnamen abgeglichen mit dem offiziellen Node-SDK
 * (https://github.com/mollie/mollie-api-node, src/data/invoices/data.ts).
 */
import { request } from '../shared/http';
import type { HttpResponse } from '../shared/messages';

const BASE_URL = 'https://api.mollie.com/v2';

/** Höchste Seitengröße der Mollie-API. */
const PAGE_LIMIT = 250;

interface Amount {
  value: string;
  currency: string;
}

interface InvoiceData {
  id: string;
  reference: string;
  status: string;
  grossAmount: Amount;
  issuedAt: string;
  lines?: { period?: string }[];
  _links?: { pdf?: { href?: string } };
}

export interface MollieInvoice {
  /** Rechnungs-ID ("inv_…"). */
  id: string;
  /** Referenznummer, z.B. "2024.10000". */
  reference: string;
  /** Rechnungsdatum (YYYY-MM-DD). */
  issuedAt: string;
  /** Leistungsmonat (YYYY-MM). */
  period: string;
  /** Abgeleitete Rechnungsnummer, z.B. "MOLLIE-2024-09". */
  invoiceNumber: string;
  /** Bruttobetrag als Dezimalzahl in Textform, z.B. "54.45". */
  grossAmount: string;
  currency: string;
  /** Link zum PDF; ohne Anmeldung abrufbar. */
  pdfUrl: string | undefined;
}

interface SettlementData {
  id: string;
  reference: string;
  status: string;
  settledAt: string | null;
  amount: Amount;
}

export interface MollieSettlement {
  /** ID der Auszahlung ("stl_…"). */
  id: string;
  /** Nummer der Auszahlung, z.B. "19598148.2612.04". */
  reference: string;
  /** Zeitpunkt der Auszahlung (ISO 8601). */
  settledAt: string;
  /** Betrag als Dezimalzahl in Textform, z.B. "677.33". */
  amount: string;
  currency: string;
  /** Link auf die Auszahlung in der Mollie-Oberfläche. */
  dashboardUrl: string;
}

export class MollieClient {
  constructor(private readonly token: string) {}

  /** Liefert alle Rechnungen ab dem Datum `since` (YYYY-MM-DD), neueste zuerst. */
  async listInvoices(since: string): Promise<MollieInvoice[]> {
    const result: MollieInvoice[] = [];
    let url: string | undefined = `${BASE_URL}/invoices?limit=${PAGE_LIMIT}`;
    while (url) {
      const res = await request(
        { url, headers: { Authorization: `Bearer ${this.token}` } },
        { allowErrorStatus: true },
      );
      checkResponse(res);
      const body = res.body as {
        _embedded?: { invoices?: InvoiceData[] };
        _links?: { next?: { href?: string } | null };
      } | null;
      const page = body?._embedded?.invoices;
      if (!Array.isArray(page)) {
        throw new Error(`Unerwartete Antwort von Mollie: ${JSON.stringify(res.body)}`);
      }
      let reachedOlder = false;
      for (const data of page) {
        if (data.issuedAt < since) {
          reachedOlder = true;
          continue;
        }
        result.push(toInvoice(data));
      }
      // Mollie liefert die neuesten Rechnungen zuerst.
      url = reachedOlder ? undefined : (body?._links?.next?.href ?? undefined);
    }
    return result.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  /**
   * Liefert alle ausgezahlten Auszahlungen (Status "paidout") ab dem
   * Zeitpunkt `since` (ISO 8601), neueste zuerst.
   * Benötigt die Berechtigung "settlements.read".
   */
  async listSettlements(since: string): Promise<MollieSettlement[]> {
    const result: MollieSettlement[] = [];
    let url: string | undefined = `${BASE_URL}/settlements?limit=${PAGE_LIMIT}`;
    while (url) {
      const res = await request(
        { url, headers: { Authorization: `Bearer ${this.token}` } },
        { allowErrorStatus: true },
      );
      checkResponse(res, 'settlements.read');
      const body = res.body as {
        _embedded?: { settlements?: SettlementData[] };
        _links?: { next?: { href?: string } | null };
      } | null;
      const page = body?._embedded?.settlements;
      if (!Array.isArray(page)) {
        throw new Error(`Unerwartete Antwort von Mollie: ${JSON.stringify(res.body)}`);
      }
      let reachedOlder = false;
      for (const data of page) {
        // Offene und anstehende Auszahlungen haben noch kein settledAt.
        if (data.status !== 'paidout' || !data.settledAt) continue;
        if (data.settledAt < since) {
          reachedOlder = true;
          continue;
        }
        result.push(toSettlement(data));
      }
      // Mollie liefert die neuesten Auszahlungen zuerst.
      url = reachedOlder ? undefined : (body?._links?.next?.href ?? undefined);
    }
    return result.sort((a, b) => b.settledAt.localeCompare(a.settledAt));
  }

  /**
   * Eine Seite der Saldo-Transaktionen (Saldo "primary"), neueste zuerst.
   * Mit `from` beginnt die Seite bei dieser Transaktion (einschließlich)
   * und geht zu älteren. `next` ist die ID der ersten Transaktion der
   * nächsten (älteren) Seite oder undefined am Ende.
   */
  async balanceTransactionsPage(from?: string): Promise<{ transactions: MollieBalanceTransaction[]; next?: string }> {
    const query = `limit=${PAGE_LIMIT}` + (from ? `&from=${encodeURIComponent(from)}` : '');
    const res = await request(
      { url: `${BASE_URL}/balances/primary/transactions?${query}`, headers: { Authorization: `Bearer ${this.token}` } },
      { allowErrorStatus: true },
    );
    checkResponse(res, 'balances.read');
    const body = res.body as {
      _embedded?: { balance_transactions?: (MollieBalanceTransaction & { _links?: unknown })[] };
      _links?: { next?: { href?: string } | null };
    } | null;
    const page = body?._embedded?.balance_transactions;
    if (!Array.isArray(page)) {
      throw new Error(`Unerwartete Antwort von Mollie: ${JSON.stringify(res.body).slice(0, 300)}`);
    }
    // Links werden nicht gebraucht und kosten nur Speicherplatz.
    const transactions = page.map(({ _links, ...rest }) => (void _links, rest));
    const href = body?._links?.next?.href;
    const next = href ? (new URL(href).searchParams.get('from') ?? undefined) : undefined;
    return { transactions, next };
  }

  /** Lädt das PDF einer Rechnung herunter. */
  async downloadPdf(invoice: MollieInvoice): Promise<Uint8Array> {
    if (!invoice.pdfUrl) throw new Error('Mollie stellt für diese Rechnung kein PDF bereit.');
    const res = await request({ url: invoice.pdfUrl, responseType: 'bytes' });
    const pdf = Uint8Array.fromBase64(res.body as string);
    // Statt des PDFs könnte z.B. eine Anmeldeseite kommen.
    if (new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-') {
      throw new Error(
        `Mollie hat kein PDF geliefert (Content-Type: ${res.headers['content-type'] ?? 'unbekannt'}).`,
      );
    }
    return pdf;
  }
}

/**
 * Die Organisationsnummer ist der erste Teil der Auszahlungsnummer
 * ("19598148.2612.04" → org_19598148); damit entsteht derselbe Link wie in
 * der Mollie-Oberfläche.
 */
function toSettlement(data: SettlementData): MollieSettlement {
  const orgNumber = data.reference.split('.')[0];
  return {
    id: data.id,
    reference: data.reference,
    settledAt: data.settledAt!,
    amount: data.amount.value,
    currency: data.amount.currency,
    dashboardUrl: `https://my.mollie.com/dashboard/org_${orgNumber}/reports/settlements/${data.id}`,
  };
}

function toInvoice(data: InvoiceData): MollieInvoice {
  const period = servicePeriod(data);
  return {
    id: data.id,
    reference: data.reference,
    issuedAt: data.issuedAt,
    period,
    invoiceNumber: `MOLLIE-${period}`,
    grossAmount: data.grossAmount.value,
    currency: data.grossAmount.currency,
    pdfUrl: data._links?.pdf?.href,
  };
}

/**
 * Leistungsmonat: steht in den Rechnungspositionen ("period", YYYY-MM).
 * Fehlt er, ist es der Monat vor dem Rechnungsdatum, da Mollie am Anfang des
 * Folgemonats abrechnet.
 */
function servicePeriod(data: InvoiceData): string {
  const fromLines = data.lines?.find((l) => /^\d{4}-\d{2}$/.test(l.period ?? ''))?.period;
  if (fromLines) return fromLines;
  const [year, month] = data.issuedAt.split('-').map(Number);
  const d = new Date(Date.UTC(year!, month! - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Saldo-Transaktion von Mollie (alle Typen, z.B. "payment", "refund",
 * "chargeback", "outgoing-transfer"). Gespeichert wird der vollständige
 * Datensatz ohne `_links`, damit spätere Funktionen auch weitere Felder
 * nutzen können.
 */
export interface MollieBalanceTransaction {
  id: string;
  type: string;
  createdAt: string;
  resultAmount: MollieAmount;
  initialAmount: MollieAmount;
  deductions?: MollieAmount | null;
  deductionDetails?: Record<string, MollieAmount | null | undefined> | null;
  context?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface MollieAmount {
  currency: string;
  /** Dezimalzahl als Text, z.B. "-10.25". */
  value: string;
}

function checkResponse(res: HttpResponse, permission = 'invoices.read'): void {
  if (res.ok) return;
  const detail = (res.body as { detail?: unknown } | null)?.detail;
  const suffix = typeof detail === 'string' ? ` (${detail})` : '';
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `Mollie lehnt den Zugriff ab (HTTP ${res.status})${suffix}. Benötigt wird ein ` +
        `Organisations-Token mit der Berechtigung „${permission}“; ein API-Schlüssel ` +
        '(live_…) genügt nicht. Bitte das Mollie-Token in den Einstellungen prüfen.',
    );
  }
  throw new Error(`Fehler von Mollie (HTTP ${res.status})${suffix}`);
}
