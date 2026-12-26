import { EasyVereinClient, SELF_RECEIPT_RECEIVER } from '../../api/easyverein';
import { MollieClient, type MollieInvoice } from '../../api/mollie';
import { MOLLIE_BANK_ACCOUNT, MOLLIE_PROJECT, addBookings, type NewBooking } from '../../shared/bookings';
import { getLookups, missingBookingTargets, type EasyVereinLookups } from '../../shared/easyverein-cache';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

const layout = renderLayout('mollie-invoices');

const app = byId('app');

/** Rechnungen, die älter sind, werden nicht angezeigt. */
const MAX_AGE_MONTHS = 6;

/** Bankkonto in easyVerein für die Umsatzsteuer nach §13b UStG. */
const VAT_BANK_ACCOUNT = 'Verrechnung Umsatzsteuer';

/** Buchungskonto (SKR 42) für die Mollie-Gebühren: „Nebenkonto Geldverkehr Mollie“. */
const MOLLIE_FEES_BILLING_ACCOUNT = '68551';

/** Buchungskonto (SKR 42) „19% Umsatzsteuer nach §13b“. */
const VAT_BILLING_ACCOUNT = '38162';
/** Empfänger des Umsatzsteuer-Belegs (Kennzeichnung als Eigenbeleg nach den GoB). */
const VAT_RECEIPT_RECEIVER = `Eigenbeleg ${SELF_RECEIPT_RECEIVER}`;

