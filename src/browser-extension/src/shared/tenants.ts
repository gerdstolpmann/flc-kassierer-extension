/**
 * Mandanten (siehe Spezifikation, Abschnitt "Mandanten").
 *
 * Die Liste der Mandanten liegt in `chrome.storage.local` unter `tenants`;
 * die Daten eines Mandanten unter Schlüsseln mit dem Präfix `t:<id>:`
 * (siehe ./storage.ts).
 *
 * Aus dem Passwort wird mit PBKDF2-SHA-256 und einem zufälligen Salt ein
 * AES-GCM-Schlüssel abgeleitet, mit dem Token und Passwörter verschlüsselt
 * werden. Das Passwort selbst wird nicht gespeichert; geprüft wird es, indem
 * ein gespeicherter Prüfwert entschlüsselt wird.
 *
 * Der geöffnete Mandant (ID und Schlüssel) liegt in `chrome.storage.session`:
 * Dieser Speicher ist nur im Arbeitsspeicher, gilt für alle Seiten der
 * Erweiterung zugleich und ist nach einem Neustart des Browsers leer.
 */

const LIST_KEY = 'tenants';
const SESSION_KEY = 'openTenant';
const PBKDF2_ITERATIONS = 600_000;
const CHECK_TEXT = 'FLC-Kassierer';

/** Pastelltöne für den Seitenhintergrund. */
export const TENANT_COLORS: readonly { name: string; value: string }[] = [
  { name: 'Hellblau', value: '#e3effb' },
  { name: 'Mint', value: '#e0f4ea' },
  { name: 'Zitrone', value: '#fbf5d6' },
  { name: 'Pfirsich', value: '#fde6d8' },
  { name: 'Rosé', value: '#f9e0ea' },
  { name: 'Lavendel', value: '#ebe4f8' },
  { name: 'Salbei', value: '#e6eedd' },
  { name: 'Hellgrau', value: '#eceef2' },
];

/** Verschlüsselter Text: IV und Chiffrat, jeweils Base64. */
export interface Encrypted {
  iv: string;
  data: string;
}

export interface Tenant {
  id: string;
  name: string;
  /** Hintergrundfarbe (aus TENANT_COLORS). */
  color: string;
  /** Salt für PBKDF2, Base64. */
  salt: string;
  iterations: number;
  /** CHECK_TEXT, verschlüsselt: prüft das Passwort. */
  check: Encrypted;
}

export interface OpenTenant {
  tenant: Tenant;
  key: CryptoKey;
}

interface SessionEntry {
  id: string;
  /** Rohschlüssel, Base64. */
  key: string;
}

const FORMAT_KEY = 'storageFormat';
/** Speicherformat mit Mandanten. */
const FORMAT_TENANTS = 2;

/**
 * Entfernt Daten aus der Zeit vor den Mandanten (Version < 0.20.0): alle
 * Schlüssel außer der Mandantenliste und den Daten der Mandanten. Läuft nur
 * einmal; danach steht das Speicherformat im Speicher.
 */
export async function removeLegacyData(): Promise<void> {
  if ((await chrome.storage.local.get(FORMAT_KEY))[FORMAT_KEY] === FORMAT_TENANTS) return;
  const legacy = Object.keys(await chrome.storage.local.get(null)).filter((k) => k !== LIST_KEY && !k.startsWith('t:'));
  if (legacy.length > 0) await chrome.storage.local.remove(legacy);
  await chrome.storage.local.set({ [FORMAT_KEY]: FORMAT_TENANTS });
}

export async function listTenants(): Promise<Tenant[]> {
  const stored = (await chrome.storage.local.get(LIST_KEY))[LIST_KEY];
  return Array.isArray(stored) ? (stored as Tenant[]) : [];
}

async function saveTenants(tenants: Tenant[]): Promise<void> {
  await chrome.storage.local.set({ [LIST_KEY]: tenants });
}

/** Präfix der Speicherschlüssel eines Mandanten. */
export function tenantPrefix(id: string): string {
  return `t:${id}:`;
}

