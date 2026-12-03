import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { extractDocument } from './extract.js';
import { importDocument } from './imports.js';
import { ImportError } from './import-errors.js';
import { sample, pdfFixture, wordFixture, wordTableFixture, odtFixture, pptxFixture, zipFixture } from './fixtures.js';

const fixture = (name: string) => new URL(`./test-fixtures/${name}`, import.meta.url);

function workbookBuffer(bookType: 'xlsx' | 'biff8' | 'ods'): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Nom', 'Age'], ['Amina', 34], ['Karim', 28]]), 'Équipe');
  return XLSX.write(workbook, { type: 'buffer', bookType }) as Buffer;
}

async function rejects(filename: string, data: Buffer, code: string) {
  await assert.rejects(extractDocument(filename, data), (error: unknown) => {
    assert.ok(error instanceof ImportError, filename);
    assert.equal(error.code, code, filename);
    return true;
  });
}

test('imports every advertised document, spreadsheet and presentation format', { timeout: 30_000 }, async () => {
  const cases: [string, Buffer, string[]][] = [
    ['notes.txt', Buffer.from(sample), ['24 inscrits']],
    ['notes.md', Buffer.from('# Réunion\n\n- 24 inscrits'), ['# Réunion', '24 inscrits']],
    ['report.pdf', pdfFixture(), ['24 participants']],
    ['report.docx', wordFixture(sample), ['24 inscrits']],
    ['table.docx', wordTableFixture(), ['Rapport annuel', '| Nom | Âge |', '| Amina | 34 |', '| Karim | 28 |', 'Total : 3']],
    ['report.odt', odtFixture(), ['Rapport annuel', 'Bonjour monde', '| Nom | Age |', '| Amina | 34 |']],
    ['slides.pptx', pptxFixture(), ['## Slide 1', 'Rapport annuel', '## Slide 2', '18 places']],
    ['data.csv', Buffer.from('Nom,Age\r\nAmina,34\r\nKarim,28\r\n'), ['Amina,34', 'Karim,28']],
    ['ancien.csv', Buffer.from('Nom,Prénom\nAmina,é', 'latin1'), ['Nom,Prénom', 'Amina,é']],
    ['legacy.rtf', Buffer.from(String.raw`{\rtf1\ansi Bonjour \b gras\b0.\par Deuxi\u232?me ligne.}`), ['Bonjour gras.', 'Deuxième ligne.']],
    ['page.html', Buffer.from('<html><head><title>Titre navigateur</title></head><body><h1>Rapport annuel</h1><p>24 inscrits</p><script>alert(1)</script></body></html>'), ['Rapport annuel', '24 inscrits']],
    ['page.htm', Buffer.from('<html><body><h2>Note</h2><p>Bonjour</p></body></html>'), ['Note', 'Bonjour']],
    ['table.html', Buffer.from('<html><body><table><tr><th>Nom</th><th>Age</th></tr><tr><td>Amina</td><td>34</td></tr></table></body></html>'), ['| Nom | Age |', '| Amina | 34 |']],
    ['data.xml', Buffer.from('<?xml version="1.0"?><root><item id="1">Bonjour</item></root>'), ['root/item: Bonjour', 'root/item/@id: 1']],
    ['legacy.doc', readFileSync(fixture('legacy-word.doc')), ['This is a test of reviewing']],
    ['legacy.ppt', readFileSync(fixture('legacy-slides.ppt')), ['## Slide 1', 'This is a test title', '## Slide 2', 'This is page two']],
  ];
  for (const [extension, bookType] of [['.xlsx', 'xlsx'], ['.xls', 'biff8'], ['.ods', 'ods']] as const) {
    cases.push([`data${extension}`, workbookBuffer(bookType), ['## Équipe', 'Nom,Age', 'Amina,34']]);
  }
  for (const [filename, data, expected] of cases) {
    const imported = await extractDocument(filename, data);
    for (const value of expected) assert.ok(imported.content.includes(value), `${filename}: ${value}\n${imported.content.slice(0, 400)}`);
    assert.equal(imported.format, filename.split('.').pop());
    assert.ok(imported.title.startsWith(filename.split('.')[0]), filename);
  }
});

test('Word and OpenDocument tables are imported with their structure', async () => {
  const word = await extractDocument('table.docx', wordTableFixture());
  assert.match(word.content, /\|\s*Nom\s*\|\s*Âge\s*\|/);
  assert.match(word.content, /\|\s*Amina\s*\|\s*34\s*\|/);
  assert.match(word.content, /\|\s*---\s*\|\s*---\s*\|/);
  const odt = await extractDocument('table.odt', odtFixture());
  assert.match(odt.content, /\|\s*Nom\s*\|\s*Age\s*\|/);
  assert.match(odt.content, /\|\s*Amina\s*\|\s*34\s*\|/);
});

test('legacy presentation reads only the active revision, in slide order', async () => {
  const imported = await extractDocument('legacy.ppt', readFileSync(fixture('legacy-slides.ppt')));
  assert.equal((imported.content.match(/## Slide/g) ?? []).length, 2);
  assert.ok(!imported.content.includes('Click to edit Master'));
  assert.ok(!imported.content.includes('notes'));
  assert.ok(imported.content.indexOf('This is a test title') < imported.content.indexOf('This is page two'));
});

test('rejects unsupported, mismatched, unsafe and oversized imports', async () => {
  await rejects('script.exe', Buffer.from('MZ'), 'UNSUPPORTED_FORMAT');
  await rejects('empty.txt', Buffer.alloc(0), 'EMPTY_FILE');
  await rejects('binary.txt', Buffer.from([0x00, 0x01, 0x02]), 'INVALID_FILE');
  await rejects('fake.docx', Buffer.from('not a zip'), 'INVALID_FILE');
  await rejects('fake.pdf', Buffer.from('not a pdf'), 'INVALID_FILE');
  await rejects('fake.png', Buffer.from('x'), 'UNSUPPORTED_FORMAT');
  await rejects('big.txt', Buffer.alloc(8 * 1024 * 1024 + 1, 0x41), 'FILE_TOO_LARGE');
  await rejects('long.txt', Buffer.alloc(40_001, 0x41), 'TEXT_LIMIT');
  await rejects('unsafe.xml', Buffer.from('<!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]><x>&y;</x>'), 'UNSAFE_XML');
  await rejects('unsafe.docx', zipFixture({
    'word/document.xml': '<w:document/>',
    '../escape.xml': '<x/>',
  }), 'INVALID_FILE');
});

test('the isolated import worker returns extracted text', { timeout: 30_000 }, async () => {
  const imported = await importDocument('worker.txt', Buffer.from('مرحبا\nHello'));
  assert.equal(imported.content, 'مرحبا\nHello');
  assert.equal(imported.title, 'worker');
});
