/**
 * Zentrale Liste aller Web-Dienste, die die Erweiterung aufrufen darf.
 *
 * Diese Liste wird an zwei Stellen verwendet:
 *  - beim Build, um `host_permissions` im Manifest zu erzeugen
 *    (dadurch gelten für Requests aus dem Worker keine CORS-Einschränkungen),
 *  - zur Laufzeit im Background-Worker, der nur Requests an diese
 *    Hosts weiterleitet.
 *
 * Neue Dienste also nur hier eintragen.
 */
export interface ApiHost {
  /** Kurzname für Protokolle und Fehlermeldungen. */
  name: string;
  /** Match-Pattern im Format von WebExtensions, z.B. "https://api.example.com/*". */
  pattern: string;
}

export const API_HOSTS: readonly ApiHost[] = [
  { name: 'pretix', pattern: 'https://tickets.flc-cloud.de/*' },
  { name: 'Mollie', pattern: 'https://api.mollie.com/*' },
  // Die PDFs der Mollie-Rechnungen liegen nicht unter api.mollie.com.
  { name: 'Mollie (Rechnungs-PDFs)', pattern: 'https://www.mollie.com/*' },
  { name: 'SumUp', pattern: 'https://api.sumup.com/*' },
  { name: 'easyVerein', pattern: 'https://easyverein.com/*' },
  { name: 'Mail-Dienst (FLC)', pattern: 'https://mailbridge.flc-cloud.de/*' },
];

export const HOST_PERMISSIONS: string[] = API_HOSTS.map((h) => h.pattern);

/**
 * Falls in den Einstellungen ein anderer Mail-Dienst als
 * DEFAULT_MAIL_BRIDGE_URL eingetragen wird, wird die Berechtigung für dessen
 * Host beim Speichern angefordert.
 */
export const OPTIONAL_HOST_PERMISSIONS: string[] = [
  'https://*/*',
  'http://localhost/*',
  'http://127.0.0.1/*',
];

/**
 * Prüft, ob eine URL zu einem der Match-Patterns passt.
 * Unterstützt die hier benötigte Teilmenge: Schema, Host (optional mit
 * führendem "*." für Subdomains) und Pfad mit "*" als Platzhalter.
 */
export function isAllowedUrl(url: string, extraOrigins: string[] = []): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    extraOrigins.includes(parsed.origin) ||
    API_HOSTS.some((h) => matchesPattern(parsed, h.pattern))
  );
}

function matchesPattern(url: URL, pattern: string): boolean {
  const m = /^(https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, path] = m;
  if (url.protocol !== `${scheme}:`) return false;
  if (host.startsWith('*.')) {
    const base = host.slice(2);
    if (url.hostname !== base && !url.hostname.endsWith(`.${base}`)) return false;
  } else if (url.hostname !== host) {
    return false;
  }
  const pathRe = new RegExp(
    '^' + path.split('*').map(escapeRegExp).join('.*') + '$',
  );
  return pathRe.test(url.pathname + url.search);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
