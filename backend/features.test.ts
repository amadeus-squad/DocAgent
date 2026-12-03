import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { mainActions, type AgentResult } from '../shared/types.js';
import { sample, fixtureResult, pdfFixture, wordFixture } from './fixtures.js';

test('five HTTP actions through Groq SDK with a LOCAL simulated provider; TXT/PDF/DOCX imports', { timeout: 30_000 }, async () => {
  let correctionAttempts = 0;
  const provider = createServer(async (req, res) => {
    const buffers: Buffer[] = [];
    for await (const chunk of req) buffers.push(Buffer.from(chunk));
    const input = JSON.parse(Buffer.concat(buffers).toString()) as { messages: { role: string; content: string }[]; response_format: { type: string; json_schema: { strict: boolean; schema: { additionalProperties: boolean } } } };
    assert.equal(input.response_format.type, 'json_schema');
    assert.equal(input.response_format.json_schema.strict, true);
    assert.equal(input.response_format.json_schema.schema.additionalProperties, false);
    const system = input.messages[0].content;
    const action = mainActions.find((_action, i) => system.includes(`TASK ${i + 1} —`));
    assert.ok(action);
    res.setHeader('Content-Type', 'application/json');
    if (action === 'correct' && correctionAttempts++ === 0) {
      // Reproduce Groq's server-side JSON rejection, not just malformed client JSON.
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { code: 'json_validate_failed', message: 'Generated JSON does not match the expected schema.' } }));
      return;
    }
    res.end(JSON.stringify({ id: 'local-fixture', object: 'chat.completion', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(fixtureResult(action)) } }] }));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const providerPort = (provider.address() as { port: number }).port;
  const folder = mkdtempSync('/tmp/opencode/docagent-features-');
  const base = 'http://127.0.0.1:19318';
  const origin = 'http://localhost:5173';
  const backend = spawn(process.execPath, ['--import', 'tsx', 'index.ts'], {
    env: { ...process.env, PORT: '19318', DATABASE_PATH: join(folder, 'features.sqlite'), APP_ORIGIN: origin, NODE_ENV: 'test', GROQ_API_KEY: 'local-test-not-a-real-key', GROQ_MODEL: 'openai/gpt-oss-120b', GROQ_BASE_URL: `http://127.0.0.1:${providerPort}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  backend.stderr.on('data', chunk => { stderr += chunk.toString(); });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Startup timeout: ${stderr}`)), 12000);
      backend.stdout.on('data', chunk => { if (chunk.toString().includes('DocAgent backend:')) { clearTimeout(timer); resolve(); } });
      backend.once('exit', code => { clearTimeout(timer); reject(new Error(`Startup failed ${code}: ${stderr}`)); });
    });
    let cookie = '';
    async function call(path: string, method = 'GET', body?: unknown) {
      return fetch(`${base}/api${path}`, {
        method, headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    const account = await call('/auth/register', 'POST', { email: 'features@example.com', password: 'test-features-123' });
    assert.equal(account.status, 201);
    cookie = account.headers.get('set-cookie')!.split(';')[0];
    for (const [filename, data, expected] of [
      ['fixture.txt', Buffer.from(sample), '24 inscrits'],
      ['fixture.pdf', pdfFixture(), '24 participants'],
      ['fixture.docx', wordFixture(sample), '24 inscrits'],
    ] as const) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(data)]), filename);
      const response = await fetch(`${base}/api/import`, { method: 'POST', headers: { Cookie: cookie, Origin: origin }, body: form });
      const parsed = await response.json() as { content?: string; error?: string };
      assert.equal(response.status, 200, `${filename}: ${parsed.error}`);
      assert.ok(parsed.content?.includes(expected), filename);
    }
    const created = await call('/documents', 'POST', { title: 'Fonctions du défi', content: sample });
    const doc = await created.json() as { id: string };
    let correction: AgentResult | undefined;
    for (const action of mainActions) {
      const response = await call(`/documents/${doc.id}/run`, 'POST', { action, language: 'fr', version: 1 });
      const output = await response.json() as { error?: string; result: AgentResult };
      assert.equal(response.status, 200, `${action}: ${output.error}`);
      if (action === 'analyze') assert.ok(output.result.analysis?.keyFacts.length);
      if (action === 'correct') { correction = output.result; assert.ok(correction.suggestions.length); }
      if (action === 'verify') assert.ok(output.result.issues.some(issue => issue.kind === 'contradiction'));
      if (action === 'structure') assert.equal(output.result.suggestions[0].original, sample);
      if (action === 'summarize') assert.ok(output.result.synthesis?.keyPoints.length);
    }
    const list = await (await call('/documents')).json() as { content: string; version: number }[];
    assert.equal(correctionAttempts, 2, 'Provider-side JSON rejection must trigger exactly one repair');
    assert.equal(list[0].content, sample, 'AI proposals must not silently modify the document');
    assert.equal(list[0].version, 1);
    const suggestion = correction!.suggestions[0];
    const accepted = sample.replace(suggestion.original, suggestion.replacement);
    assert.equal((await call(`/documents/${doc.id}`, 'PUT', { title: 'Version validée', content: accepted, version: 1 })).status, 200);
    const history = await (await call(`/documents/${doc.id}/runs`)).json() as unknown[];
    assert.equal(history.length, 5);
  } finally {
    if (backend.exitCode === null) { const exit = once(backend, 'exit'); backend.kill(); await exit; }
    await new Promise<void>((resolve, reject) => provider.close(error => error ? reject(error) : resolve()));
    rmSync(folder, { recursive: true, force: true });
  }
});
