import { EasyVereinClient, type BankAccount, type BookingProject } from '../../api/easyverein';
import { loadCachedLookups, refreshLookups, type EasyVereinLookups } from '../../shared/easyverein-cache';
import {
  SPHERE_LABELS,
  bookingsToCsv,
  clearBookings,
  deleteBooking,
  formatAmount,
  loadBookings,
  onBookingsChanged,
  parseAmount,
  updateBooking,
  type Booking,
  type NewBooking,
  type Sphere,
} from '../../shared/bookings';
import { unmarkTransactionBooked } from '../../shared/mollie-transactions';
import { unmarkSumUpRef } from '../../shared/sumup-booked';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

/*
 * Buchungstabelle: zeigt die von den anderen Unterseiten hinzugefügten
 * Buchungen, lässt sie ändern und löschen und exportiert sie als CSV-Datei
 * pro Bankkonto zum händischen Import in easyVerein.
 */

const layout = renderLayout('bookings');

const app = byId('app');

/** Spaltenbreiten der Tabelle (siehe common.css). */
const HEADER_CLASSES: Record<string, string> = {
  Buchungskonto: 'account',
  Betrag: 'amount amount-col',
  Verwendungszweck: 'wide-col',
};

/** Merker in sessionStorage: Cache wurde eben aktualisiert. */
const REFRESHED_FLAG = 'bookings.lookupsRefreshed';

/** Nachschlagedaten aus easyVerein. */
interface Lookups {
  bankAccounts: BankAccount[];
  projects: BookingProject[];
  /** SKR-42-Kontonummer → Kontoname. */
  accountNames: Map<string, string>;
}

/** Eine angezeigte Zeile mit den Eingabefeldern, die geprüft werden müssen. */
interface Row {
  tr: HTMLTableRowElement;
  /** Felder mit ungültiger, nicht gespeicherter Eingabe. */
  invalid: Set<string>;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Buchungen'));
  const settings = await loadSettings();
  if (!settings.easyvereinToken) {
    app.append(
      el(
        'p',
        { class: 'notice error' },
        'Es fehlt das easyVerein-Token. Siehe ',
        el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen'),
        '.',
      ),
    );
    return;
  }
  const easyVerein = new EasyVereinClient(settings.easyvereinToken);

  const status = el('p', { class: 'muted' });
  app.append(status);
  let lookups: Lookups;
  try {
    let data = await loadCachedLookups();
    // Nach „Cache aktualisieren“ wird die Seite neu geladen; dann stammen die Daten frisch aus easyVerein.
    const justRefreshed = sessionStorage.getItem(REFRESHED_FLAG) !== null;
    sessionStorage.removeItem(REFRESHED_FLAG);
    const fromCache = data !== undefined && !justRefreshed;
    if (!data) {
      status.textContent = 'Lade Bankkonten, Buchungskonten und Projekte von easyVerein …';
      data = await refreshLookups(easyVerein);
    }
    lookups = toLookups(data);
    status.replaceWith(cacheNotice(data, fromCache, easyVerein));
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, `easyVerein: ${errorText(err)}`));
    return;
  }

  const empty = el('p', { class: 'muted' }, 'Die Buchungstabelle ist leer. Buchungen kommen über die anderen Unterseiten hinzu.');
  const tbody = el('tbody');
  const table = el(
    'table',
    { class: 'bookings' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        ...[
          'Datum',
          'Bankkonto',
          'Buchungskonto',
          'Abteilung/Projekt',
          'Sphäre',
          'Betrag',
          'Transaktionsnummer',
          'Verwendungszweck',
          'Zahler/Empfänger',
          '',
        ].map((title) => el('th', { class: HEADER_CLASSES[title] ?? '' }, title)),
      ),
    ),
    tbody,
  );
  const clearButton = el('button', { type: 'button' }, 'Alle löschen');
  clearButton.addEventListener('click', async () => {
    if (confirm('Wirklich alle Buchungen aus der Tabelle löschen?')) await clearBookings();
  });
  const taskContainer = el('div');
  const actions = el('div', {}, el('p', {}, 'Jetzt die CSV-Dateien pro Bankkonto erzeugen?'), taskContainer);
  app.append(empty, table, el('p', {}, clearButton), actions);

  const rows = new Map<string, Row>();

  /** Gleicht die angezeigten Zeilen mit den gespeicherten Buchungen ab. */
  const sync = (bookings: Booking[]) => {
    const ids = new Set(bookings.map((b) => b.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.tr.remove();
        rows.delete(id);
      }
    }
    // Bestehende Zeilen bleiben unangetastet, damit eine laufende Eingabe nicht verloren geht.
    for (const booking of bookings) {
      if (rows.has(booking.id)) continue;
      const row = renderRow(booking, lookups);
      rows.set(booking.id, row);
      tbody.append(row.tr);
    }
    const hasRows = rows.size > 0;
    empty.hidden = hasRows;
    table.hidden = !hasRows;
    clearButton.hidden = !hasRows;
    actions.hidden = !hasRows;
  };
  sync(await loadBookings());

  const task = createTask({
    container: taskContainer,
    run: async (log) => {
      const bookings = await loadBookings();
      if (bookings.length === 0) throw new Error('Die Buchungstabelle ist leer.');
      const problems = bookings.flatMap((b, i) => checkBooking(b, rows.get(b.id), lookups).map((p) => `Zeile ${i + 1}: ${p}`));
      if (problems.length > 0) {
        throw new Error(`Die Tabelle enthält Fehler:\n${problems.join('\n')}`);
      }
      const byAccount = new Map<string, Booking[]>();
      for (const b of bookings) byAccount.set(b.bankAccount, [...(byAccount.get(b.bankAccount) ?? []), b]);
      const links = el('ul');
      for (const [account, list] of [...byAccount].sort(([a], [b]) => a.localeCompare(b, 'de'))) {
        const filename = `${account.replace(/[\\/:*?"<>|]/g, '_')}.csv`;
        const url = URL.createObjectURL(new Blob([bookingsToCsv(list)], { type: 'text/csv;charset=utf-8' }));
        const count = list.length === 1 ? '1 Buchung' : `${list.length} Buchungen`;
        links.append(el('li', {}, el('a', { href: url, download: filename }, filename), ` (${count})`));
        log.info(`${filename}: ${count}`);
      }
      log.resultArea.append(el('h2', {}, 'CSV-Dateien'), links);
    },
  });

  // Nach jeder Änderung sind erzeugte CSV-Dateien veraltet: Protokoll und
  // Links verschwinden, LOS ist wieder frei.
  onBookingsChanged((bookings) => {
    sync(bookings);
    task.reset();
  });
}

