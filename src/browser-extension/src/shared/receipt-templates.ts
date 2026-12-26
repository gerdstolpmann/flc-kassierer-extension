/**
 * Vorlagen für den freien Eigenbeleg (Titel, Beschreibung, Inhalt), je
 * Mandant gespeichert. Der Titel ist der Schlüssel.
 */
import { getItem, setItem } from './storage';

const STORAGE_KEY = 'selfReceiptTemplates';

export interface ReceiptTemplate {
  title: string;
  description: string;
  markdown: string;
}

/** Alle Vorlagen, nach Titel sortiert. */
export async function loadTemplates(): Promise<ReceiptTemplate[]> {
  const stored = await getItem<ReceiptTemplate[]>(STORAGE_KEY);
  const list = Array.isArray(stored) ? stored.filter((t) => t && typeof t.title === 'string') : [];
  return list.sort((a, b) => a.title.localeCompare(b.title, 'de'));
}

/** Speichert die Vorlage; eine mit gleichem Titel wird überschrieben. Liefert true, wenn es sie schon gab. */
export async function saveTemplate(template: ReceiptTemplate): Promise<boolean> {
  const list = await loadTemplates();
  const existed = list.some((t) => t.title === template.title);
  await setItem(STORAGE_KEY, [...list.filter((t) => t.title !== template.title), template]);
  return existed;
}

/** Löscht die Vorlage mit dem Titel; liefert false, wenn es sie nicht gab. */
export async function deleteTemplate(title: string): Promise<boolean> {
  const list = await loadTemplates();
  const rest = list.filter((t) => t.title !== title);
  if (rest.length === list.length) return false;
  await setItem(STORAGE_KEY, rest);
  return true;
}
