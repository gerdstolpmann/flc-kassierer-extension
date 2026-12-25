/*
 * Holt die POS-Umsätze aus SumUp, fasst sie zusammen und legt daraus
 * Rechnungsentwürfe (Einnahmen) in easyVerein sowie Buchungszeilen an.
 */
import { EasyVereinClient } from '../../api/easyverein';
import { SumUpClient, type Sale } from '../../api/sumup';
import { SPHERES, SPHERE_LABELS, SUMUP_BANK_ACCOUNT, addBookings, type Sphere } from '../../shared/bookings';
import { berlinMidnight } from '../../shared/dates';
import { getLookups, missingBookingTargets, type EasyVereinLookups } from '../../shared/easyverein-cache';
import { loadSettings } from '../../shared/settings';
import { loadSumUpBookedRefs, markSumUpRefBooked } from '../../shared/sumup-booked';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';
import { aggregateSales, formatDate, refNumber, type SalesRow } from './aggregate';

const layout = renderLayout('sumup-sales');

const app = byId('app');

/** Zahler in Rechnungen und Buchungszeilen. */
const ANONYMOUS_PAYER = 'Anonyme Kartenzahlung';

/** Buchungskonten (SKR 42) mit der Vorbelegung der Sphäre. */
const SALES_BILLING_ACCOUNTS: { number: string; name: string; sphere: Sphere }[] = [
  { number: '40000', name: 'Echte Mitgliedsbeiträge', sphere: 'ideell' },
  { number: '40500', name: 'Geldzuwendungen ohne Zuwendungsbestätigung', sphere: 'ideell' },
  { number: '40901', name: 'Erlöse aus Verkauf', sphere: 'geschaeft' },
  { number: '42050', name: 'Erlöse aus Veranstaltungen', sphere: 'geschaeft' },
  { number: '48300', name: 'Sonstige betriebliche Erträge', sphere: 'geschaeft' },
  { number: '66490', name: 'nicht abzugsfähige Ausgaben', sphere: 'liebhaberei' },
];
const DEFAULT_BILLING_ACCOUNT = '40901';

/** Mitgliedsbeiträge: Die Rechnung existiert schon in easyVerein, es wird nur gebucht. */
const NO_INVOICE_ACCOUNT = '40000';

interface RowState {
  row: SalesRow;
  ref: string;
  /** Schon angelegt: Rechnung mit dieser ref_number in easyVerein, ohne Rechnung gebucht oder in diesem Lauf. */
  done: boolean;
  text: HTMLInputElement;
  account: HTMLSelectElement;
  project: HTMLSelectElement;
  sphere: HTMLSelectElement;
  remove: HTMLButtonElement;
  status: HTMLTableCellElement;
  tr: HTMLTableRowElement;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'SumUp-Umsätze'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');
  const { sumupToken, sumupMerchantCode, easyvereinToken } = settings;
  const missing = [
    !sumupToken && 'das SumUp-Token',
    !sumupMerchantCode && 'der SumUp-Merchant-Code',
    !easyvereinToken && 'das easyVerein-Token',
  ].filter(Boolean);
  if (!sumupToken || !sumupMerchantCode || !easyvereinToken) {
    app.append(el('p', { class: 'notice error' }, `Es fehlt ${missing.join(' und ')}. Siehe `, settingsLink, '.'));
    return;
  }
  const sumup = new SumUpClient(sumupToken, sumupMerchantCode);
  const easyVerein = new EasyVereinClient(easyvereinToken);

  let lookups: EasyVereinLookups | undefined;
  try {
    lookups = await getLookups(easyVerein);
  } catch (err) {
    app.append(el('p', { class: 'notice error' }, `Konten und Projekte aus easyVerein fehlen: ${errorText(err)}`));
    return;
  }
  const targetsProblem = missingBookingTargets(lookups, { bankAccounts: [SUMUP_BANK_ACCOUNT] });
  if (targetsProblem) {
    app.append(el('p', { class: 'notice error' }, targetsProblem));
    return;
  }

