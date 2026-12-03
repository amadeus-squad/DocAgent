import * as XLSX from 'xlsx';
import * as CFB from 'cfb';
import iconv from 'iconv-lite';
import { readArchive } from './archive.js';
import { parseXml, descendants, nodeText, localName, type XmlNode } from './markup.js';
import { ImportError } from './import-errors.js';
import { MAX_IMPORT_CHARACTERS } from '../shared/formats.js';

const OLE = Buffer.from('d0cf11e0a1b11ae1', 'hex');
export function isOle(buffer: Buffer) { return buffer.subarray(0, 8).equals(OLE); }
export function isZip(buffer: Buffer) { return buffer[0] === 0x50 && buffer[1] === 0x4b; }
export function readCompound(buffer: Buffer) {
  if (!isOle(buffer)) throw new ImportError('INVALID_FILE');
  const cfb = CFB.read(buffer, { type: 'buffer' });
  if (cfb.FileIndex.some(entry => ['EncryptedPackage', 'EncryptionInfo', 'EncryptedSummary'].includes(entry.name))) {
    throw new ImportError('ENCRYPTED_FILE');
  }
  return cfb;
}

export async function sheetText(buffer: Buffer, extension: string): Promise<string> {
  if (extension === '.xlsx' || extension === '.ods') {
    if (!isZip(buffer)) { if (isOle(buffer)) readCompound(buffer); throw new ImportError('INVALID_FILE'); }
    const entries = await readArchive(buffer, name => name === 'xl/workbook.xml' || name === 'mimetype' || name === 'META-INF/manifest.xml');
    if (extension === '.xlsx' && !entries.has('xl/workbook.xml')) throw new ImportError('INVALID_FILE');
    if (extension === '.ods') {
      if (entries.get('mimetype')?.toString() !== 'application/vnd.oasis.opendocument.spreadsheet') throw new ImportError('INVALID_FILE');
      if (entries.get('META-INF/manifest.xml')?.includes(Buffer.from('encryption-data'))) throw new ImportError('ENCRYPTED_FILE');
    }
  } else if (extension === '.xls') {
    const cfb = readCompound(buffer);
    if (!cfb.FileIndex.some(entry => ['Workbook', 'Book'].includes(entry.name))) throw new ImportError('INVALID_FILE');
  }
  // Read cached cell values; never evaluate formulas, macros, DDE or external links.
  const workbook = XLSX.read(buffer, { type: 'buffer', cellFormula: false, cellHTML: false, cellText: true, dense: true, sheetRows: 1001 });
  if (workbook.SheetNames.length > 50) throw new ImportError('TEXT_LIMIT');
  const parts: string[] = [];
  let length = 0;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const fullRange = sheet['!fullref'] || sheet['!ref'];
    if (fullRange) {
      const range = XLSX.utils.decode_range(fullRange);
      if (range.e.r >= 1000 || range.e.c >= 100) throw new ImportError('TEXT_LIMIT');
    }
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
    if (!csv.trim()) continue;
    const part = `## ${name}\n\n${csv.trim()}`;
    length += part.length;
    if (length > MAX_IMPORT_CHARACTERS) throw new ImportError('TEXT_LIMIT');
    parts.push(part);
  }
  return parts.join('\n\n');
}

export function csvText(buffer: Buffer): string {
  // Use the RFC-style CSV parser but preserve each field as a string (001, dates, formulas).
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: true, cellFormula: false, sheetRows: 1001, codepage: 65001 });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const range = sheet?.['!fullref'] || sheet?.['!ref'];
  if (range) {
    const end = XLSX.utils.decode_range(range).e;
    if (end.r >= 1000 || end.c >= 100) throw new ImportError('TEXT_LIMIT');
  }
  return sheet ? XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim() : '';
}

