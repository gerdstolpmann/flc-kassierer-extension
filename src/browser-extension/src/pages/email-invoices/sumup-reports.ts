/**
 * PDF-Anhänge von SumUp (Gebührenrechnung, Auszahlungsbericht,
 * Kartenzahlungsbericht) erkennen und mit Hilfe der Payouts-API
 * vorbelegte Belege und Buchungszeilen erzeugen (siehe Spezifikation,
 * "Besondere Behandlung von E-Mails mit Absender SumUp").
 */
import type { EasyVereinClient } from '../../api/easyverein';
import type { PdfAttachment } from '../../api/mail';
import type { Payout, SumUpClient } from '../../api/sumup';
import { addBookings, SUMUP_BANK_ACCOUNT, type NewBooking } from '../../shared/bookings';
import { berlinDate } from '../../shared/dates';
import { missingBookingTargets, type EasyVereinLookups } from '../../shared/easyverein-cache';

export const SUMUP_SENDER = 'no-reply@notification.sumup.com';

export type SumUpReportKind = 'fee' | 'payout' | 'payments';

export const REPORT_LABELS: Record<SumUpReportKind, string> = {
  fee: 'SumUp-Gebührenrechnung',
  payout: 'SumUp-Auszahlungsbericht',
  payments: 'SumUp-Kartenzahlungsbericht',
};

export interface SumUpReport {
  kind: SumUpReportKind;
  year: string;
  /** Zweistellig. */
  month: string;
  merchant: string;
}

const FILE_KINDS: Record<string, SumUpReportKind> = {
  'fee-invoice': 'fee',
  'payout-report': 'payout',
  'payout-payments-report': 'payments',
};

/** Erkennt einen SumUp-Bericht an Absender und Dateiname. */
export function recognizeSumUpReport(a: Pick<PdfAttachment, 'from' | 'filename'>): SumUpReport | undefined {
  if (a.from.trim().toLowerCase() !== SUMUP_SENDER) return undefined;
  const m = /^(\d{4})(\d{2})-([A-Za-z0-9]+)-monthly-(fee-invoice|payout-report|payout-payments-report)\.pdf$/i.exec(a.filename.trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return undefined;
  return { kind: FILE_KINDS[m[4]!.toLowerCase()]!, year: m[1]!, month: m[2]!, merchant: m[3]!.toUpperCase() };
}

/** Kurzbeschreibung für die Tabelle, z.B. "SumUp-Gebührenrechnung 2026-11". */
export function reportLabel(r: SumUpReport): string {
  return `${REPORT_LABELS[r.kind]} ${r.year}-${r.month}`;
}

/** Bei Gebührenrechnung und Kartenzahlungsbericht entstehen Buchungszeilen. */
export function reportHasBookings(r: SumUpReport): boolean {
  return r.kind !== 'payout';
}

export const FEE_BILLING_ACCOUNT = '68550';
export const TRANSIT_BILLING_ACCOUNT = '13720';
export const FEE_PROJECT = 'AVV';
const SUMUP_RECEIVER = 'SumUp Limited';
const TRANSFER_RECEIVER = 'Umbuchung';

/** Rechnungsnummer wie auf dem PDF der Gebührenrechnung: <merchant>-<jahr><monat>. */
export const invoiceNumber = (r: SumUpReport) => `${r.merchant}-${r.year}${r.month}`;

/** Datum der Gebührenrechnung (wie auf dem PDF): der Erste des Folgemonats. */
export function invoiceDate(r: SumUpReport): string {
  const next = new Date(Date.UTC(Number(r.year), Number(r.month), 1));
  return next.toISOString().slice(0, 10);
}
export const payoutRef = (r: SumUpReport) => `SumUpPayout-${r.year}-${r.month}`;

/** Eine Auszahlung, ggf. aus mehreren Einträgen der API zusammengefasst. */
export interface PayoutGroup {
  date: string;
  amountCents: number;
  feeCents: number;
  pids: string[];
  transactionCodes: string[];
}

export interface PayoutSummary {
  payouts: PayoutGroup[];
  totalCents: number;
  feeCents: number;
  /** Alle PID-Nummern in Reihenfolge, ohne Doppelte. */
  pids: string[];
  warnings: string[];
}

const toCents = (euro: number) => Math.round(euro * 100);

/** PID-Nummern ("PID<ziffern>", von Leerzeichen umgeben) aus einem Referenztext. */
export function extractPids(reference: string): string[] {
  return [...` ${reference} `.matchAll(/(?<=\s)PID\d+(?=\s)/g)].map((m) => m[0]);
}

/**
 * Fasst die Einträge der Payouts-API zusammen. Gezählt werden nur
 * erfolgreiche Auszahlungen (type PAYOUT, status SUCCESSFUL) in Euro;
 * alles andere ergibt eine Warnung. Einträge mit gleicher Referenz und
 * gleichem Datum gelten als eine Auszahlung (falls die API je Verkauf
 * einen Eintrag liefert).
 */
export function summarizePayouts(records: Payout[]): PayoutSummary {
  const warnings: string[] = [];
  const groups = new Map<string, PayoutGroup>();
  for (const p of records) {
    const amount = `${p.amount.toLocaleString('de-DE', { minimumFractionDigits: 2 })} ${p.currency}`;
    if (p.type !== 'PAYOUT') {
      warnings.push(`Abzug ${p.type} vom ${p.date} über ${amount} (${p.reference}) wird nicht berücksichtigt.`);
      continue;
    }
    if (p.status !== 'SUCCESSFUL') {
      warnings.push(`Auszahlung vom ${p.date} über ${amount} hat den Status ${p.status} und wird nicht berücksichtigt.`);
      continue;
    }
    if (p.currency !== 'EUR') {
      warnings.push(`Auszahlung vom ${p.date} über ${amount} ist nicht in Euro und wird nicht berücksichtigt.`);
      continue;
    }
    const key = `${p.date}|${p.reference}`;
    let g = groups.get(key);
    if (!g) {
      g = { date: p.date, amountCents: 0, feeCents: 0, pids: [], transactionCodes: [] };
      groups.set(key, g);
    }
    g.amountCents += toCents(p.amount);
    g.feeCents += toCents(p.fee);
    for (const pid of extractPids(p.reference)) if (!g.pids.includes(pid)) g.pids.push(pid);
    if (p.transaction_code && !g.transactionCodes.includes(p.transaction_code)) g.transactionCodes.push(p.transaction_code);
  }
  const payouts = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date));
  const pids = [...new Set(payouts.flatMap((g) => g.pids))];
  return {
    payouts,
    totalCents: payouts.reduce((s, g) => s + g.amountCents, 0),
    feeCents: payouts.reduce((s, g) => s + g.feeCents, 0),
    pids,
    warnings,
  };
}

