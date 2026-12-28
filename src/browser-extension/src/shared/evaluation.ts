/**
 * Auswertung der easyVerein-Buchungen eines Geschäftsjahres nach Sphäre,
 * Projekt und Buchungskonto (siehe doc/Spezifikation.md, Unterseite
 * "Auswertung Sphäre/Projekt/Konto").
 */
import type { EvBooking } from '../api/easyverein';

/** Sphären in der Reihenfolge des Berichts (Nummern wie in der API). */
export const EVALUATION_SPHERES: readonly { id: number; name: string }[] = [
  { id: 1, name: 'Ideeller Bereich' },
  { id: 2, name: 'Vermögensverwaltung' },
  { id: 4, name: 'Wirtschaftlicher Geschäftsbetrieb' },
  { id: 41, name: 'Liebhaberei' },
  { id: 9, name: 'Sammelposten (nicht zugeordnet)' },
];

/** Zahlungsverkehrs- und Verrechnungskonten: bleiben in der Auswertung außen vor. */
export function isTransitAccount(number: number): boolean {
  return number >= 14000 && number <= 16999;
}

/**
 * Konten, die nicht in die Summen eingehen; unter jeder betroffenen
 * Tabelle steht ein Hinweis mit den ausgelassenen Beträgen.
 * 38162: Umsatzsteuer nach §13b.
 */
export const OMITTED_ACCOUNTS: readonly number[] = [38162];

export interface Sums {
  /** Summe der positiven Beträge (Cent). */
  income: number;
  /** Betrag der Summe der negativen Beträge (Cent, positiv). */
  expenses: number;
}

export interface AccountRow extends Sums {
  /** undefined: Buchungen ohne Konto. */
  number?: number;
  name: string;
}

export interface ProjectReport extends Sums {
  /** undefined: ohne Projekt. */
  id?: number;
  name: string;
  accounts: AccountRow[];
  /** Ausgelassene Konten (OMITTED_ACCOUNTS) mit ihren Beträgen, nach Nummer. */
  omitted: OmittedAccount[];
}

export interface OmittedAccount extends Sums {
  number: number;
}

export interface SphereReport extends Sums {
  id: number;
  name: string;
  projects: ProjectReport[];
  /** Alle Konten der Sphäre, über die Projekte hinweg zusammengefasst. */
  accounts: AccountRow[];
  /** Ausgelassene Konten (OMITTED_ACCOUNTS) mit ihren Beträgen, nach Nummer. */
  omitted: OmittedAccount[];
}

export interface EvaluationInput {
  bookings: EvBooking[];
  /** Konto-ID → Nummer und Name. */
  accounts: Map<number, { number: number; name: string }>;
  /** Projekt-ID → Name. */
  projects: Map<number, string>;
}

export interface EvaluationResult {
  spheres: SphereReport[];
  /** Anzahl der ausgewerteten Buchungen. */
  counted: number;
  /** Ausgelassen: stornierte Buchungen und Stornobuchungen. */
  cancelled: number;
  /** Ausgelassen: Zahlungsverkehrs- und Verrechnungskonten. */
  transit: number;
  /** Ausgelassen: Buchungen auf OMITTED_ACCOUNTS (mit Hinweis im Bericht). */
  omittedAccount: number;
  /** Ausgelassen: gelöschte Buchungen (Papierkorb). */
  deleted: number;
  /** Buchungen mit unbekannter Sphäre (als Sammelposten gezählt). */
  unknownSphere: number;
}

/** ID am Ende einer API-URL, z.B. ".../booking-project/401287632" → 401287632. */
export function idFromUrl(url: string | null | undefined): number | undefined {
  const m = url ? /\/(\d+)\/?$/.exec(url) : null;
  return m ? Number(m[1]) : undefined;
}

/** "-235.00" → -23500 (Cent). */
export function parseCents(amount: string | number): number {
  const n = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(n)) throw new Error(`Ungültiger Betrag in einer Buchung: ${amount}`);
  return Math.round(n * 100);
}

/** Nach Kontonummer, "ohne Konto" am Ende. */
function sortAccounts(rows: AccountRow[]): AccountRow[] {
  return rows.sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
}

