import mammoth from 'mammoth';
import { load } from 'cheerio';

interface DomNode {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: DomNode[];
}

function cellText(value: string) {
  return value.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
}

function inlineText(node: DomNode): string {
  if (node.type === 'text') return node.data || '';
  if (node.type !== 'tag') return '';
  const children = (node.children || []).map(inlineText).join('');
  switch (node.name) {
    case 'strong': case 'b': return children.trim() ? `**${children}**` : children;
    case 'em': case 'i': return children.trim() ? `*${children}*` : children;
    case 'code': return `\`${children}\``;
    case 'br': return '\n';
    case 'a': {
      const href = node.attribs?.href;
      return href && children.trim() ? `[${children}](${href})` : children;
    }
    case 'img': return node.attribs?.alt ? `[image : ${node.attribs.alt}]` : '[image]';
    default: return children;
  }
}

function tableMarkdown($: ReturnType<typeof load>, table: unknown): string {
  const rows: string[][] = [];
  $(table as never).find('tr').each((_, row) => {
    const cells: string[] = [];
    $(row).children('td, th').each((_, cell) => {
      cells.push(cellText($(cell).text()));
    });
    if (cells.length) rows.push(cells);
  });
  if (!rows.length) return '';
  const width = Math.max(...rows.map(row => row.length));
  const normalise = (row: string[]) => [...row, ...Array(width - row.length).fill('')];
  const header = normalise(rows[0]);
  const body = rows.slice(1).map(normalise);
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map(row => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function listMarkdown($: ReturnType<typeof load>, element: unknown, ordered: boolean, depth: number): string {
  const lines: string[] = [];
  $(element as never).children('li').each((index, item) => {
    const marker = ordered ? `${index + 1}.` : '-';
    const clone = $(item).clone();
    clone.find('ul, ol').remove();
    const text = inlineText(clone.get(0) as DomNode).replace(/\n+/g, ' ').trim();
    if (text) lines.push(`${'  '.repeat(depth)}${marker} ${text}`);
    $(item).children('ul, ol').each((_, nested) => {
      const child = listMarkdown($, nested, nested.name === 'ol', depth + 1);
      if (child) lines.push(child);
    });
  });
  return lines.join('\n');
}

/**
 * Convert a DOCX to Markdown-like text while preserving headings, lists and
 * tables. Images are reduced to their alt text: DocAgent never stores binaries.
 */
export async function docxMarkdown(buffer: Buffer): Promise<string> {
  const result = await mammoth.convertToHtml({ buffer }, {
    // Only alt text is useful here: never decode or inline image binaries.
    convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: '' })),
    ignoreEmptyParagraphs: true,
  });
  const $ = load(result.value);
  const blocks: string[] = [];

  function walk(nodes: DomNode[]) {
    for (const node of nodes) {
      if (node.type === 'text') {
        const text = (node.data || '').trim();
        if (text) blocks.push(text);
        continue;
      }
      if (node.type !== 'tag') continue;
      const name = node.name || '';
      if (/^h[1-6]$/.test(name)) {
        const text = inlineText(node).trim();
        if (text) blocks.push(`${'#'.repeat(Number(name[1]))} ${text}`);
      } else if (name === 'p') {
        const text = inlineText(node).trim();
        if (text) blocks.push(text);
      } else if (name === 'table') {
        const table = tableMarkdown($, node);
        if (table) blocks.push(table);
      } else if (name === 'ul' || name === 'ol') {
        const list = listMarkdown($, node, name === 'ol', 0);
        if (list) blocks.push(list);
      } else if (name === 'img') {
        blocks.push(node.attribs?.alt ? `[image : ${node.attribs.alt}]` : '[image]');
      } else {
        const children = node.children || [];
        if (children.some(child => child.type === 'tag')) walk(children);
        else {
          const text = inlineText(node).trim();
          if (text) blocks.push(text);
        }
      }
    }
  }

  walk(($.root().get(0) as DomNode).children || []);
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}
