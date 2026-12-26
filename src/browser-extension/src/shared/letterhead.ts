/**
 * Briefbogen für die Belegerzeugung (PDF) und Ränder des Textbereichs,
 * je Mandant gespeichert (siehe doc/Belegerzeugung.md).
 */
import type { Margins } from './receipt-pdf';
import { getItems, removeItems, setItems } from './storage';

const LETTERHEAD_KEY = 'letterhead';
const MARGINS_KEY = 'letterheadMargins';

/** Größte erlaubte Briefbogen-Datei (der Speicher der Erweiterung ist begrenzt). */
export const MAX_LETTERHEAD_BYTES = 2 * 1024 * 1024;

/** Vorschlag für die Ränder (cm), solange keine gespeichert sind. */
export const DEFAULT_MARGINS: Margins = { top: 4.5, right: 2, bottom: 2.5, left: 2.5 };

export interface Letterhead {
  filename: string;
  /** PDF, Base64. */
  data: string;
  /** ISO 8601. */
  uploadedAt: string;
}

export interface LetterheadSettings {
  letterhead?: Letterhead;
  margins?: Margins;
}

export async function loadLetterheadSettings(): Promise<LetterheadSettings> {
  const stored = await getItems([LETTERHEAD_KEY, MARGINS_KEY]);
  const letterhead = stored[LETTERHEAD_KEY] as Letterhead | undefined;
  const margins = stored[MARGINS_KEY] as Margins | undefined;
  return {
    letterhead: letterhead && typeof letterhead.data === 'string' ? letterhead : undefined,
    margins: margins && isValidMargins(margins) ? margins : undefined,
  };
}

export async function saveLetterhead(filename: string, bytes: Uint8Array): Promise<void> {
  await setItems({ [LETTERHEAD_KEY]: { filename, data: bytes.toBase64(), uploadedAt: new Date().toISOString() } satisfies Letterhead });
}

export async function saveMargins(margins: Margins): Promise<void> {
  if (!isValidMargins(margins)) throw new Error('Die Ränder müssen Zahlen zwischen 0 und 15 cm sein.');
  await setItems({ [MARGINS_KEY]: margins });
}

export async function removeLetterhead(): Promise<void> {
  await removeItems(LETTERHEAD_KEY);
}

export function isValidMargins(m: Margins): boolean {
  return [m.top, m.right, m.bottom, m.left].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 15);
}