function addOmitted(list: OmittedAccount[], number: number, cents: number): void {
  let entry = list.find((o) => o.number === number);
  if (!entry) {
    entry = { number, income: 0, expenses: 0 };
    list.push(entry);
    list.sort((a, b) => a.number - b.number);
  }
  add(entry, cents);
}

/** Hinweise zu ausgelassenen Konten, z.B. "Ausgelassen: Konto 38162 mit Einnahme 7,32 €". */
export function omissionNotes(omitted: OmittedAccount[]): string[] {
  return omitted.map((o) => {
    const parts = [
      ...(o.income ? [`Einnahme ${formatCents(o.income)} €`] : []),
      ...(o.expenses ? [`Ausgabe ${formatCents(o.expenses)} €`] : []),
    ];
    return `Ausgelassen: Konto ${o.number} mit ${parts.length ? parts.join(' und ') : 'Betrag 0,00 €'}`;
  });
}

function add(target: Sums, cents: number): void {
  if (cents > 0) target.income += cents;
  else target.expenses -= cents;
}

export function evaluate(input: EvaluationInput): EvaluationResult {
  const result: EvaluationResult = { spheres: [], counted: 0, cancelled: 0, transit: 0, omittedAccount: 0, deleted: 0, unknownSphere: 0 };
  const spheres = new Map<number, SphereReport>();
  const projectsOf = new Map<SphereReport, Map<number | undefined, ProjectReport>>();
  const accountsOf = new Map<ProjectReport, Map<number | undefined, AccountRow>>();

  for (const b of input.bookings) {
    if (b.delete_after_date) {
      result.deleted++;
      continue;
    }
    if (b.cancels || b.cancellation) {
      result.cancelled++;
      continue;
    }
    const accountId = idFromUrl(b.billing_account);
    const account = accountId === undefined ? undefined : input.accounts.get(accountId);
    if (accountId !== undefined && !account) throw new Error(`Buchungskonto ${b.billing_account} ist unbekannt (Buchung ${b.id}).`);
    if (account && isTransitAccount(account.number)) {
      result.transit++;
      continue;
    }
    const omit = account !== undefined && OMITTED_ACCOUNTS.includes(account.number);
    if (omit) result.omittedAccount++;
    else result.counted++;
    const cents = parseCents(b.amount);

    let sphereId = b.sphere ?? 9;
    if (!EVALUATION_SPHERES.some((s) => s.id === sphereId)) {
      result.unknownSphere++;
      sphereId = 9;
    }
    let sphere = spheres.get(sphereId);
    if (!sphere) {
      sphere = { id: sphereId, name: EVALUATION_SPHERES.find((s) => s.id === sphereId)!.name, income: 0, expenses: 0, projects: [], accounts: [], omitted: [] };
      spheres.set(sphereId, sphere);
      projectsOf.set(sphere, new Map());
    }
    const projectId = idFromUrl(b.booking_project);
    const projects = projectsOf.get(sphere)!;
    let project = projects.get(projectId);
    if (!project) {
      const name = projectId === undefined ? 'Ohne Projekt' : (input.projects.get(projectId) ?? `Projekt ${projectId}`);
      project = { id: projectId, name, income: 0, expenses: 0, accounts: [], omitted: [] };
      projects.set(projectId, project);
      accountsOf.set(project, new Map());
    }
    if (omit) {
      // Nicht in die Summen, nur in den Hinweis unter den Tabellen.
      addOmitted(sphere.omitted, account.number, cents);
      addOmitted(project.omitted, account.number, cents);
      continue;
    }
    const accounts = accountsOf.get(project)!;
    const accountKey = account?.number;
    let row = accounts.get(accountKey);
    if (!row) {
      row = { number: accountKey, name: account?.name ?? 'ohne Konto', income: 0, expenses: 0 };
      accounts.set(accountKey, row);
    }
    add(sphere, cents);
    add(project, cents);
    add(row, cents);
  }

  const order = EVALUATION_SPHERES.map((s) => s.id);
  result.spheres = [...spheres.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const sphere of result.spheres) {
    // "Ohne Projekt" zuerst, dann alphabetisch.
    sphere.projects = [...projectsOf.get(sphere)!.values()].sort((a, b) =>
      a.id === undefined ? -1 : b.id === undefined ? 1 : a.name.localeCompare(b.name, 'de'),
    );
    const sphereAccounts = new Map<number | undefined, AccountRow>();
    for (const project of sphere.projects) {
      // Nach Kontonummer, "ohne Konto" am Ende.
      project.accounts = sortAccounts([...accountsOf.get(project)!.values()]);
      for (const a of project.accounts) {
        const row = sphereAccounts.get(a.number) ?? { number: a.number, name: a.name, income: 0, expenses: 0 };
        row.income += a.income;
        row.expenses += a.expenses;
        sphereAccounts.set(a.number, row);
      }
    }
    sphere.accounts = sortAccounts([...sphereAccounts.values()]);
  }
  return result;
}

