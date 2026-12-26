/**
 * Zeigt ein PDF an, das eine andere Seite der Erweiterung über
 * openPdf (src/ui/pdf-view.ts) in chrome.storage.session abgelegt hat.
 * Die ID steht im Fragment der Adresse.
 */
import { PDF_PREVIEW_PREFIX, type PdfPreviewEntry } from '../../ui/pdf-view';

async function main(): Promise<void> {
  const key = PDF_PREVIEW_PREFIX + location.hash.slice(1);
  const entry = (await chrome.storage.session.get(key))[key] as PdfPreviewEntry | undefined;
  if (!entry) {
    const message = document.getElementById('message')!;
    message.textContent = 'Die Vorschau ist nicht mehr verfügbar. Bitte auf der Seite der Erweiterung erneut „VORSCHAU“ wählen.';
    message.hidden = false;
    return;
  }
  document.title = entry.filename;
  const blob = new Blob([Uint8Array.fromBase64(entry.data)], { type: 'application/pdf' });
  const viewer = document.getElementById('viewer') as HTMLIFrameElement;
  viewer.src = URL.createObjectURL(blob);
  viewer.hidden = false;
}

void main();