function toLookups(data: EasyVereinLookups): Lookups {
  return {
    bankAccounts: [...data.bankAccounts].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    projects: [...data.projects].sort((a, b) => a.short.localeCompare(b.short, 'de')),
    accountNames: new Map(data.billingAccounts.map((a) => [String(a.number), a.name])),
  };
}

/**
 * Hinweis, woher Konten und Projekte stammen, mit einem Button, der sie neu
 * aus easyVerein lädt. Danach wird die Seite neu aufgebaut, damit alle
 * Auswahllisten den neuen Stand zeigen.
 */
function cacheNotice(data: EasyVereinLookups, fromCache: boolean, client: EasyVereinClient): HTMLElement {
  const when = new Date(data.fetchedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const text = fromCache
    ? `Verwende Konten und Projekte aus dem Cache (Stand: ${when}).`
    : `Konten und Projekte frisch aus easyVerein geladen und im Cache gespeichert (Stand: ${when}).`;
  const button = el('button', { type: 'button' }, 'Cache aktualisieren');
  const message = el('span', {}, text);
  button.addEventListener('click', async () => {
    button.disabled = true;
    message.textContent = 'Lade Bankkonten, Buchungskonten und Projekte von easyVerein …';
    try {
      await refreshLookups(client);
      sessionStorage.setItem(REFRESHED_FLAG, '1');
      location.reload();
    } catch (err) {
      message.textContent = `Aktualisieren fehlgeschlagen: ${errorText(err)}`;
      message.classList.add('error-text');
      button.disabled = false;
    }
  });
  return el('p', { class: 'notice cache' }, message, ' ', button);
}

/** Prüft eine Buchung vor dem Export; liefert die gefundenen Fehler. */
function checkBooking(b: Booking, row: Row | undefined, lookups: Lookups): string[] {
  const problems: string[] = [];
  if (row?.invalid.has('date') || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) problems.push('Datum fehlt oder ist ungültig');
  if (!b.bankAccount) problems.push('Bankkonto fehlt');
  else if (!lookups.bankAccounts.some((a) => a.name === b.bankAccount)) {
    problems.push(`Bankkonto „${b.bankAccount}“ existiert nicht`);
  }
  if (!lookups.accountNames.has(b.billingAccount)) {
    problems.push(b.billingAccount ? `Buchungskonto ${b.billingAccount} existiert nicht` : 'Buchungskonto fehlt');
  }
  if (b.project && !lookups.projects.some((p) => p.short === b.project)) {
    problems.push(`Abteilung/Projekt „${b.project}“ existiert nicht`);
  }
  if (!b.sphere) problems.push('Sphäre fehlt');
  if (row?.invalid.has('amount') || !Number.isFinite(b.amount)) problems.push('Betrag ist ungültig');
  return problems;
}

function renderRow(booking: Booking, lookups: Lookups): Row {
  const row: Row = { tr: el('tr'), invalid: new Set() };
  const save = (patch: Partial<NewBooking>) => {
    void updateBooking(booking.id, patch);
  };

  const date = el('input', { type: 'date', value: booking.date });
  date.addEventListener('change', () => {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(date.value);
    markInvalid(row, 'date', date, valid ? undefined : 'Ungültiges Datum');
    if (valid) save({ date: date.value });
  });

  const bank = select(
    booking.bankAccount,
    lookups.bankAccounts.map((a) => ({ value: a.name, label: a.name, title: a.name })),
  );
  bank.addEventListener('change', () => save({ bankAccount: bank.value }));

  const account = el('input', { type: 'text', value: booking.billingAccount, maxlength: '5', inputmode: 'numeric' });
  const showAccount = () => {
    const name = lookups.accountNames.get(account.value.trim());
    account.classList.toggle('invalid', !name);
    account.title = name ?? (account.value.trim() ? 'Konto existiert nicht' : 'Buchungskonto fehlt');
  };
  showAccount();
  account.addEventListener('input', showAccount);
  account.addEventListener('change', () => save({ billingAccount: account.value.trim() }));

  const project = select(
    booking.project,
    lookups.projects.map((p) => ({ value: p.short, label: p.short, title: p.name })),
  );
  project.addEventListener('change', () => save({ project: project.value }));

  const sphere = select(
    booking.sphere,
    (Object.keys(SPHERE_LABELS) as Sphere[]).map((s) => ({ value: s, label: SPHERE_LABELS[s] })),
  );
  sphere.addEventListener('change', () => save({ sphere: sphere.value as Sphere | '' }));

  const amount = el('input', { type: 'text', value: formatAmount(booking.amount), class: 'amount' });
  amount.addEventListener('change', () => {
    const value = parseAmount(amount.value);
    markInvalid(row, 'amount', amount, value === undefined ? 'Ungültiger Betrag' : undefined);
    if (value === undefined) return;
    amount.value = formatAmount(value);
    save({ amount: value });
  });

  const text = (field: 'transactionNumber' | 'purpose' | 'counterparty') => {
    const input = el('input', { type: 'text', value: booking[field] });
    input.addEventListener('change', () => save({ [field]: input.value }));
    return input;
  };

  const remove = el('button', { type: 'button', title: 'Buchung löschen' }, '✕');
  remove.addEventListener('click', () => {
    void (async () => {
      await deleteBooking(booking.id);
      // Eine gelöschte Mollie-Buchung gilt wieder als ungebucht („Tickets holen“).
      if (booking.transactionNumber.startsWith('baltr_')) await unmarkTransactionBooked(booking.transactionNumber);
      // Ebenso eine SumUp-Buchung ohne Rechnung („SumUp-Umsätze“).
      if (booking.transactionNumber.startsWith('SumUp-')) await unmarkSumUpRef(booking.transactionNumber);
    })();
  });

  row.tr.append(
    ...[date, bank, account, project, sphere, amount, text('transactionNumber'), text('purpose'), text('counterparty'), remove].map(
      (input) => el('td', {}, input),
    ),
  );
  return row;
}

/**
 * Auswahlliste mit einer leeren Option „–“. Ein gespeicherter Wert, den es
 * in easyVerein nicht gibt, wird als eigene, rot markierte Option angezeigt.
 */
function select(value: string, options: { value: string; label: string; title?: string }[]): HTMLSelectElement {
  const node = el('select', {}, el('option', { value: '' }, '–'));
  for (const o of options) node.append(el('option', { value: o.value, title: o.title }, o.label));
  if (value && !options.some((o) => o.value === value)) {
    node.append(el('option', { value, title: 'existiert nicht in easyVerein' }, `${value} (unbekannt)`));
  }
  node.value = value;
  const mark = () => {
    const unknown = node.value !== '' && !options.some((o) => o.value === node.value);
    node.classList.toggle('invalid', unknown);
    node.title = unknown ? 'existiert nicht in easyVerein' : (options.find((o) => o.value === node.value)?.title ?? '');
  };
  mark();
  node.addEventListener('change', mark);
  return node;
}

function markInvalid(row: Row, field: string, input: HTMLElement, message: string | undefined): void {
  if (message) row.invalid.add(field);
  else row.invalid.delete(field);
  input.classList.toggle('invalid', !!message);
  input.title = message ?? '';
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void layout.then(main);
