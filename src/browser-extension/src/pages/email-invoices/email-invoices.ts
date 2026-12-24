import { EasyVereinClient } from '../../api/easyverein';
import { createMailSource, hasKeyword, type PdfAttachment } from '../../api/mail';
import { SumUpClient } from '../../api/sumup';
import { getLookups } from '../../shared/easyverein-cache';
import { doneKeyword, isMailBridgeConfigured, loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';
import {
  processSumUpReport,
  recognizeSumUpReport,
  reportBookingProblem,
  reportHasBookings,
  reportLabel,
  type ReportContext,
  type SumUpReport,
} from './sumup-reports';

const layout = renderLayout('email-invoices');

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
  const keyword = doneKeyword(settings.mailBridge);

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

  // Bereits erledigte Nachrichten (mit Schlagwort) sind zunächst ausgeblendet.
  const isDone = (a: PdfAttachment) => keyword !== '' && hasKeyword(a, keyword);
  const doneCount = attachments.filter(isDone).length;
  const showDone = el('input', { type: 'checkbox', id: 'show-done' });

  const checkboxes = new Map<PdfAttachment, HTMLInputElement>();
  const rows = new Map<PdfAttachment, HTMLTableRowElement>();
  // Erkannte SumUp-Berichte, ggf. mit Häkchen "Buchungszeilen erzeugen".
  const reports = new Map<PdfAttachment, { report: SumUpReport; bookings?: HTMLInputElement }>();
  const tbody = el('tbody');
  for (const a of attachments) {
    const cb = el('input', { type: 'checkbox' });
    checkboxes.set(a, cb);
    const report = recognizeSumUpReport(a);
    const fileCell = el('td', {}, a.filename);
    if (report) {
      const bookings = reportHasBookings(report) ? el('input', { type: 'checkbox', checked: true }) : undefined;
      reports.set(a, { report, bookings });
      fileCell.append(
        el('br'),
        el('span', { class: 'muted' }, `${reportLabel(report)}, Beleg wird vorbelegt`),
        ...(bookings ? [el('br'), el('label', {}, bookings, ' Buchungszeilen erzeugen')] : []),
      );
    }
    const row = el(
      'tr',
      {},
      el('td', {}, cb),
      el('td', {}, formatDate(a.date)),
      el('td', {}, a.from),
      el('td', {}, a.subject),
      fileCell,
      el('td', {}, isDone(a) ? '✓ erledigt' : ''),
    );
    rows.set(a, row);
    tbody.append(row);
  }
  const table = el(
    'table',
    {},
    el(
      'thead',
      {},
      el('tr', {}, el('th', {}, ''), el('th', {}, 'Datum'), el('th', {}, 'Absender'), el('th', {}, 'Betreff'), el('th', {}, 'Anhang'), el('th', {}, 'Status')),
    ),
    tbody,
  );
  const empty = el('p', {}, 'Alle PDF-Anhänge sind bereits erledigt.');
  const applyFilter = () => {
    for (const [a, row] of rows) {
      const hidden = isDone(a) && !showDone.checked;
      row.hidden = hidden;
      // Ausgeblendete Anhänge dürfen nicht versehentlich hochgeladen werden.
      if (hidden) checkboxes.get(a)!.checked = false;
    }
    const allHidden = !showDone.checked && doneCount === attachments.length;
    empty.hidden = !allHidden;
    table.hidden = allHidden;
  };
  showDone.addEventListener('change', applyFilter);

  status.replaceWith(table, empty);
  if (doneCount > 0) {
    app.append(el('p', {}, el('label', {}, showDone, ` Erledigte anzeigen (${doneCount} mit Schlagwort „${keyword}“)`)));
  }
  applyFilter();

  const taskContainer = el('div');
  app.append(el('p', {}, 'Jetzt ausgewählte Anhänge nach easyVerein hochladen?'), taskContainer);

  createTask({
    container: taskContainer,
    run: async (log) => {
      const selected = [...checkboxes].filter(([, cb]) => cb.checked).map(([a]) => a);
      if (selected.length === 0) throw new Error('Es ist kein Anhang ausgewählt.');
      const reportContext = await prepareReports(
        selected.filter((a) => reports.has(a)).map((a) => ({ report: reports.get(a)!.report, withBookings: reports.get(a)!.bookings?.checked ?? false })),
      );
      for (const a of selected) {
        log.info(`Lade „${a.filename}“ herunter …`);
        const pdf = await mail.downloadAttachment(a);
        const report = reports.get(a);
        if (report && reportContext) {
          await processSumUpReport(
            { ...reportContext, info: (t) => log.info(t), warn: (t) => log.warn(t) },
            a,
            report.report,
            pdf,
            report.bookings?.checked ?? false,
          );
          if (report.bookings) report.bookings.disabled = true;
        } else {
          log.info(`Lade „${a.filename}“ nach easyVerein hoch …`);
          const id = await easyVerein.uploadExpenseDraft({ receiver: a.from, description: invoiceDescription(a) }, a.filename, pdf);
          log.info(`„${a.filename}“ als Rechnungsentwurf ${id} angelegt.`);
        }
        if (keyword) {
          try {
            await mail.addKeyword(a, keyword);
            a.keywords = [...a.keywords, keyword];
            rows.get(a)!.cells[5]!.textContent = '✓ erledigt';
            log.info(`E-Mail „${a.subject}“ mit Schlagwort „${keyword}“ markiert.`);
          } catch (err) {
            // Der Upload ist erfolgt; nur die Markierung fehlt.
            log.warn(`Schlagwort konnte nicht gesetzt werden: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        checkboxes.get(a)!.checked = false;
      }
    },
  });
}

/**
 * Prüft vor dem Start, ob SumUp-Berichte bearbeitet werden können (Token,
 * Merchant-Code, Konten in easyVerein), damit nichts halb angelegt wird.
 */
async function prepareReports(selected: { report: SumUpReport; withBookings: boolean }[]): Promise<Omit<ReportContext, 'info' | 'warn'> | undefined> {
  if (selected.length === 0) return undefined;
  const settings = await loadSettings();
  if (!settings.sumupToken || !settings.sumupMerchantCode) {
    throw new Error('Für die ausgewählten SumUp-Berichte fehlen das SumUp-Token oder der Merchant-Code (siehe Einstellungen). Bitte eintragen oder die Berichte abwählen.');
  }
  const easyVerein = new EasyVereinClient(settings.easyvereinToken!);
  const lookups = await getLookups(easyVerein);
  for (const { report, withBookings } of selected) {
    const problem = withBookings ? reportBookingProblem(lookups, report) : undefined;
    if (problem) throw new Error(problem);
  }
  return { easyVerein, sumup: new SumUpClient(settings.sumupToken, settings.sumupMerchantCode), merchantCode: settings.sumupMerchantCode };
}

/** Beschreibung des Rechnungsentwurfs: Betreff der E-Mail, sonst der Dateiname. */
function invoiceDescription(a: PdfAttachment): string {
  return a.subject.trim() || a.filename;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1900 ? '' : d.toLocaleDateString('de-DE');
}

void layout.then(main);
