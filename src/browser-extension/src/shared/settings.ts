/**
 * Zugriff auf die Einstellungen (API-Token, E-Mail-Postfach) in
 * `chrome.storage.local`.
 */

export interface ImapSettings {
  host: string;
  port: number;
  /** TLS direkt beim Verbindungsaufbau (IMAPS, typ. Port 993). */
  tls: boolean;
  user: string;
  password: string;
}

export interface Settings {
  pretixToken?: string;
  mollieToken?: string;
  sumupToken?: string;
  easyvereinToken?: string;
  imap?: ImapSettings;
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
  'imap',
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

export function isImapConfigured(imap: ImapSettings | undefined): imap is ImapSettings {
  return !!imap && !!imap.host && !!imap.port && !!imap.user && !!imap.password;
}
