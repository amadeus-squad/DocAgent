import { extname, basename } from 'node:path';
import { createRequire } from 'node:module';
import WordExtractor from 'word-extractor';
import { importExtensions, MAX_IMPORT_CHARACTERS, MAX_UPLOAD_BYTES, type ImportedDocument } from '../shared/formats.js';
import { ImportError } from './import-errors.js';
import { readArchive } from './archive.js';
import { decodeText, decodeCsv, htmlText, xmlText, parseXml } from './markup.js';
import { isOle, isZip, readCompound, sheetText, csvText, odtText, pptxText, pptText } from './office.js';
import { docxMarkdown } from './docx-markdown.js';

const require = createRequire(import.meta.url);
const parsePdf = require('pdf-parse/lib/pdf-parse.js') as (data: Uint8Array) => Promise<{ text: string }>;
const parseRtf = require('rtf-parser') as {
  string: (source: string, callback: (error: Error | null, document: { content: unknown[] }) => void) => void;
};
const warnings = {
  pdf: 'PDF : seules les couches de texte sont lues ; images et scans sans OCR ne sont pas analysés / Text layer only; images and scans are not read.',
  slides: 'Présentation : texte des diapositives uniquement, sans images, animations ni graphiques / Slide text only, without images, animations or charts.',
  legacySlides: 'Ancien PowerPoint : seules les diapositives de la version active sont lues, dans leur ordre d’affichage / Only slides from the active revision are read, in display order.',
  sheet: 'Tableur : feuilles et valeurs enregistrées, sans recalcul des formules ni lecture des graphiques / Worksheets and saved values; formulas are not recalculated and charts are not read.',
  rtf: 'RTF : texte extrait sans mise en forme ; vérifier les tableaux complexes / Text only; review complex tables.',
};

export async function extractDocument(filename: string, buffer: Buffer): Promise<ImportedDocument> {
  const extension = extname(filename).toLowerCase();
  if (!(importExtensions as readonly string[]).includes(extension)) throw new ImportError('UNSUPPORTED_FORMAT');
  if (buffer.length > MAX_UPLOAD_BYTES) throw new ImportError('FILE_TOO_LARGE');
  if (!buffer.length) throw new ImportError('EMPTY_FILE');
  const notes: string[] = [];
  let content = '';
  try {
    switch (extension) {
      case '.txt': case '.md':
        content = decodeText(buffer);
        // A binary renamed to .txt/.md is not a valid text import.
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(content)) throw new ImportError('INVALID_FILE');
        break;
      case '.pdf':
        if (buffer.subarray(0, 5).toString() !== '%PDF-') throw new ImportError('INVALID_FILE');
        content = (await parsePdf(new Uint8Array(buffer))).text; notes.push(warnings.pdf); break;
      case '.docx': {
        if (!isZip(buffer)) { if (isOle(buffer)) readCompound(buffer); throw new ImportError('INVALID_FILE'); }
        const files = await readArchive(buffer, name => name === 'word/document.xml');
        const document = files.get('word/document.xml');
        if (!document) throw new ImportError('INVALID_FILE');
        parseXml(document);
        content = await docxMarkdown(buffer);
        break;
      }
      case '.doc': {
        // Some applications save RTF under the old .doc extension.
        if (buffer.subarray(0, 5).toString() === '{\\rtf') {
          content = await rtfText(buffer); notes.push(warnings.rtf); break;
        }
        const cfb = readCompound(buffer);
        const main = cfb.FileIndex.find(entry => entry.name === 'WordDocument');
        if (!main?.content) throw new ImportError('INVALID_FILE');
        const fib = Buffer.from(main.content);
        if (fib.length > 12 && (fib.readUInt16LE(10) & 0x100)) throw new ImportError('ENCRYPTED_FILE');
        const document = await new WordExtractor().extract(buffer);
        content = [document.getBody(), document.getTextboxes({ includeHeadersAndFooters: false }), document.getFootnotes(), document.getEndnotes()]
          .filter(Boolean).join('\n\n');
        break;
      }
      case '.xlsx': case '.xls': case '.ods':
        content = await sheetText(buffer, extension); notes.push(warnings.sheet); break;
      case '.csv':
        content = csvText(Buffer.from(decodeCsv(buffer), 'utf8')); break;
      case '.pptx':
        content = await pptxText(buffer); notes.push(warnings.slides); break;
      case '.ppt':
        content = pptText(buffer); notes.push(warnings.slides, warnings.legacySlides); break;
      case '.odt':
        content = await odtText(buffer); break;
      case '.rtf':
        content = await rtfText(buffer); notes.push(warnings.rtf); break;
      case '.html': case '.htm':
        content = htmlText(buffer); break;
      case '.xml':
        content = xmlText(buffer); break;
    }
  } catch (error) {
    if (error instanceof ImportError) throw error;
    if (error instanceof Error && /encrypt|password/i.test(error.message)) throw new ImportError('ENCRYPTED_FILE');
    throw new ImportError('INVALID_FILE');
  }
  content = content.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();
  if (!content) throw new ImportError('EMPTY_FILE');
  if (content.length > MAX_IMPORT_CHARACTERS) throw new ImportError('TEXT_LIMIT');
  return {
    title: basename(filename.replace(/\\/g, '/'), extname(filename)).trim().slice(0, 160) || 'Document',
    content, format: extension.slice(1), warnings: notes,
  };
}

function rtfText(buffer: Buffer): Promise<string> {
  // Preserve byte values for \'hh code-page escapes; \uN is decoded by the RTF parser.
  const source = buffer.toString('latin1');
  if (!/^\s*\{\\rtf\d/.test(source)) throw new ImportError('INVALID_FILE');
  // rtf-parser does not honour \ucN: drop the ASCII/hex fallback that follows \uN.
  const cleaned = source.replace(/\\u(-?\d+)(?:\?|\\'[0-9a-f]{2})/gi, '\\u$1 ');
  return new Promise((resolve, reject) => {
    parseRtf.string(cleaned, (error, document) => {
      if (error) { reject(new ImportError('INVALID_FILE')); return; }
      const blocks = document.content as { value?: string | null; content?: { value?: string | null }[] }[];
      const paragraphs: string[] = [];
      let pending = '';
      for (const block of blocks) {
        if (Array.isArray(block.content)) {
          if (pending) { paragraphs.push(pending); pending = ''; }
          paragraphs.push(block.content.map(span => span.value || '').join(''));
        } else {
          pending += block.value || '';
        }
      }
      if (pending) paragraphs.push(pending);
      resolve(paragraphs.join('\n'));
    });
  });
}
