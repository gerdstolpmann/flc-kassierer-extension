import { EasyVereinClient } from '../../api/easyverein';
import { MollieClient } from '../../api/mollie';
import { PretixClient, toCents, type PretixInvoice } from '../../api/pretix';
import { MOLLIE_BANK_ACCOUNT, SPHERES, addBookings, type Sphere } from '../../shared/bookings';
import { berlinDate } from '../../shared/dates';
import { getLookups, missingBookingTargets, type EasyVereinLookups } from '../../shared/easyverein-cache';
import { loadBookedTransactions, markTransactionBooked, updateMollieTransactions } from '../../shared/mollie-transactions';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';
import { formatCents, matchMollieTransaction, type MollieMatch } from './mollie-match';
import type { BookedTransaction } from '../../shared/mollie-transactions';

/*
 * Holt die Rechnungen zu Tickets einer Veranstaltung aus pretix und lädt
 * sie mit PDF nach easyVerein hoch. Auf Wunsch wird jede Rechnung einer
 * Mollie-Transaktion zugeordnet und dafür eine Buchungszeile angelegt.
 */

const layout = renderLayout('pretix-tickets');

const app = byId('app');

/** Empfänger, wenn pretix keinen Namen kennt. */
const ANONYMOUS_RECEIVER = 'Anonymer Besteller';

/** Buchungskonten für Ticket-Einnahmen (SKR 42). */
const TICKET_BILLING_ACCOUNTS = [
  { number: '42011', name: 'Eintrittsgelder Ticket-Shop' },
  { number: '42051', name: 'Erlöse aus Veranstaltungen Ticket-Shop' },
  { number: '40902', name: 'Erlöse aus Verkauf Ticket-Shop' },
  { number: '66490', name: 'nicht abzugsfähige Ausgaben' },
];

/** Vorbelegung des Projekts aus dem Kurznamen der Veranstaltung. */
function defaultProject(event: string): string {
  const name = event.trim().toLowerCase();
  if (name === 'ff-party') return 'FF';
  if (name.startsWith('weihnacht')) return 'WEIH';
  if (name.startsWith('workshop')) return 'WORK';
  return '';
}

