/**
 * Belegnummern "X-<jahr>-<nummer>" mit einem Zähler je Mandant und Jahr
 * (siehe doc/Belegerzeugung.md).
 */
import { getItem, setItem } from './storage';

const STORAGE_KEY = 'receiptCounters';

/** Je Jahr der nächste zu vergebende Zählerwert. */
type Counters = Record<string, number>;

async function load(): Promise<Counters> {
  const stored = await getItem<Counters>(STORAGE_KEY);
  return stored && typeof stored === 'object' ? stored : {};
}

export function formatReceiptNumber(year: string, n: number): string {
  return `X-${year}-${String(n).padStart(3, '0')}`;
}

/** Nächster Zählerwert für das Jahr (ohne ihn zu verbrauchen). */
export async function nextCounter(year: string): Promise<number> {
  const n = (await load())[year];
  return typeof n === 'number' && n >= 1 ? n : 1;
}

/** Merkt sich, dass `n` vergeben ist: Der Zähler steht danach auf n + 1. */
export async function markCounterUsed(year: string, n: number): Promise<void> {
  const counters = await load();
  counters[year] = Math.max(counters[year] ?? 1, n + 1);
  await setItem(STORAGE_KEY, counters);
}
