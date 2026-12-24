/**
 * Fasst SumUp-Verkäufe zu Umsatzzeilen zusammen (siehe Spezifikation,
 * Unterseite "SumUp-Umsätze"):
 *  - Katalogprodukte (Typ CATALOG) je Produkt, Preis und Tag,
 *  - alle anderen Zeilen (CUSTOM, FEE, DEPOSIT, …) einzeln.
 * Rückerstattungen, Barzahlungen und Verkäufe in fremder Währung werden
 * ausgelassen und als Warnung gemeldet.
 */
import { toCentsScaled, type Sale, type SaleItem } from '../../api/sumup';
import { berlinDate } from '../../shared/dates';

/** Ein Sale-Item, das in eine Umsatzzeile eingeflossen ist. */
export interface SourceItem {
  saleId: string;
  itemId: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
}

export interface SalesRow {
  /** Datum (YYYY-MM-DD, deutsche Zeit) des Verkaufsabschlusses. */
  date: string;
  /** Produktname bzw. freier Text aus SumUp. */
  name: string;
  /** SumUp-Typ der Zeile (CATALOG, CUSTOM, …). */
  type: string;
  quantity: number;
  /** Einzelpreis in Cent (ohne Rabatte). */
  unitCents: number;
  /** Gesamtbetrag in Cent (nach Rabatten). */
  totalCents: number;
  items: SourceItem[];
}

export interface Aggregation {
  rows: SalesRow[];
  warnings: string[];
}

export function aggregateSales(sales: Sale[]): Aggregation {
  const rows: SalesRow[] = [];
  const catalog = new Map<string, SalesRow>();
  const refunds: Sale[] = [];
  const cash: Sale[] = [];
  const foreign: Sale[] = [];
  const cartDiscounts: Sale[] = [];
  const otherTypes = new Map<string, number>();

  for (const sale of sales) {
    if (sale.currency?.code !== 'EUR') {
      foreign.push(sale);
      continue;
    }
    if (isRefund(sale)) {
      refunds.push(sale);
      continue;
    }
    if (sale.payments?.some((p) => p.method === 'cash')) {
      cash.push(sale);
      continue;
    }
    if ((sale.price?.cart_discounts?.length ?? 0) > 0) cartDiscounts.push(sale);
    const date = berlinDate(sale.closed_at || sale.created_at);
    const scale = sale.currency.scale;
    for (const item of sale.items) {
      const source: SourceItem = {
        saleId: sale.id,
        itemId: item.id,
        quantity: item.quantity,
        unitCents: toCentsScaled(item.price.unit_amount, scale),
        totalCents: toCentsScaled(item.price.total_gross_amount_final ?? item.price.total_gross_amount, scale),
      };
      if (item.type === 'CATALOG') {
        const key = [date, feature(item, 'item_id') ?? '', feature(item, 'variant_id') ?? '', displayName(item), source.unitCents].join('\u0000');
        let row = catalog.get(key);
        if (!row) {
          row = { date, name: displayName(item), type: item.type, quantity: 0, unitCents: source.unitCents, totalCents: 0, items: [] };
          catalog.set(key, row);
          rows.push(row);
        }
        row.quantity += source.quantity;
        row.totalCents += source.totalCents;
        row.items.push(source);
      } else {
        if (item.type !== 'CUSTOM') otherTypes.set(item.type, (otherTypes.get(item.type) ?? 0) + 1);
        rows.push({
          date,
          name: displayName(item),
          type: item.type,
          quantity: source.quantity,
          unitCents: source.unitCents,
          totalCents: source.totalCents,
          items: [source],
        });
      }
    }
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'de'));
  const warnings: string[] = [];
  if (refunds.length > 0) {
    warnings.push(`${refunds.length} Rückerstattungen wurden ignoriert (${saleList(refunds)}). Bitte von Hand buchen.`);
  }
  if (cash.length > 0) {
    warnings.push(`${cash.length} Barzahlungen wurden ignoriert (${saleList(cash)}).`);
  }
  if (foreign.length > 0) {
    warnings.push(`${foreign.length} Verkäufe in fremder Währung wurden ignoriert (${saleList(foreign)}).`);
  }
  if (cartDiscounts.length > 0) {
    warnings.push(
      `${cartDiscounts.length} Verkäufe haben einen Rabatt auf den ganzen Warenkorb (${saleList(cartDiscounts)}); dieser ist in den Zeilen nicht berücksichtigt.`,
    );
  }
  for (const [type, count] of otherTypes) {
    warnings.push(`${count} Zeilen vom Typ ${type} werden einzeln dargestellt; bitte prüfen.`);
  }
  return { rows, warnings };
}

/** Rückerstattungen sind eigene Verkäufe mit negativem Betrag. */
function isRefund(sale: Sale): boolean {
  return (sale.price?.gross_amount ?? 0) < 0 || sale.payments?.some((p) => p.type !== undefined && p.type !== 'purchase');
}

function feature(item: SaleItem, name: string): string | undefined {
  return item.features?.find((f) => f.name === name)?.value;
}

/** Name, bei Varianten ergänzt um den Variantennamen. */
function displayName(item: SaleItem): string {
  const name = item.name.trim();
  const variant = feature(item, 'variant_name')?.trim();
  return variant && !name.includes(variant) ? `${name} (${variant})` : name;
}

function saleList(sales: Sale[]): string {
  const shown = sales.slice(0, 5).map((s) => `${s.id} vom ${formatDate(berlinDate(s.closed_at || s.created_at))}`);
  return shown.join(', ') + (sales.length > 5 ? ', …' : '');
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

/**
 * Referenznummer "SumUp-<hash>" mit 12 Zeichen A-Z/0-9. In den Hash gehen die
 * SumUp-IDs der enthaltenen Zeilen ein (Verkauf und Zeile), damit sie stabil
 * bleibt, auch wenn der Buchungstext geändert wird, und gleichartige Zeilen
 * eines Tages unterschiedliche Nummern bekommen.
 */
export async function refNumber(row: SalesRow): Promise<string> {
  const keys = row.items.map((i) => `${i.saleId}/${i.itemId}`).sort();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(keys.join('\n'))));
  let n = 0n;
  for (const b of digest.slice(0, 8)) n = (n << 8n) | BigInt(b);
  return `SumUp-${(n % 36n ** 12n).toString(36).toUpperCase().padStart(12, '0')}`;
}