export async function odtText(buffer: Buffer): Promise<string> {
  if (!isZip(buffer)) throw new ImportError('INVALID_FILE');
  const files = await readArchive(buffer, name => ['mimetype', 'content.xml', 'META-INF/manifest.xml'].includes(name));
  if (files.get('mimetype')?.toString() !== 'application/vnd.oasis.opendocument.text') throw new ImportError('INVALID_FILE');
  if (files.get('META-INF/manifest.xml')?.includes(Buffer.from('encryption-data'))) throw new ImportError('ENCRYPTED_FILE');
  const content = files.get('content.xml');
  if (!content) throw new ImportError('INVALID_FILE');
  const root = parseXml(content), parts: string[] = [];
  function visit(node: XmlNode) {
    const name = localName(node.name);
    if (name === 'h') {
      const level = Math.min(6, Math.max(1, Number(node.attributes['text:outline-level'] || 1) || 1));
      const text = nodeText(node).trim();
      if (text) parts.push(`${'#'.repeat(level)} ${text}`);
      return;
    }
    if (name === 'p') { parts.push(nodeText(node)); return; }
    if (name === 'table') {
      const rows: string[][] = [];
      for (const row of descendants(node, 'table-row')) {
        const repeat = Number(row.attributes['table:number-rows-repeated'] || 1);
        if (repeat > 1000 || rows.length + repeat > 1000) throw new ImportError('TEXT_LIMIT');
        const cells = descendants(row, 'table-cell').map(cell =>
          nodeText(cell).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim());
        for (let index = 0; index < repeat; index++) if (cells.length) rows.push(cells);
      }
      if (rows.length) {
        const width = Math.max(...rows.map(row => row.length));
        const line = (row: string[]) => `| ${[...row, ...Array(width - row.length).fill('')].join(' | ')} |`;
        parts.push([line(rows[0]), `| ${Array(width).fill('---').join(' | ')} |`,
          ...rows.slice(1).map(line)].join('\n'));
      }
      return;
    }
    for (const child of node.children) if (typeof child !== 'string') visit(child);
  }
  visit(root);
  return parts.join('\n');
}

