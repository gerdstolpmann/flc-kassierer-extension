/**
 * Merkt sich die Referenznummern der SumUp-Umsatzzeilen, die ohne
 * Rechnung gebucht wurden (Buchungskonto 40000, die Rechnung existiert in
 * easyVerein schon). Für die anderen Zeilen erkennt die Seite
 * „SumUp-Umsätze“ eine Buchung an der Rechnung mit derselben ref_number.
 * Gespeichert werden zwei Jahre (so weit reicht die Sales-API zurück).
 */
const STORAGE_KEY = 'sumupBookedRefs';
const HISTORY_DAYS = 2 * 366;

/** Referenznummer → Tag des Umsatzes (YYYY-MM-DD). */
export async function loadSumUpBookedRefs(): Promise<Map<string, string>> {
  const stored = (await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as Record<string, string> | undefined;
  return new Map(Object.entries(stored && typeof stored === 'object' ? stored : {}));
}

export async function markSumUpRefBooked(ref: string, date: string): Promise<void> {
  const booked = await loadSumUpBookedRefs();
  booked.set(ref, date);
  const cutoff = Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000;
  const kept = [...booked].filter(([, d]) => Date.parse(d) >= cutoff);
  await chrome.storage.local.set({ [STORAGE_KEY]: Object.fromEntries(kept) });
}

/** Wird die Buchungszeile gelöscht, gilt die Umsatzzeile wieder als ungebucht. */
export async function unmarkSumUpRef(ref: string): Promise<void> {
  const booked = await loadSumUpBookedRefs();
  if (!booked.delete(ref)) return;
  await chrome.storage.local.set({ [STORAGE_KEY]: Object.fromEntries(booked) });
}
