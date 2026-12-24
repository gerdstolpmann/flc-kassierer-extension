/**
 * Belege als Dateien (PDF oder JPEG) per Drag & Drop oder Dateiauswahl als
 * Rechnungsentwürfe (Ausgabe) nach easyVerein hochladen, z.B. Belege aus
 * WhatsApp.
 */
import { EasyVereinClient } from '../../api/easyverein';
import { loadSettings } from '../../shared/settings';
import { byId, el } from '../../ui/dom';
import { renderLayout } from '../../ui/layout';
import { createTask } from '../../ui/task';

const layout = renderLayout('file-upload');

const app = byId('app');

/** Erlaubte Dateitypen; der Typ wird auch an der Endung erkannt. */
const FILE_TYPES: { contentType: string; extensions: string[] }[] = [
  { contentType: 'application/pdf', extensions: ['pdf'] },
  { contentType: 'image/jpeg', extensions: ['jpg', 'jpeg'] },
];

/** Obergrenze je Datei (easyVerein-Uploads sollen klein bleiben). */
const MAX_BYTES = 20 * 1024 * 1024;

interface Entry {
  file: File;
  contentType: string;
  description: HTMLInputElement;
  receiver: HTMLInputElement;
  row: HTMLTableRowElement;
  status: HTMLTableCellElement;
  remove: HTMLButtonElement;
  uploaded: boolean;
}

async function main(): Promise<void> {
  app.append(el('h1', {}, 'Dateien hochladen'));
  const settings = await loadSettings();
  if (!settings.easyvereinToken) {
    const settingsLink = el('a', { href: chrome.runtime.getURL('pages/settings/index.html') }, 'Einstellungen');
    app.append(el('p', { class: 'notice' }, 'Das easyVerein-Token fehlt. Siehe ', settingsLink, '.'));
    return;
  }
  const easyVerein = new EasyVereinClient(settings.easyvereinToken);

  const fileInput = el('input', { type: 'file', multiple: true, accept: '.pdf,.jpg,.jpeg,application/pdf,image/jpeg', hidden: true });
  const chooseButton = el('button', { type: 'button' }, 'Dateien auswählen …');
  chooseButton.addEventListener('click', () => fileInput.click());
  const dropZone = el(
    'div',
    { class: 'drop-zone' },
    el('p', {}, 'Belege (PDF oder JPEG) hierher ziehen'),
    el('p', {}, 'oder ', chooseButton),
    fileInput,
  );
  const problems = el('ul', { class: 'error-text', hidden: true });

  const entries: Entry[] = [];
  const tbody = el('tbody');
  const table = el(
    'table',
    { hidden: true },
    el(
      'thead',
      {},
      el('tr', {}, el('th', {}, 'Datei'), el('th', { class: 'amount' }, 'Größe'), el('th', {}, 'Beschreibung'), el('th', {}, 'Empfänger'), el('th', {}, 'Status'), el('th', {}, '')),
    ),
    tbody,
  );
  const taskContainer = el('div');
  const question = el('p', { hidden: true }, 'Jetzt die Dateien als Rechnungsentwürfe nach easyVerein hochladen?');
  app.append(
    el('p', {}, 'Jede Datei wird als eigener Rechnungsentwurf (Ausgabe) in easyVerein angelegt, wie bei den E-Mail-Rechnungen. Betrag und weitere Angaben werden danach in easyVerein eingetragen.'),
    dropZone,
    problems,
    table,
    question,
    taskContainer,
  );

  const refresh = () => {
    table.hidden = entries.length === 0;
    question.hidden = entries.length === 0;
  };

  const addFiles = (files: Iterable<File>) => {
    const messages: string[] = [];
    let added = 0;
    for (const file of files) {
      const contentType = contentTypeOf(file);
      if (!contentType) {
        messages.push(`„${file.name}“ ist weder PDF noch JPEG und wird ignoriert.`);
        continue;
      }
      if (file.size === 0 || file.size > MAX_BYTES) {
        messages.push(`„${file.name}“ ist ${file.size === 0 ? 'leer' : 'größer als 20 MB'} und wird ignoriert.`);
        continue;
      }
      const known = entries.find((e) => sameFile(e.file, file));
      if (known) {
        messages.push(`„${file.name}“ ist schon in der Liste${known.uploaded ? ' und wurde hochgeladen' : ''}.`);
        continue;
      }
      const description = el('input', { type: 'text', value: baseName(file.name), 'aria-label': 'Beschreibung' });
      const receiver = el('input', { type: 'text', placeholder: 'unbekannt', 'aria-label': 'Empfänger' });
      const remove = el('button', { type: 'button', title: 'Aus der Liste entfernen' }, '✕');
      const status = el('td');
      const row = el(
        'tr',
        {},
        el('td', {}, file.name),
        el('td', { class: 'amount' }, formatSize(file.size)),
        el('td', {}, description),
        el('td', {}, receiver),
        status,
        el('td', {}, remove),
      );
      const entry: Entry = { file, contentType, description, receiver, row, status, remove, uploaded: false };
      remove.addEventListener('click', () => {
        entries.splice(entries.indexOf(entry), 1);
        row.remove();
        refresh();
      });
      entries.push(entry);
      tbody.append(row);
      added++;
    }
    // Nach einem Auftrag können weitere Dateien hochgeladen werden.
    if (added > 0) task.reset();
    problems.replaceChildren(...messages.map((m) => el('li', {}, m)));
    problems.hidden = messages.length === 0;
    refresh();
  };

  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files ?? []);
    fileInput.value = '';
  });
  // Die ganze Seite nimmt Dateien an; sonst würde der Browser sie öffnen.
  document.addEventListener('dragover', (ev) => {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    dropZone.classList.add('active');
  });
  document.addEventListener('dragleave', (ev) => {
    if (ev.relatedTarget === null) dropZone.classList.remove('active');
  });
  document.addEventListener('drop', (ev) => {
    if (!ev.dataTransfer?.types.includes('Files')) return;
    ev.preventDefault();
    dropZone.classList.remove('active');
    addFiles(ev.dataTransfer.files);
  });

  const task = createTask({
    container: taskContainer,
    run: async (log) => {
      const pending = entries.filter((e) => !e.uploaded);
      if (pending.length === 0) throw new Error('Es ist keine Datei zum Hochladen in der Liste.');
      for (const e of pending) {
        const description = e.description.value.trim() || baseName(e.file.name);
        log.info(`Lade „${e.file.name}“ nach easyVerein hoch …`);
        const content = new Uint8Array(await e.file.arrayBuffer());
        const id = await easyVerein.uploadExpenseDraft(
          { receiver: e.receiver.value, description },
          e.file.name,
          content,
          e.contentType,
        );
        e.uploaded = true;
        e.description.disabled = true;
        e.receiver.disabled = true;
        e.remove.disabled = true;
        e.status.textContent = '✓ hochgeladen';
        log.info(`„${e.file.name}“ als Rechnungsentwurf ${id} angelegt.`);
      }
    },
  });
}

function contentTypeOf(file: File): string | undefined {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return FILE_TYPES.find((t) => t.contentType === file.type || t.extensions.includes(ext))?.contentType;
}

function sameFile(a: File, b: File): boolean {
  return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

void layout.then(main);