  const sinceInput = el('input', { type: 'date', id: 'since', required: true, value: `${new Date().getFullYear()}-01-01` });
  const lookButton = el('button', { type: 'submit', class: 'primary' }, 'NACHSEHEN');
  const form = el(
    'form',
    {},
    el('div', { class: 'field' }, el('label', { for: 'since' }, 'Umsätze ab'), sinceInput),
    lookButton,
  );
  const result = el('div');
  app.append(
    el('p', {}, 'Umsätze aus der SumUp-Kassen-App und vom Solo-Terminal (Kanäle POS und SOLO). Katalogprodukte werden je Tag zusammengefasst.'),
    form,
    result,
  );
  sinceInput.addEventListener('change', () => result.replaceChildren());

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const since = sinceInput.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return;
    lookButton.disabled = true;
    try {
      await showSales(result, sumup, easyVerein, lookups, since);
    } finally {
      lookButton.disabled = false;
    }
  });
}

async function showSales(
  container: HTMLElement,
  sumup: SumUpClient,
  easyVerein: EasyVereinClient,
  lookups: EasyVereinLookups,
  since: string,
): Promise<void> {
  const status = el('p', { class: 'muted' }, 'Suche Umsätze in SumUp …');
  container.replaceChildren(status);

  let sales: Sale[];
  let chargebacks: { id: string; closed_at: string; created_at: string }[];
  try {
    const start = berlinMidnight(since);
    const found = await sumup.searchSales(start, 'PAID', undefined, (n) => (status.textContent = `Suche Umsätze in SumUp … ${n}`));
    chargebacks = await sumup.searchSales(start, 'CHARGED_BACK');
    status.textContent = `Lade ${found.length} Verkäufe aus SumUp …`;
    sales = await sumup.loadSales(
      found.map((s) => s.id),
      (n) => (status.textContent = `Lade ${found.length} Verkäufe aus SumUp … ${n}`),
    );
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }

  const { rows, warnings } = aggregateSales(sales);
  if (chargebacks.length > 0) {
    const list = chargebacks.slice(0, 5).map((c) => `${c.id} vom ${formatDate(c.closed_at.slice(0, 10))}`).join(', ');
    warnings.unshift(
      `Es gibt ${chargebacks.length} Chargebacks (${list}${chargebacks.length > 5 ? ', …' : ''}). Die ursprünglichen Verkäufe sind enthalten; die Chargebacks bitte von Hand buchen.`,
    );
  }
  const warningList = el('ul', { class: 'warning-text' }, ...warnings.map((w) => el('li', {}, `⚠ ${w}`)));
  if (rows.length === 0) {
    status.replaceWith(el('p', {}, `In SumUp gibt es keine Umsätze ab dem ${formatDate(since)}.`), warningList);
    return;
  }

  status.textContent = `Gleiche ${rows.length} Umsatzzeilen mit easyVerein ab …`;
  const refs = await Promise.all(rows.map(refNumber));
  const bookedWithoutInvoice = await loadSumUpBookedRefs();
  let existing = new Set<string>();
  let checkFailed: string | undefined;
  try {
    existing = await easyVerein.existingRefNumbers(refs.filter((r) => !bookedWithoutInvoice.has(r)));
  } catch (err) {
    checkFailed = errorText(err);
  }

  const states: RowState[] = [];
  const tbody = el('tbody');
  rows.forEach((row, i) => {
    const ref = refs[i]!;
    const done = existing.has(ref) || bookedWithoutInvoice.has(ref);
    const text = el('input', { type: 'text', value: row.name, 'aria-label': 'Buchungstext' });
    const account = el(
      'select',
      { 'aria-label': 'Buchungskonto' },
      ...SALES_BILLING_ACCOUNTS.map((a) => el('option', { value: a.number, title: a.name }, `${a.number} – ${a.name}`)),
    );
    account.value = DEFAULT_BILLING_ACCOUNT;
    const project = el(
      'select',
      { 'aria-label': 'Projekt' },
      el('option', { value: '' }, '(kein Projekt)'),
      ...lookups.projects.map((p) => el('option', { value: p.short, title: p.name }, p.short)),
    );
    const sphere = el(
      'select',
      { 'aria-label': 'Sphäre' },
      ...Object.entries(SPHERES).map(([key, label]) => el('option', { value: key, title: label }, SPHERE_LABELS[key as Sphere])),
    );
    sphere.value = defaultSphere(account.value);
    account.addEventListener('change', () => (sphere.value = defaultSphere(account.value)));
    const remove = el('button', { type: 'button', title: 'Zeile entfernen' }, '✕');
    const statusCell = el(
      'td',
      { title: ref },
      bookedWithoutInvoice.has(ref) ? '✓ gebucht (ohne Rechnung)' : checkFailed ? '?' : done ? '✓ vorhanden' : '',
    );
    const tr = el(
      'tr',
      {},
      el('td', {}, formatDate(row.date)),
      el('td', {}, text),
      el('td', { class: 'amount' }, formatQuantity(row.quantity)),
      el('td', { class: 'amount' }, formatCents(row.unitCents)),
      el('td', { class: 'amount' }, formatCents(row.totalCents)),
      el('td', {}, account),
      el('td', {}, project),
      el('td', {}, sphere),
      statusCell,
      el('td', {}, remove),
    );
    const state: RowState = { row, ref, done, text, account, project, sphere, remove, status: statusCell, tr };
    if (done) setDone(state);
    remove.addEventListener('click', () => {
      states.splice(states.indexOf(state), 1);
      tr.remove();
    });
    states.push(state);
    tbody.append(tr);
  });

  const table = el(
    'table',
    { class: 'sumup-sales' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', {}, 'Datum'),
        el('th', {}, 'Buchungstext'),
        el('th', { class: 'amount' }, 'Quantität'),
        el('th', { class: 'amount' }, 'Einzelpreis'),
        el('th', { class: 'amount' }, 'Gesamtpreis'),
        el('th', {}, 'Buchungskonto'),
        el('th', {}, 'Projekt'),
        el('th', {}, 'Sphäre'),
        el('th', {}, 'Status'),
        el('th', {}, ''),
      ),
    ),
    tbody,
  );
  const total = rows.reduce((sum, r) => sum + r.totalCents, 0);
  const taskContainer = el('div');
  status.replaceWith(
    el('p', {}, `${sales.length} Verkäufe ab dem ${formatDate(since)}, zusammengefasst zu ${rows.length} Zeilen über ${formatCents(total)}:`),
    table,
  );
  if (warnings.length > 0) container.append(warningList);
  if (checkFailed) {
    container.append(el('p', { class: 'notice error' }, `Der Abgleich mit easyVerein ist fehlgeschlagen: ${checkFailed}`));
  }
  container.append(
    el(
      'p',
      {},
      'Jetzt für alle noch nicht vorhandenen Zeilen Rechnungsentwürfe und Buchungszeilen anlegen? ' +
        `(Beim Buchungskonto ${NO_INVOICE_ACCOUNT} nur die Buchungszeile, die Rechnung existiert schon in easyVerein.)`,
    ),
    taskContainer,
  );

  createTask({
    container: taskContainer,
    run: async (log) => {
      const pending = states.filter((s) => !s.done);
      if (pending.length === 0) throw new Error('Es gibt keine Zeile, die noch angelegt werden muss.');
      const problem = bookingProblem(lookups, pending);
      if (problem) throw new Error(problem);
      let n = 0;
      for (const s of pending) {
        n++;
        const label = `${formatDate(s.row.date)} ${s.text.value.trim() || s.row.name} (${n}/${pending.length})`;
        try {
          const id = await createRow(s, easyVerein);
          log.info(
            id === undefined
              ? `${label}: Buchungszeile über ${formatCents(s.row.totalCents)} (${s.ref}) angelegt, ohne Rechnung (Buchungskonto ${NO_INVOICE_ACCOUNT}).`
              : `${label}: Rechnungsentwurf ${id} (${s.ref}) und Buchungszeile über ${formatCents(s.row.totalCents)} angelegt.`,
          );
        } catch (err) {
          throw new Error(`${label}: ${errorText(err)}`);
        }
        setDone(s);
        s.status.textContent = '✓ angelegt';
      }
    },
  });
}

