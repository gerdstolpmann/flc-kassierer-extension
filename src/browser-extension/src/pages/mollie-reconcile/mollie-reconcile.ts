import { EasyVereinClient } from '../../api/easyverein';
import { MollieClient, type MollieBalanceTransaction } from '../../api/mollie';
import { TIME_ZONE } from '../../shared/dates';
import { loadKnownRefNumbers, saveKnownRefNumbers } from '../../shared/known-ref-numbers';
import { loadBookedTransactions, loadMollieTransactions, updateMollieTransactions } from '../../shared/mollie-transactions';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask, type TaskLog } from '../../ui/task';
import { RESERVE_RELEASE_TYPES, findReserveReleases, reserveReleasesSection } from './reserve-releases';

/*
 * Spürt gespeicherte Mollie-Transaktionen auf, die einen unbekannten Typ
 * haben oder zu keiner Rechnung in easyVerein passen.
 */

const layout = renderLayout('mollie-reconcile');

const app = byId('app');

/** Typen, die bekannt sind und nicht gemeldet werden. */
const KNOWN_TYPES = new Set(['payment', 'refund', 'outgoing-transfer', 'invoice-compensation', ...RESERVE_RELEASE_TYPES]);

/** So viele ref_numbers werden zwischen zwei Fortschrittsmeldungen abgefragt. */
const PROGRESS_STEP = 20;

interface Finding {
  transaction: MollieBalanceTransaction;
  reason: string;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Abgleich Mollie'));
  const settings = await loadSettings();
  const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');
  const { easyvereinToken, mollieToken } = settings;
  if (!easyvereinToken || !mollieToken) {
    const missing = [!easyvereinToken && 'das easyVerein-Token', !mollieToken && 'das Mollie-Token'].filter(Boolean);
    app.append(el('p', { class: 'notice error' }, `Es fehlt ${missing.join(' und ')}. Siehe `, settingsLink, '.'));
    return;
  }
  const easyVerein = new EasyVereinClient(easyvereinToken);
  const mollie = new MollieClient(mollieToken);

  const stand = el('p');
  const updateButton = el('button', { type: 'button' }, 'Transaktionen aktualisieren');
  const updateStatus = el('span', { class: 'muted' });
  const taskContainer = el('div');
  app.append(
    el('p', {}, 'Untersucht werden die gespeicherten Mollie-Transaktionen (das letzte Jahr).'),
    stand,
    el('p', {}, updateButton, ' ', updateStatus),
    taskContainer,
  );

  const showStand = async () => {
    const { transactions, updatedAt } = await loadMollieTransactions();
    stand.textContent =
      transactions.length === 0
        ? 'Es sind noch keine Transaktionen gespeichert. Bitte zuerst aktualisieren.'
        : `${transactions.length} Transaktionen gespeichert, Stand ${formatDateTime(updatedAt)}.`;
  };
  await showStand();

  const task = createTask({ container: taskContainer, run: (log) => reconcile(log, easyVerein) });

  updateButton.addEventListener('click', async () => {
    updateButton.disabled = true;
    task.button.disabled = true;
    updateStatus.className = 'muted';
    updateStatus.textContent = 'Lade neue Transaktionen von Mollie …';
    try {
      const before = (await loadMollieTransactions()).transactions.length;
      const after = (
        await updateMollieTransactions(mollie, (n) => (updateStatus.textContent = `Lade neue Transaktionen von Mollie … ${n}`))
      ).length;
      updateStatus.textContent = `Aktualisiert (${after - before >= 0 ? after - before : 0} neue Transaktionen).`;
      task.reset();
    } catch (err) {
      updateStatus.className = 'error-text';
      updateStatus.textContent = errorText(err);
      task.button.disabled = false;
    } finally {
      updateButton.disabled = false;
      await showStand();
    }
  });
}

