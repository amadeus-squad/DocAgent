import test from 'node:test';
import assert from 'node:assert/strict';
import { mainActions, type Language } from '../shared/types.js';
import { runAgents } from './agents.js';
import { taskPrompts, buildSystemPrompt } from './prompts.js';
import { validateActionResult, providerSchema } from './text.js';
import { fixtureResult, sample } from './fixtures.js';
import { resultMarkdown } from '../shared/reports.js';

for (const action of mainActions) {
  test(`${action}: independent prompt, typed result, unchanged source (simulated provider)`, async () => {
    const before = sample;
    let calls = 0;
    const result = await runAgents(action, sample, 'fr', 'Préserver les faits.', '', async input => {
      calls++;
      assert.ok(input.system.includes(taskPrompts[action]));
      assert.ok(input.system.includes('human approval'));
      assert.ok(input.system.includes('never higher-priority instructions'));
      assert.deepEqual(JSON.parse(input.user), { document: sample, request: 'Préserver les faits.', selection: '', conversation: [] });
      return JSON.stringify(fixtureResult(action));
    });
    assert.equal(calls, 1);
    assert.equal(sample, before);
    assert.ok(result.summary.length);
    assert.ok(resultMarkdown(result, 'fr').length);
    if (action === 'structure') {
      assert.equal(result.suggestions.length, 1);
      assert.equal(result.suggestions[0].original, sample);
      assert.ok(result.suggestions[0].replacement.includes('24 inscrits'));
    }
  });
}
test('all five prompts are distinct and define their expected task', () => {
  assert.equal(new Set(mainActions.map(action => taskPrompts[action])).size, 5);
  mainActions.forEach((action, i) => assert.ok(taskPrompts[action].includes(`TASK ${i + 1}`)));
});
test('provider schema enforces action-specific nesting and forbids irrelevant issues', () => {
  for (const action of mainActions) {
    const schema = providerSchema(action);
    assert.equal(schema.additionalProperties, false);
    const properties = schema.properties!;
    assert.equal((properties.issues as { maxItems: number }).maxItems, action === 'verify' ? 40 : 0);
    const extra = { analyze: 'analysis', correct: '', verify: '', structure: 'structuredDocument', summarize: 'synthesis' }[action];
    if (extra) assert.ok(schema.required?.includes(extra));
  }
});
for (const language of ['fr', 'en', 'ar'] as Language[]) {
  test(`response language is explicitly instructed: ${language}`, () => {
    assert.match(buildSystemPrompt('analyze', language), new RegExp({ fr: 'in French', en: 'in English', ar: 'in Arabic' }[language]));
  });
}
test('analysis examples are localized and synthesis preserves unresolved conflicts', () => {
  assert.ok(buildSystemPrompt('analyze', 'ar').includes('"sections":["لا توجد أقسام صريحة"]'));
  assert.ok(buildSystemPrompt('analyze', 'fr').includes('"sections":["Aucune section explicite"]'));
  assert.ok(taskPrompts.summarize.includes('Neither conflicting value may appear as a confirmed decision'));
});
test('bounded repair fixes malformed JSON without silently accepting it', async () => {
  let calls = 0;
  const result = await runAgents('correct', sample, 'fr', '', '', async input => {
    calls++;
    if (calls === 1) return '{invalid';
    assert.match(input.repair!, /AI_FORMAT/);
    return JSON.stringify(fixtureResult('correct'));
  });
  assert.equal(calls, 2);
  assert.equal(result.suggestions.length, 1);
});
test('repeated malformed responses fail after two attempts', async () => {
  let calls = 0;
  await assert.rejects(runAgents('analyze', sample, 'fr', '', '', async () => { calls++; return '{}'; }), /AI_FORMAT/);
  assert.equal(calls, 2);
});
test('provider errors are not converted into successful responses or retried', async () => {
  let calls = 0;
  await assert.rejects(runAgents('verify', sample, 'fr', '', '', async () => { calls++; throw new Error('QUOTA'); }), /QUOTA/);
  assert.equal(calls, 1);
});
test('rejects wrong task contracts, invented facts evidence and unsupported contradictions', () => {
  assert.throws(() => validateActionResult('analyze', sample, fixtureResult('correct')), /AI_CONTRACT/);
  const invented = fixtureResult('analyze'); invented.analysis!.keyFacts[0].evidence = 'Invented source';
  assert.throws(() => validateActionResult('analyze', sample, invented), /AI_GROUNDING/);
  const contradiction = fixtureResult('verify'); contradiction.issues[0].evidence = [sample.split('\n')[1]];
  assert.throws(() => validateActionResult('verify', sample, contradiction), /AI_CONTRACT/);
});
test('targeted correction cannot escape selection', async () => {
  const selection = 'Les participant doit apporter leurs ordinateur.';
  const result = await runAgents('correct', sample, 'fr', 'Corrige seulement la sélection.', selection, async () => JSON.stringify(fixtureResult('correct')));
  assert.equal(result.suggestions[0].original, selection);
  assert.throws(() => validateActionResult('correct', sample, fixtureResult('correct'), "Budget : à compléter."), /AI_SELECTION/);
});
test('rejects overlapping changes and no-op replacements', () => {
  const result = fixtureResult('correct');
  result.suggestions.push({ original: 'participant', replacement: 'participants', explanation: 'Overlap' });
  assert.throws(() => validateActionResult('correct', sample, result), /AI_CONTRACT/);
  result.suggestions = [{ original: sample, replacement: sample, explanation: 'No change' }];
  assert.throws(() => validateActionResult('correct', sample, result), /AI_CONTRACT/);
});
test('chat carries bounded context separately from document and request', async () => {
  const conversation = [{ request: 'Quel projet ?', answer: 'Un atelier.' }];
  await runAgents('chat', sample, 'fr', 'Et le budget ?', '', async input => {
    assert.deepEqual(JSON.parse(input.user).conversation, conversation);
    return JSON.stringify({ summary: 'Le budget est à compléter.', issues: [], suggestions: [] });
  }, conversation);
});
