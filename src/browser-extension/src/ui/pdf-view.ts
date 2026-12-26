/**
 * Zeigt ein PDF in einem neuen Tab an: Das PDF wird kurz in
 * chrome.storage.session abgelegt, die Vorschauseite der Erweiterung liest
 * es und zeigt es im PDF-Betrachter des Browsers (iframe). Einen Tab direkt
 * mit einer blob:-Adresse zu öffnen, funktioniert in Firefox nicht
 * zuverlässig, und window.open würde nach dem asynchronen Erzeugen als
 * Popup blockiert.
 */
export const PDF_PREVIEW_PREFIX = 'pdfPreview:';

export interface PdfPreviewEntry {
  filename: string;
  /** PDF, Base64. */
  data: string;
  /** Zeitpunkt des Ablegens (ms). */
  createdAt: number;
}

/**
 * So lange bleibt ein PDF abgelegt (damit die Vorschau neu geladen werden
 * kann); ältere Einträge werden beim nächsten Öffnen entfernt. Beim
 * Schließen des Browsers wird chrome.storage.session ohnehin geleert.
 */
const KEEP_MS = 60 * 60_000;

export async function openPdf(bytes: Uint8Array, filename = 'beleg.pdf'): Promise<void> {
  // Ältere Einträge entfernen.
  const now = Date.now();
  const stale = Object.entries(await chrome.storage.session.get(null))
    .filter(([k, v]) => k.startsWith(PDF_PREVIEW_PREFIX) && !((v as PdfPreviewEntry).createdAt > now - KEEP_MS))
    .map(([k]) => k);
  if (stale.length) await chrome.storage.session.remove(stale);
  const id = crypto.randomUUID();
  await chrome.storage.session.set({ [PDF_PREVIEW_PREFIX + id]: { filename, data: bytes.toBase64(), createdAt: now } satisfies PdfPreviewEntry });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`pages/pdf-preview/index.html#${id}`) });
}
