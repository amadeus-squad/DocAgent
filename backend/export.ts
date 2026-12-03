import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  Document as DocxDocument, Packer, Paragraph, HeadingLevel, TextRun,
  Table, TableRow, TableCell, WidthType, BorderStyle,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import PDFDocument from 'pdfkit';

export const exportExtensions = [
  'pdf', 'docx', 'doc', 'txt', 'md', 'xlsx', 'xls', 'csv',
  'pptx', 'ppt', 'odt', 'ods', 'rtf', 'html', 'htm', 'xml',
] as const;
export type ExportFormat = typeof exportExtensions[number];

export interface ExportResult {
  /** Extension actually produced; legacy .doc/.ppt are upgraded to .docx/.pptx. */
  format: string;
  filename: string;
  mime: string;
  data: Buffer;
  converted: boolean;
}

const fonts = resolve(import.meta.dirname, 'assets/fonts');
const pdfFont = resolve(fonts, 'DejaVuSans.ttf');

function cleanFormat(format: string): ExportFormat {
  const value = format.trim().toLowerCase().replace(/^\./, '');
  if (!(exportExtensions as readonly string[]).includes(value)) throw new Error('UNSUPPORTED_EXPORT');
  return value as ExportFormat;
}

function safeName(title: string) {
  return title.normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'document';
}

function xmlEscape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function htmlEscape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function lines(content: string) {
  return content.replace(/\r\n?/g, '\n').split('\n');
}

function heading(line: string): { level: number; text: string } | null {
  const match = /^(#{1,6})\s+(.+)$/.exec(line);
  if (!match) return null;
  return { level: match[1].length, text: match[2] };
}

function bullet(line: string): string | null {
  const match = /^\s*[-*•]\s+(.+)$/.exec(line);
  return match ? match[1] : null;
}

/* -------------------------------------------------------------------------- */
/* Structured blocks                                                          */
/* -------------------------------------------------------------------------- */

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string; ordered: boolean; depth: number }
  | { type: 'table'; header: string[]; rows: string[][] };

function tableCells(line: string): string[] | null {
  const value = line.trim();
  if (!value.includes('|')) return null;
  let body = value;
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  const cells = body.split(/(?<!\\)\|/).map(cell => cell.replace(/\\\|/g, '|').trim());
  return cells.length > 1 ? cells : null;
}

function separatorRow(cells: string[] | null): boolean {
  return Boolean(cells?.length) && cells!.every(cell => /^:?-{1,}:?$/.test(cell));
}

function normaliseRow(row: string[], width: number): string[] {
  return [...row.slice(0, width), ...Array(Math.max(0, width - row.length)).fill('')];
}

/**
 * Split the stored Markdown-like text into renderable blocks. Pipe tables are
 * recognised only when followed by a Markdown separator row, so ordinary prose
 * containing a vertical bar is never turned into a table by accident.
 */
function markdownBlocks(content: string): Block[] {
  const source = lines(content);
  const blocks: Block[] = [];
  for (let index = 0; index < source.length; index++) {
    const line = source[index];
    const row = tableCells(line);
    const separator = tableCells(source[index + 1] || '');
    if (row && separator && row.length === separator.length && separatorRow(separator)) {
      const collected: string[][] = [];
      let cursor = index + 2;
      while (cursor < source.length) {
        const next = tableCells(source[cursor]);
        if (!next) break;
        if (!separatorRow(next)) collected.push(next);
        cursor++;
      }
      const width = Math.max(row.length, ...collected.map(item => item.length));
      blocks.push({
        type: 'table',
        header: normaliseRow(row, width),
        rows: collected.map(item => normaliseRow(item, width)),
      });
      index = cursor - 1;
      continue;
    }

    const h = heading(line);
    if (h) { blocks.push({ type: 'heading', level: h.level, text: h.text }); continue; }

    const indent = /^(\s*)/.exec(line)?.[1].length || 0;
    const b = bullet(line);
    if (b) { blocks.push({ type: 'bullet', text: b, ordered: false, depth: Math.min(3, Math.floor(indent / 2)) }); continue; }

    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (ordered) {
      blocks.push({ type: 'bullet', text: ordered[1], ordered: true, depth: Math.min(3, Math.floor(indent / 2)) });
      continue;
    }

    if (line.trim()) blocks.push({ type: 'paragraph', text: line.trim() });
  }
  return blocks;
}

