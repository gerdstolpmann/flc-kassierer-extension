/**
 * Zuordnung einer pretix-Rechnung zu einer Mollie-Saldo-Transaktion.
 *
 * Die Verbindung gibt es nur über die Bestellnummer: Sie steht in
 * `context.paymentDescription` in der Form <KURZNAME>-<ORDER>-P-<Versuch>,
 * z.B. "Order FF-PARTY-RCVWZ-P-1". Rechnungen gehören zu Transaktionen vom
 * Typ "payment", Rechnungskorrekturen zu "refund".
 */
import type { MollieBalanceTransaction } from '../../api/mollie';
import type { BookedTransaction } from '../../shared/mollie-transactions';
import { toCents, type PretixInvoice } from '../../api/pretix';

export type MollieMatch =
  /** Rechnung über 0 €: keine Zahlung, keine Buchung. */
  | { kind: 'zero' }
  /** Keine Transaktion gefunden: Hochladen möglich, keine Buchung. */
  | { kind: 'missing' }
  /**
   * Die Transaktion ist schon gebucht: Hochladen möglich, Buchung nur auf
   * ausdrücklichen Wunsch („trotzdem buchen“).
   */
  | ({ kind: 'booked'; booked: BookedTransaction } & Payment)
  /** Nicht eindeutig oder unplausibel: kein Hochladen. */
  | { kind: 'error'; message: string }
  | ({ kind: 'ok' } & Payment);

export interface Payment {
  transaction: MollieBalanceTransaction;
  /** Zahlbetrag in Cent (payment positiv, refund negativ). */
  amountCents: number;
  /** Zurückgehaltener Anteil in Cent (Vorzeichen umgekehrt zum Zahlbetrag). */
  reservedCents: number;
}

export function matchMollieTransaction(
  inv: PretixInvoice,
  event: string,
  transactions: MollieBalanceTransaction[],
  booked: Map<string, BookedTransaction>,
): MollieMatch {
  if (inv.totalCents === 0) return { kind: 'zero' };
  const type = inv.isCancellation ? 'refund' : 'payment';
  const pattern = new RegExp(
    `(?<![A-Z0-9-])${escapeRegExp(`${event}-${inv.order}`.toUpperCase())}-P-\\d+(?![0-9])`,
  );
  const found = transactions.filter((t) => {
    const description = t.context?.paymentDescription;
    return t.type === type && typeof description === 'string' && pattern.test(description.toUpperCase());
  });
  if (found.length === 0) return { kind: 'missing' };
  if (found.length > 1) {
    return { kind: 'error', message: `mehrere Mollie-Transaktionen (${found.map((t) => t.id).join(', ')})` };
  }
  const transaction = found[0];

  const reservation = transaction.deductionDetails?.reservations?.value;
  const reservedCents = reservation ? toCents(reservation) : 0;
  const amountCents = toCents(transaction.initialAmount.value) + reservedCents;
  if (!inv.isCancellation && amountCents < 0) {
    return { kind: 'error', message: `Zahlbetrag ${formatCents(amountCents)} ist negativ (${transaction.id})` };
  }
  if (inv.isCancellation && amountCents > 0) {
    return { kind: 'error', message: `Erstattung ${formatCents(amountCents)} ist positiv (${transaction.id})` };
  }
  if (Math.abs(amountCents) > Math.abs(inv.totalCents)) {
    return {
      kind: 'error',
      message: `Zahlbetrag ${formatCents(amountCents)} ist größer als die Rechnung (${transaction.id})`,
    };
  }
  const bookedInfo = booked.get(transaction.id);
  if (bookedInfo) return { kind: 'booked', booked: bookedInfo, transaction, amountCents, reservedCents };
  return { kind: 'ok', transaction, amountCents, reservedCents };
}

/** Betrag in Cent als "12,34 €". */
export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
