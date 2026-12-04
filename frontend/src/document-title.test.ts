import test from 'node:test';
import assert from 'node:assert/strict';
import { titleFromContent } from './document-title.js';

test('names documents from the first meaningful line without Markdown markers', () => {
  assert.equal(titleFromContent('\n# Rapport annuel\n\nDonnées', 'Sans titre'), 'Rapport annuel');
  assert.equal(titleFromContent('  • Étude de marché\nRésultats', 'Sans titre'), '• Étude de marché');
  assert.equal(titleFromContent('ملاحظات حول المشروع\nتفاصيل', 'بدون عنوان'), 'ملاحظات حول المشروع');
  assert.equal(titleFromContent('   \n   ', 'Sans titre'), 'Sans titre');
});

test('long content produces a bounded title', () => {
  const title = titleFromContent('Un projet important '.repeat(20), 'Sans titre');
  assert.ok(title.length <= 81);
  assert.ok(title.endsWith('…'));
});
