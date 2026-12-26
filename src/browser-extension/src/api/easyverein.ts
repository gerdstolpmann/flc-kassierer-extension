/**
 * Client für die easyVerein-API (v3.0).
 * Doku: https://docs.easyverein.com/api/reference/ (siehe doc/API-Anmerkungen.md)
 *
 * Die API v3.0 erwartet JSON-Felder in snake_case (is_draft, total_price, …)
 * und klein geschriebene Aufzählungswerte; per curl gegen easyverein.com
 * geprüft. Das Formularfeld "path" für das Belegbild stammt aus der
 * Python-Bibliothek python-easyverein.
 */
import { HttpError, request } from '../shared/http';
import type { HttpResponse } from '../shared/messages';

const BASE_URL = 'https://easyverein.com/api/v3.0';

/** Empfänger (receiver) eines Eigenbelegs (selfIssuedReceipt): der Verein selbst. */
export const SELF_RECEIPT_RECEIVER = 'FLC Frankfurter Leder Club e.V.';

/** Höchstzahl der Seiten (je 100 Einträge), die listAll holt. */
const MAX_PAGES = 1000;

/** Name des Formularfelds für das Belegbild beim PATCH auf eine Rechnung. */
const INVOICE_FILE_FIELD = 'path';

/** Bankkonto in easyVerein (bank-account). */
export interface BankAccount {
  id: number;
  name: string;
  short: string;
}

/** Buchungskonto in easyVerein (billing-account). */
export interface BillingAccount {
  number: number;
  name: string;
}

/** Buchungskonto mit ID (Buchungen verweisen per ID auf das Konto). */
export interface BillingAccountWithId extends BillingAccount {
  id: number;
}

/** Buchung in easyVerein (booking); nur die ausgewerteten Felder. */
export interface EvBooking {
  id: number;
  /** Betrag als Dezimalzahl in Textform, z.B. "-235.00". */
  amount: string;
  /** ISO 8601 mit Zeitzone. */
  date: string;
  description: string;
  /** URL des Buchungskontos oder null. */
  billing_account: string | null;
  /** URL der Abteilung bzw. des Projekts oder null. */
  booking_project: string | null;
  /** 1, 2, 4, 41, 9 (siehe doc/API-Anmerkungen.md) oder null. */
  sphere: number | null;
  /** Gesetzt, wenn dies eine Stornobuchung ist. */
  cancels: string | null;
  /** Gesetzt, wenn die Buchung storniert wurde. */
  cancellation: string | null;
  delete_after_date: string | null;
}

/** Abteilung bzw. Projekt in easyVerein (booking-project). */
export interface BookingProject {
  id: number;
  name: string;
  short: string;
}

/** Angaben für einen neuen Rechnungsentwurf. */
export interface ExpenseDraft {
  /** Empfänger (Rechnungssteller); leer wird zu "unbekannt". */
  receiver: string;
  description: string;
}

