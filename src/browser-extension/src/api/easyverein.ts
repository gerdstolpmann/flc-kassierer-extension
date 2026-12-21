/**
 * Client für die easyVerein-API (v3.0).
 * Doku: https://docs.easyverein.com/api/reference/ (siehe doc/API-Anmerkungen.md)
 *
 * Feldnamen und Werte abgeglichen mit der Python-Bibliothek python-easyverein
 * (https://github.com/waza-ari/python-easyverein, models/invoice.py und
 * modules/invoice.py): JSON-Felder in camelCase, Aufzählungswerte klein
 * geschrieben, Belegbild im Formularfeld "path".
 */
import { request } from '../shared/http';

const BASE_URL = 'https://easyverein.com/api/v3.0';

/** Name des Formularfelds für das Belegbild beim PATCH auf eine Rechnung. */
const INVOICE_FILE_FIELD = 'path';

export class EasyVereinClient {
  constructor(private readonly token: string) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.token}`, ...extra };
  }

  /**
   * Legt einen Rechnungsentwurf (Ausgabe) ohne Belegbild an und gibt die ID zurück.
   *
   * Die API verlangt auch für Entwürfe einen Gesamtbetrag, eine Beschreibung
   * oder Rechnungspositionen sowie einen Empfänger oder eine verknüpfte
   * Adresse. Betrag und Empfänger trägt der Kassierer später in easyVerein ein.
   */
  async createExpenseDraft(description: string): Promise<number> {
    const res = await request({
      url: `${BASE_URL}/invoice`,
      method: 'POST',
      headers: this.headers(),
      // Unbekannte Felder ignoriert die API stillschweigend; daher camelCase beachten.
      body: {
        kind: 'json',
        value: {
          isDraft: true,
          isReceipt: true,
          kind: 'expense',
          totalPrice: 0,
          receiver: '',
          description,
        },
      },
    });
    const id = (res.body as { id?: unknown } | null)?.id;
    if (res.status !== 201 || typeof id !== 'number') {
      throw new Error(
        `Unerwartete Antwort beim Anlegen der Rechnung (HTTP ${res.status}): ` +
          JSON.stringify(res.body),
      );
    }
    return id;
  }

  /** Lädt das Belegbild zu einer bestehenden Rechnung hoch. */
  async uploadInvoiceFile(invoiceId: number, filename: string, pdf: Uint8Array): Promise<void> {
    await request({
      url: `${BASE_URL}/invoice/${invoiceId}`,
      method: 'PATCH',
      headers: this.headers({
        'Content-Disposition': `name="file"; filename="${asciiFilename(filename)}"`,
      }),
      body: {
        kind: 'multipart',
        parts: [
          {
            name: INVOICE_FILE_FIELD,
            filename,
            contentType: 'application/pdf',
            base64: pdf.toBase64(),
          },
        ],
      },
    });
  }

  /** Rechnungsentwurf anlegen und PDF anhängen. Gibt die Rechnungs-ID zurück. */
  async uploadExpenseDraft(description: string, filename: string, pdf: Uint8Array): Promise<number> {
    const id = await this.createExpenseDraft(description);
    await this.uploadInvoiceFile(id, filename, pdf);
    return id;
  }
}

/**
 * Dateiname für den Content-Disposition-Header: HTTP-Header dürfen nur
 * ISO-8859-1 enthalten. Der vollständige Name steht im Multipart-Teil.
 */
function asciiFilename(filename: string): string {
  return filename.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'beleg.pdf';
}
