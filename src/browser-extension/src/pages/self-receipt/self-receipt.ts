/**
 * Freier Eigenbeleg: Metadaten und Inhalt (Markdown mit Platzhaltern)
 * eingeben, als PDF mit Briefbogen erzeugen (siehe doc/Belegerzeugung.md)
 * und als Belegentwurf nach easyVerein hochladen.
 */
import { EasyVereinClient, SELF_RECEIPT_RECEIVER } from '../../api/easyverein';
import { formatAmount, parseAmount } from '../../shared/bookings';
import { loadLetterheadSettings } from '../../shared/letterhead';
import { formatReceiptNumber, markCounterUsed, nextCounter } from '../../shared/receipt-numbers';
import { buildReceiptPdf } from '../../shared/receipt-pdf';
import { deleteTemplate, loadTemplates, saveTemplate } from '../../shared/receipt-templates';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { openPdf } from '../../ui/pdf-view';
import { createTask } from '../../ui/task';

const layout = renderLayout('self-receipt');

const app = byId('app');

/** Empfänger des Belegs in easyVerein (Kennzeichnung als Eigenbeleg nach den GoB). */
const RECEIVER = `Eigenbeleg ${SELF_RECEIPT_RECEIVER}`;

/** Wie viele belegte Nummern höchstens übersprungen werden. */
const MAX_SKIP = 100;

const PLACEHOLDERS: [string, string][] = [
  ['%belegdatum%', 'Belegdatum, z.B. 26.12.2026'],
  ['%belegnummer%', 'Belegnummer, z.B. X-2026-001'],
  ['%titel%', 'Titel'],
  ['%beschreibung%', 'Beschreibung'],
  ['%betrag%', 'effektiver Betrag mit Vorzeichen, z.B. -42,50 (ohne Währung)'],
  ['%absbetrag%', 'Betrag ohne Vorzeichen, z.B. 42,50 (ohne Währung)'],
];

const DEFAULT_MARKDOWN = `# Eigenbeleg %belegnummer%

**Datum:** %belegdatum%
**Betrag:** %absbetrag% €

## %titel%

%beschreibung%

Begründung, warum kein Fremdbeleg vorliegt: …

Unterschrift: ______________________
`;

interface Meta {
  date: string;
  year: string;
  number: string;
  title: string;
  description: string;
  amount: number;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Freier Eigenbeleg'));
  const settingsLink = () => el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');
  const settings = await loadSettings();
  if (!settings.easyvereinToken) {
    app.append(el('p', { class: 'notice' }, 'Das easyVerein-Token fehlt. Siehe ', settingsLink(), '.'));
    return;
  }
  const { letterhead, margins } = await loadLetterheadSettings();
  if (!letterhead || !margins) {
    app.append(el('p', { class: 'notice' }, 'Für diesen Mandanten sind kein Briefbogen bzw. keine Ränder des Textbereichs hinterlegt. Siehe ', settingsLink(), '.'));
    return;
  }
  const letterheadBytes = Uint8Array.fromBase64(letterhead.data);
  const easyVerein = new EasyVereinClient(settings.easyvereinToken);

  const date = el('input', { type: 'date', id: 'receipt-date', required: true, value: todayIso() });
  const number = el('output', { id: 'receipt-number' });
  const title = el('input', { type: 'text', id: 'receipt-title', required: true });
  const description = el('input', { type: 'text', id: 'receipt-description' });
  const amount = el('input', { type: 'text', id: 'receipt-amount', inputmode: 'decimal', placeholder: 'z.B. -42,50', required: true });
  const content = el('textarea', { id: 'receipt-content', rows: '16', spellcheck: 'true' });
  content.value = DEFAULT_MARKDOWN;
  const error = el('p', { class: 'notice error', hidden: true });

  const field = (input: HTMLElement, label: string, hint = '') =>
    el('div', { class: 'field' }, el('label', { for: input.id }, label), input, el('span', { class: 'muted' }, hint));

  const placeholderList = el('dl', { class: 'placeholders' });
  for (const [name, text] of PLACEHOLDERS) placeholderList.append(el('dt', {}, el('code', {}, name)), el('dd', {}, text));

  const updateNumber = async () => {
    const year = date.value.slice(0, 4);
    number.textContent = /^\d{4}$/.test(year) ? `${formatReceiptNumber(year, await nextCounter(year))} (wird beim Hochladen vergeben)` : '';
  };
  date.addEventListener('change', () => void updateNumber());
  await updateNumber();

