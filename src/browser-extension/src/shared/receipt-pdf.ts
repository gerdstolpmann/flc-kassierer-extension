/**
 * Belegerzeugung (siehe doc/Belegerzeugung.md): Inhalt im Markdown-Format
 * wird mit pdfmake als A4-PDF gesetzt; ein hochgeladener PDF-Briefbogen
 * wird mit pdf-lib unter jede Seite gelegt.
 */
import MarkdownIt from 'markdown-it';
type Token = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number];
import { PDFDocument } from 'pdf-lib';
import pdfMake from 'pdfmake/build/pdfmake';
import vfs from 'pdfmake/build/vfs_fonts';
import type { Content, ContentText, TDocumentDefinitions } from 'pdfmake/interfaces';

pdfMake.addVirtualFileSystem(vfs);

/** A4 in Punkt (1/72 Zoll). */
const A4: [number, number] = [595.28, 841.89];
const POINTS_PER_CM = 72 / 2.54;

/** Ränder des Textbereichs in cm. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ReceiptPdfInput {
  markdown: string;
  margins: Margins;
  /** Briefbogen (PDF); seine erste Seite wird unter jede Seite gelegt. */
  letterhead?: Uint8Array;
}

/** Erzeugt das PDF. */
export async function buildReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const m = input.margins;
  const doc: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [m.left, m.top, m.right, m.bottom].map((cm) => cm * POINTS_PER_CM) as [number, number, number, number],
    content: markdownToContent(input.markdown, A4[0] - (m.left + m.right) * POINTS_PER_CM),
    defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.2 },
    styles: {
      h1: { fontSize: 18, bold: true, margin: [0, 0, 0, 10] },
      h2: { fontSize: 14, bold: true, margin: [0, 8, 0, 6] },
      h3: { fontSize: 12, bold: true, margin: [0, 6, 0, 4] },
      h4: { fontSize: 10.5, bold: true, margin: [0, 4, 0, 2] },
      h5: { fontSize: 10.5, bold: true, italics: true, margin: [0, 4, 0, 2] },
      h6: { fontSize: 10.5, italics: true, margin: [0, 4, 0, 2] },
      code: { fontSize: 9.5, preserveLeadingSpaces: true, color: '#333333' },
      quote: { italics: true, color: '#444444' },
      th: { bold: true },
    },
  };
  const body = await pdfMake.createPdf(doc).getBuffer();
  if (!input.letterhead) return new Uint8Array(body);

  const content = await PDFDocument.load(body);
  const out = await PDFDocument.create();
  const [background] = await out.embedPdf(input.letterhead, [0]);
  const pages = await out.embedPdf(content, content.getPageIndices());
  for (const p of pages) {
    const page = out.addPage(A4);
    page.drawPage(background!, { x: 0, y: 0, width: A4[0], height: A4[1] });
    page.drawPage(p);
  }
  return out.save();
}

/** Prüft, ob die Datei ein lesbares PDF ist; liefert die Seitenzahl. */
export async function checkPdf(bytes: Uint8Array): Promise<number> {
  return (await PDFDocument.load(bytes)).getPageCount();
}

// ---------------------------------------------------------------------------
// Markdown → pdfmake

/** Weiche Zeilenumbrüche (einfaches Enter) bleiben Zeilenumbrüche. */
const md = new MarkdownIt({ html: false, linkify: false, breaks: true });

interface InlineStyle {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  link?: string;
}

type Inline = string | ContentText;

/** Inhalt eines Inline-Tokens (fett, kursiv, durchgestrichen, Code, Links). */
function inline(tokens: Token[] | null): Inline[] {
  const out: Inline[] = [];
  const stack: InlineStyle[] = [{}];
  const top = () => stack[stack.length - 1]!;
  const push = (patch: InlineStyle) => stack.push({ ...top(), ...patch });
  const text = (value: string) => {
    const s = top();
    if (!s.bold && !s.italics && !s.strike && !s.link) {
      out.push(value);
      return;
    }
    const t: ContentText = { text: value };
    if (s.bold) t.bold = true;
    if (s.italics) t.italics = true;
    if (s.strike) t.decoration = 'lineThrough';
    if (s.link) Object.assign(t, { link: s.link, color: '#1f4fbf', decoration: 'underline' });
    out.push(t);
  };
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong_open': push({ bold: true }); break;
      case 'em_open': push({ italics: true }); break;
      case 's_open': push({ strike: true }); break;
      case 'link_open': { const href = t.attrGet('href'); push({ link: href == null ? undefined : String(href) }); break; }
      case 'strong_close': case 'em_close': case 's_close': case 'link_close':
        if (stack.length > 1) stack.pop();
        break;
      case 'softbreak': case 'hardbreak': text('\n'); break;
      case 'text': case 'code_inline': text(t.content); break;
      case 'image': text(t.content || String(t.attrGet('alt') ?? '')); break;
      default: if (t.content) text(t.content);
    }
  }
  return out;
}