export class EasyVereinClient {
  constructor(private readonly token: string) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.token}`, ...extra };
  }

  /**
   * Legt einen Rechnungsentwurf (Ausgabe) ohne Belegbild an und gibt die ID zurück.
   *
   * Die API verlangt auch für Entwürfe einen Gesamtbetrag, eine Beschreibung
   * oder Rechnungspositionen sowie einen nicht leeren Empfänger oder eine
   * verknüpfte Adresse. Den Betrag trägt der Kassierer später in easyVerein ein.
   */
  async createExpenseDraft(draft: ExpenseDraft): Promise<number> {
    return this.createInvoice({
      is_draft: true,
      is_receipt: true,
      kind: 'expense',
      gross: true,
      total_price: 0,
      receiver: draft.receiver.trim() || 'unbekannt',
      description: draft.description,
    });
  }

  /**
   * Legt eine Rechnung mit den angegebenen Feldern an und gibt die ID zurück.
   * Feldnamen in snake_case; unbekannte Felder ignoriert die API stillschweigend.
   */
  async createInvoice(fields: Record<string, unknown>): Promise<number> {
    const res = await request({
      url: `${BASE_URL}/invoice`,
      method: 'POST',
      headers: this.headers(),
      body: { kind: 'json', value: fields },
    });
    const id = (res.body as { id?: unknown } | null)?.id;
    if (res.status !== 201 || typeof id !== 'number') {
      throw new Error(
        `Unerwartete Antwort beim Anlegen der Rechnung (HTTP ${res.status}): ` +
          JSON.stringify(res.body),
      );
    }
    return id;
  }

  /**
   * Legt eine Rechnung zusammen mit ihren Positionen in einem Request an
   * (Endpunkt invoice/create-invoice) und gibt die ID zurück.
   *
   * easyVerein zeigt als Betrag die Summe der Positionen an; ein total_price
   * ohne Positionen erscheint dort als 0. Steuersatz und gross müssen bei
   * Rechnung und Positionen übereinstimmen.
   */
  async createInvoiceWithItems(
    fields: Record<string, unknown>,
    items: Record<string, unknown>[],
  ): Promise<number> {
    const res = await request({
      url: `${BASE_URL}/invoice/create-invoice`,
      method: 'POST',
      headers: this.headers(),
      body: { kind: 'json', value: { ...fields, invoice_items: items } },
    });
    const id = (res.body as { id?: unknown } | null)?.id;
    if (res.status !== 201 || typeof id !== 'number') {
      throw new Error(
        `Unerwartete Antwort beim Anlegen der Rechnung (HTTP ${res.status}): ` +
          JSON.stringify(res.body),
      );
    }
    return id;
  }

  /** Alle Bankkonten. */
  async listBankAccounts(): Promise<BankAccount[]> {
    return this.listAll<BankAccount>('/bank-account');
  }

  /** Alle Abteilungen und Projekte. */
  async listBookingProjects(): Promise<BookingProject[]> {
    return this.listAll<BookingProject>('/booking-project');
  }

  /** Alle Buchungskonten des Kontenrahmens SKR 42 (fünfstellige Nummern). */
  async listSkr42Accounts(): Promise<BillingAccount[]> {
    return this.listAll<BillingAccount>('/billing-account?skr=42&number_gte=10000&number_lte=99999');
  }

  /** Alle Buchungskonten des Kontenrahmens SKR 42 mit ID. */
  async listSkr42AccountsWithId(): Promise<BillingAccountWithId[]> {
    return this.listAll<BillingAccountWithId>('/billing-account?skr=42&number_gte=10000&number_lte=99999');
  }

  /** Ein Buchungskonto über seine URL (aus einer Buchung). */
  async getBillingAccount(url: string): Promise<BillingAccountWithId> {
    if (!url.replace(/^http:\/\//, 'https://').startsWith(`${BASE_URL}/billing-account/`)) throw new Error(`Unerwarteter Link von easyVerein: ${url}`);
    const res = await request({ url: url.replace(/^http:\/\//, 'https://'), headers: this.headers() });
    return res.body as BillingAccountWithId;
  }

  /** Alle Buchungen mit Datum von `from` bis `to` (je einschließlich, YYYY-MM-DD). */
  async listBookings(from: string, to: string): Promise<EvBooking[]> {
    return this.listAll<EvBooking>(`/booking?date_gt=${from}&date_lt=${to}`);
  }

  /**
   * Holt eine Liste vollständig, indem den Links "next" der Antworten
   * gefolgt wird (bis zu 100 Einträge pro Seite). Gibt es mehr als
   * MAX_PAGES Seiten, bricht sie mit einem Fehler ab, statt eine
   * unvollständige Liste zu liefern.
   */
  private async listAll<T>(path: string): Promise<T[]> {
    const result: T[] = [];
    let url: string | null = `${BASE_URL}${path}${path.includes('?') ? '&' : '?'}limit=100`;
    for (let page = 0; url; page++) {
      if (page >= MAX_PAGES) {
        throw new Error(
          `easyVerein liefert mehr als ${MAX_PAGES} Seiten; geholt wurden nur die ersten ${result.length} Einträge. ` +
            'Die Liste wäre unvollständig, daher wird abgebrochen.',
        );
      }
      if (!url.startsWith(`${BASE_URL}/`)) throw new Error(`Unerwarteter Link von easyVerein: ${url}`);
      const res = await request({ url, headers: this.headers() });
      const body = res.body as { results?: unknown; next?: unknown } | null;
      if (!Array.isArray(body?.results)) {
        throw new Error(`Unerwartete Antwort von easyVerein: ${JSON.stringify(res.body).slice(0, 300)}`);
      }
      result.push(...(body.results as T[]));
      // Hinter einem Proxy kann der Link mit http:// beginnen.
      url = typeof body.next === 'string' && body.next ? body.next.replace(/^http:\/\//, 'https://') : null;
    }
    return result;
  }

  /** Prüft, welche der Rechnungsnummern (inv_number) in easyVerein bereits vorkommen. */
  async existingInvoiceNumbers(numbers: string[]): Promise<Set<string>> {
    return this.existingValues('inv_number', numbers);
  }

  /** Prüft, welche der Referenznummern (ref_number) in easyVerein bereits vorkommen. */
  async existingRefNumbers(numbers: string[]): Promise<Set<string>> {
    return this.existingValues('ref_number', numbers);
  }

  /**
   * Prüft, welche Werte des Felds `field` in easyVerein bereits vorkommen.
   * Gefiltert wird serverseitig nach dem Feld; das Ergebnis wird zusätzlich
   * verglichen, damit ein nicht unterstützter Filter keine Treffer vortäuscht.
   */
  private async existingValues(field: 'inv_number' | 'ref_number', values: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const value of values) {
      const res = await requestWithRetry({
        url: `${BASE_URL}/invoice?${field}=${encodeURIComponent(value)}&limit=100`,
        headers: this.headers(),
      });
      const body = res.body as { results?: unknown } | unknown[] | null;
      const list = Array.isArray(body) ? body : (body as { results?: unknown } | null)?.results;
      if (!Array.isArray(list)) {
        throw new Error(`Unerwartete Antwort von easyVerein: ${JSON.stringify(res.body).slice(0, 300)}`);
      }
      if (list.some((inv) => fieldOf(inv, field) === value)) found.add(value);
    }
    return found;
  }

  /** Lädt das Belegbild (Standard: PDF) zu einer bestehenden Rechnung hoch. */
  async uploadInvoiceFile(invoiceId: number, filename: string, pdf: Uint8Array, contentType = 'application/pdf'): Promise<void> {
    await request({
      url: `${BASE_URL}/invoice/${invoiceId}`,
      method: 'PATCH',
      headers: this.headers({
        'Content-Disposition': `name="file"; filename="${asciiFilename(filename)}"`,
      }),
      body: {
        kind: 'multipart',
        parts: [
          {
            name: INVOICE_FILE_FIELD,
            filename,
            contentType,
            base64: pdf.toBase64(),
          },
        ],
      },
    });
  }

  /**
   * Bestätigt einen Entwurf (is_draft → false). easyVerein verlangt, dass
   * Belege als Entwurf angelegt werden; danach sind sie nicht mehr änderbar.
   */
  async finalizeInvoice(invoiceId: number): Promise<void> {
    await request({
      url: `${BASE_URL}/invoice/${invoiceId}`,
      method: 'PATCH',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: { kind: 'json', value: { is_draft: false } },
    });
  }

  /** Rechnungsentwurf anlegen und Beleg (Standard: PDF) anhängen. Gibt die Rechnungs-ID zurück. */
  async uploadExpenseDraft(draft: ExpenseDraft, filename: string, pdf: Uint8Array, contentType?: string): Promise<number> {
    const id = await this.createExpenseDraft(draft);
    await this.uploadInvoiceFile(id, filename, pdf, contentType);
    return id;
  }
}

/**
 * Wie `request()`, wartet aber bei HTTP 429 (Rate-Limit von easyVerein) und
 * versucht es erneut.
 */
async function requestWithRetry(req: Parameters<typeof request>[0]): Promise<HttpResponse> {
  for (let attempt = 0; ; attempt++) {
    const res = await request(req, { allowErrorStatus: true });
    if (res.status === 429 && attempt < 10) {
      const seconds = Number(res.headers['retry-after']);
      await new Promise((r) => setTimeout(r, Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) * 1000 : 3000));
      continue;
    }
    if (!res.ok) {
      throw new HttpError(`GET ${req.url} fehlgeschlagen: HTTP ${res.status} ${res.statusText}`, res);
    }
    return res;
  }
}

const CAMEL_CASE = { inv_number: 'invNumber', ref_number: 'refNumber' } as const;

function fieldOf(invoice: unknown, field: keyof typeof CAMEL_CASE): unknown {
  if (typeof invoice !== 'object' || invoice === null) return undefined;
  const inv = invoice as Record<string, unknown>;
  return inv[field] ?? inv[CAMEL_CASE[field]];
}

/**
 * Dateiname für den Content-Disposition-Header: HTTP-Header dürfen nur
 * ISO-8859-1 enthalten. Der vollständige Name steht im Multipart-Teil.
 */
function asciiFilename(filename: string): string {
  return filename.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'beleg.pdf';
}
