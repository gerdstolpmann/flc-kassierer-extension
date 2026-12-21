/**
 * Zugriff auf das E-Mail-Postfach.
 *
 * ACHTUNG: Browser-Erweiterungen können keine TCP-Verbindungen öffnen und
 * damit IMAP nicht direkt sprechen. Für die Umsetzung wird ein HTTP-Zugang
 * zum Postfach benötigt, z.B.
 *  - ein kleiner IMAP→HTTP-Proxy (lokal oder auf einem Server),
 *  - JMAP, falls der Mail-Anbieter es unterstützt,
 *  - die HTTP-API des Mail-Anbieters.
 * Der gewählte Host muss dann in src/shared/hosts.ts eingetragen werden.
 *
 * Diese Datei definiert die Schnittstelle, die die Seite
 * "E-Mail-Rechnungen hochladen" verwendet.
 */
import type { ImapSettings } from '../shared/settings';

export interface PdfAttachment {
  /** Eindeutige Kennung (z.B. UID der Nachricht + Teilenummer). */
  id: string;
  from: string;
  subject: string;
  filename: string;
}

export interface MailSource {
  /** Liefert alle PDF-Anhänge der Nachrichten in der Inbox. */
  listPdfAttachments(): Promise<PdfAttachment[]>;
  /** Lädt einen Anhang herunter. */
  downloadAttachment(attachment: PdfAttachment): Promise<Uint8Array>;
}

export function createMailSource(settings: ImapSettings): MailSource {
  return new UnimplementedMailSource(settings);
}

class UnimplementedMailSource implements MailSource {
  constructor(private readonly settings: ImapSettings) {}

  async listPdfAttachments(): Promise<PdfAttachment[]> {
    throw new Error(
      `Postfach ${this.settings.user}@${this.settings.host} kann nicht gelesen werden: ` +
        'Der Mail-Zugriff ist noch nicht implementiert (siehe src/api/mail.ts).',
    );
  }

  async downloadAttachment(): Promise<Uint8Array> {
    throw new Error('Der Mail-Zugriff ist noch nicht implementiert (siehe src/api/mail.ts).');
  }
}
