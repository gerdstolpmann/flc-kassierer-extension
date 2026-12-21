/**
 * Zugriff auf das E-Mail-Postfach über den Dienst mail-bridge (src/mail-bridge).
 *
 * Browser-Erweiterungen können keine TCP-Verbindungen öffnen und damit IMAP
 * nicht direkt sprechen. mail-bridge liest das Postfach per IMAP und stellt
 * die PDF-Anhänge über HTTP bereit. Die IMAP-Zugangsdaten des Benutzers werden
 * per HTTP Basic Auth mitgeschickt:
 *   GET /v1/attachments        → { attachments: PdfAttachment[] }
 *   GET /v1/attachments/{id}   → PDF-Datei
 */
import { HttpError, request } from '../shared/http';
import type { HttpResponse } from '../shared/messages';
import type { MailBridgeSettings } from '../shared/settings';

export interface PdfAttachment {
  /** Kennung beim Mail-Dienst. */
  id: string;
  from: string;
  subject: string;
  /** Datum der Nachricht (ISO 8601). */
  date: string;
  filename: string;
}

export interface MailSource {
  /** Liefert alle PDF-Anhänge der Nachrichten in der Inbox (neueste zuerst). */
  listPdfAttachments(): Promise<PdfAttachment[]>;
  /** Lädt einen Anhang herunter. */
  downloadAttachment(attachment: PdfAttachment): Promise<Uint8Array>;
}

export function createMailSource(settings: MailBridgeSettings): MailSource {
  return new MailBridgeSource(settings);
}

class MailBridgeSource implements MailSource {
  private readonly baseUrl: string;

  constructor(private readonly settings: MailBridgeSettings) {
    this.baseUrl = settings.url.replace(/\/+$/, '');
  }

  private headers(): Record<string, string> {
    const { user, password } = this.settings;
    const encoded = new TextEncoder().encode(`${user}:${password}`).toBase64();
    return { Authorization: `Basic ${encoded}` };
  }

  async listPdfAttachments(): Promise<PdfAttachment[]> {
    const res = await request(
      { url: `${this.baseUrl}/v1/attachments`, headers: this.headers() },
      { allowErrorStatus: true },
    );
    checkResponse(res);
    const list = (res.body as { attachments?: unknown } | null)?.attachments;
    if (!Array.isArray(list) || !list.every(isPdfAttachment)) {
      throw new Error(`Unerwartete Antwort des Mail-Dienstes: ${JSON.stringify(res.body)}`);
    }
    return list;
  }

  async downloadAttachment(attachment: PdfAttachment): Promise<Uint8Array> {
    const res = await request(
      {
        url: `${this.baseUrl}/v1/attachments/${encodeURIComponent(attachment.id)}`,
        headers: this.headers(),
        responseType: 'bytes',
      },
      { allowErrorStatus: true },
    );
    checkResponse(res, attachment);
    if (typeof res.body !== 'string') {
      throw new Error(`Anhang „${attachment.filename}“: unerwartete Antwort des Mail-Dienstes.`);
    }
    return Uint8Array.fromBase64(res.body);
  }
}

/** Wandelt Fehlerantworten des Mail-Dienstes in verständliche Meldungen um. */
function checkResponse(res: HttpResponse, attachment?: PdfAttachment): void {
  if (res.ok) return;
  const prefix = attachment ? `Anhang „${attachment.filename}“: ` : '';
  if (res.status === 401) {
    throw new Error(
      `${prefix}Die Anmeldung am E-Mail-Postfach ist fehlgeschlagen. ` +
        'Bitte Benutzername und Passwort in den Einstellungen prüfen.',
    );
  }
  if (res.status === 404) {
    throw new Error(`${prefix}Der Anhang wurde im Postfach nicht mehr gefunden.`);
  }
  // Bei responseType "bytes" ist der Body Base64-kodiert.
  let detail = res.body;
  if (attachment && typeof detail === 'string') {
    try {
      detail = JSON.parse(new TextDecoder().decode(Uint8Array.fromBase64(detail)));
    } catch {
      // Body bleibt wie er ist.
    }
  }
  const message = (detail as { error?: unknown } | null)?.error;
  throw new HttpError(
    `${prefix}Fehler des Mail-Dienstes (HTTP ${res.status})` +
      (typeof message === 'string' ? `: ${message}` : ''),
    res,
  );
}

function isPdfAttachment(value: unknown): value is PdfAttachment {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return ['id', 'from', 'subject', 'date', 'filename'].every((k) => typeof v[k] === 'string');
}
