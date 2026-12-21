/**
 * Einheitlicher Ablauf der Funktions-Unterseiten (siehe Spezifikation):
 * Auftrag eingeben → "LOS" → Button ausgegraut → Ausführungsprotokoll →
 * "Fertig" bzw. Fehler in Rot (danach kann der Auftrag korrigiert werden).
 */
import { el } from './dom';

export interface TaskLog {
  info(message: string): void;
  success(message: string): void;
  /** Hinweis, der den Auftrag nicht abbricht. */
  warn(message: string): void;
  error(message: string): void;
  /** Bereich unterhalb des Protokolls für weitere Interaktionen nach "Fertig". */
  readonly resultArea: HTMLElement;
}

export interface TaskOptions {
  /** Container, in dem LOS-Button und Protokoll angelegt werden. */
  container: HTMLElement;
  /** Beschriftung des Buttons (Standard: "LOS"). */
  label?: string;
  /** Führt den Auftrag aus. Ein geworfener Fehler wird rot protokolliert. */
  run: (log: TaskLog) => Promise<void>;
}

export interface TaskHandle {
  button: HTMLButtonElement;
  /** Protokoll leeren und Button wieder freigeben. */
  reset(): void;
}

export function createTask(opts: TaskOptions): TaskHandle {
  const button = el('button', { type: 'button', class: 'go' }, opts.label ?? 'LOS');
  const logList = el('ol', { class: 'log' });
  const resultArea = el('div', { class: 'result' });
  const logSection = el('section', { class: 'log-section', hidden: true }, el('h2', {}, 'Ausführungsprotokoll'), logList, resultArea);
  opts.container.append(button, logSection);

  const add = (cls: string, message: string) => {
    const time = new Date().toLocaleTimeString('de-DE');
    logList.append(el('li', { class: cls }, el('time', {}, time), ' ', message));
    logSection.scrollIntoView({ block: 'end', behavior: 'smooth' });
  };
  const log: TaskLog = {
    info: (m) => add('info', m),
    success: (m) => add('success', m),
    warn: (m) => add('warn', m),
    error: (m) => add('error', m),
    resultArea,
  };

  const reset = () => {
    logList.replaceChildren();
    resultArea.replaceChildren();
    logSection.hidden = true;
    button.disabled = false;
  };

  button.addEventListener('click', async () => {
    reset();
    button.disabled = true;
    logSection.hidden = false;
    try {
      await opts.run(log);
      log.success('Fertig');
    } catch (err) {
      log.error(err instanceof Error ? err.message : String(err));
      log.error('Ausführung fehlgeschlagen. Bitte Auftrag korrigieren und erneut starten.');
      button.disabled = false;
    }
  });

  return { button, reset };
}
