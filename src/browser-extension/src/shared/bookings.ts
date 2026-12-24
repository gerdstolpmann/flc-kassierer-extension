/**
 * Buchungstabelle (siehe Spezifikation, Unterseite "Buchungen").
 *
 * Die Buchungen liegen in `chrome.storage.local` und bleiben bis zum
 * nächsten Aufruf der Erweiterung erhalten. Neue Buchungen kommen nur über
 * `addBookings()` von den anderen Unterseiten; die Seite "Buchungen" ändert
 * und löscht sie und exportiert sie als CSV-Datei pro Bankkonto.
 */

const STORAGE_KEY = 'bookings';

/** Bankkonto in easyVerein für das Guthaben bei Mollie. */
export const MOLLIE_BANK_ACCOUNT = 'Mollie-Verrechnungskonto';

/** Bankkonto in easyVerein für das Guthaben bei SumUp. */
export const SUMUP_BANK_ACCOUNT = 'SumUp-Verrechnungskonto';

/** Abteilung/Projekt (Kurzname) für die Mollie-Buchungen. */
export const MOLLIE_PROJECT = 'AVV';

/** Sphären nach SKR 42 mit dem Text für den CSV-Export. */
export const SPHERES = {
  ideell: 'Ideeller Bereich',
  vermoegen: 'Vermögensverwaltung',
  geschaeft: 'Wirtschaftlicher Geschäftsbetrieb',
} as const;

export type Sphere = keyof typeof SPHERES;

/** Kurzbezeichnung der Sphäre in der Tabelle. */
export const SPHERE_LABELS: Record<Sphere, string> = {
  ideell: 'Ideell',
  vermoegen: 'Vermögen',
  geschaeft: 'Geschäft',
};

export interface Booking {
  /** Interne ID der Zeile. */
  id: string;
  /** Datum im ISO-Format YYYY-MM-DD. */
  date: string;
  /** Name des Bankkontos in easyVerein, z.B. "Mollie". */
  bankAccount: string;
  /** SKR-42-Kontonummer (fünfstellig), z.B. "42000". */
  billingAccount: string;
  /** Kurzname der Abteilung bzw. des Projekts in easyVerein, z.B. "FF"; leer: keins. */
  project: string;
  /** Leer: noch nicht festgelegt. */
  sphere: Sphere | '';
  /** Betrag in Euro; Ausgaben negativ. */
  amount: number;
  transactionNumber: string;
  /** Verwendungszweck. */
  purpose: string;
  /** Zahler bzw. Empfänger. */
  counterparty: string;
}

export type NewBooking = Omit<Booking, 'id'>;

/** Liefert alle Buchungen in der Reihenfolge, in der sie hinzugefügt wurden. */
export async function loadBookings(): Promise<Booking[]> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  return Array.isArray(stored) ? (stored as Booking[]) : [];
}

async function saveBookings(bookings: Booking[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: bookings });
}

/** Fügt Buchungen am Ende der Tabelle hinzu (für die anderen Unterseiten). */
export async function addBookings(bookings: NewBooking[]): Promise<void> {
  const all = await loadBookings();
  all.push(...bookings.map((b) => ({ ...b, id: crypto.randomUUID() })));
  await saveBookings(all);
}

/** Ändert Felder einer Buchung. */
export async function updateBooking(id: string, patch: Partial<NewBooking>): Promise<void> {
  const all = await loadBookings();
  const index = all.findIndex((b) => b.id === id);
  if (index < 0) return;
  all[index] = { ...all[index], ...patch, id };
  await saveBookings(all);
}

export async function deleteBooking(id: string): Promise<void> {
  await saveBookings((await loadBookings()).filter((b) => b.id !== id));
}

export async function clearBookings(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEY);
}

/** Ruft `listener` auf, wenn sich die Buchungen geändert haben (auch aus anderen Seiten). */
export function onBookingsChanged(listener: (bookings: Booking[]) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(STORAGE_KEY in changes)) return;
    const value = changes[STORAGE_KEY].newValue;
    listener(Array.isArray(value) ? (value as Booking[]) : []);
  });
}

/** Spaltenköpfe der CSV-Datei (siehe Spezifikation). */
export const CSV_COLUMNS = [
  'Datum',
  'Transaktionsnummer',
  'Betrag',
  'Verwendungszweck',
  'Zahler / Empfänger',
  'IBAN des Gegenkontos',
  'BIC des Gegenkontos',
  'Buchungskonto',
  'Abteilung / Projekt',
  'SKR 42 Sphäre',
] as const;

/**
 * Erzeugt die CSV-Datei für die Buchungen eines Bankkontos: Semikolon als
 * Feldtrenner, LF als Zeilenende, Komma als Dezimaltrenner. Felder mit
 * Semikolon, Anführungszeichen oder Zeilenumbruch stehen in Anführungszeichen.
 */
export function bookingsToCsv(bookings: Booking[]): string {
  const lines = [CSV_COLUMNS.join(';')];
  for (const b of bookings) {
    const fields = [
      b.date,
      b.transactionNumber,
      formatAmount(b.amount),
      b.purpose,
      b.counterparty,
      '', // IBAN des Gegenkontos
      '', // BIC des Gegenkontos
      b.billingAccount,
      b.project,
      b.sphere ? SPHERES[b.sphere] : '',
    ];
    lines.push(fields.map(csvField).join(';'));
  }
  return lines.join('\n') + '\n';
}

/** Betrag mit Komma als Dezimaltrenner, ohne Tausenderpunkte, z.B. "-677,33". */
export function formatAmount(amount: number): string {
  return amount.toFixed(2).replace('.', ',');
}

/**
 * Liest einen Betrag in deutscher ("1.234,56") oder technischer ("1234.56")
 * Schreibweise; liefert undefined bei ungültiger Eingabe.
 */
export function parseAmount(text: string): number | undefined {
  let s = text.trim().replace(/\s|€/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^[-+]?\d+(\.\d{1,2})?$/.test(s)) return undefined;
  return Math.round(Number(s) * 100) / 100;
}

function csvField(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