/** Steuersatz für die Umsatzsteuer nach §13b UStG (Prozent). */
const VAT_RATE_PERCENT = 19;

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Mollie-Rechnungen holen'));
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
  let lookups: EasyVereinLookups;
  try {
    lookups = await getLookups(easyVerein);
    const problem = missingBookingTargets(lookups, { bankAccounts: [MOLLIE_BANK_ACCOUNT], projects: [MOLLIE_PROJECT] });
    if (problem) throw new Error(problem);
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }

  status.textContent = 'Lade Rechnungen von Mollie …';

  let invoices: MollieInvoice[];
  try {
    invoices = await mollie.listInvoices(monthsAgo(MAX_AGE_MONTHS));
  } catch (err) {
    status.replaceWith(el('p', { class: 'notice error' }, errorText(err)));
    return;
  }
  if (invoices.length === 0) {
    status.replaceWith(el('p', {}, `Mollie hat in den letzten ${MAX_AGE_MONTHS} Monaten keine Rechnungen gestellt.`));
    return;
  }

  // Abgleich mit easyVerein: bekannte Rechnungsnummern gelten als hochgeladen.
  status.textContent = 'Gleiche mit easyVerein ab …';
  let uploaded = new Set<string>();
  let checkFailed: string | undefined;
  try {
    uploaded = await easyVerein.existingInvoiceNumbers(invoices.map((i) => i.invoiceNumber));
  } catch (err) {
    checkFailed = errorText(err);
  }

  const checkboxes = new Map<MollieInvoice, HTMLInputElement>();
  const statusCells = new Map<MollieInvoice, HTMLTableCellElement>();
  const tbody = el('tbody');
  for (const inv of invoices) {
    const cb = el('input', { type: 'checkbox' });
    checkboxes.set(inv, cb);
    const statusCell = el('td', {}, checkFailed ? '?' : uploaded.has(inv.invoiceNumber) ? '✓ hochgeladen' : '');
    statusCells.set(inv, statusCell);
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, cb),
        el('td', {}, formatDate(inv.issuedAt)),
        el('td', {}, inv.id),
        el('td', {}, inv.reference),
        el('td', {}, inv.invoiceNumber),
        el('td', { class: 'amount' }, formatAmount(inv)),
        el('td', {}, inv.pdfUrl ? el('a', { href: inv.pdfUrl, target: '_blank', rel: 'noopener noreferrer' }, 'PDF') : '–'),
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
        el('th', {}, 'Datum'),
        el('th', {}, 'Rechnungs-ID'),
        el('th', {}, 'Referenz'),
        el('th', {}, 'Rechnungsnummer'),
        el('th', { class: 'amount' }, 'Brutto'),
        el('th', {}, 'PDF'),
        el('th', {}, 'Status'),
      ),
    ),
    tbody,
  );
  status.replaceWith(table);
  if (checkFailed) {
    app.append(el('p', { class: 'notice error' }, `Der Abgleich mit easyVerein ist fehlgeschlagen: ${checkFailed}`));
  }

  // Zusatzfunktion: Beleg über die Umsatzsteuer nach §13b UStG (Mollie
  // sitzt in den Niederlanden, die Steuer schuldet der Verein).
  const withVat = el('input', { type: 'checkbox', id: 'with-vat' });
  const taskContainer = el(
    'div',
    {},
    el('p', {}, el('label', {}, withVat, ` Zusätzlich Beleg über ${VAT_RATE_PERCENT} % Umsatzsteuer nach §13b UStG anlegen`)),
  );
  app.append(el('p', {}, 'Jetzt ausgewählte Rechnungen nach easyVerein hochladen?'), taskContainer);

  createTask({
    container: taskContainer,
    run: async (log) => {
      const selected = [...checkboxes].filter(([, cb]) => cb.checked).map(([inv]) => inv);
      if (selected.length === 0) throw new Error('Es ist keine Rechnung ausgewählt.');
      if (withVat.checked) {
        const problem = missingBookingTargets(lookups, { bankAccounts: [VAT_BANK_ACCOUNT] });
        if (problem) throw new Error(problem);
      }
      for (const inv of selected) {
        const label = `Rechnung ${inv.invoiceNumber} (${inv.id}, Referenz ${inv.reference})`;
        try {
          if (inv.currency !== 'EUR') throw new Error(`Die Rechnung ist nicht in Euro, sondern in ${inv.currency}.`);
          log.info(`${label}: lade PDF von Mollie …`);
          const pdf = await mollie.downloadPdf(inv);
          log.info(`${label}: lege Rechnung in easyVerein an …`);
          const amount = Number(inv.grossAmount);
          // Mollie stellt deutschen Kunden ohne Umsatzsteuer in Rechnung
          // (Reverse Charge); daher Steuersatz 0.
          const id = await easyVerein.createInvoiceWithItems(
            {
              date: inv.issuedAt,
              description: 'Transaktionsgebühren',
              gross: true,
              inv_number: inv.invoiceNumber,
              is_draft: true,
              is_receipt: true,
              kind: 'expense',
              receiver: 'Mollie B.V.',
              ref_number: inv.reference,
              tax_rate: 0,
              total_price: amount,
            },
            [{ title: 'Transaktionsgebühren', quantity: 1, unit_price: amount, tax_rate: 0, gross: true }],
          );
          log.info(`${label}: lade PDF nach easyVerein hoch …`);
          await easyVerein.uploadInvoiceFile(id, `${inv.invoiceNumber}.pdf`, pdf);
          log.info(`${label}: als Rechnungsentwurf ${id} angelegt.`);
          const bookings: NewBooking[] = [
            {
              date: inv.issuedAt,
              bankAccount: MOLLIE_BANK_ACCOUNT,
              billingAccount: MOLLIE_FEES_BILLING_ACCOUNT,
              project: MOLLIE_PROJECT,
              sphere: 'ideell',
              amount: -amount,
              transactionNumber: '',
              purpose: inv.invoiceNumber,
              counterparty: 'Mollie B.V.',
            },
          ];
          if (withVat.checked) {
            const vat = vatAmount(inv.grossAmount);
            const vatNumber = `${inv.invoiceNumber}-TAX`;
            log.info(`${label}: lege Beleg ${vatNumber} über ${formatEuro(vat)} Umsatzsteuer an …`);
            const vatId = await easyVerein.createInvoiceWithItems(
              {
                date: inv.issuedAt,
                description: 'Umsatzsteuer nach §13b Umsatzsteuergesetz',
                gross: true,
                inv_number: vatNumber,
                is_draft: true,
                is_receipt: false,
                // Einnahme, passend zum positiven Betrag der Buchungszeile: So
                // bleibt das Konto 38162 im Plus, und das spätere Begleichen
                // der Umsatzsteuer wird als Ausgabe gebucht. Als
                // selfIssuedReceipt hätte der Beleg das falsche Vorzeichen.
                kind: 'revenue',
                // Der Beleg ist an den Verein selbst gerichtet; nach den GoB
                // als Eigenbeleg gekennzeichnet.
                receiver: VAT_RECEIPT_RECEIVER,
                tax_rate: 0, // keine Umsatzsteuer auf die Umsatzsteuer
                total_price: vat,
              },
              [
                {
                  title: `${VAT_RATE_PERCENT}% Umsatzsteuer des in der Rechnung ${inv.invoiceNumber} ausgewiesenen Betrags`,
                  // Rechenweg, z.B. "19% von €19,11 in der Mollie-Rechnung"
                  description: `${VAT_RATE_PERCENT}% von €${formatDecimal(Number(inv.grossAmount))} in der Mollie-Rechnung`,
                  quantity: 1,
                  unit_price: vat,
                  tax_rate: 0,
                  gross: true,
                },
              ],
            );
            log.info(`${label}: Beleg ${vatNumber} als Entwurf ${vatId} angelegt.`);
            bookings.push({
              date: inv.issuedAt,
              bankAccount: VAT_BANK_ACCOUNT,
              billingAccount: VAT_BILLING_ACCOUNT,
              project: MOLLIE_PROJECT,
              sphere: 'ideell',
              amount: vat,
              transactionNumber: '',
              purpose: vatNumber,
              counterparty: SELF_RECEIPT_RECEIVER,
            });
          }
          await addBookings(bookings);
          log.info(`${label}: ${bookings.length === 1 ? 'Buchungszeile' : `${bookings.length} Buchungszeilen`} in die Buchungstabelle übernommen.`);
        } catch (err) {
          throw new Error(`${label}: ${errorText(err)}`);
        }
        statusCells.get(inv)!.textContent = '✓ hochgeladen';
        checkboxes.get(inv)!.checked = false;
      }
    },
  });
}

/** Datum vor `months` Monaten im Format YYYY-MM-DD (Ortszeit). */
function monthsAgo(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

/**
 * Umsatzsteuer auf einen Betrag (Dezimalzahl als Text, z.B. "12.34"),
 * kaufmännisch auf Cent gerundet. Gerechnet wird in Cent, um
 * Rundungsfehler von Gleitkommazahlen zu vermeiden.
 */
function vatAmount(amount: string): number {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`Ungültiger Betrag: ${amount}`);
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  const vatCents = Math.round((cents * VAT_RATE_PERCENT) / 100);
  return ((m[1] ? -1 : 1) * vatCents) / 100;
}

/** Betrag mit zwei Nachkommastellen in deutscher Schreibweise, z.B. "1.234,56". */
function formatDecimal(value: number): string {
  return value.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatEuro(value: number): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function formatAmount(inv: MollieInvoice): string {
  const value = Number(inv.grossAmount);
  if (Number.isNaN(value)) return `${inv.grossAmount} ${inv.currency}`;
  return value.toLocaleString('de-DE', { style: 'currency', currency: inv.currency });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void layout.then(main);
