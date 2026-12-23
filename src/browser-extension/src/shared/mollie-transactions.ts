/**
 * Dauerhafter Speicher der Mollie-Saldo-Transaktionen des letzten Jahres.
 *
 * Mollie kann in dieser Liste nicht suchen und liefert sie nur neueste
 * zuerst; `from` blättert zu älteren Transaktionen. Daher werden einmal
 * alle Transaktionen (aller Typen) geladen und in `chrome.storage.local`
 * gespeichert. Später werden von vorne nur die neuen geladen, bis eine
 * bekannte Transaktion kommt. Wurde das erste Laden abgebrochen, wird es ab
 * der ältesten gespeicherten Transaktion fortgesetzt.
 */
import type { MollieBalanceTransaction, MollieClient } from '../api/mollie';
import type { Sphere } from './bookings';

const STORAGE_KEY = 'mollieTransactions';
const BOOKED_KEY = 'mollieBookedTransactions';

interface StoredTransactions {
  /** Neueste zuerst. */
  transactions: MollieBalanceTransaction[];
  /** true, wenn die Liste bis zur ältesten Transaktion reicht. */
  complete: boolean;
  updatedAt: string;
}

async function load(): Promise<StoredTransactions> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as StoredTransactions | undefined;
  if (!stored || !Array.isArray(stored.transactions)) {
    return { transactions: [], complete: false, updatedAt: '' };
  }
  return stored;
}

async function save(data: StoredTransactions): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: { ...data, updatedAt: new Date().toISOString() } });
}

/** Gespeicherte Transaktionen ohne Aktualisierung (neueste zuerst). */
export async function loadMollieTransactions(): Promise<{ transactions: MollieBalanceTransaction[]; updatedAt: string }> {
  const { transactions, updatedAt } = await load();
  return { transactions, updatedAt };
}

/** Wie weit die gespeicherte Historie zurückreicht. */
export const HISTORY_DAYS = 365;

/**
 * Bringt die gespeicherten Transaktionen auf den neuesten Stand und gibt
 * alle zurück (neueste zuerst). Gespeichert wird nur das letzte Jahr; ältere
 * Transaktionen werden nicht geladen und aus dem Speicher entfernt.
 * `progress` meldet die Zahl neu geladener Transaktionen.
 */
export async function updateMollieTransactions(
  client: MollieClient,
  progress: (loaded: number) => void = () => {},
): Promise<MollieBalanceTransaction[]> {
  const cutoff = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const recent = (t: MollieBalanceTransaction) => Date.parse(t.createdAt) >= cutoff;
  const stored = await load();
  const known = new Set(stored.transactions.map((t) => t.id));

  // 1. Neue Transaktionen von vorne, bis eine bekannte (oder zu alte) kommt.
  const fresh: MollieBalanceTransaction[] = [];
  let from: string | undefined;
  let reachedKnown = false;
  let reachedEnd = false;
  for (let page = 0; page < 10000; page++) {
    const result = await client.balanceTransactionsPage(from);
    for (const t of result.transactions) {
      if (known.has(t.id)) {
        reachedKnown = true;
        break;
      }
      if (!recent(t)) {
        reachedEnd = true;
        break;
      }
      fresh.push(t);
    }
    progress(fresh.length);
    if (reachedKnown || reachedEnd) break;
    if (!result.next) {
      reachedEnd = true;
      break;
    }
    from = result.next;
    // Zwischenstand sichern, damit ein Abbruch nicht alles verliert –
    // aber nur beim ersten Laden, sonst entstünde eine Lücke.
    if (stored.transactions.length === 0) {
      await save({ transactions: fresh, complete: false, updatedAt: '' });
    }
  }
  const transactions = [...fresh, ...stored.transactions].filter(recent);
  let complete = stored.transactions.length === 0 ? reachedEnd : stored.complete || reachedEnd;
  await save({ transactions, complete, updatedAt: '' });

  // 2. Abgebrochenes erstes Laden ab der ältesten Transaktion fortsetzen.
  if (!complete && transactions.length > 0) {
    let next: string | undefined = transactions[transactions.length - 1].id;
    while (next) {
      const result = await client.balanceTransactionsPage(next);
      const seen = new Set(transactions.map((t) => t.id));
      let tooOld = false;
      for (const t of result.transactions) {
        if (!recent(t)) {
          tooOld = true;
          break;
        }
        if (!seen.has(t.id)) transactions.push(t);
      }
      progress(transactions.length - stored.transactions.length);
      next = tooOld ? undefined : result.next;
      complete = !next;
      await save({ transactions, complete, updatedAt: '' });
    }
  }
  await pruneBookedTransactions(new Set(transactions.map((t) => t.id)));
  return transactions;
}

