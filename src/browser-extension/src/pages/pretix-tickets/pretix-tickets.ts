import { EasyVereinClient } from '../../api/easyverein';
import { PretixClient, toCents, type PretixInvoice } from '../../api/pretix';
import { MOLLIE_BANK_ACCOUNT, addBookings } from '../../shared/bookings';
import { getLookups } from '../../shared/easyverein-cache';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

/*
 * Holt die Rechnungen zu Tickets einer Veranstaltung aus pretix, lädt sie
 * mit PDF nach easyVerein hoch und übernimmt je eine Buchungszeile in die
 * Buchungstabelle.
 */

renderLayout('pretix-tickets');

const app = byId('app');

/** Empfänger, wenn pretix keinen Namen kennt. */
const ANONYMOUS_RECEIVER = 'Anonymer Besteller';

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Tickets holen'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');

  const { pretixToken, easyvereinToken } = settings;
  if (!pretixToken || !easyvereinToken) {
    const missing = [!pretixToken && 'das pretix-Token', !easyvereinToken && 'das easyVerein-Token'].filter(Boolean);
    app.append(el('p', { class: 'notice error' }, `Es fehlt ${missing.join(' und ')}. Siehe `, settingsLink, '.'));
    return;
  }
  const pretix = new PretixClient(pretixToken);
  const easyVerein = new EasyVereinClient(easyvereinToken);

  const eventInput = el('input', { type: 'text', id: 'event', required: true, placeholder: 'z.B. ff2026' });
  const sinceInput = el('input', { type: 'date', id: 'since', required: true, value: `${new Date().getFullYear()}-01-01` });
  const lookButton = el('button', { type: 'submit', class: 'primary' }, 'NACHSEHEN');
  const form = el(
    'form',
    {},
    el('div', { class: 'field' }, el('label', { for: 'event' }, 'Veranstaltung (Kurzname)'), eventInput),
    el('div', { class: 'field' }, el('label', { for: 'since' }, 'Rechnungen ab'), sinceInput),
    lookButton,
  );
  const result = el('div');
  app.append(form, result);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const event = eventInput.value.trim();
    const since = sinceInput.value;
    if (!event || !/^\d{4}-\d{2}-\d{2}$/.test(since)) return;
    lookButton.disabled = true;
    try {
      await showInvoices(result, pretix, easyVerein, event, since);
    } finally {
      lookButton.disabled = false;
    }
  });
}

async function showInvoices(
  container: HTMLElement,
  pretix: PretixClient,
  easyVerein: EasyVereinClient,
  event: string,
  since: string,
): Promise<void> {
  const status = el('p', { class: 'muted' }, `Lade Rechnungen der Veranstaltung „${event}“ aus pretix …`);
  container.replaceChildren(status);

  let invoices: PretixInvoice[];
  try {
    await pretix.checkEvent(event);
    invoices = await pretix.listInvoices(event, since);
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }
  if (invoices.length === 0) {
    status.replaceWith(el('p', {}, `Für „${event}“ gibt es keine Rechnungen ab dem ${formatDate(since)}.`));
    return;
  }

  status.textContent = `Gleiche ${invoices.length} Rechnungen mit easyVerein ab …`;
  let uploaded = new Set<string>();
  let checkFailed: string | undefined;
  try {
    uploaded = await easyVerein.existingInvoiceNumbers(invoices.map((i) => i.number));
  } catch (err) {
    checkFailed = errorText(err);
  }

  const checkboxes = new Map<PretixInvoice, HTMLInputElement>();
  const statusCells = new Map<PretixInvoice, HTMLTableCellElement>();
  const tbody = el('tbody');
  for (const inv of invoices) {
    const cb = el('input', { type: 'checkbox' });
    checkboxes.set(inv, cb);
    const statusCell = el('td', {}, checkFailed ? '?' : uploaded.has(inv.number) ? '✓ hochgeladen' : '');
    statusCells.set(inv, statusCell);
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, cb),
        el('td', {}, inv.number),
        el('td', {}, formatDate(inv.date)),
        el('td', {}, inv.order),
        el('td', {}, inv.isCancellation ? 'Rechnungskorrektur' : 'Rechnung'),
        el('td', { class: 'amount' }, formatEuro(inv.totalCents / 100)),
        statusCell,
      ),
    );
  }
  const table = el(
    'table',
    {},
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', {}, ''),
        el('th', {}, 'Rechnungsnummer'),
        el('th', {}, 'Rechnungsdatum'),
        el('th', {}, 'Bestellnummer'),
        el('th', {}, 'Art'),
        el('th', { class: 'amount' }, 'Brutto'),
        el('th', {}, 'Status'),
      ),
    ),
    tbody,
  );

  // Alle auswählen: nur Rechnungen, die noch nicht in easyVerein sind.
  const selectAll = el('button', { type: 'button' }, 'Alle noch nicht hochgeladenen auswählen');
  selectAll.addEventListener('click', () => {
    for (const [inv, cb] of checkboxes) cb.checked = !uploaded.has(inv.number);
  });
  const selectNone = el('button', { type: 'button' }, 'Auswahl zurücksetzen');
  selectNone.addEventListener('click', () => {
    for (const cb of checkboxes.values()) cb.checked = false;
  });

  const asDraft = el('input', { type: 'checkbox', id: 'as-draft', checked: true });
  const taskContainer = el('div');
  status.replaceWith(
    el('p', {}, `${invoices.length} Rechnungen für „${event}“ ab dem ${formatDate(since)}:`),
    el('p', { class: 'buttons' }, selectAll, ' ', selectNone),
    table,
  );
  if (checkFailed) {
    container.append(el('p', { class: 'notice error' }, `Der Abgleich mit easyVerein ist fehlgeschlagen: ${checkFailed}`));
  }
  container.append(
    el('p', {}, el('label', {}, asDraft, ' Rechnungen als Entwurf hochladen.')),
    taskContainer,
  );

  createTask({
    container: taskContainer,
    run: async (log) => {
      const selected = [...checkboxes].filter(([, cb]) => cb.checked).map(([inv]) => inv);
      if (selected.length === 0) throw new Error('Es ist keine Rechnung ausgewählt.');
      // Abteilung/Projekt der Buchungszeilen: das mit dem Kurznamen der Veranstaltung, falls vorhanden.
      const lookups = await getLookups(easyVerein);
      const project = lookups.projects.find((p) => p.short.toLowerCase() === event.toLowerCase())?.short ?? '';
      let n = 0;
      for (const inv of selected) {
        n++;
        const label = `${inv.number} (${n}/${selected.length})`;
        try {
          await uploadInvoice(inv, event, project, asDraft.checked, pretix, easyVerein, (m) => log.info(`${label}: ${m}`));
        } catch (err) {
          throw new Error(`${label}: ${errorText(err)}`);
        }
        statusCells.get(inv)!.textContent = '✓ hochgeladen';
        uploaded.add(inv.number);
        checkboxes.get(inv)!.checked = false;
      }
    },
  });
}