/** Baut aus den Block-Tokens die pdfmake-Inhalte. */
export function markdownToContent(source: string, contentWidth: number): Content[] {
  const tokens = md.parse(source, {});
  let i = 0;

  function blocks(until?: string): Content[] {
    const out: Content[] = [];
    while (i < tokens.length) {
      const t = tokens[i]!;
      if (until && t.type === until) {
        i++;
        return out;
      }
      i++;
      switch (t.type) {
        case 'heading_open':
          out.push({ text: inline(tokens[i]!.children), style: t.tag });
          i += 2;
          break;
        case 'paragraph_open': {
          const text = inline(tokens[i]!.children);
          i += 2;
          // In engen Listen (t.hidden) ohne Abstand nach dem Absatz.
          out.push(t.hidden ? { text } : { text, margin: [0, 0, 0, 8] });
          break;
        }
        case 'bullet_list_open':
          out.push({ ul: listItems('bullet_list_close'), margin: [0, 0, 0, 8] });
          break;
        case 'ordered_list_open': {
          const start = Number(t.attrGet('start') ?? 1);
          out.push({ ol: listItems('ordered_list_close'), start, margin: [0, 0, 0, 8] });
          break;
        }
        case 'blockquote_open':
          out.push({ stack: blocks('blockquote_close'), style: 'quote', margin: [12, 0, 0, 8] });
          break;
        case 'hr':
          out.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentWidth, y2: 0, lineWidth: 0.5, lineColor: '#999999' }], margin: [0, 4, 0, 10] });
          break;
        case 'fence': case 'code_block':
          out.push({ text: t.content.replace(/\n$/, ''), style: 'code', margin: [0, 0, 0, 8] });
          break;
        case 'table_open':
          out.push(table());
          break;
        default:
          break;
      }
    }
    return out;
  }

  function listItems(close: string): Content[] {
    const items: Content[] = [];
    while (i < tokens.length && tokens[i]!.type !== close) {
      if (tokens[i]!.type === 'list_item_open') {
        i++;
        const content = blocks('list_item_close');
        items.push(content.length === 1 ? content[0]! : { stack: content });
      } else {
        i++;
      }
    }
    i++;
    return items;
  }

  function table(): Content {
    const body: Content[][] = [];
    const alignments: ('left' | 'center' | 'right')[] = [];
    let row: Content[] | undefined;
    let header = 0;
    while (i < tokens.length && tokens[i]!.type !== 'table_close') {
      const t = tokens[i]!;
      i++;
      if (t.type === 'tr_open') row = [];
      else if (t.type === 'tr_close' && row) {
        body.push(row);
        row = undefined;
      } else if (t.type === 'thead_close') header = body.length;
      else if ((t.type === 'th_open' || t.type === 'td_open') && row) {
        const style = String(t.attrGet('style') ?? '');
        const alignment = style.includes('right') ? 'right' : style.includes('center') ? 'center' : 'left';
        if (body.length === 0) alignments.push(alignment);
        row.push({ text: inline(tokens[i]!.children), alignment, ...(t.type === 'th_open' ? { style: 'th' } : {}) });
        i += 2;
      }
    }
    i++;
    const columns = Math.max(1, ...body.map((r) => r.length));
    for (const r of body) while (r.length < columns) r.push('');
    // Linksbündige Spalten teilen sich den Platz, die übrigen (Zahlen) so breit wie nötig.
    const widths = Array.from({ length: columns }, (_, c) => ((alignments[c] ?? 'left') === 'left' ? '*' : 'auto'));
    return { table: { headerRows: header, widths, body }, layout: 'lightHorizontalLines', margin: [0, 2, 0, 10] };
  }

  return blocks();
}
