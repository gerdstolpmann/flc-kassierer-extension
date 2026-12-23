/**
 * Zwischenspeicher für Nachschlagedaten aus easyVerein (Bankkonten,
 * SKR-42-Buchungskonten, Abteilungen/Projekte). Sie ändern sich selten, das
 * Laden dauert aber einige Sekunden. Der Cache liegt in
 * `chrome.storage.local` und wird nur auf Wunsch aktualisiert.
 */
import type { BankAccount, BillingAccount, BookingProject, EasyVereinClient } from '../api/easyverein';

const STORAGE_KEY = 'easyvereinLookups';

export interface EasyVereinLookups {
  bankAccounts: BankAccount[];
  projects: BookingProject[];
  billingAccounts: BillingAccount[];
  /** Zeitpunkt des Ladens aus easyVerein (ISO 8601). */
  fetchedAt: string;
}

/** Liefert die zwischengespeicherten Daten oder undefined, wenn es keine gibt. */
export async function loadCachedLookups(): Promise<EasyVereinLookups | undefined> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as EasyVereinLookups | undefined;
  if (!stored || !Array.isArray(stored.bankAccounts) || !Array.isArray(stored.projects) || !Array.isArray(stored.billingAccounts)) {
    return undefined;
  }
  return stored;
}

/** Lädt die Daten aus easyVerein und legt sie im Cache ab. */
export async function refreshLookups(client: EasyVereinClient): Promise<EasyVereinLookups> {
  const [bankAccounts, projects, billingAccounts] = await Promise.all([
    client.listBankAccounts(),
    client.listBookingProjects(),
    client.listSkr42Accounts(),
  ]);
  // Nur die benötigten Felder speichern.
  const lookups: EasyVereinLookups = {
    bankAccounts: bankAccounts.map(({ id, name, short }) => ({ id, name, short })),
    projects: projects.map(({ id, name, short }) => ({ id, name, short })),
    billingAccounts: billingAccounts.map(({ number, name }) => ({ number, name })),
    fetchedAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: lookups });
  return lookups;
}

/** Liefert die Daten aus dem Cache; gibt es keinen, werden sie aus easyVerein geladen. */
export async function getLookups(client: EasyVereinClient): Promise<EasyVereinLookups> {
  return (await loadCachedLookups()) ?? (await refreshLookups(client));
}

/**
 * Prüft, ob es die Bankkonten (Name) und Abteilungen/Projekte (Kurzname)
 * gibt, auf die eine Seite Buchungen anlegt; liefert eine Fehlermeldung
 * oder undefined.
 */
export function missingBookingTargets(
  lookups: EasyVereinLookups,
  required: { bankAccounts?: string[]; projects?: string[] },
): string | undefined {
  const missing = [
    ...(required.bankAccounts ?? [])
      .filter((name) => !lookups.bankAccounts.some((a) => a.name === name))
      .map((name) => `das Bankkonto „${name}“`),
    ...(required.projects ?? [])
      .filter((short) => !lookups.projects.some((p) => p.short === short))
      .map((short) => `die Abteilung bzw. das Projekt „${short}“`),
  ];
  if (missing.length === 0) return undefined;
  const when = new Date(lookups.fetchedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    `In easyVerein fehlt ${missing.join(' und ')} (Stand der Konten und Projekte: ${when}). ` +
    'Wurde es inzwischen angelegt, bitte auf der Seite „Buchungen“ den Cache aktualisieren.'
  );
}