async function reconcile(log: TaskLog, easyVerein: EasyVereinClient): Promise<void> {
  const { transactions } = await loadMollieTransactions();
  if (transactions.length === 0) throw new Error('Es sind keine Transaktionen gespeichert. Bitte zuerst aktualisieren.');
  log.info(`Untersuche ${transactions.length} Transaktionen.`);

  const findings: Finding[] = [];
  // ref_number → Transaktionen von payment/refund
  const byRef = new Map<string, MollieBalanceTransaction[]>();
  for (const t of transactions) {
    if (!KNOWN_TYPES.has(t.type)) {
      findings.push({ transaction: t, reason: 'unbekannter Typ' });
      continue;
    }
    if (t.type !== 'payment' && t.type !== 'refund') continue;
    const ref = refNumberOf(t);
    if (!ref) {
      findings.push({ transaction: t, reason: 'Beschreibung ohne Bestellnummer' });
      continue;
    }
    byRef.set(ref, [...(byRef.get(ref) ?? []), t]);
  }
  log.info(`${findings.length} Transaktionen mit unbekanntem Typ oder ohne Bestellnummer.`);

  // ref_numbers in easyVerein suchen; schon gefundene nicht erneut.
  const known = await loadKnownRefNumbers();
  const toCheck = [...byRef.keys()].filter((ref) => !known.has(ref));
  log.info(`${byRef.size} Bestellnummern, davon ${byRef.size - toCheck.length} schon bekannt; frage ${toCheck.length} bei easyVerein ab …`);
  const missing = new Set<string>();
  try {
    for (let i = 0; i < toCheck.length; i += PROGRESS_STEP) {
      const batch = toCheck.slice(i, i + PROGRESS_STEP);
      const found = await easyVerein.existingRefNumbers(batch);
      for (const ref of batch) {
        if (!found.has(ref)) missing.add(ref);
        else known.set(ref, '');
      }
      if (toCheck.length > PROGRESS_STEP) log.info(`… ${Math.min(i + PROGRESS_STEP, toCheck.length)} von ${toCheck.length} abgefragt`);
    }
  } finally {
    // Zeitpunkt der neuesten passenden Transaktion merken (für das Aufräumen nach einem Jahr).
    for (const [ref, list] of byRef) {
      if (known.has(ref)) known.set(ref, list.map((t) => t.createdAt).sort().at(-1)!);
    }
    await saveKnownRefNumbers(known);
  }
  for (const ref of missing) {
    for (const t of byRef.get(ref)!) findings.push({ transaction: t, reason: `keine Rechnung mit ref_number ${ref}` });
  }

  // Freigegebene Rücklagen, die noch nicht gebucht sind.
  const releases = findReserveReleases(transactions, await loadBookedTransactions());
  if (releases.length > 0) {
    log.warn(`${releases.length} freigegebene Rücklagen sind noch nicht gebucht, siehe unten.`);
    log.resultArea.append(reserveReleasesSection(releases, showJson));
  }

  findings.sort((a, b) => b.transaction.createdAt.localeCompare(a.transaction.createdAt));
  if (findings.length === 0) {
    log.success('Keine auffälligen Transaktionen.');
    return;
  }
  log.warn(`${findings.length} auffällige Transaktionen, siehe Tabelle.`);
  log.resultArea.append(el('h2', {}, 'Auffällige Transaktionen'), findingsTable(findings));
}

/** ref_number aus der Beschreibung, z.B. "Order FF-PARTY-RCVWZ-P-1" → "FF-PARTY-RCVWZ". */
function refNumberOf(t: MollieBalanceTransaction): string | undefined {
  const description = t.context?.paymentDescription;
  if (typeof description !== 'string') return undefined;
  const m = /(?:^|\s)([A-Za-z0-9][A-Za-z0-9-]*)-P-\d+\s*$/.exec(description);
  return m?.[1].toUpperCase();
}

function descriptionOf(t: MollieBalanceTransaction): string {
  const c = t.context ?? {};
  for (const key of ['paymentDescription', 'refundDescription', 'chargebackDescription']) {
    const value = c[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

function findingsTable(findings: Finding[]): HTMLElement {
  const tbody = el('tbody');
  for (const { transaction: t, reason } of findings) {
    const link = el('a', { href: '#', title: 'Transaktion anzeigen' }, t.id);
    link.addEventListener('click', (ev) => {
      ev.preventDefault();
      showJson(t);
    });
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, formatDateTime(t.createdAt)),
        el('td', {}, link),
        el('td', {}, t.type),
        el('td', {}, descriptionOf(t)),
        el('td', {}, reason),
      ),
    );
  }
  return el(
    'table',
    {},
    el(
      'thead',
      {},
      el('tr', {}, el('th', {}, 'Datum'), el('th', {}, 'Transaktions-ID'), el('th', {}, 'Typ'), el('th', {}, 'Beschreibung'), el('th', {}, 'Grund')),
    ),
    tbody,
  );
}

/** Overlay mit dem formatierten JSON der Transaktion. */
function showJson(t: MollieBalanceTransaction): void {
  const close = el('button', { type: 'button' }, 'Schließen');
  const dialog = el('dialog', { class: 'json-overlay' }, el('h2', {}, t.id), el('pre', {}, JSON.stringify(t, null, 2)), close);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function formatDateTime(iso: string): string {
  if (!iso) return 'unbekannt';
  return new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void layout.then(main);
