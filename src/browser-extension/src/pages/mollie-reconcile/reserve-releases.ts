/**
 * Freigegebene Rücklagen: Bei Kreditkartenzahlungen hält Mollie einen Teil
 * zurück (deductionDetails.reservations) und gibt ihn später in einer
 * eigenen Transaktion frei. Für jede Freigabe wird eine weitere
 * Buchungszeile mit den Angaben der ursprünglichen Buchung angelegt.
 */
import type { MollieBalanceTransaction } from '../../api/mollie';
import { toCents } from '../../api/pretix';
import { MOLLIE_BANK_ACCOUNT, SPHERE_LABELS, addBookings } from '../../shared/bookings';
import { berlinDate } from '../../shared/dates';
import {
  loadBookedTransactions,
  markTransactionBooked,
  type BookedTransaction,
  type BookingDetails,
} from '../../shared/mollie-transactions';
import { el } from '../../ui/dom';

/** Transaktionstypen, mit denen Mollie zurückgehaltene Beträge freigibt. */
export const RESERVE_RELEASE_TYPES = new Set(['api-payment-rolling-reserve-release', 'capture-rolling-reserve-release']);

export interface ReserveRelease {
  transaction: MollieBalanceTransaction;
  /** Freigegebener Betrag in Cent. */
  amountCents: number;
  /** Die gebuchte ursprüngliche Zahlung, falls gefunden. */
  original?: { id: string; booked: BookedTransaction; booking: BookingDetails };
  /** Grund, warum nicht automatisch gebucht werden kann. */
  warning?: string;
}

/** Noch nicht gebuchte Freigaben mit zugeordneter ursprünglicher Buchung. */
export function findReserveReleases(
  transactions: MollieBalanceTransaction[],
  booked: Map<string, BookedTransaction>,
): ReserveRelease[] {
  const releases = transactions.filter((t) => RESERVE_RELEASE_TYPES.has(t.type));
  // Freigaben je Zahlung (gebuchte und ungebuchte), für die Summenprüfung.
  const releasedByPayment = new Map<string, number>();
  for (const t of releases) {
    const paymentId = paymentIdOf(t);
    if (paymentId) releasedByPayment.set(paymentId, (releasedByPayment.get(paymentId) ?? 0) + amountOf(t));
  }
  const result: ReserveRelease[] = [];
  for (const t of releases) {
    if (booked.has(t.id)) continue;
    const amountCents = amountOf(t);
    const release: ReserveRelease = { transaction: t, amountCents };
    result.push(release);
    const paymentId = paymentIdOf(t);
    const payment = paymentId
      ? transactions.find((p) => p.type === 'payment' && paymentIdOf(p) === paymentId)
      : undefined;
    if (!payment) {
      release.warning = 'ursprüngliche Zahlung nicht gespeichert';
      continue;
    }
    const original = booked.get(payment.id);
    if (!original?.booking) {
      release.warning = `ursprüngliche Zahlung ${payment.id} wurde nicht über die Erweiterung gebucht`;
      continue;
    }
    release.original = { id: payment.id, booked: original, booking: original.booking };
    if (amountCents <= 0) {
      release.warning = 'freigegebener Betrag ist nicht positiv';
    } else if ((releasedByPayment.get(paymentId!) ?? 0) > original.booking.reservedCents) {
      release.warning = `Freigaben (${formatEuro(releasedByPayment.get(paymentId!)!)}) übersteigen den zurückgehaltenen Betrag (${formatEuro(original.booking.reservedCents)})`;
    }
  }
  return result.sort((a, b) => b.transaction.createdAt.localeCompare(a.transaction.createdAt));
}

