/**
 * Auswertung Sphäre/Projekt/Konto: Buchungen eines Geschäftsjahres aus
 * easyVerein holen und nach Sphäre, Projekt und Buchungskonto
 * zusammenfassen; der Bericht lässt sich als Markdown kopieren.
 */
import { EasyVereinClient } from '../../api/easyverein';
import {
  evaluate,
  formatCents,
  heading,
  idFromUrl,
  omissionNotes,
  surplus,
  toMarkdown,
  total,
  type AccountRow,
  type EvaluationResult,
  type OmittedAccount,
  type Sums,
} from '../../shared/evaluation';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

const layout = renderLayout('evaluation');

const app = byId('app');

/** Erstes Geschäftsjahr, das ausgewertet werden kann. */
const FIRST_YEAR = 2026;

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Auswertung Sphäre/Projekt/Konto'));
  const settings = await loadSettings();
  if (!settings.easyvereinToken) {
    const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');
    app.append(el('p', { class: 'notice' }, 'Das easyVerein-Token fehlt. Siehe ', settingsLink, '.'));
    return;
  }
  const easyVerein = new EasyVereinClient(settings.easyvereinToken);

  const currentYear = new Date().getFullYear();
  const year = el('select', { id: 'evaluation-year' });
  for (let y = Math.max(currentYear, FIRST_YEAR); y >= FIRST_YEAR; y--) year.append(el('option', { value: String(y) }, String(y)));
  year.value = String(Math.max(currentYear, FIRST_YEAR));

  const taskContainer = el('div');
  app.append(
    el(
      'fieldset',
      {},
      el('legend', {}, 'Auftrag'),
      el('div', { class: 'field' }, el('label', { for: year.id }, 'Geschäftsjahr'), year, el('span', {})),
      el(
        'p',
        { class: 'muted' },
        'Ausgewertet werden alle Buchungen des Kalenderjahres. Stornierte Buchungen und ihre Stornobuchungen sowie Buchungen auf Zahlungsverkehrs- und Verrechnungskonten (14000 bis 16999) bleiben außen vor.',
      ),
    ),
    taskContainer,
  );

  const task = createTask({
    container: taskContainer,
    run: async (log) => {
      const y = year.value;
      log.info(`Hole die Buchungen ${y}, Buchungskonten und Projekte aus easyVerein …`);
      const [bookings, accountList, projectList] = await Promise.all([
        easyVerein.listBookings(`${y}-01-01`, `${y}-12-31`),
        easyVerein.listSkr42AccountsWithId(),
        easyVerein.listBookingProjects(),
      ]);
      log.info(`${bookings.length} Buchungen geholt.`);
      const accounts = new Map(accountList.map((a) => [a.id, { number: a.number, name: a.name }]));
      // Konten außerhalb von SKR 42 einzeln nachladen.
      const missing = new Map<number, string>();
      for (const b of bookings) {
        const id = idFromUrl(b.billing_account);
        if (id !== undefined && !accounts.has(id) && b.billing_account) missing.set(id, b.billing_account);
      }
      for (const [id, url] of missing) {
        const a = await easyVerein.getBillingAccount(url);
        accounts.set(id, { number: Number(a.number), name: a.name });
      }
      const projects = new Map(projectList.map((p) => [p.id, p.name]));
      const result = evaluate({ bookings, accounts, projects });
      log.info(
        `${result.counted} Buchungen ausgewertet; ausgelassen: ${result.cancelled} storniert bzw. Storno, ` +
          `${result.transit} auf Zahlungsverkehrs- und Verrechnungskonten` +
          (result.omittedAccount ? `, ${result.omittedAccount} auf ausgelassenen Konten (Hinweise im Bericht)` : '') +
          (result.deleted ? `, ${result.deleted} gelöscht` : '') +
          '.',
      );
      if (result.unknownSphere) log.warn(`${result.unknownSphere} Buchungen mit unbekannter Sphäre wurden als Sammelposten gezählt.`);
      const markdown = toMarkdown(y, result);
      const copy = el('button', { type: 'button', class: 'primary' }, 'KOPIEREN');
      const copied = el('span', { class: 'muted' });
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(markdown);
          copied.textContent = ' Bericht als Markdown in die Zwischenablage kopiert.';
        } catch (err) {
          copied.textContent = ` Kopieren fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`;
        }
      });
      log.resultArea.append(renderReport(y, result), el('p', {}, copy, copied));
      log.success('Bericht erstellt.');
    },
  });
  year.addEventListener('change', () => task.reset());
}

function sumLines(label: string, s: Sums): HTMLElement {
  return el(
    'p',
    { class: 'sums' },
    `Einnahmen in ${label}: ${formatCents(s.income)} €`,
    el('br'),
    `Ausgaben in ${label}: ${formatCents(s.expenses)} €`,
    el('br'),
    `Überschuss in ${label}: ${formatCents(surplus(s))} €`,
  );
}

function amountCells(s: Sums, tag: 'td' | 'th' = 'td'): HTMLElement[] {
  return [s.income, s.expenses, surplus(s)].map((v) => el(tag, { class: v < 0 ? 'num negative' : 'num' }, formatCents(v)));
}

/** Kontentabelle mit Summenzeile und Hinweisen zu ausgelassenen Konten. */
function accountTable(accounts: AccountRow[], omitted: OmittedAccount[]): HTMLElement[] {
  const rows = accounts.map((a) => el('tr', {}, el('td', {}, a.number === undefined ? '–' : String(a.number)), el('td', {}, a.name), ...amountCells(a)));
  return [
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el('tr', {}, el('th', {}, 'Konto'), el('th', {}, 'Name'), el('th', { class: 'num' }, 'Einnahmen'), el('th', { class: 'num' }, 'Ausgaben'), el('th', { class: 'num' }, 'Überschuss')),
      ),
      el('tbody', {}, ...rows),
      el('tfoot', {}, el('tr', {}, el('th', {}, 'Summe'), el('th', {}), ...amountCells(total(accounts), 'th'))),
    ),
    ...omissionNotes(omitted).map((note) => el('p', { class: 'omitted' }, note)),
  ];
}

function renderReport(year: string, result: EvaluationResult): HTMLElement {
  const report = el('section', { class: 'evaluation', 'data-year': year });
  if (result.spheres.length === 0) report.append(el('p', {}, 'Keine Buchungen.'));
  result.spheres.forEach((sphere, index) => {
    // Durchgehende Linie zwischen den Sphärenberichten.
    if (index > 0) report.append(el('hr', { class: 'sphere-separator' }));
    const projectRows = sphere.projects.map((p) => el('tr', {}, el('td', {}, p.name), ...amountCells(p)));
    report.append(
      el('h2', {}, heading(sphere, sphere.name)),
      sumLines('Sphäre', sphere),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Projekt'), el('th', { class: 'num' }, 'Einnahmen'), el('th', { class: 'num' }, 'Ausgaben'), el('th', { class: 'num' }, 'Überschuss'))),
        el('tbody', {}, ...projectRows),
        el('tfoot', {}, el('tr', {}, el('th', {}, 'Summe'), ...amountCells(total(sphere.projects), 'th'))),
      ),
      ...omissionNotes(sphere.omitted).map((note) => el('p', { class: 'omitted' }, note)),
      // Alle Konten der Sphäre, unabhängig vom Projekt.
      ...accountTable(sphere.accounts, sphere.omitted),
    );
    for (const p of sphere.projects) {
      report.append(el('h3', {}, heading(sphere, p.name)), sumLines(p.name, p), ...accountTable(p.accounts, p.omitted));
    }
  });
  return report;
}

void layout.then(main);