const EURO = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Cent → "1.234,56". */
export function formatCents(cents: number): string {
  return EURO.format(cents / 100);
}

export function surplus(s: Sums): number {
  return s.income - s.expenses;
}

/** Summe über Zeilen. */
export function total(rows: Sums[]): Sums {
  return rows.reduce((t, r) => ({ income: t.income + r.income, expenses: t.expenses + r.expenses }), { income: 0, expenses: 0 });
}

/** Überschrift einer Sphäre bzw. eines Projekts darin, z.B. "1 - Ideeller Bereich", "1 - Ohne Projekt". */
export function heading(sphere: SphereReport, name: string): string {
  return `${sphere.id} - ${name}`;
}

/** Text einer Tabellenzelle in Markdown. */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** Der Bericht im Markdown-Format (Standard-Tabellen). */
export function toMarkdown(year: string, result: EvaluationResult): string {
  const out: string[] = [`# Auswertung Sphäre/Projekt/Konto ${year}`, ''];
  const sumLines = (label: string, s: Sums) => [
    `Einnahmen in ${label}: ${formatCents(s.income)} €  `,
    `Ausgaben in ${label}: ${formatCents(s.expenses)} €  `,
    `Überschuss in ${label}: ${formatCents(surplus(s))} €`,
    '',
  ];
  const nums = (s: Sums) => [formatCents(s.income), formatCents(s.expenses), formatCents(surplus(s))];
  if (result.spheres.length === 0) out.push('Keine Buchungen.', '');
  result.spheres.forEach((sphere, index) => {
    // Durchgehende Linie zwischen den Sphärenberichten.
    if (index > 0) out.push('---', '');
    out.push(`## ${heading(sphere, sphere.name)}`, '', ...sumLines('Sphäre', sphere));
    out.push('| Projekt | Einnahmen | Ausgaben | Überschuss |', '|---|--:|--:|--:|');
    for (const p of sphere.projects) out.push(`| ${[cell(p.name), ...nums(p)].join(' | ')} |`);
    out.push(`| ${['**Summe**', ...nums(total(sphere.projects)).map((n) => `**${n}**`)].join(' | ')} |`, '');
    for (const note of omissionNotes(sphere.omitted)) out.push(note, '');
    const accountTable = (accounts: AccountRow[], omitted: OmittedAccount[]) => {
      out.push('| Konto | Name | Einnahmen | Ausgaben | Überschuss |', '|---|---|--:|--:|--:|');
      for (const a of accounts) out.push(`| ${[a.number === undefined ? '–' : String(a.number), cell(a.name), ...nums(a)].join(' | ')} |`);
      out.push(`| ${['**Summe**', '', ...nums(total(accounts)).map((n) => `**${n}**`)].join(' | ')} |`, '');
      for (const note of omissionNotes(omitted)) out.push(note, '');
    };
    // Alle Konten der Sphäre, unabhängig vom Projekt.
    accountTable(sphere.accounts, sphere.omitted);
    for (const p of sphere.projects) {
      out.push(`### ${heading(sphere, p.name)}`, '', ...sumLines(p.name, p));
      accountTable(p.accounts, p.omitted);
    }
  });
  return out.join('\n');
}