/** Abschnitt „Freigegebene Rücklagen“ mit Auswahl und Button. */
export function reserveReleasesSection(releases: ReserveRelease[], showJson: (t: MollieBalanceTransaction) => void): HTMLElement {
  const checkboxes = new Map<ReserveRelease, HTMLInputElement>();
  const statusCells = new Map<ReserveRelease, HTMLTableCellElement>();
  const tbody = el('tbody');
  for (const r of releases) {
    const cb = el('input', { type: 'checkbox', checked: !r.warning, disabled: !!r.warning });
    checkboxes.set(r, cb);
    const link = el('a', { href: '#', title: 'Transaktion anzeigen' }, r.transaction.id);
    link.addEventListener('click', (ev) => {
      ev.preventDefault();
      showJson(r.transaction);
    });
    const b = r.original?.booking;
    const status = el(
      'td',
      { class: r.warning ? 'warning-text' : '' },
      r.warning ? `⚠ ${r.warning}` : `${b!.purpose}, ${b!.billingAccount}${b!.project ? `, ${b!.project}` : ''}, ${SPHERE_LABELS[b!.sphere]}`,
    );
    statusCells.set(r, status);
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, cb),
        el('td', {}, formatDate(r.transaction.createdAt)),
        el('td', {}, link),
        el('td', {}, descriptionOf(r.transaction)),
        el('td', { class: 'amount' }, formatEuro(r.amountCents)),
        status,
      ),
    );
  }
  const button = el('button', { type: 'button', class: 'primary' }, 'Buchungszeilen anlegen');
  const message = el('span', { class: 'muted' });
  button.addEventListener('click', async () => {
    const selected = [...checkboxes].filter(([, cb]) => cb.checked && !cb.disabled).map(([r]) => r);
    if (selected.length === 0) {
      message.textContent = 'Es ist keine Freigabe ausgewählt.';
      return;
    }
    button.disabled = true;
    try {
      const booked = await loadBookedTransactions();
      let count = 0;
      for (const r of selected) {
        // Inzwischen gebucht (z.B. in einem anderen Fenster)?
        if (booked.has(r.transaction.id)) continue;
        await bookRelease(r);
        count++;
        checkboxes.get(r)!.checked = false;
        checkboxes.get(r)!.disabled = true;
        statusCells.get(r)!.textContent = '✓ in die Buchungstabelle übernommen';
      }
      message.className = 'muted';
      message.textContent = `${count} ${count === 1 ? 'Buchungszeile' : 'Buchungszeilen'} angelegt.`;
    } catch (err) {
      message.className = 'error-text';
      message.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      button.disabled = false;
    }
  });
  return el(
    'section',
    {},
    el('h2', {}, 'Freigegebene Rücklagen'),
    el('p', {}, 'Mollie hat zurückgehaltene Teile dieser Zahlungen freigegeben. Für die ausgewählten Freigaben wird je eine Buchungszeile wie bei der ursprünglichen Buchung angelegt.'),
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el('tr', {}, el('th', {}, ''), el('th', {}, 'Datum'), el('th', {}, 'Transaktions-ID'), el('th', {}, 'Beschreibung'), el('th', { class: 'amount' }, 'Betrag'), el('th', {}, 'Ursprüngliche Buchung')),
      ),
      tbody,
    ),
    el('p', {}, button, ' ', message),
  );
}

async function bookRelease(r: ReserveRelease): Promise<void> {
  const original = r.original!;
  const b = original.booking;
  await addBookings([
    {
      date: berlinDate(r.transaction.createdAt),
      bankAccount: MOLLIE_BANK_ACCOUNT,
      billingAccount: b.billingAccount,
      project: b.project,
      sphere: b.sphere,
      amount: r.amountCents / 100,
      transactionNumber: r.transaction.id,
      purpose: `${b.purpose} - Restzahlung, freigegeben € ${(r.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })}`,
      counterparty: b.counterparty,
    },
  ]);
  await markTransactionBooked(r.transaction.id, original.booked.invoice);
}

function paymentIdOf(t: MollieBalanceTransaction): string | undefined {
  const id = t.context?.paymentId;
  return typeof id === 'string' && id ? id : undefined;
}

function amountOf(t: MollieBalanceTransaction): number {
  try {
    return toCents(t.initialAmount.value);
  } catch {
    return 0;
  }
}

function descriptionOf(t: MollieBalanceTransaction): string {
  const d = t.context?.paymentDescription;
  return typeof d === 'string' ? d : '';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
}

function formatEuro(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}
