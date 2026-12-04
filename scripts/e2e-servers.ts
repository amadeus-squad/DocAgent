import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { mainActions } from '../backend/shared/types.js';
import { fixtureResult } from '../backend/fixtures.js';

// Browser tests use real frontend/backend processes and an explicitly simulated AI.
// Never touch the user's database, credentials or running development servers.
const folder = mkdtempSync('/tmp/opencode/docagent-browser-');
const provider = createServer(async (req, res) => {
  const buffers: Buffer[] = [];
  for await (const chunk of req) buffers.push(Buffer.from(chunk));
  const body = JSON.parse(Buffer.concat(buffers).toString());
  const prompt = body.messages[0].content as string;
  const action = mainActions.find((_action, i) => prompt.includes(`TASK ${i + 1} —`));
  const result = action ? fixtureResult(action) : { summary: 'Le budget est à compléter dans le document.', issues: [], suggestions: [] };
  if (action === 'correct') result.suggestions.push({
    original: 'Rapport fictif : atelier numérique.',
    replacement: 'Rapport fictif — Atelier numérique.',
    explanation: 'Suggestion de présentation du titre.',
  });
  const selection = JSON.parse(body.messages.find((message: { role: string }) => message.role === 'user').content).selection as string;
  if (selection) result.suggestions = result.suggestions.filter(suggestion => selection.includes(suggestion.original));
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ id: 'browser-fixture', object: 'chat.completion', choices: [{
    index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(result) },
  }] }));
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');
const providerPort = (provider.address() as { port: number }).port;
const env = {
  ...process.env, NODE_ENV: 'test', PORT: '19319',
  DATABASE_PATH: `${folder}/browser.sqlite`,
  APP_ORIGIN: 'http://127.0.0.1:5175',
  DOCAGENT_BACKEND_URL: 'http://127.0.0.1:19319',
  GROQ_API_KEY: 'browser-fixture-not-a-real-key',
  GROQ_MODEL: 'browser-fixture',
  GROQ_BASE_URL: `http://127.0.0.1:${providerPort}`,
};
const children = [
  spawn(process.execPath, ['--import', 'tsx', 'backend/index.ts'], { env, stdio: 'inherit' }),
  spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5175'], { env, cwd: resolve('frontend'), stdio: 'inherit' }),
  // A second frontend deliberately points to a port with no backend.
  spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5176'], { env: { ...env, PORT: '19320', DOCAGENT_BACKEND_URL: 'http://127.0.0.1:19320' }, cwd: resolve('frontend'), stdio: 'inherit' }),
];
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await Promise.all(children.map(async child => {
    if (!child.pid || child.exitCode !== null) return;
    const exit = once(child, 'exit');
    try { child.kill('SIGTERM'); } catch { return; }
    await exit;
  }));
  provider.closeAllConnections();
  await new Promise<void>(resolve => provider.close(() => resolve()));
  rmSync(folder, { recursive: true, force: true });
}
process.on('SIGTERM', () => { void close(); });
process.on('SIGINT', () => { void close(); });
children.forEach(child => child.on('exit', code => {
  if (!closing) { console.error(`Browser test service exited: ${code}`); process.exitCode = 1; void close(); }
}));
