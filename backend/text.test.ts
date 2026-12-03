import test from 'node:test';
import assert from 'node:assert/strict';
import { uniqueOccurrence, validateGrounding } from './text.js';

test('matches a unique exact passage, including Arabic', () => {
  assert.equal(uniqueOccurrence('مرحبا بالعالم', 'بالعالم'), true);
  assert.equal(uniqueOccurrence('hello hello', 'hello'), false);
  assert.equal(uniqueOccurrence('aaa', 'aa'), false);
  assert.equal(uniqueOccurrence('hello', ''), false);
  assert.equal(uniqueOccurrence('hello', 'missing'), false);
});
test('accepts grounded suggestions', () => {
  const result = validateGrounding('Le rapports.', {
    summary: 'Correction', issues: [],
    suggestions: [{ original: 'Le rapports.', replacement: 'Le rapport.', explanation: 'Accord' }],
  });
  assert.equal(result.suggestions.length, 1);
});
test('rejects invented evidence and ambiguous changes', () => {
  assert.throws(() => validateGrounding('Source', {
    summary: 'Test', issues: [{ severity: 'warning', description: 'Error', evidence: ['Invented'] }], suggestions: [],
  }), /AI_GROUNDING/);
  assert.throws(() => validateGrounding('a a', {
    summary: 'Test', issues: [], suggestions: [{ original: 'a', replacement: 'b', explanation: '' }],
  }), /AI_GROUNDING/);
});
test('rejects malformed AI structure', () => {
  assert.throws(() => validateGrounding('Source', { summary: 'Missing fields' }));
});
test('rejects edits that would break a table', () => {
  const table = '| Nom | Âge |\n| --- | --- |\n| Amina | 34 |';
  assert.throws(() => validateGrounding(table, {
    summary: 'Correction', issues: [],
    suggestions: [{ original: 'Amina', replacement: 'Amina | 35', explanation: 'Ajout' }],
  }), /AI_CONTRACT/);
  const accepted = validateGrounding(table, {
    summary: 'Correction', issues: [],
    suggestions: [{ original: 'Amina', replacement: 'Aminata', explanation: 'Prénom corrigé' }],
  });
  assert.equal(accepted.suggestions.length, 1);
});