/** Legt einen Mandanten an und öffnet ihn. */
export async function createTenant(name: string, password: string, color: string): Promise<Tenant> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Bitte einen Namen eingeben.');
  if (!password) throw new Error('Bitte ein Passwort eingeben.');
  const tenants = await listTenants();
  if (tenants.some((t) => t.name.toLocaleLowerCase('de') === trimmed.toLocaleLowerCase('de'))) {
    throw new Error(`Einen Mandanten „${trimmed}“ gibt es schon.`);
  }
  await removeLegacyData();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const tenant: Tenant = {
    id: crypto.randomUUID(),
    name: trimmed,
    color: TENANT_COLORS.some((c) => c.value === color) ? color : TENANT_COLORS[0]!.value,
    salt: salt.toBase64(),
    iterations: PBKDF2_ITERATIONS,
    check: await encryptString(key, CHECK_TEXT),
  };
  await saveTenants([...tenants, tenant]);
  await setSession(tenant.id, key);
  return tenant;
}

/** Öffnet einen Mandanten; wirft bei falschem Passwort. Ein anderer offener Mandant wird geschlossen. */
export async function openTenant(id: string, password: string): Promise<Tenant> {
  const tenant = (await listTenants()).find((t) => t.id === id);
  if (!tenant) throw new Error('Diesen Mandanten gibt es nicht mehr.');
  const key = await deriveKey(password, Uint8Array.fromBase64(tenant.salt), tenant.iterations);
  let ok = false;
  try {
    ok = (await decryptString(key, tenant.check)) === CHECK_TEXT;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error('Das Passwort ist falsch.');
  await setSession(tenant.id, key);
  return tenant;
}

export async function closeTenant(): Promise<void> {
  cached = undefined;
  await chrome.storage.session.remove(SESSION_KEY);
}

/** Löscht einen Mandanten mit allen seinen Daten (ohne Passwort). */
export async function deleteTenant(id: string): Promise<void> {
  const prefix = tenantPrefix(id);
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith(prefix));
  if (keys.length > 0) await chrome.storage.local.remove(keys);
  await saveTenants((await listTenants()).filter((t) => t.id !== id));
  const session = await readSession();
  if (session?.id === id) await closeTenant();
}

let cached: Promise<OpenTenant | undefined> | undefined;

// Öffnet oder schließt eine andere Seite einen Mandanten, gilt der Zwischenspeicher nicht mehr.
chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === 'session' && SESSION_KEY in changes) || (area === 'local' && LIST_KEY in changes)) cached = undefined;
});

/** Ruft `listener` auf, wenn ein Mandant geöffnet oder geschlossen wird (auch in einer anderen Seite). */
export function onOpenTenantChanged(listener: (id: string | undefined) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !(SESSION_KEY in changes)) return;
    listener((changes[SESSION_KEY]!.newValue as SessionEntry | undefined)?.id);
  });
}

/** Der geöffnete Mandant mit Schlüssel, oder undefined. */
export function currentTenant(): Promise<OpenTenant | undefined> {
  cached ??= loadCurrent();
  return cached;
}

async function loadCurrent(): Promise<OpenTenant | undefined> {
  const session = await readSession();
  if (!session) return undefined;
  const tenant = (await listTenants()).find((t) => t.id === session.id);
  if (!tenant) return undefined;
  const key = await crypto.subtle.importKey('raw', Uint8Array.fromBase64(session.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { tenant, key };
}

/** Wie currentTenant(), wirft aber, wenn keiner geöffnet ist. */
export async function requireTenant(): Promise<OpenTenant> {
  const open = await currentTenant();
  if (!open) throw new Error('Es ist kein Mandant geöffnet. Bitte auf der Startseite einen Mandanten öffnen.');
  return open;
}

async function readSession(): Promise<SessionEntry | undefined> {
  const entry = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as SessionEntry | undefined;
  return entry && typeof entry.id === 'string' && typeof entry.key === 'string' ? entry : undefined;
}

async function setSession(id: string, key: CryptoKey): Promise<void> {
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  await chrome.storage.session.set({ [SESSION_KEY]: { id, key: raw.toBase64() } satisfies SessionEntry });
  cached = undefined;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    // Exportierbar, damit der Schlüssel in chrome.storage.session für die anderen Seiten bereitliegt.
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptString(key: CryptoKey, text: string): Promise<Encrypted> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  return { iv: iv.toBase64(), data: data.toBase64() };
}

export async function decryptString(key: CryptoKey, value: Encrypted): Promise<string> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Uint8Array.fromBase64(value.iv) },
    key,
    Uint8Array.fromBase64(value.data),
  );
  return new TextDecoder().decode(plain);
}

export function isEncrypted(value: unknown): value is Encrypted {
  return !!value && typeof value === 'object' && typeof (value as Encrypted).iv === 'string' && typeof (value as Encrypted).data === 'string';
}
