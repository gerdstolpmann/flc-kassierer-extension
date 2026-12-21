/**
 * Zugriff auf das E-Mail-Postfach über den Dienst mail-bridge (src/mail-bridge).
 *
 * Browser-Erweiterungen können keine TCP-Verbindungen öffnen und damit IMAP
 * nicht direkt sprechen. mail-bridge liest das Postfach per IMAP und stellt
 * die PDF-Anhänge über HTTP bereit:
 *   GET /v1/attachments        → { attachments: PdfAttachment[] }
 *   GET /v1/attachments/{id}   → PDF-Datei
 */
import { base64ToBytes } from '../shared/base64';
import { request } from '../shared/http';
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
    return { Authorization: `Bearer ${this.settings.token}` };
  }

  async listPdfAttachments(): Promise<PdfAttachment[]> {
    const res = await request({ url: `${this.baseUrl}/v1/attachments`, headers: this.headers() });
    const list = (res.body as { attachments?: unknown } | null)?.attachments;
    if (!Array.isArray(list) || !list.every(isPdfAttachment)) {
      throw new Error(`Unerwartete Antwort des Mail-Dienstes: ${JSON.stringify(res.body)}`);
    }
    return list;
  }

  async downloadAttachment(attachment: PdfAttachment): Promise<Uint8Array> {
    const res = await request({
      url: `${this.baseUrl}/v1/attachments/${encodeURIComponent(attachment.id)}`,
      headers: this.headers(),
      responseType: 'bytes',
    });
    if (typeof res.body !== 'string') {
      throw new Error(`Anhang „${attachment.filename}“: unerwartete Antwort des Mail-Dienstes.`);
    }
    return base64ToBytes(res.body);
  }
}

function isPdfAttachment(value: unknown): value is PdfAttachment {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return ['id', 'from', 'subject', 'date', 'filename'].every((k) => typeof v[k] === 'string');
}
