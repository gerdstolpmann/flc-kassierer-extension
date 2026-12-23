/**
 * Client für die REST-API von pretix (https://tickets.flc-cloud.de).
 * Doku: https://docs.pretix.eu/dev/api/index.html (siehe doc/API-Anmerkungen.md)
 *
 * Das Token wird mit dem Präfix "Token" (nicht "Bearer") gesendet. Listen
 * liefern höchstens 50 Einträge pro Seite; weitere Seiten über "next".
 */
import { request } from '../shared/http';
import type { HttpResponse } from '../shared/messages';

const BASE_URL = 'https://tickets.flc-cloud.de/api/v1';

/** Organisator in pretix (Groß-/Kleinschreibung beachten). */
export const PRETIX_ORGANIZER = 'FLC';

/** Wartezeit, wenn pretix das PDF noch erzeugt (HTTP 409) oder drosselt (HTTP 429). */
const RETRY_DELAY_MS = 3000;
const MAX_RETRIES = 10;

export interface PretixInvoiceLine {
  description: string;
  /** Bruttobetrag der Zeile, z.B. "35.00" (bei Korrekturen negativ). */
  grossValue: string;
}

export interface PretixInvoice {
  /** Rechnungsnummer, z.B. "T-2026-00020". */
  number: string;
  /** Rechnungsdatum YYYY-MM-DD. */
  date: string;
  /** Bestellnummer (order code). */
  order: string;
  isCancellation: boolean;
  /** Bei einer Korrektur: Nummer der korrigierten Rechnung. */
  refers: string | null;
  /** Firma oder Name des Bestellers; leer, wenn unbekannt. */
  recipient: string;
  lines: PretixInvoiceLine[];
  /** Summe der Zeilen in Cent (bei Korrekturen negativ). */
  totalCents: number;
}

interface InvoiceData {
  number: string;
  date: string;
  order: string;
  is_cancellation: boolean;
  refers: string | null;
  invoice_to_company?: string | null;
  invoice_to_name?: string | null;
  lines?: { description?: string; gross_value?: string }[];
}

export interface PretixPayment {
  /** Zahlungsart, z.B. "banktransfer", "mollie_creditcard". */
  provider: string;
  state: string;
  amount: string;
}

export class PretixClient {
  constructor(private readonly token: string) {}

  private eventUrl(event: string): string {
    return `${BASE_URL}/organizers/${encodeURIComponent(PRETIX_ORGANIZER)}/events/${encodeURIComponent(event)}`;
  }

  private async get(url: string, responseType?: 'bytes'): Promise<HttpResponse> {
    for (let attempt = 0; ; attempt++) {
      const res = await request(
        { url, headers: { Authorization: `Token ${this.token}` }, responseType },
        { allowErrorStatus: true },
      );
      if ((res.status === 409 || res.status === 429) && attempt < MAX_RETRIES) {
        await sleep(retryDelay(res));
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          `pretix lehnt den Zugriff ab (HTTP ${res.status}). Bitte das pretix-Token in den ` +
            'Einstellungen prüfen. Bei HTTP 403 gibt es die Veranstaltung möglicherweise nicht.',
        );
      }
      if (res.status === 404) throw new Error(`pretix: nicht gefunden (${url}).`);
      if (!res.ok) {
        throw new Error(`pretix: HTTP ${res.status} ${res.statusText} für ${url}`);
      }
      return res;
    }
  }

  /** Prüft, ob es die Veranstaltung gibt; wirft sonst einen Fehler. */
  async checkEvent(event: string): Promise<void> {
    try {
      await this.get(`${this.eventUrl(event)}/`);
    } catch (err) {
      throw new Error(`Die Veranstaltung „${event}“ gibt es in pretix nicht oder sie ist nicht zugänglich. (${errorText(err)})`);
    }
  }

  /**
   * Liefert die Rechnungen einer Veranstaltung mit Rechnungsdatum an oder
   * nach `since` (YYYY-MM-DD), neueste zuerst. pretix kann nicht nach Datum
   * filtern; daher wird nach Datum absteigend sortiert und abgebrochen,
   * sobald ältere Rechnungen kommen.
   */
  async listInvoices(event: string, since: string): Promise<PretixInvoice[]> {
    const result: PretixInvoice[] = [];
    let url: string | null = `${this.eventUrl(event)}/invoices/?ordering=-date`;
    for (let page = 0; url && page < 1000; page++) {
      if (!url.startsWith(`${BASE_URL}/`)) throw new Error(`Unerwarteter Link von pretix: ${url}`);
      const res = await this.get(url);
      const body = res.body as { results?: InvoiceData[]; next?: string | null } | null;
      if (!Array.isArray(body?.results)) {
        throw new Error(`Unerwartete Antwort von pretix: ${JSON.stringify(res.body).slice(0, 300)}`);
      }
      let reachedOlder = false;
      for (const data of body.results) {
        if (data.date < since) {
          reachedOlder = true;
          continue;
        }
        result.push(toInvoice(data));
      }
      url = reachedOlder ? null : (body.next ?? null);
    }
    return result.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  }

  /** Lädt das PDF einer Rechnung herunter (wartet, solange pretix es noch erzeugt). */
  async downloadInvoicePdf(event: string, number: string): Promise<Uint8Array> {
    const res = await this.get(`${this.eventUrl(event)}/invoices/${encodeURIComponent(number)}/download/`, 'bytes');
    const pdf = Uint8Array.fromBase64(res.body as string);
    if (new TextDecoder().decode(pdf.subarray(0, 5)) !== '%PDF-') {
      throw new Error(`pretix hat kein PDF geliefert (Content-Type: ${res.headers['content-type'] ?? 'unbekannt'}).`);
    }
    return pdf;
  }

  /** Zahlungen (bzw. bei `refunds` Erstattungen) einer Bestellung. */
  async orderPayments(event: string, code: string): Promise<{ payments: PretixPayment[]; refunds: PretixPayment[] }> {
    const res = await this.get(`${this.eventUrl(event)}/orders/${encodeURIComponent(code)}/`);
    const body = res.body as { payments?: PretixPayment[]; refunds?: PretixPayment[] } | null;
    return { payments: body?.payments ?? [], refunds: body?.refunds ?? [] };
  }
}

function toInvoice(data: InvoiceData): PretixInvoice {
  const lines = (data.lines ?? []).map((l) => ({ description: l.description ?? '', grossValue: l.gross_value ?? '0' }));
  return {
    number: data.number,
    date: data.date,
    order: data.order,
    isCancellation: data.is_cancellation,
    refers: data.refers,
    recipient: (data.invoice_to_company?.trim() || data.invoice_to_name?.trim()) ?? '',
    lines,
    totalCents: lines.reduce((sum, l) => sum + toCents(l.grossValue), 0),
  };
}

/** Betrag als Text ("35.00", "-12.5") in Cent, ohne Rundungsfehler. */
export function toCents(value: string): number {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) throw new Error(`Ungültiger Betrag von pretix: ${value}`);
  const frac = (m[3] ?? '').padEnd(2, '0');
  // Mehr als zwei Nachkommastellen kaufmännisch runden.
  const cents = Number(m[2]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2] ?? '0') >= 5 ? 1 : 0);
  return m[1] ? -cents : cents;
}

function retryDelay(res: HttpResponse): number {
  const header = Number(res.headers['retry-after']);
  return Number.isFinite(header) && header > 0 ? Math.min(header, 60) * 1000 : RETRY_DELAY_MS;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