/** Wie gebucht wird; undefined bei „nicht buchen“. */
interface BookingOptions {
  billingAccount: string;
  project: string;
  sphere: Sphere;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Tickets holen'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');

  const { pretixToken, easyvereinToken, mollieToken } = settings;
  if (!pretixToken || !easyvereinToken) {
    const missing = [!pretixToken && 'das pretix-Token', !easyvereinToken && 'das easyVerein-Token'].filter(Boolean);
    app.append(el('p', { class: 'notice error' }, `Es fehlt ${missing.join(' und ')}. Siehe `, settingsLink, '.'));
    return;
  }
  const pretix = new PretixClient(pretixToken);
  const easyVerein = new EasyVereinClient(easyvereinToken);

  let lookups: EasyVereinLookups | undefined;
  let lookupsError: string | undefined;
  try {
    lookups = await getLookups(easyVerein);
  } catch (err) {
    lookupsError = errorText(err);
  }

  const eventInput = el('input', { type: 'text', id: 'event', required: true, placeholder: 'z.B. ff2026' });
  const sinceInput = el('input', { type: 'date', id: 'since', required: true, value: `${new Date().getFullYear()}-01-01` });
  const accountSelect = el(
    'select',
    { id: 'account' },
    el('option', { value: '' }, 'nicht buchen'),
    ...TICKET_BILLING_ACCOUNTS.map((a) => el('option', { value: a.number }, `${a.number} - ${a.name}`)),
  );
  const projectSelect = el(
    'select',
    { id: 'project' },
    el('option', { value: '' }, '(kein Projekt)'),
    ...(lookups?.projects ?? []).map((p) => el('option', { value: p.short, title: p.name }, `${p.short} – ${p.name}`)),
  );
  const sphereSelect = el(
    'select',
    { id: 'sphere' },
    el('option', { value: '' }, '(bitte wählen)'),
    ...Object.entries(SPHERES).map(([key, label]) => el('option', { value: key }, label)),
  );
  const lookButton = el('button', { type: 'submit', class: 'primary' }, 'NACHSEHEN');
  const bookingFields = [
    el('div', { class: 'field' }, el('label', { for: 'project' }, 'Abteilung/Projekt'), projectSelect),
    el('div', { class: 'field' }, el('label', { for: 'sphere' }, 'Sphäre'), sphereSelect),
  ];
  const form = el(
    'form',
    {},
    el('div', { class: 'field' }, el('label', { for: 'event' }, 'Veranstaltung (Kurzname)'), eventInput),
    el('div', { class: 'field' }, el('label', { for: 'since' }, 'Rechnungen ab'), sinceInput),
    el('div', { class: 'field' }, el('label', { for: 'account' }, 'Buchungskonto'), accountSelect),
    ...bookingFields,
    lookButton,
  );
  const result = el('div');
  if (lookupsError) {
    app.append(el('p', { class: 'notice error' }, `Konten und Projekte aus easyVerein fehlen: ${lookupsError}`));
  }
  app.append(form, result);

  const showBookingFields = () => {
    for (const f of bookingFields) f.hidden = accountSelect.value === '';
  };
  showBookingFields();
  accountSelect.addEventListener('change', showBookingFields);
  // Projekt aus dem Kurznamen vorbelegen, solange es nicht von Hand gewählt wurde.
  let projectChosen = false;
  projectSelect.addEventListener('change', () => (projectChosen = true));
  eventInput.addEventListener('change', () => {
    if (projectChosen) return;
    const project = defaultProject(eventInput.value);
    projectSelect.value = lookups?.projects.some((p) => p.short === project) ? project : '';
  });
  // Die Tabelle gilt nur für die Angaben, mit denen nachgesehen wurde.
  for (const input of [eventInput, sinceInput, accountSelect, projectSelect, sphereSelect]) {
    input.addEventListener('change', () => result.replaceChildren());
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const event = eventInput.value.trim();
    const since = sinceInput.value;
    if (!event || !/^\d{4}-\d{2}-\d{2}$/.test(since)) return;
    let booking: BookingOptions | undefined;
    if (accountSelect.value) {
      const problem = bookingProblem(lookups, accountSelect.value, projectSelect.value, sphereSelect.value, mollieToken);
      if (problem) {
        result.replaceChildren(el('p', { class: 'notice error' }, problem));
        return;
      }
      booking = { billingAccount: accountSelect.value, project: projectSelect.value, sphere: sphereSelect.value as Sphere };
    }
    lookButton.disabled = true;
    try {
      await showInvoices(result, pretix, easyVerein, mollieToken ? new MollieClient(mollieToken) : undefined, event, since, booking);
    } finally {
      lookButton.disabled = false;
    }
  });
}

/** Prüft die Angaben zum Buchen; liefert eine Fehlermeldung oder undefined. */
function bookingProblem(
  lookups: EasyVereinLookups | undefined,
  billingAccount: string,
  project: string,
  sphere: string,
  mollieToken: string | undefined,
): string | undefined {
  if (!sphere) return 'Zum Buchen bitte die Sphäre auswählen.';
  if (!mollieToken) return 'Zum Buchen wird das Mollie-Token benötigt (siehe Einstellungen).';
  if (!lookups) return 'Zum Buchen werden die Konten und Projekte aus easyVerein benötigt.';
  if (!lookups.billingAccounts.some((a) => String(a.number) === billingAccount)) {
    return `Das Buchungskonto ${billingAccount} gibt es in easyVerein nicht. Wurde es inzwischen angelegt, bitte auf der Seite „Buchungen“ den Cache aktualisieren.`;
  }
  return missingBookingTargets(lookups, { bankAccounts: [MOLLIE_BANK_ACCOUNT], projects: project ? [project] : [] });
}

