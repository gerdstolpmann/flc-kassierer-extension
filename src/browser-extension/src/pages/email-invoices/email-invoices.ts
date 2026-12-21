import { EasyVereinClient } from '../../api/easyverein';
import { createMailSource, type PdfAttachment } from '../../api/mail';
import { isMailBridgeConfigured, loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

renderLayout('email-invoices');

const app = byId('app');

async function main(): Promise<void> {
  app.append(el('h1', {}, 'E-Mail-Rechnungen hochladen'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');

  if (!isMailBridgeConfigured(settings.mailBridge)) {
    app.append(el('p', { class: 'notice' }, 'Es sind keine Zugangsdaten zum E-Mail-Postfach eingetragen, daher kann kein Auftrag erstellt werden. Siehe ', settingsLink, '.'));
    return;
  }
  if (!settings.easyvereinToken) {
    app.append(el('p', { class: 'notice' }, 'Das easyVerein-Token fehlt. Siehe ', settingsLink, '.'));
    return;
  }

  const mail = createMailSource(settings.mailBridge);
  const easyVerein = new EasyVereinClient(settings.easyvereinToken);

  const status = el('p', { class: 'muted' }, 'Lese Postfach …');
  app.append(status);

  let attachments: PdfAttachment[];
  try {
    attachments = await mail.listPdfAttachments();
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, err instanceof Error ? err.message : String(err)));
    return;
  }

  if (attachments.length === 0) {
    status.replaceWith(el('p', {}, 'In der Inbox wurden keine Nachrichten mit PDF-Anhängen gefunden.'));
    return;
  }

  const checkboxes = new Map<PdfAttachment, HTMLInputElement>();
  const tbody = el('tbody');
  for (const a of attachments) {
    const cb = el('input', { type: 'checkbox' });
    checkboxes.set(a, cb);
    tbody.append(el('tr', {}, el('td', {}, cb), el('td', {}, formatDate(a.date)), el('td', {}, a.from), el('td', {}, a.subject), el('td', {}, a.filename)));
  }
  status.replaceWith(
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'Datum'), el('th', {}, 'Absender'), el('th', {}, 'Betreff'), el('th', {}, 'Anhang'))),
      tbody,
    ),
  );

  const taskContainer = el('div');
  app.append(el('p', {}, 'Jetzt ausgewählte Anhänge nach easyVerein hochladen?'), taskContainer);

  createTask({
    container: taskContainer,
    run: async (log) => {
      const selected = [...checkboxes].filter(([, cb]) => cb.checked).map(([a]) => a);
      if (selected.length === 0) throw new Error('Es ist kein Anhang ausgewählt.');
      for (const a of selected) {
        log.info(`Lade „${a.filename}“ herunter …`);
        const pdf = await mail.downloadAttachment(a);
        log.info(`Lade „${a.filename}“ nach easyVerein hoch …`);
        const id = await easyVerein.uploadExpenseDraft(invoiceDescription(a), a.filename, pdf);
        log.info(`„${a.filename}“ als Rechnungsentwurf ${id} angelegt.`);
      }
    },
  });
}

/** Beschreibung des Rechnungsentwurfs: Betreff und Absender der E-Mail. */
function invoiceDescription(a: PdfAttachment): string {
  const subject = a.subject.trim() || a.filename;
  return a.from ? `${subject} (E-Mail von ${a.from})` : subject;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1900 ? '' : d.toLocaleDateString('de-DE');
}

void main();