export async function pptxText(buffer: Buffer): Promise<string> {
  if (!isZip(buffer)) { if (isOle(buffer)) readCompound(buffer); throw new ImportError('INVALID_FILE'); }
  const files = await readArchive(buffer, name => name === 'ppt/presentation.xml' || name === 'ppt/_rels/presentation.xml.rels' || /^ppt\/slides\/slide\d+\.xml$/.test(name));
  const presentation = files.get('ppt/presentation.xml'), rels = files.get('ppt/_rels/presentation.xml.rels');
  if (!presentation || !rels) throw new ImportError('INVALID_FILE');
  const relationships = new Map(descendants(parseXml(rels), 'Relationship').map(node => [node.attributes.Id, node.attributes.Target]));
  const slides = descendants(parseXml(presentation), 'sldId');
  if (slides.length > 200) throw new ImportError('TEXT_LIMIT');
  return slides.map((slide, index) => {
    const target = relationships.get(slide.attributes['r:id']);
    if (!target || !/^slides\/slide\d+\.xml$/.test(target)) throw new ImportError('INVALID_FILE');
    const content = files.get(`ppt/${target}`);
    if (!content) throw new ImportError('INVALID_FILE');
    const paragraphs = descendants(parseXml(content), 'p')
      .map(paragraph => descendants(paragraph, 't').map(nodeText).join(''))
      .filter(text => text.trim());
    return paragraphs.length ? `## Slide ${index + 1}\n\n${paragraphs.join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
}

/**
 * Legacy PowerPoint stores several revisions in the same stream. Follow the
 * Current User edit chain to the active document, then read only the slide
 * order from its SlideListWithText (not the master or speaker notes).
 */
export function pptText(buffer: Buffer): string {
  const cfb = readCompound(buffer);
  const entry = cfb.FileIndex.find(entry => entry.name === 'PowerPoint Document');
  const user = cfb.FileIndex.find(entry => entry.name === 'Current User');
  if (!entry?.content || !user?.content) throw new ImportError('INVALID_FILE');
  const data = Buffer.from(entry.content), currentUser = Buffer.from(user.content);
  if (currentUser.length < 20) throw new ImportError('INVALID_FILE');
  const editOffset = currentUser.readUInt32LE(16);
  if (editOffset + 28 > data.length || data.readUInt16LE(editOffset + 2) !== 4085) throw new ImportError('INVALID_FILE');
  const directory = data.readUInt32LE(editOffset + 20);
  const documentId = data.readUInt32LE(editOffset + 24);
  if (directory + 8 > data.length) throw new ImportError('INVALID_FILE');
  const directoryEnd = directory + 8 + data.readUInt32LE(directory + 4);
  if (directoryEnd > data.length) throw new ImportError('INVALID_FILE');
  const ids: number[] = [];
  const offsets: number[] = [];
  let cursor = directory + 8;
  while (cursor + 4 <= directoryEnd) {
    const packed = data.readUInt32LE(cursor); cursor += 4;
    const count = packed >>> 20 || 1;
    if (count > 100_000) throw new ImportError('ARCHIVE_LIMIT');
    for (let index = 0; index < count; index++) {
      if (cursor + 4 > directoryEnd) throw new ImportError('INVALID_FILE');
      ids.push((packed & 0xfffff) + index);
      offsets.push(data.readUInt32LE(cursor)); cursor += 4;
    }
  }
  const persist = new Map<number, number>();
  ids.forEach((id, index) => persist.set(id, offsets[index]));
  const document = persist.get(documentId);
  if (document === undefined || document + 8 > data.length || data.readUInt16LE(document + 2) !== 1000) throw new ImportError('INVALID_FILE');

  const slideLists: { offset: number; end: number }[] = [];
  function scan(start: number, end: number, depth: number) {
    if (depth > 5) throw new ImportError('ARCHIVE_LIMIT');
    let offset = start;
    while (offset + 8 <= end) {
      const version = data.readUInt16LE(offset) & 0xf;
      const type = data.readUInt16LE(offset + 2), size = data.readUInt32LE(offset + 4);
      const body = offset + 8, next = body + size;
      if (next > end || next < body) throw new ImportError('INVALID_FILE');
      if (version === 0xf && type === 4080 && data.readUInt16LE(offset) >>> 4 === 0) slideLists.push({ offset: body, end: next });
      else if (version === 0xf) scan(body, next, depth + 1);
      offset = next;
    }
    if (offset !== end) throw new ImportError('INVALID_FILE');
  }
  scan(document + 8, document + 8 + data.readUInt32LE(document + 4), 0);
  if (!slideLists.length) throw new ImportError('INVALID_FILE');

  const slides: string[][] = [];
  let current: string[] | null = null, length = 0;
  const append = (value: string) => {
    if (!current) return;
    const clean = value.replace(/\r\n?/g, '\n').replace(/\v/g, '\n').trim();
    if (!clean) return;
    length += clean.length;
    if (length > MAX_IMPORT_CHARACTERS) throw new ImportError('TEXT_LIMIT');
    current.push(clean);
  };
  for (const list of slideLists) {
    let offset = list.offset;
    while (offset + 8 <= list.end) {
      const type = data.readUInt16LE(offset + 2), size = data.readUInt32LE(offset + 4);
      const body = offset + 8, next = body + size;
      if (next > list.end || next < body) throw new ImportError('INVALID_FILE');
      if (type === 1011) {
        if (size < 4) throw new ImportError('INVALID_FILE');
        current = [];
        slides.push(current);
      } else if (type === 4000) append(data.subarray(body, next).toString('utf16le'));
      else if (type === 4008) append(iconv.decode(data.subarray(body, next), 'windows-1252'));
      offset = next;
    }
    if (offset !== list.end) throw new ImportError('INVALID_FILE');
  }
  return slides
    .map((paragraphs, index) => paragraphs.length ? `## Slide ${index + 1}\n\n${paragraphs.join('\n')}` : '')
    .filter(Boolean)
    .join('\n\n');
}