  // Vorlagen: Auswahl lädt Titel, Beschreibung und Inhalt.
  const templateSelect = el('select', { id: 'receipt-template' });
  const saveTemplateButton = el('button', { type: 'button' }, 'VORLAGE SPEICHERN');
  const deleteTemplateButton = el('button', { type: 'button' }, 'VORLAGE LÖSCHEN');
  const templateStatus = el('p', { class: 'muted', hidden: true });
  let templates = await loadTemplates();
  const fillTemplateSelect = (selected?: string) => {
    const known = selected !== undefined && templates.some((t) => t.title === selected);
    templateSelect.replaceChildren(
      // "(keine)" nur, solange keine Vorlage ausgewählt ist.
      ...(known ? [] : [el('option', { value: '' }, '(keine)')]),
      ...templates.map((t) => el('option', { value: t.title }, t.title)),
    );
    templateSelect.value = known ? selected : '';
  };
  const showTemplateStatus = (text: string) => {
    templateStatus.textContent = text;
    templateStatus.hidden = false;
  };
  fillTemplateSelect();

  const previewButton = el('button', { type: 'button' }, 'VORSCHAU');
  const taskContainer = el('div');
  app.append(
    el(
      'fieldset',
      {},
      el('legend', {}, 'Vorlage'),
      el('div', { class: 'field' }, el('label', { for: templateSelect.id }, 'Vorlage laden'), templateSelect, el('span', {})),
      el('p', {}, saveTemplateButton, ' ', deleteTemplateButton),
      el('p', { class: 'muted' }, 'Eine Vorlage besteht aus Titel, Beschreibung und Inhalt. Der Titel ist ihr Name: Speichern mit einem vorhandenen Titel überschreibt diese Vorlage; Löschen löscht die Vorlage mit dem eingegebenen Titel.'),
      templateStatus,
    ),
    el(
      'fieldset',
      {},
      el('legend', {}, 'Beleg'),
      field(date, 'Belegdatum'),
      field(number, 'Belegnummer'),
      field(title, 'Titel'),
      field(description, 'Beschreibung'),
      field(amount, 'Effektiver Betrag (€)', 'negativ: Ausgabe, positiv: Einnahme'),
    ),
    el('div', { class: 'field-block' }, el('label', { for: content.id }, 'Inhalt (Markdown)'), content),
    el('details', { class: 'placeholder-help', open: true }, el('summary', {}, 'Platzhalter und Markdown'), el('div', { class: 'scroll' },
      placeholderList,
      el('p', { class: 'muted' }, 'Markdown: # Überschrift, **fett**, *kursiv*, ~~durchgestrichen~~, Listen mit - oder 1., Tabellen mit | Spalte | Spalte |, --- für eine Linie. Ein einfacher Zeilenumbruch bleibt erhalten; eine Leerzeile beginnt einen neuen Absatz.'),
    )),
    error,
    el('p', {}, previewButton),
    el('p', {}, 'Beleg jetzt nach easyVerein hochladen?'),
    taskContainer,
  );

  /** Liest und prüft die Eingaben; die Nummer ist die nächste freie laut Zähler. */
  const readMeta = async (): Promise<Meta> => {
    const d = date.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Bitte ein Belegdatum eingeben.');
    if (!title.value.trim()) throw new Error('Bitte einen Titel eingeben.');
    const value = parseAmount(amount.value);
    if (value === undefined) throw new Error('Bitte einen gültigen Betrag eingeben, z.B. -42,50.');
    const year = d.slice(0, 4);
    return { date: d, year, number: formatReceiptNumber(year, await nextCounter(year)), title: title.value.trim(), description: description.value.trim(), amount: value };
  };

  const render = (meta: Meta) =>
    buildReceiptPdf({ markdown: fillPlaceholders(content.value, meta), margins, letterhead: letterheadBytes });

  previewButton.addEventListener('click', async () => {
    error.hidden = true;
    try {
      const meta = await readMeta();
      await openPdf(await render(meta), `${meta.number}.pdf`);
    } catch (err) {
      error.textContent = errorText(err);
      error.hidden = false;
    }
  });