/* -------------------------------------------------------------------------- */
/* Text-based formats                                                         */
/* -------------------------------------------------------------------------- */

function textFile(content: string) {
  return Buffer.from(content, 'utf8');
}

function markdownFile(title: string, content: string) {
  return Buffer.from(content.trimStart().startsWith('#') ? content : `# ${title}\n\n${content}`, 'utf8');
}

function csvFile(content: string) {
  // Spreadsheet imports are stored as "## Sheet" blocks; export the first one.
  const match = /^##\s+[^\n]+\n+([\s\S]*)$/m.exec(content);
  const body = match ? match[1].trim() : content;
  return Buffer.from(`\ufeff${body}`, 'utf8');
}

function htmlFile(title: string, content: string) {
  const body: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (list) body.push(`</${list}>`);
    list = null;
  };
  for (const block of markdownBlocks(content)) {
    if (block.type === 'bullet') {
      const tag = block.ordered ? 'ol' : 'ul';
      if (list !== tag) { closeList(); body.push(`<${tag}>`); list = tag; }
      body.push(`<li>${htmlEscape(block.text)}</li>`);
      continue;
    }
    closeList();
    if (block.type === 'heading') {
      body.push(`<h${block.level}>${htmlEscape(block.text)}</h${block.level}>`);
    } else if (block.type === 'table') {
      const head = block.header.map(cell => `<th>${htmlEscape(cell)}</th>`).join('');
      const rows = block.rows.map(row => `<tr>${row.map(cell => `<td>${htmlEscape(cell)}</td>`).join('')}</tr>`).join('\n');
      body.push(`<table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table>`);
    } else {
      body.push(`<p>${htmlEscape(block.text)}</p>`);
    }
  }
  closeList();
  return Buffer.from(`<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlEscape(title)}</title>
<style>
body{max-width:52rem;margin:3rem auto;padding:0 1.25rem;font:18px/1.75 Georgia,serif;color:#1f2a26;background:#fffdf9}
h1,h2,h3,h4,h5,h6{font-family:system-ui,sans-serif;line-height:1.25;color:#12352a}
p{margin:0 0 1rem}
li{margin:.35rem 0 .35rem 1.4rem}
table{width:100%;margin:1.2rem 0;border-collapse:collapse;font:16px/1.5 system-ui,sans-serif}
th,td{padding:.55rem .7rem;border:1px solid #d5c6b0;text-align:start;vertical-align:top}
th{background:#f4e7cc;color:#12352a;font-weight:700}
tbody tr:nth-child(even){background:#faf5eb}
</style>
</head>
<body>
<h1>${htmlEscape(title)}</h1>
${body.join('\n')}
</body>
</html>
`, 'utf8');
}

function xmlFile(title: string, content: string) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<document>
  <title>${xmlEscape(title)}</title>
  <content>${xmlEscape(content)}</content>
