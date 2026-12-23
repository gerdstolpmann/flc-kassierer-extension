import { EasyVereinClient, SELF_RECEIPT_RECEIVER } from '../../api/easyverein';
import { MollieClient, type MollieSettlement } from '../../api/mollie';
import { MOLLIE_BANK_ACCOUNT, MOLLIE_PROJECT, addBookings } from '../../shared/bookings';
import { getLookups, missingBookingTargets } from '../../shared/easyverein-cache';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

/*
 * Legt für Mollie-Auszahlungen Belege in easyVerein an. Eine Auszahlung ist
 * in easyVerein eine Umbuchung in zwei Schritten (Mollie-Konto an
 * Geldtransit, Geldtransit an Girokonto); hier entsteht nur der Beleg für
 * den ersten Schritt, den zweiten erfasst der Kassierer von Hand.
 */

renderLayout('mollie-settlements');

const app = byId('app');

/** Auszahlungen, die älter sind, werden nicht angezeigt. */
const MAX_AGE_MONTHS = 6;

const TIME_ZONE = 'Europe/Berlin';

/** Buchungskonto (SKR 42) „Geldtransit Mollie“ für die Auszahlungen vom Mollie-Verrechnungskonto. */
const MOLLIE_TRANSIT_BILLING_ACCOUNT = '13721';

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Mollie-Auszahlungsberichte holen'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');

  const { mollieToken, easyvereinToken } = settings;
  if (!mollieToken || !easyvereinToken) {
    const missing = [!mollieToken && 'das Mollie-Token', !easyvereinToken && 'das easyVerein-Token'].filter(Boolean);
    app.append(el('p', { class: 'notice error' }, `Es fehlt ${missing.join(' und ')}. Siehe `, settingsLink, '.'));
    return;
  }

  const mollie = new MollieClient(mollieToken);
  const easyVerein = new EasyVereinClient(easyvereinToken);

  const status = el('p', { class: 'muted' }, 'Prüfe Bankkonten und Projekte in easyVerein …');
  app.append(status);

  // Die Buchungszeilen brauchen das Bankkonto und das Projekt in easyVerein.
  try {
    const problem = missingBookingTargets(await getLookups(easyVerein), {
      bankAccounts: [MOLLIE_BANK_ACCOUNT],
      projects: [MOLLIE_PROJECT],
    });
    if (problem) throw new Error(problem);
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }

  status.textContent = 'Lade Auszahlungen von Mollie …';

  let settlements: MollieSettlement[];
  try {
    settlements = await mollie.listSettlements(monthsAgo(MAX_AGE_MONTHS));
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }
  if (settlements.length === 0) {
    status.replaceWith(el('p', {}, `Mollie hat in den letzten ${MAX_AGE_MONTHS} Monaten nichts ausgezahlt.`));
    return;
  }

  // Abgleich mit easyVerein: bekannte Referenznummern gelten als hochgeladen.
  status.textContent = 'Gleiche mit easyVerein ab …';
  let uploaded = new Set<string>();
  let checkFailed: string | undefined;
  try {
    uploaded = await easyVerein.existingRefNumbers(settlements.map((s) => s.reference));
  } catch (err) {
    checkFailed = errorText(err);
  }

  const checkboxes = new Map<MollieSettlement, HTMLInputElement>();
  const statusCells = new Map<MollieSettlement, HTMLTableCellElement>();
  const tbody = el('tbody');
  for (const s of settlements) {
    const cb = el('input', { type: 'checkbox' });
    checkboxes.set(s, cb);
    const statusCell = el('td', {}, checkFailed ? '?' : uploaded.has(s.reference) ? '✓ in easyVerein' : '');
    statusCells.set(s, statusCell);
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, cb),
        el('td', {}, el('a', { href: s.dashboardUrl, target: '_blank', rel: 'noopener noreferrer' }, s.reference)),
        el('td', {}, formatDateTime(s.settledAt)),
        el('td', { class: 'amount' }, formatAmount(s)),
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
        el('th', {}, 'Nummer'),
        el('th', {}, 'Datum'),
        el('th', { class: 'amount' }, 'Gesamtbetrag'),
        el('th', {}, 'Status'),
      ),
    ),
    tbody,
  );
  status.replaceWith(table);
  if (checkFailed) {
    app.append(el('p', { class: 'notice error' }, `Der Abgleich mit easyVerein ist fehlgeschlagen: ${checkFailed}`));
  }

  const taskContainer = el('div');
  app.append(el('p', {}, 'Jetzt für die ausgewählten Auszahlungen Belege in easyVerein anlegen?'), taskContainer);

  createTask({
    container: taskContainer,
    run: async (log) => {
      const selected = [...checkboxes].filter(([, cb]) => cb.checked).map(([s]) => s);
      if (selected.length === 0) throw new Error('Es ist keine Auszahlung ausgewählt.');
      for (const s of selected) {
        const label = `Auszahlung ${s.reference} (${s.id})`;
        try {
          if (s.currency !== 'EUR') throw new Error(`Die Auszahlung ist nicht in Euro, sondern in ${s.currency}.`);
          const amount = Number(s.amount);
          log.info(`${label}: lege Beleg über ${formatAmount(s)} in easyVerein an …`);
          const id = await easyVerein.createInvoiceWithItems(
            {
              date: berlinDate(s.settledAt),
              description: 'Mollie-Auszahlung auf Girokonto',
              gross: true,
              ref_number: s.reference,
              is_draft: true,
              is_receipt: true,
              // Umbuchung zwischen eigenen Konten, daher als Eigenbeleg.
              kind: 'selfIssuedReceipt',
              receiver: SELF_RECEIPT_RECEIVER,
              total_price: amount,
              tax_rate: 0, // reine Auszahlung ohne Steuer
            },
            [{ title: 'Auszahlung', description: 'Auszahlung auf das Girokonto', quantity: 1, unit_price: amount, tax_rate: 0, gross: true }],
          );
          log.info(`${label}: als Belegentwurf ${id} angelegt.`);
          await addBookings([
            {
              date: berlinDate(s.settledAt),
              bankAccount: MOLLIE_BANK_ACCOUNT,
              billingAccount: MOLLIE_TRANSIT_BILLING_ACCOUNT,
              project: MOLLIE_PROJECT,
              sphere: 'vermoegen',
              amount: -amount,
              transactionNumber: s.id,
              purpose: `Auszahlung ${s.reference}`,
              counterparty: SELF_RECEIPT_RECEIVER,
            },
          ]);
          log.info(`${label}: Buchungszeile in die Buchungstabelle übernommen.`);
        } catch (err) {
          throw new Error(`${label}: ${errorText(err)}`);
        }
        statusCells.get(s)!.textContent = '✓ in easyVerein';
        checkboxes.get(s)!.checked = false;
      }
    },
  });
}

/** Zeitpunkt vor `months` Monaten (ISO 8601). */
function monthsAgo(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d.toISOString();
}

/** Wie in der Mollie-Oberfläche, z.B. "25. November 2026 um 06:31". */
function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE });
}

/** Tag des Zeitpunkts in deutscher Zeit (YYYY-MM-DD). */
function berlinDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
}

function formatAmount(s: MollieSettlement): string {
  const value = Number(s.amount);
  if (Number.isNaN(value)) return `${s.amount} ${s.currency}`;
  return value.toLocaleString('de-DE', { style: 'currency', currency: s.currency });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void main();
