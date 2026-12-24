/**
 * Speicher des geöffneten Mandanten: `chrome.storage.local` mit dem Präfix
 * `t:<id>:` vor jedem Schlüssel (siehe ./tenants.ts). Alle Daten der
 * Unterseiten laufen über diese Funktionen.
 */
import { requireTenant, tenantPrefix } from './tenants';

async function prefix(): Promise<string> {
  return tenantPrefix((await requireTenant()).tenant.id);
}

/** Liest einen Wert des geöffneten Mandanten. */
export async function getItem<T = unknown>(key: string): Promise<T | undefined> {
  const full = (await prefix()) + key;
  return (await chrome.storage.local.get(full))[full] as T | undefined;
}

/** Liest mehrere Werte; die Schlüssel des Ergebnisses sind ohne Präfix. */
export async function getItems(keys: string[]): Promise<Record<string, unknown>> {
  const p = await prefix();
  const stored = await chrome.storage.local.get(keys.map((k) => p + k));
  return Object.fromEntries(keys.filter((k) => p + k in stored).map((k) => [k, stored[p + k]]));
}

export async function setItems(values: Record<string, unknown>): Promise<void> {
  const p = await prefix();
  await chrome.storage.local.set(Object.fromEntries(Object.entries(values).map(([k, v]) => [p + k, v])));
}

export async function setItem(key: string, value: unknown): Promise<void> {
  await setItems({ [key]: value });
}

export async function removeItems(keys: string | string[]): Promise<void> {
  const p = await prefix();
  await chrome.storage.local.remove((Array.isArray(keys) ? keys : [keys]).map((k) => p + k));
}

/** Ruft `listener` mit dem neuen Wert auf, wenn sich `key` des geöffneten Mandanten ändert. */
export function onItemChanged(key: string, listener: (value: unknown) => void): void {
  void prefix().then((p) => {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(p + key in changes)) return;
      listener(changes[p + key]!.newValue);
    });
  });
}