async function uploadInvoice(
  inv: PretixInvoice,
  event: string,
  project: string,
  asDraft: boolean,
  pretix: PretixClient,
  easyVerein: EasyVereinClient,
  info: (message: string) => void,
): Promise<void> {
  info('lade PDF aus pretix …');
  const pdf = await pretix.downloadInvoicePdf(event, inv.number);

  // Rechnungen sind Einnahmen, Korrekturen mit negativem Betrag Ausgaben.
  // easyVerein bekommt Beträge ohne Vorzeichen; alle Zeilen werden mit dem
  // Vorzeichen der Summe umgedreht, damit sie sich zu total_price addieren.
  const sign = inv.totalCents < 0 ? -1 : 1;
  const total = Math.abs(inv.totalCents) / 100;
  const description = inv.isCancellation
    ? `Korrektur der Rechnung ${inv.refers ?? '(unbekannt)'} zur Bestellung ${inv.order} im FLC-Ticket-Shop`
    : `Bestellung ${inv.order} im FLC-Ticket-Shop`;
  const receiver = inv.recipient || ANONYMOUS_RECEIVER;
  const items = (inv.lines.length > 0 ? inv.lines : [{ description, grossValue: (inv.totalCents / 100).toFixed(2) }]).map((line) => ({
    title: 'Position',
    description: line.description,
    quantity: 1,
    unit_price: (sign * toCents(line.grossValue)) / 100,
    tax_rate: 0,
    gross: true,
  }));

  info(`lege Beleg über ${formatEuro(total)} in easyVerein an …`);
  // Immer als Entwurf anlegen: Nur ein Entwurf nimmt noch das PDF an.
  const id = await easyVerein.createInvoiceWithItems(
    {
      date: inv.date,
      description,
      gross: true,
      inv_number: inv.number,
      is_draft: true,
      is_receipt: true,
      kind: inv.totalCents >= 0 ? 'revenue' : 'expense',
      receiver,
      ref_number: `${event}-${inv.order}`,
      tax_rate: 0,
      total_price: total,
    },
    items,
  );
  info('lade PDF nach easyVerein hoch …');
  await easyVerein.uploadInvoiceFile(id, `${inv.number}.pdf`, pdf);
  if (asDraft) {
    info(`als Belegentwurf ${id} angelegt.`);
  } else {
    await easyVerein.finalizeInvoice(id);
    info(`als Beleg ${id} angelegt und bestätigt.`);
  }

  if (inv.totalCents === 0) {
    info('Betrag 0 €: keine Buchungszeile.');
    return;
  }
  const bankAccount = await bankAccountFor(inv, event, pretix);
  await addBookings([
    {
      date: inv.date,
      bankAccount,
      billingAccount: '',
      project,
      sphere: '',
      amount: inv.totalCents / 100,
      transactionNumber: inv.number,
      purpose: description,
      counterparty: receiver,
    },
  ]);
  info(`Buchungszeile in die Buchungstabelle übernommen${bankAccount ? '' : ' (Bankkonto bitte auf der Seite „Buchungen“ ergänzen)'}.`);
}

/**
 * Bankkonto der Buchungszeile aus der Zahlungsart der Bestellung (bei
 * Korrekturen: der Erstattung). Bekannt ist nur Mollie; sonst bleibt das
 * Bankkonto leer und wird auf der Seite „Buchungen“ ausgewählt.
 */
async function bankAccountFor(inv: PretixInvoice, event: string, pretix: PretixClient): Promise<string> {
  try {
    const { payments, refunds } = await pretix.orderPayments(event, inv.order);
    const done = inv.isCancellation
      ? refunds.filter((r) => r.state === 'done')
      : payments.filter((p) => p.state === 'confirmed');
    const providers = new Set(done.map((p) => p.provider));
    if (providers.size === 1 && [...providers][0].startsWith('mollie')) return MOLLIE_BANK_ACCOUNT;
  } catch {
    // Ohne Zahlungsart bleibt das Bankkonto leer.
  }
  return '';
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

function formatEuro(value: number): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void main();