/** Erster und letzter Tag des Monats (YYYY-MM-DD). */
export function monthRange(r: SumUpReport): [string, string] {
  const last = new Date(Date.UTC(Number(r.year), Number(r.month), 0)).getUTCDate();
  return [`${r.year}-${r.month}-01`, `${r.year}-${r.month}-${String(last).padStart(2, '0')}`];
}

/** Transaktionsnummer der Buchungszeile einer Auszahlung. */
function payoutTransactionNumber(g: PayoutGroup): string {
  // Ein Eintrag je Auszahlung: dessen transaction_code. Sonst (mehrere
  // Einträge zusammengefasst) die PID-Nummer der Auszahlung.
  if (g.transactionCodes.length === 1) return g.transactionCodes[0]!;
  return g.pids.join(' ') || g.transactionCodes.join(' ');
}

/** Prüft, ob es Bankkonto, Buchungskonten und Projekt für einen Bericht gibt. */
export function reportBookingProblem(lookups: EasyVereinLookups, r: SumUpReport): string | undefined {
  if (!reportHasBookings(r)) return undefined;
  const account = r.kind === 'fee' ? FEE_BILLING_ACCOUNT : TRANSIT_BILLING_ACCOUNT;
  if (!lookups.billingAccounts.some((a) => String(a.number) === account)) {
    return `Das Buchungskonto ${account} gibt es in easyVerein nicht. Wurde es inzwischen angelegt, bitte auf der Seite „Buchungen“ den Cache aktualisieren.`;
  }
  return missingBookingTargets(lookups, { bankAccounts: [SUMUP_BANK_ACCOUNT], projects: r.kind === 'fee' ? [FEE_PROJECT] : [] });
}

export interface ReportContext {
  easyVerein: EasyVereinClient;
  sumup: SumUpClient;
  merchantCode: string;
  info: (text: string) => void;
  warn: (text: string) => void;
}

const formatEuro = (cents: number) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

