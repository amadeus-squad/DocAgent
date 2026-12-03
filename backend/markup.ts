import { SaxesParser } from 'saxes';
import { load } from 'cheerio';
import { ImportError } from './import-errors.js';
import { MAX_IMPORT_CHARACTERS } from '../shared/formats.js';

export interface XmlNode { name: string; attributes: Record<string, string>; children: (XmlNode | string)[]; }
export const localName = (name: string) => name.split(':').pop()!;

export function decodeText(buffer: Buffer): string {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(buffer);
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(buffer);
  return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
}

/** CSV exported by desktop spreadsheets is often Windows-1252 rather than UTF-8. */
export function decodeCsv(buffer: Buffer): string {
  try { return decodeText(buffer); } catch {
    if (buffer.includes(0)) throw new ImportError('INVALID_FILE');
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

export function parseXml(buffer: Buffer): XmlNode {
  const source = decodeText(buffer);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new ImportError('UNSAFE_XML');
  const root: XmlNode = { name: '', attributes: {}, children: [] }, stack = [root];
  let nodes = 0;
  const parser = new SaxesParser({ xmlns: false });
  parser.on('opentag', tag => {
    if (++nodes > 100_000 || stack.length > 100) throw new ImportError('ARCHIVE_LIMIT');
    const node: XmlNode = { name: tag.name, attributes: tag.attributes as Record<string, string>, children: [] };
    stack[stack.length - 1].children.push(node); stack.push(node);
  });
  const text = (value: string) => { stack[stack.length - 1].children.push(value); };
  parser.on('text', text); parser.on('cdata', text);
  parser.on('closetag', () => { stack.pop(); });
  parser.on('error', () => { throw new ImportError('INVALID_FILE'); });
  parser.write(source).close();
  return root;
}
export function descendants(node: XmlNode, name: string): XmlNode[] {
  const found: XmlNode[] = [];
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    if (localName(child.name) === name) found.push(child);
    found.push(...descendants(child, name));
  }
  return found;
}
export function nodeText(node: XmlNode): string {
  const name = localName(node.name);
  if (name === 'tab') return '\t';
  if (name === 'line-break' || name === 'br') return '\n';
  if (name === 's') return ' '.repeat(Math.min(100, Number(node.attributes['text:c'] || 1) || 1));
  return node.children.map(child => typeof child === 'string' ? child : nodeText(child)).join('');
}
export function htmlText(buffer: Buffer): string {
  // Cheerio parses locally: no JS execution, HTTP requests or resource loading.
  const $ = load(decodeText(buffer));
  $('script,style,noscript,template,iframe,object,embed,head').remove();
  $('[hidden],[aria-hidden="true"]').remove();
  $('table').each((_index, table) => {
    const rows: string[][] = [];
    $(table).find('tr').each((_rowIndex, row) => {
      const cells: string[] = [];
      $(row).children('td,th').each((_cellIndex, cell) => {
        cells.push($(cell).text().replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim());
      });
      if (cells.length) rows.push(cells);
    });
    if (!rows.length) { $(table).remove(); return; }
    const width = Math.max(...rows.map(row => row.length));
    const line = (row: string[]) => `| ${[...row, ...Array(width - row.length).fill('')].join(' | ')} |`;
    const markdown = [line(rows[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n');
    $(table).replaceWith(`\n\n${markdown}\n\n`);
  });
  $('br').replaceWith('\n');
  $('p,div,section,article,header,footer,li,tr,h1,h2,h3,h4,h5,h6,pre,blockquote').each((_index, element) => {
    $(element).prepend('\n'); $(element).append('\n');
  });
  return $('body').text().replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function xmlText(buffer: Buffer): string {
  const root = parseXml(buffer);
  const output: string[] = [];
  let size = 0;
  function append(value: string) {
    size += value.length;
    if (size > MAX_IMPORT_CHARACTERS) throw new ImportError('TEXT_LIMIT');
    output.push(value);
  }
  function visit(node: XmlNode, path: string) {
    const name = localName(node.name), next = name ? (path ? `${path}/${name}` : name) : path;
    for (const [key, value] of Object.entries(node.attributes)) {
      if (!key.startsWith('xmlns')) append(`${next}/@${localName(key)}: ${value}\n`);
    }
    const text = node.children.filter((child): child is string => typeof child === 'string').join('').trim();
    if (text) append(`${next}: ${text}\n`);
    for (const child of node.children) if (typeof child !== 'string') visit(child, next);
  }
  visit(root, '');
  return output.join('');
}