async function showInvoices(
  container: HTMLElement,
  pretix: PretixClient,
  easyVerein: EasyVereinClient,
  mollie: MollieClient | undefined,
  event: string,
  since: string,
  booking: BookingOptions | undefined,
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

  // Beim Buchen: Mollie-Transaktionen aktualisieren und zuordnen.
  const matches = new Map<PretixInvoice, MollieMatch>();
  if (booking && mollie) {
    status.textContent = 'Lade neue Transaktionen von Mollie …';
    try {
      const transactions = await updateMollieTransactions(mollie, (n) => {
        status.textContent = `Lade neue Transaktionen von Mollie … ${n}`;
      });
      const booked = await loadBookedTransactions();
      for (const inv of invoices) matches.set(inv, matchMollieTransaction(inv, event, transactions, booked));
    } catch (err) {
      status.replaceWith(el('p', { class: 'notice error' }, `Mollie-Transaktionen: ${errorText(err)}`));
      return;
    }
  }

  status.textContent = `Gleiche ${invoices.length} Rechnungen mit easyVerein ab …`;
  let uploaded = new Set<string>();
  let checkFailed: string | undefined;
  try {
    uploaded = await easyVerein.existingInvoiceNumbers(invoices.map((i) => i.number));
  } catch (err) {
    checkFailed = errorText(err);
  }

  // Rechnungen je Transaktion, um Mehrfachtreffer anzuzeigen.
  const invoicesByTransaction = new Map<string, string[]>();
  for (const [inv, m] of matches) {
    if (m.kind !== 'ok' && m.kind !== 'booked') continue;
    const list = invoicesByTransaction.get(m.transaction.id) ?? [];
    list.push(inv.number);
    invoicesByTransaction.set(m.transaction.id, list);
  }

  const checkboxes = new Map<PretixInvoice, HTMLInputElement>();
  const forceBooking = new Map<PretixInvoice, HTMLInputElement>();
  const statusCells = new Map<PretixInvoice, HTMLTableCellElement>();
  const tbody = el('tbody');
  for (const inv of invoices) {
    const match = matches.get(inv);
    const cb = el('input', { type: 'checkbox', disabled: match?.kind === 'error' });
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
        ...(booking ? [matchCell(inv, match, invoicesByTransaction, forceBooking)] : []),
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
        ...(booking ? [el('th', {}, 'Mollie')] : []),
      ),
    ),
    tbody,
  );

  // Alle auswählen: nur Rechnungen, die noch nicht in easyVerein sind.
  const selectAll = el('button', { type: 'button' }, 'Alle noch nicht hochgeladenen auswählen');
  selectAll.addEventListener('click', () => {
    for (const [inv, cb] of checkboxes) cb.checked = !cb.disabled && !uploaded.has(inv.number);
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
      const selected = [...checkboxes].filter(([, cb]) => cb.checked && !cb.disabled).map(([inv]) => inv);
      if (selected.length === 0) throw new Error('Es ist keine Rechnung ausgewählt.');
      let n = 0;
      for (const inv of selected) {
        n++;
        const label = `${inv.number} (${n}/${selected.length})`;
        const info = (m: string) => log.info(`${label}: ${m}`);
        try {
          await uploadInvoice(inv, event, asDraft.checked, pretix, easyVerein, info);
        } catch (err) {
          throw new Error(`${label}: ${errorText(err)}`);
        }
        statusCells.get(inv)!.textContent = '✓ hochgeladen';
        uploaded.add(inv.number);
        checkboxes.get(inv)!.checked = false;
        const match = matches.get(inv);
        if (booking && match) {
          const force = forceBooking.get(inv)?.checked ?? false;
          const warning = await addTicketBooking(inv, event, booking, match, force, info);
          if (warning) log.warn(`${label}: ${warning}`);
        }
      }
    },
  });
}

/**
 * Spalte „Mollie“: zugeordnete Transaktion oder Warnung/Fehler. Ist die
 * Transaktion schon gebucht oder passt sie zu mehreren Rechnungen, gibt es
 * die Checkbox „trotzdem buchen“ (in `forceBooking` eingetragen).
 */
