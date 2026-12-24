/**
 * Zugriff auf die Einstellungen (API-Token, E-Mail-Postfach) des geöffneten
 * Mandanten. Token und das Passwort des Postfachs werden mit dem Schlüssel
 * des Mandanten verschlüsselt gespeichert (siehe ./tenants.ts), alles
 * andere unverschlüsselt.
 */
import { getItems, removeItems, setItems } from './storage';
import { decryptString, encryptString, isEncrypted, requireTenant, type Encrypted } from './tenants';

/**
 * Zugang zum Dienst mail-bridge (src/mail-bridge), der das IMAP-Postfach
 * per HTTP bereitstellt. Der IMAP-Server ist beim Dienst konfiguriert;
 * jeder Benutzer meldet sich mit seinen eigenen IMAP-Zugangsdaten an.
 */
/** Adresse des Mail-Dienstes des FLC (steht auch in src/shared/hosts.ts). */
export const DEFAULT_MAIL_BRIDGE_URL = 'https://mailbridge.flc-cloud.de';

export interface MailBridgeSettings {
  /** Basis-URL, z.B. "https://mail-bridge.example.org". */
  url: string;
  /** IMAP-Benutzername, meist die E-Mail-Adresse. */
  user: string;
  password: string;
  /**
   * Schlagwort (IMAP-Keyword), das nach dem Hochladen an der Nachricht
   * gesetzt wird. Fehlt es, gilt DEFAULT_DONE_KEYWORD; leer heißt: keins setzen.
   */
  keyword?: string;
}

/**
 * Thunderbird speichert ein selbst angelegtes Schlagwort unter einem
 * Schlüssel, meist dem Namen in Kleinbuchstaben ("ERLEDIGT" → "erledigt").
 */
export const DEFAULT_DONE_KEYWORD = 'erledigt';

/** Liefert das Schlagwort für erledigte Nachrichten; leer heißt: keins. */
export function doneKeyword(bridge: MailBridgeSettings): string {
  return (bridge.keyword ?? DEFAULT_DONE_KEYWORD).trim();
}

/** Prüft, ob ein Schlagwort ein gültiges IMAP-Keyword ist (wie in der mail-bridge). */
export function isValidKeyword(keyword: string): boolean {
  return /^[\x21-\x7e]{1,64}$/.test(keyword) && !/[(){%*"\\\]]/.test(keyword);
}

export interface Settings {
  pretixToken?: string;
  mollieToken?: string;
  sumupToken?: string;
  easyvereinToken?: string;
  /** Merchant-Code des SumUp-Kontos, z.B. "MH4H92C7". */
  sumupMerchantCode?: string;
  mailBridge?: MailBridgeSettings;
}

export type TokenKey = 'pretixToken' | 'mollieToken' | 'sumupToken' | 'easyvereinToken';

export const TOKEN_LABELS: Record<TokenKey, string> = {
  pretixToken: 'pretix-Token',
  mollieToken: 'Mollie-Token',
  sumupToken: 'SumUp-Token',
  easyvereinToken: 'easyVerein-Token',
};

const KEYS: (keyof Settings)[] = [
  'pretixToken',
  'mollieToken',
  'sumupToken',
  'easyvereinToken',
  'sumupMerchantCode',
  'mailBridge',
];

const TOKEN_KEYS = Object.keys(TOKEN_LABELS) as TokenKey[];

/** So liegt das Postfach im Speicher: Passwort verschlüsselt. */
type StoredMailBridge = Omit<MailBridgeSettings, 'password'> & { password: Encrypted | '' };

export async function loadSettings(): Promise<Settings> {
  const { key } = await requireTenant();
  const stored = await getItems(KEYS);
  const settings: Settings = {};
  for (const k of TOKEN_KEYS) {
    const value = stored[k];
    if (isEncrypted(value)) settings[k] = await decryptString(key, value);
  }
  if (typeof stored.sumupMerchantCode === 'string') settings.sumupMerchantCode = stored.sumupMerchantCode;
  const bridge = stored.mailBridge as StoredMailBridge | undefined;
  if (bridge && typeof bridge === 'object') {
    settings.mailBridge = { ...bridge, password: isEncrypted(bridge.password) ? await decryptString(key, bridge.password) : '' };
  }
  return settings;
}

/** Speichert die übergebenen Werte; nicht angegebene Werte bleiben erhalten. */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const { key } = await requireTenant();
  const stored: Record<string, unknown> = {};
  for (const [k, value] of Object.entries(patch) as [keyof Settings, Settings[keyof Settings]][]) {
    if (value === undefined) continue;
    if ((TOKEN_KEYS as string[]).includes(k)) {
      stored[k] = await encryptString(key, value as string);
    } else if (k === 'mailBridge') {
      const bridge = value as MailBridgeSettings;
      stored[k] = { ...bridge, password: bridge.password ? await encryptString(key, bridge.password) : '' } satisfies StoredMailBridge;
    } else {
      stored[k] = value;
    }
  }
  await setItems(stored);
}

export async function clearSetting(key: keyof Settings): Promise<void> {
  await removeItems(key);
}

/** Prüft die Form eines SumUp-Merchant-Codes (Buchstaben und Ziffern). */
export function isValidMerchantCode(code: string): boolean {
  return /^[A-Za-z0-9]{1,30}$/.test(code);
}

export function isMailBridgeConfigured(
  bridge: MailBridgeSettings | undefined,
): bridge is MailBridgeSettings {
  return !!bridge && !!bridge.url && !!bridge.user && !!bridge.password;
}

/**
 * Prüft die Basis-URL des Mail-Dienstes und liefert ihren Origin.
 * Erlaubt ist HTTPS sowie HTTP nur für localhost (Entwicklung).
 */
export function mailBridgeOrigin(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Ungültige URL: ${url}`);
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
    throw new Error('Die Adresse des Mail-Dienstes muss mit https:// beginnen.');
  }
  return parsed.origin;
}
