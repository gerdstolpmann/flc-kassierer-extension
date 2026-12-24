/**
 * Zugriff auf die Einstellungen (API-Token, E-Mail-Postfach) in
 * `chrome.storage.local`.
 */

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

export async function loadSettings(): Promise<Settings> {
  return (await chrome.storage.local.get(KEYS)) as Settings;
}

/** Speichert die übergebenen Werte; nicht angegebene Werte bleiben erhalten. */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set(patch);
}

export async function clearSetting(key: keyof Settings): Promise<void> {
  await chrome.storage.local.remove(key);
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