function matchCell(
  inv: PretixInvoice,
  match: MollieMatch | undefined,
  invoicesByTransaction: Map<string, string[]>,
  forceBooking: Map<PretixInvoice, HTMLInputElement>,
): HTMLTableCellElement {
  const forceCheckbox = () => {
    const cb = el('input', { type: 'checkbox', class: 'force-booking' });
    forceBooking.set(inv, cb);
    return el('div', {}, el('label', {}, cb, ' trotzdem buchen'));
  };
  switch (match?.kind) {
    case 'ok': {
      const others = (invoicesByTransaction.get(match.transaction.id) ?? []).filter((n) => n !== inv.number);
      if (others.length === 0) {
        return el('td', { title: match.transaction.id }, `✓ ${formatCents(match.amountCents)}`);
      }
      return el(
        'td',
        { title: match.transaction.id },
        `✓ ${formatCents(match.amountCents)}`,
        el('div', { class: 'warning-text' }, `⚠ dieselbe Transaktion passt auch zu ${others.join(', ')}`),
        forceCheckbox(),
      );
    }
    case 'zero':
      return el('td', {}, '0 €, keine Buchung');
    case 'missing':
      return el('td', { class: 'warning-text' }, '⚠ ohne Mollie-Transaktion');
    case 'booked':
      return el(
        'td',
        { title: match.transaction.id },
        formatCents(match.amountCents),
        el('div', { class: 'warning-text' }, `⚠ ${bookedText(match.booked)}`),
        forceCheckbox(),
      );
    case 'error':
      return el('td', { class: 'error-text' }, `✗ ${match.message}`);
    default:
      return el('td');
  }
}

/** „bereits gebucht mit T-2026-00001 am 23.12.2026“ (soweit bekannt). */
function bookedText(booked: BookedTransaction): string {
  return (
    'bereits gebucht' +
    (booked.invoice ? ` mit ${booked.invoice}` : '') +
    (booked.bookedAt ? ` am ${formatDate(booked.bookedAt)}` : '')
  );
}

/**
 * Legt die Buchungszeile zur Mollie-Transaktion an. Liefert eine Warnung,
 * wenn keine angelegt wird. Ist die Transaktion schon gebucht, wird nur mit
 * `force` („trotzdem buchen“) gebucht.
 */
async function addTicketBooking(
  inv: PretixInvoice,
  event: string,
  booking: BookingOptions,
  match: MollieMatch,
  force: boolean,
  info: (message: string) => void,
): Promise<string | undefined> {
  if (match.kind === 'zero') return undefined;
  if (match.kind === 'missing') return 'ohne Mollie-Transaktion – keine Buchungszeile, bitte von Hand buchen.';
  if (match.kind !== 'ok' && match.kind !== 'booked') return undefined;
  // Erneut prüfen: Dieselbe Transaktion kann zu mehreren Rechnungen passen.
  const booked = (await loadBookedTransactions()).get(match.transaction.id);
  if (booked && !force) {
    return `Mollie-Transaktion ${match.transaction.id} ${bookedText(booked)} – keine Buchungszeile (dafür „trotzdem buchen“ ankreuzen).`;
  }
  const basePurpose = `Bestellung ${event.toUpperCase()}-${inv.order}`;
  let purpose = basePurpose;
  if (match.reservedCents !== 0) {
    purpose += ` - Teilzahlung, es wurde € ${(Math.abs(match.reservedCents) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} zurückgehalten`;
  }
  await addBookings([
    {
      date: berlinDate(match.transaction.createdAt),
      bankAccount: MOLLIE_BANK_ACCOUNT,
      billingAccount: booking.billingAccount,
      project: booking.project,
      sphere: booking.sphere,
      amount: match.amountCents / 100,
      transactionNumber: match.transaction.id,
      purpose,
      counterparty: inv.recipient || ANONYMOUS_RECEIVER,
    },
  ]);
  const paymentId = match.transaction.context?.paymentId;
  // Angaben merken, damit später freigegebene Rücklagen gleich gebucht werden können.
  await markTransactionBooked(match.transaction.id, inv.number, {
    billingAccount: booking.billingAccount,
    project: booking.project,
    sphere: booking.sphere,
    purpose: basePurpose,
    counterparty: inv.recipient || ANONYMOUS_RECEIVER,
    paymentId: typeof paymentId === 'string' ? paymentId : '',
    reservedCents: Math.abs(match.reservedCents),
  });
  info(
    `Buchungszeile über ${formatCents(match.amountCents)} in die Buchungstabelle übernommen` +
      (booked ? ' (trotz bereits vorhandener Buchung).' : '.'),
  );
  return undefined;
}

async function uploadInvoice(
  inv: PretixInvoice,
  event: string,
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
      ref_number: `${event.toUpperCase()}-${inv.order}`,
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

void layout.then(main);