  const task = createTask({
    container: taskContainer,
    run: async (log) => {
      error.hidden = true;
      const meta = await readMeta();
      // Nummern, die es in easyVerein schon gibt (z.B. nach einem neuen Mandanten), überspringen.
      let n = await nextCounter(meta.year);
      for (let skipped = 0; ; skipped++, n++) {
        const candidate = formatReceiptNumber(meta.year, n);
        if ((await easyVerein.existingInvoiceNumbers([candidate])).size === 0) break;
        log.warn(`Die Belegnummer ${candidate} gibt es in easyVerein schon; sie wird übersprungen.`);
        if (skipped >= MAX_SKIP) throw new Error('Zu viele belegte Belegnummern hintereinander.');
        await markCounterUsed(meta.year, n);
      }
      meta.number = formatReceiptNumber(meta.year, n);
      log.info(`Erzeuge das PDF für ${meta.number} …`);
      const pdf = await render(meta);
      const abs = Math.abs(meta.amount);
      const id = await easyVerein.createInvoiceWithItems(
        {
          date: meta.date,
          description: meta.title,
          gross: true,
          inv_number: meta.number,
          is_draft: true,
          is_receipt: true,
          // Ein Nullbetrag gilt als Ausgabe.
          kind: meta.amount > 0 ? 'revenue' : 'expense',
          receiver: RECEIVER,
          total_price: abs,
          tax_rate: 0,
        },
        [{ title: meta.title, description: meta.description, quantity: 1, unit_price: abs, tax_rate: 0, gross: true }],
      );
      // Die Nummer ist vergeben, sobald der Beleg in easyVerein existiert.
      await markCounterUsed(meta.year, n);
      log.info(`Belegentwurf ${id} (${meta.number}) angelegt; lade das PDF hoch …`);
      await easyVerein.uploadInvoiceFile(id, `${meta.number}.pdf`, pdf);
      log.success(`Eigenbeleg ${meta.number} über ${formatAmount(meta.amount)} € als Entwurf ${id} in easyVerein angelegt.`);
      await updateNumber();
    },
  });

  templateSelect.addEventListener('change', () => {
    const template = templates.find((t) => t.title === templateSelect.value);
    if (!template) return;
    title.value = template.title;
    description.value = template.description;
    content.value = template.markdown;
    task.reset();
    fillTemplateSelect(template.title);
    showTemplateStatus(`Vorlage „${template.title}“ geladen.`);
  });
  saveTemplateButton.addEventListener('click', async () => {
    const name = title.value.trim();
    if (!name) {
      showTemplateStatus('Bitte einen Titel eingeben; er ist der Name der Vorlage.');
      return;
    }
    const existed = await saveTemplate({ title: name, description: description.value.trim(), markdown: content.value });
    templates = await loadTemplates();
    fillTemplateSelect(name);
    showTemplateStatus(existed ? `Vorlage „${name}“ überschrieben.` : `Vorlage „${name}“ gespeichert.`);
  });
  deleteTemplateButton.addEventListener('click', async () => {
    const name = title.value.trim();
    if (!templates.some((t) => t.title === name)) {
      showTemplateStatus(name ? `Es gibt keine Vorlage „${name}“.` : 'Bitte den Titel der zu löschenden Vorlage eingeben.');
      return;
    }
    if (!confirm(`Vorlage „${name}“ löschen?`)) return;
    await deleteTemplate(name);
    templates = await loadTemplates();
    const selected = templateSelect.value;
    fillTemplateSelect(selected === name ? undefined : selected);
    showTemplateStatus(`Vorlage „${name}“ gelöscht.`);
  });

  // Nach einer Änderung darf ein weiterer Beleg hochgeladen werden.
  for (const input of [date, title, description, amount, content]) input.addEventListener('input', () => task.reset());
}

/** Ersetzt die Platzhalter im Markdown-Text. */
export function fillPlaceholders(markdown: string, meta: Meta): string {
  const values: Record<string, string> = {
    '%belegdatum%': formatDate(meta.date),
    '%belegnummer%': meta.number,
    '%titel%': meta.title,
    '%beschreibung%': meta.description,
    '%betrag%': formatAmount(meta.amount),
    '%absbetrag%': formatAmount(Math.abs(meta.amount)),
  };
  return markdown.replace(/%(belegdatum|belegnummer|titel|beschreibung|betrag|absbetrag)%/g, (m) => values[m] ?? m);
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

void layout.then(main);
