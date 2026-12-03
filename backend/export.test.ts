import test from 'node:test';
import assert from 'node:assert/strict';
import { exportDocument, exportExtensions } from './export.js';
import { extractDocument } from './extract.js';

const text = `Rapport fictif : atelier numérique.
L'atelier est prévu le 12 décembre 2026.
Il y a 24 inscrits et 18 places.

# Section suivante
- Premier point
- Deuxième point`;

const sheet = `## Équipe

Nom,Age
Amina,34
Karim,28`;

const slides = `## Slide 1

Rapport annuel
24 participants

## Slide 2

Suite
18 places`;

test('every advertised format can be exported and read back', { timeout: 60_000 }, async () => {
  const cases: { format: typeof exportExtensions[number]; content: string; expected: string[]; actual?: string }[] = [
    { format: 'txt', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'md', content: text, expected: ['24 inscrits', '# Section suivante'] },
    { format: 'csv', content: sheet, expected: ['Amina,34', 'Karim,28'] },
    { format: 'html', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'htm', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'xml', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'rtf', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'odt', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'docx', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    { format: 'xlsx', content: sheet, expected: ['Amina,34', 'Karim,28'] },
    { format: 'xls', content: sheet, expected: ['Amina,34', 'Karim,28'] },
    { format: 'ods', content: sheet, expected: ['Amina,34', 'Karim,28'] },
    { format: 'pptx', content: slides, expected: ['24 participants', '18 places'] },
    { format: 'pdf', content: text, expected: ['24 inscrits', 'Deuxième point'] },
    // Legacy binary formats are upgraded to their modern equivalent.
    { format: 'doc', content: text, expected: ['24 inscrits'], actual: 'docx' },
    { format: 'ppt', content: slides, expected: ['24 participants'], actual: 'pptx' },
  ];

  for (const item of cases) {
    const file = await exportDocument('Rapport été', item.content, item.format);
    const actual = item.actual || item.format;
    assert.equal(file.format, actual, item.format);
    assert.ok(file.data.length > 10, item.format);
    assert.ok(file.filename.endsWith(`.${actual}`), file.filename);
    assert.equal(file.converted, actual !== item.format, item.format);
    const imported = await extractDocument(file.filename, file.data);
    for (const value of item.expected) {
      assert.ok(imported.content.includes(value), `${item.format}: missing ${value}\n${imported.content.slice(0, 500)}`);
    }
  }
});

test('Word, OpenDocument and HTML exports rebuild real tables', { timeout: 30_000 }, async () => {
  const table = `# Tableau des inscrits

| Nom | Âge |
| --- | --- |
| Amina | 34 |
| Karim | 28 |

Total : 2 inscrits`;

  for (const format of ['docx', 'odt'] as const) {
    const file = await exportDocument('Tableau', table, format);
    const imported = await extractDocument(file.filename, file.data);
    assert.match(imported.content, /\|\s*Nom\s*\|\s*Âge\s*\|/, format);
    assert.match(imported.content, /\|\s*Amina\s*\|\s*34\s*\|/, format);
    assert.match(imported.content, /\|\s*Karim\s*\|\s*28\s*\|/, format);
  }

  const html = (await exportDocument('Tableau', table, 'html')).data.toString('utf8');
  assert.match(html, /<table>/);
  assert.match(html, /<thead><tr><th>Nom<\/th><th>Âge<\/th><\/tr><\/thead>/);
  assert.match(html, /<td>Amina<\/td><td>34<\/td>/);
});

test('unsupported export formats are rejected', async () => {
  await assert.rejects(exportDocument('Titre', 'Contenu', 'exe'), /UNSUPPORTED_EXPORT/);
});
