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