/**
 * Legt für einen SumUp-Bericht den vorbelegten Beleg an, hängt das PDF an
 * und erzeugt (wenn `withBookings`) die Buchungszeilen. Wirft, wenn es den
 * Beleg schon gibt oder die Daten nicht passen; dann wird nichts angelegt.
 * Liefert die Rechnungs-ID.
 */
export async function processSumUpReport(
  ctx: ReportContext,
  a: PdfAttachment,
  r: SumUpReport,
  pdf: Uint8Array,
  withBookings: boolean,
): Promise<number> {
  if (r.merchant !== ctx.merchantCode.toUpperCase()) {
    throw new Error(`Der Bericht gehört zum Merchant-Code ${r.merchant}, in den Einstellungen steht ${ctx.merchantCode}.`);
  }
  // Gebührenrechnung: Datum der Rechnung; sonst Datum der E-Mail.
  const date = r.kind === 'fee' ? invoiceDate(r) : berlinDate(a.date);
  const [start, end] = monthRange(r);
  ctx.info(`Lade die SumUp-Auszahlungen vom ${start} bis ${end} …`);
  const summary = summarizePayouts(await ctx.sumup.listPayouts(start, end));
  for (const w of summary.warnings) ctx.warn(w);
  if (summary.payouts.length === 0) throw new Error(`SumUp meldet für ${r.year}-${r.month} keine Auszahlungen.`);

  let fields: Record<string, unknown>;
  let totalCents: number;
  let bookings: NewBooking[] = [];
  if (r.kind === 'fee') {
    const inv = invoiceNumber(r);
    if ((await ctx.easyVerein.existingInvoiceNumbers([inv])).size > 0) {
      throw new Error(`In easyVerein gibt es schon einen Beleg mit der Rechnungsnummer ${inv}.`);
    }
    totalCents = summary.feeCents;
    fields = {
      description: `Transaktionsgebühren SumUp ${r.year}-${r.month}`,
      inv_number: inv,
      kind: 'expense',
      receiver: SUMUP_RECEIVER,
    };
    bookings = [
      {
        date,
        bankAccount: SUMUP_BANK_ACCOUNT,
        billingAccount: FEE_BILLING_ACCOUNT,
        project: FEE_PROJECT,
        sphere: 'ideell',
        amount: -totalCents / 100,
        transactionNumber: '',
        purpose: `Rechnung ${inv}`,
        counterparty: SUMUP_RECEIVER,
      },
    ];
  } else {
    totalCents = summary.totalCents;
    let ref: string;
    if (r.kind === 'payout') {
      ref = summary.pids.join(' ');
      if (!ref) ctx.warn('In den Referenzen der Auszahlungen wurde keine PID-Nummer gefunden; die Referenznummer bleibt leer.');
    } else {
      ref = payoutRef(r);
    }
    if (ref && (await ctx.easyVerein.existingRefNumbers([ref])).size > 0) {
      throw new Error(`In easyVerein gibt es schon einen Beleg mit der Referenznummer ${ref}.`);
    }
    fields = {
      description: 'Auszahlung auf Girokonto',
      ref_number: ref,
      kind: r.kind === 'payout' ? 'revenue' : 'expense',
      receiver: TRANSFER_RECEIVER,
    };
    if (r.kind === 'payments') {
      bookings = summary.payouts.map((g) => ({
        date: g.date,
        bankAccount: SUMUP_BANK_ACCOUNT,
        billingAccount: TRANSIT_BILLING_ACCOUNT,
        project: '',
        sphere: 'vermoegen',
        amount: -g.amountCents / 100,
        transactionNumber: payoutTransactionNumber(g),
        purpose: `Auszahlung ${payoutRef(r)}`,
        counterparty: TRANSFER_RECEIVER,
      }));
    }
  }

  const description = fields.description as string;
  const id = await ctx.easyVerein.createInvoiceWithItems(
    { ...fields, date, gross: true, is_draft: true, is_receipt: true, total_price: totalCents / 100, tax_rate: 0 },
    [{ title: description, quantity: 1, unit_price: totalCents / 100, tax_rate: 0, gross: true }],
  );
  await ctx.easyVerein.uploadInvoiceFile(id, a.filename, pdf);
  ctx.info(`„${a.filename}“ als Belegentwurf ${id} über ${formatEuro(totalCents)} angelegt (${description}).`);
  if (withBookings && bookings.length > 0) {
    await addBookings(bookings);
    ctx.info(`${bookings.length} Buchungszeile(n) für das ${SUMUP_BANK_ACCOUNT} angelegt.`);
  }
  return id;
}