/** Prüft Buchungskonten und Projekte der Zeilen; liefert eine Fehlermeldung oder undefined. */
function bookingProblem(lookups: EasyVereinLookups, rows: RowState[]): string | undefined {
  const accounts = new Set(rows.map((s) => s.account.value));
  for (const number of accounts) {
    if (!lookups.billingAccounts.some((a) => String(a.number) === number)) {
      return `Das Buchungskonto ${number} gibt es in easyVerein nicht. Wurde es inzwischen angelegt, bitte auf der Seite „Buchungen“ den Cache aktualisieren.`;
    }
  }
  const projects = [...new Set(rows.map((s) => s.project.value).filter(Boolean))];
  return missingBookingTargets(lookups, { bankAccounts: [SUMUP_BANK_ACCOUNT], projects });
}

/**
 * Legt Rechnungsentwurf und Buchungszeile für eine Zeile an; liefert die
 * Rechnungs-ID. Beim Buchungskonto 40000 (Mitgliedsbeiträge) gibt es die
 * Rechnung schon in easyVerein: dann nur die Buchungszeile, Ergebnis undefined.
 */
async function createRow(s: RowState, easyVerein: EasyVereinClient): Promise<number | undefined> {
  const { row, ref } = s;
  const text = s.text.value.trim() || row.name;
  const quantity = formatQuantity(row.quantity);
  const booking = {
    date: row.date,
    bankAccount: SUMUP_BANK_ACCOUNT,
    billingAccount: s.account.value,
    project: s.project.value,
    sphere: s.sphere.value as Sphere,
    amount: row.totalCents / 100,
    transactionNumber: ref,
    purpose: `POS-Umsatz ${quantity} x ${text} ${ref}`,
    counterparty: ANONYMOUS_PAYER,
  };
  if (s.account.value === NO_INVOICE_ACCOUNT) {
    await addBookings([booking]);
    await markSumUpRefBooked(ref, row.date);
    return undefined;
  }
  const items = row.items.map((item) => {
    // Bei Rabatten passt Menge × Einzelpreis nicht zum Betrag; dann eine Position über den Betrag.
    const exact = Math.round(item.quantity * item.unitCents) === item.totalCents;
    return {
      title: `POS-Umsatz ${text}`,
      description: `Verkauf SumUp ${item.saleId}` + (exact ? '' : ` (${formatQuantity(item.quantity)} × ${formatCents(item.unitCents)}, rabattiert)`),
      quantity: exact ? item.quantity : 1,
      unit_price: (exact ? item.unitCents : item.totalCents) / 100,
      tax_rate: 0,
      gross: true,
    };
  });
  const id = await easyVerein.createInvoiceWithItems(
    {
      date: row.date,
      description: `POS-Umsatz ${quantity} x ${text}`,
      gross: true,
      is_draft: true,
      is_receipt: false,
      kind: 'revenue',
      receiver: ANONYMOUS_PAYER,
      ref_number: ref,
      total_price: row.totalCents / 100,
      tax_rate: 0,
    },
    items,
  );
  await addBookings([booking]);
  return id;
}

function setDone(s: RowState): void {
  s.done = true;
  for (const input of [s.text, s.account, s.project, s.sphere]) input.disabled = true;
}

function defaultSphere(account: string): Sphere {
  return SALES_BILLING_ACCOUNTS.find((a) => a.number === account)?.sphere ?? 'geschaeft';
}

function formatQuantity(q: number): string {
  return q.toLocaleString('de-DE', { maximumFractionDigits: 3 });
}

function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void layout.then(main);