</document>
`, 'utf8');
}

function rtfUnicode(value: string) {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (char === '\\' || char === '{' || char === '}') out += `\\${char}`;
    else if (char === '\t') out += '\\tab ';
    else if (code >= 0x20 && code <= 0x7e) out += char;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      const offset = code - 0x10000;
      const high = 0xd800 + (offset >> 10);
      const low = 0xdc00 + (offset & 0x3ff);
      out += `\\u${high - 65536}?\\u${low - 65536}?`;
    }
  }
  return out;
}

function rtfFile(title: string, content: string) {
  const body = lines(content).map(line => {
    const h = heading(line);
    if (h) return `\\pard\\sa120\\b\\fs${Math.max(24, 40 - h.level * 3)} ${rtfUnicode(h.text)}\\b0\\fs22\\par`;
    const b = bullet(line);
    return `\\pard\\sa80 ${rtfUnicode(b ? `• ${b}` : line)}\\par`;
  }).join('\n');
  return Buffer.from(`{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1
{\\fonttbl{\\f0\\fnil\\fcharset0 DejaVu Sans;}}
{\\colortbl;\\red18\\green53\\blue42;\\red111\\green106\\blue96;}
\\viewkind4\\pard\\f0\\fs34\\cf1\\sa180 ${rtfUnicode(title)}\\par
\\pard\\fs22\\cf2
${body}
}`, 'utf8');
}

/* -------------------------------------------------------------------------- */
/* OpenDocument text                                                          */
/* -------------------------------------------------------------------------- */

function odtCell(value: string, header: boolean) {
  const style = header ? 'DocAgentTable.Header' : 'DocAgentTable.Cell';
  return `<table:table-cell table:style-name="${style}" office:value-type="string"><text:p>${xmlEscape(value)}</text:p></table:table-cell>`;
}

function odtBlockContent(content: string) {
  return markdownBlocks(content).map(block => {
    if (block.type === 'heading') {
      return `<text:h text:outline-level="${block.level}">${xmlEscape(block.text)}</text:h>`;
    }
    if (block.type === 'bullet') {
      return `<text:p text:style-name="Bullet">• ${xmlEscape(block.text)}</text:p>`;
    }
    if (block.type === 'table') {
      const header = `<table:table-row>${block.header.map(cell => odtCell(cell, true)).join('')}</table:table-row>`;
      const rows = block.rows.map(row => `<table:table-row>${row.map(cell => odtCell(cell, false)).join('')}</table:table-row>`).join('\n');
      return `<table:table table:name="DocAgentTable" table:style-name="DocAgentTable">\n${header}\n${rows}\n</table:table>`;
    }
    return `<text:p>${xmlEscape(block.text)}</text:p>`;
  }).join('\n');
}

async function odtFile(title: string, content: string) {
  const zip = new JSZip();
  // The mimetype entry must be first and stored without compression.
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`);
  zip.file('styles.xml', `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3">
  <office:styles>
    <style:style style:name="Standard" style:family="paragraph" style:class="text">
      <style:text-properties fo:font-family="'DejaVu Sans'" fo:font-size="11pt"/>
    </style:style>
    <style:style style:name="Bullet" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-left="0.6cm" fo:text-indent="-0.3cm"/>
    </style:style>
    <style:style style:name="DocAgentTable" style:family="table">
      <style:table-properties style:width="17cm" table:align="margins"/>
    </style:style>
    <style:style style:name="DocAgentTable.Header" style:family="table-cell">
      <style:table-cell-properties fo:padding="0.12cm" fo:border="0.5pt solid #d5c6b0" fo:background-color="#f4e7cc"/>
    </style:style>
    <style:style style:name="DocAgentTable.Cell" style:family="table-cell">
      <style:table-cell-properties fo:padding="0.12cm" fo:border="0.5pt solid #d5c6b0"/>
    </style:style>
  </office:styles>
</office:document-styles>`);
  zip.file('content.xml', `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.3">
  <office:body>
    <office:text>
      <text:h text:outline-level="1">${xmlEscape(title)}</text:h>
      ${odtBlockContent(content)}
    </office:text>
  </office:body>
</office:document-content>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/* -------------------------------------------------------------------------- */
/* Office Open XML / spreadsheets                                             */
/* -------------------------------------------------------------------------- */

function docxRuns(value: string): TextRun[] {
  const runs: TextRun[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > last) runs.push(new TextRun(value.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith('**')) runs.push(new TextRun({ text: token.slice(2, -2), bold: true }));
    else if (token.startsWith('*')) runs.push(new TextRun({ text: token.slice(1, -1), italics: true }));
    else runs.push(new TextRun({ text: token.slice(1, -1), font: 'DejaVu Sans Mono' }));
    last = match.index + token.length;
  }
  if (last < value.length) runs.push(new TextRun(value.slice(last)));
  return runs.length ? runs : [new TextRun('')];
}

function docxTable(header: string[], rows: string[][]) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'D5C6B0' };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: border, bottom: border, left: border, right: border,
      insideHorizontal: border, insideVertical: border,
    },
    rows: [header, ...rows].map((cells, rowIndex) => new TableRow({
      tableHeader: rowIndex === 0,
      children: cells.map(cell => new TableCell({
        shading: rowIndex === 0 ? { fill: 'F4E7CC' } : undefined,
        children: [new Paragraph({
          children: rowIndex === 0
            ? [new TextRun({ text: cell, bold: true })]
            : docxRuns(cell),
          spacing: { before: 40, after: 40 },
        })],
      })),
    })),
  });
}

async function docxFile(title: string, content: string) {
  const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
  const children: (Paragraph | Table)[] = [
    new Paragraph({ children: docxRuns(title), heading: HeadingLevel.TITLE }),
    ...markdownBlocks(content).map(block => {
      if (block.type === 'heading') {
        return new Paragraph({ children: docxRuns(block.text), heading: levels[block.level - 1] });
      }
      if (block.type === 'bullet') {
        return new Paragraph({
          children: docxRuns(block.text),
          bullet: { level: block.depth },
          spacing: { after: 60 },
        });
      }
      if (block.type === 'table') return docxTable(block.header, block.rows);
      return new Paragraph({ children: docxRuns(block.text), spacing: { after: 120 } });
    }),
  ];
  const document = new DocxDocument({
    creator: 'DocAgent',
    title,
    description: 'Document exporté depuis DocAgent',
    styles: {
      default: {
        document: {
          run: { font: 'DejaVu Sans', size: 24, color: '24332D' },
          paragraph: { spacing: { line: 300, after: 100 } },
        },
      },
    },
    sections: [{ properties: {}, children }],
  });
  return Packer.toBuffer(document);
}

function sheetName(value: string, used: Set<string>) {
  let name = value.replace(/[\[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Feuille';
  let candidate = name, index = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${index++}`;
    candidate = `${name.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function headingBlocks(content: string) {
  const blocks: { name: string; body: string }[] = [];
  let current: { name: string; body: string[] } | null = null;
  for (const line of lines(content)) {
    const match = /^##\s+(.+)$/.exec(line);
    if (match) {
      if (current && current.body.join('\n').trim()) {
        blocks.push({ name: current.name, body: current.body.join('\n').trim() });
      }
      current = { name: match[1].trim(), body: [] };
    } else if (current) {
      current.body.push(line);
    }
  }
  if (current && current.body.join('\n').trim()) {
    blocks.push({ name: current.name, body: current.body.join('\n').trim() });
  }
  return blocks;
}

function spreadsheetSheets(title: string, content: string) {
  const blocks = headingBlocks(content).map(block => ({ name: block.name, body: block.body }));
  if (!blocks.length) blocks.push({ name: title, body: content });
  return blocks;
}

function workbookBuffer(title: string, content: string, bookType: 'xlsx' | 'biff8' | 'ods') {
  const workbook = XLSX.utils.book_new();
  const used = new Set<string>();
  for (const block of spreadsheetSheets(title, content)) {
    let sheet: XLSX.WorkSheet;
    try {
      const parsed = XLSX.read(block.body, { type: 'string', raw: true, dense: false });
      sheet = parsed.Sheets[parsed.SheetNames[0]];
    } catch {
      sheet = XLSX.utils.aoa_to_sheet(lines(block.body).map(line => [line]));
    }
    if (!sheet) sheet = XLSX.utils.aoa_to_sheet([['']]);
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName(block.name, used));
  }
  return XLSX.write(workbook, { type: 'buffer', bookType }) as Buffer;
}

/* -------------------------------------------------------------------------- */
/* Presentations                                                              */
/* -------------------------------------------------------------------------- */

function slideBlocks(title: string, content: string) {
  const blocks: { title: string; body: string }[] = [];
  const all = lines(content).filter(line => line.trim());
  const size = 10;
  for (let i = 0; i < all.length; i += size) {
    blocks.push({ title: i === 0 ? title : `${title} (${Math.floor(i / size) + 1})`, body: all.slice(i, i + size).join('\n') });
  }
  if (!blocks.length) blocks.push({ title, body: '' });
  return blocks;
}

async function pptxFile(title: string, content: string) {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'DocAgent';
  pptx.company = 'DocAgent';
  pptx.subject = title;
  pptx.title = title;
  const structured = headingBlocks(content);
  if (!structured.length) {
    const first = pptx.addSlide();
    first.background = { color: '12352A' };
    first.addText(title, {
      x: 0.7, y: 2.2, w: 11.9, h: 1.5, fontSize: 34, bold: true, color: 'F8F1E6',
      fontFace: 'Georgia', align: 'left', valign: 'middle',
    });
    first.addText('Document exporté depuis DocAgent', {
      x: 0.7, y: 3.9, w: 11.9, h: 0.5, fontSize: 13, color: 'CBB27C', fontFace: 'Calibri',
    });
  }
  const blocks = structured.length ? structured.map(block => ({ title: block.name, body: block.body })) : slideBlocks(title, content);
  for (const block of blocks) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFDF9' };
    slide.addText(block.title.slice(0, 120), {
      x: 0.6, y: 0.35, w: 12.1, h: 0.85, fontSize: 25, bold: true, color: '12352A',
      fontFace: 'Georgia', align: 'left', valign: 'middle',
    });
    slide.addShape('line', { x: 0.65, y: 1.22, w: 3.2, h: 0, line: { color: 'C79A43', width: 2 } });
    slide.addText(block.body.slice(0, 1800), {
      x: 0.65, y: 1.5, w: 12, h: 5.6, fontSize: 16, color: '26332E', fontFace: 'Calibri',
      align: 'left', valign: 'top', breakLine: false, fit: 'shrink',
    });
  }
  return Buffer.from(await pptx.write({ outputType: 'nodebuffer' }) as Buffer);
}

/* -------------------------------------------------------------------------- */
/* PDF                                                                        */
/* -------------------------------------------------------------------------- */

function rtl(value: string) {
  return /[\u0590-\u08ff]/.test(value);
}

async function pdfFile(title: string, content: string) {
  const pdf = new PDFDocument({
    size: 'A4', margins: { top: 56, bottom: 56, left: 56, right: 56 },
    info: { Title: title, Author: 'DocAgent', Creator: 'DocAgent' },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolveBuffer, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolveBuffer(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  if (existsSync(pdfFont)) pdf.font(pdfFont);
  pdf.fontSize(23).fillColor('#12352A').text(title, { align: rtl(title) ? 'right' : 'left' });
  pdf.moveDown(0.8);
  for (const line of lines(content)) {
    const h = heading(line);
    if (h) {
      pdf.moveDown(0.35).fontSize(Math.max(13, 20 - h.level * 1.5)).fillColor('#12352A')
        .text(h.text, { align: rtl(h.text) ? 'right' : 'left' });
    } else {
      pdf.fontSize(11).fillColor('#26332E')
        .text(line || ' ', { align: rtl(line) ? 'right' : 'left', lineGap: 3 });
    }
  }
  pdf.end();
  return done;
}

/* -------------------------------------------------------------------------- */
/* Public entry point                                                         */
/* -------------------------------------------------------------------------- */

const mimeTypes: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  txt: 'text/plain;charset=utf-8',
  md: 'text/markdown;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv;charset=utf-8',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  rtf: 'application/rtf',
  html: 'text/html;charset=utf-8',
  htm: 'text/html;charset=utf-8',
  xml: 'application/xml;charset=utf-8',
};

export async function exportDocument(title: string, content: string, requested: string): Promise<ExportResult> {
  const safeTitle = title.trim() || 'document';
  const format = cleanFormat(requested);
  let data: Buffer;
  let actual = format;
  let converted = false;

  switch (format) {
    case 'txt': data = textFile(`${safeTitle}\n\n${content}`); break;
    case 'md': data = markdownFile(safeTitle, content); break;
    case 'csv': data = csvFile(content); break;
    case 'html': case 'htm': data = htmlFile(safeTitle, content); break;
    case 'xml': data = xmlFile(safeTitle, content); break;
    case 'rtf': data = rtfFile(safeTitle, content); break;
    case 'odt': data = await odtFile(safeTitle, content); break;
    case 'docx': data = await docxFile(safeTitle, content); break;
    case 'xlsx': data = workbookBuffer(safeTitle, content, 'xlsx'); break;
    case 'xls': data = workbookBuffer(safeTitle, content, 'biff8'); break;
    case 'ods': data = workbookBuffer(safeTitle, content, 'ods'); break;
    case 'pptx': data = await pptxFile(safeTitle, content); break;
    case 'pdf': data = await pdfFile(safeTitle, content); break;
    case 'doc':
      // Word 97 binary files cannot be rewritten safely: produce a modern DOCX.
      data = await docxFile(safeTitle, content); actual = 'docx'; converted = true; break;
    case 'ppt':
      // PowerPoint 97 binary files cannot be rewritten safely: produce a modern PPTX.
      data = await pptxFile(safeTitle, content); actual = 'pptx'; converted = true; break;
  }

  return {
    format: actual,
    filename: `${safeName(safeTitle)}-modifie.${actual}`,
    mime: mimeTypes[actual],
    data,
    converted,
  };
}