/**
 * Vergisst gebuchte Transaktionen, die nicht mehr gespeichert sind (älter
 * als ein Jahr); sie können keiner Rechnung mehr zugeordnet werden.
 */
async function pruneBookedTransactions(stored: Set<string>): Promise<void> {
  const booked = await loadBookedTransactions();
  const before = booked.size;
  for (const id of booked.keys()) if (!stored.has(id)) booked.delete(id);
  if (booked.size !== before) await saveBookedTransactions(booked);
}

/** Wann und für welche Rechnung eine Transaktion gebucht wurde. */
export interface BookedTransaction {
  /** Rechnungsnummer, z.B. "T-2026-00001" (leer, wenn unbekannt). */
  invoice: string;
  /** Datum der Buchung (YYYY-MM-DD, leer, wenn unbekannt). */
  bookedAt: string;
  /** Angaben der Buchungszeile, um später freigegebene Rücklagen gleich zu buchen. */
  booking?: BookingDetails;
}

/** Angaben einer Buchungszeile, die für Folgebuchungen gebraucht werden. */
export interface BookingDetails {
  billingAccount: string;
  project: string;
  sphere: Sphere;
  /** Verwendungszweck ohne Zusätze, z.B. "Bestellung FF-PARTY-RCVWZ". */
  purpose: string;
  counterparty: string;
  /** Mollie-Zahlung (context.paymentId, tr_…). */
  paymentId: string;
  /** Zurückgehaltener Betrag in Cent (≥ 0). */
  reservedCents: number;
}

/** Transaktionen, für die schon eine Buchungszeile angelegt wurde. */
export async function loadBookedTransactions(): Promise<Map<string, BookedTransaction>> {
  const stored = (await chrome.storage.local.get(BOOKED_KEY))[BOOKED_KEY] as
    | Record<string, BookedTransaction>
    | string[]
    | undefined;
  // Frühere Fassung: nur eine Liste von IDs.
  if (Array.isArray(stored)) return new Map(stored.map((id) => [id, { invoice: '', bookedAt: '' }]));
  return new Map(Object.entries(stored && typeof stored === 'object' ? stored : {}));
}

async function saveBookedTransactions(booked: Map<string, BookedTransaction>): Promise<void> {
  await chrome.storage.local.set({ [BOOKED_KEY]: Object.fromEntries(booked) });
}

/** Merkt sich eine Transaktion als gebucht (für die Rechnung `invoice`). */
export async function markTransactionBooked(id: string, invoice: string, booking?: BookingDetails): Promise<void> {
  const booked = await loadBookedTransactions();
  booked.set(id, {
    invoice,
    bookedAt: new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' }),
    ...(booking ? { booking } : {}),
  });
  await saveBookedTransactions(booked);
}

/** Gibt eine Transaktion wieder frei, z.B. wenn ihre Buchungszeile gelöscht wurde. */
export async function unmarkTransactionBooked(id: string): Promise<void> {
  const booked = await loadBookedTransactions();
  if (booked.delete(id)) await saveBookedTransactions(booked);
}
