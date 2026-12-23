/**
 * Merkt sich `ref_number`s, zu denen es in easyVerein schon eine Rechnung
 * gibt („Abgleich Mollie“). Ein erneuter Abgleich fragt dann nur noch die
 * fehlenden ab. Belege werden nicht gelöscht, daher bleibt ein Treffer
 * gültig; gespeichert wird nur das letzte Jahr.
 */
import { HISTORY_DAYS } from './mollie-transactions';

const STORAGE_KEY = 'easyvereinKnownRefNumbers';

/** ref_number → Zeitpunkt der letzten passenden Transaktion (ISO 8601). */
export async function loadKnownRefNumbers(): Promise<Map<string, string>> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as Record<string, string> | undefined;
  return new Map(Object.entries(stored && typeof stored === 'object' ? stored : {}));
}

/** Speichert die bekannten ref_numbers; älter als ein Jahr fällt weg. */
export async function saveKnownRefNumbers(known: Map<string, string>): Promise<void> {
  const cutoff = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const kept = [...known].filter(([, seen]) => Date.parse(seen) >= cutoff);
  await chrome.storage.local.set({ [STORAGE_KEY]: Object.fromEntries(kept) });
}
