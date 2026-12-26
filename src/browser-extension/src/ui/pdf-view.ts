/**
 * Zeigt ein PDF im PDF-Betrachter des Browsers in einem neuen Tab an.
 * window.open würde nach dem asynchronen Erzeugen als Popup blockiert,
 * daher über die Tabs-API (benötigt keine Berechtigung).
 */
export async function openPdf(bytes: Uint8Array, filename = 'beleg.pdf'): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
  // Der neue Tab hat das PDF bis dahin längst geladen.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  try {
    await chrome.tabs.create({ url });
  } catch {
    // Falls der Browser die Adresse nicht als Tab öffnet: als Download anbieten.
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  }
}
