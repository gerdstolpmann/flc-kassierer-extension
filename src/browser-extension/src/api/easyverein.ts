/**
 * Client für die easyVerein-API (v3.0).
 * Doku: https://docs.easyverein.com/api/reference/ (siehe doc/API-Anmerkungen.md)
 */
import { bytesToBase64 } from '../shared/base64';
import { request } from '../shared/http';

const BASE_URL = 'https://easyverein.com/api/v3.0';

/**
 * Name des Formularfelds für das Belegbild beim PATCH auf eine Rechnung.
 * TODO: gegen die easyVerein-Dokumentation prüfen.
 */
const INVOICE_FILE_FIELD = 'file';

export class EasyVereinClient {
  constructor(private readonly token: string) {}

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.token}`, ...extra };
  }

  /** Legt einen Rechnungsentwurf (Ausgabe) ohne Belegbild an und gibt die ID zurück. */
  async createExpenseDraft(): Promise<number> {
    const res = await request({
      url: `${BASE_URL}/invoice`,
      method: 'POST',
      headers: this.headers(),
      // Feldnamen gemäß doc/Spezifikation.md.
      // TODO: gegen die easyVerein-Dokumentation prüfen (ggf. camelCase).
      body: { kind: 'json', value: { is_draft: true, is_receipt: true, kind: 'Expense' } },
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
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
      }),
      body: {
        kind: 'multipart',
        parts: [
          {
            name: INVOICE_FILE_FIELD,
            filename,
            contentType: 'application/pdf',
            base64: bytesToBase64(pdf),
          },
        ],
      },
    });
  }

  /** Rechnungsentwurf anlegen und PDF anhängen. Gibt die Rechnungs-ID zurück. */
  async uploadExpenseDraft(filename: string, pdf: Uint8Array): Promise<number> {
    const id = await this.createExpenseDraft();
    await this.uploadInvoiceFile(id, filename, pdf);
    return id;
  }
}
