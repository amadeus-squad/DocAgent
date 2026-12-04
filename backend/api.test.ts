import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createTestDatabase } from './test-db.js';

test('accounts, access isolation, versions, import and origin protection', { timeout: 30_000 }, async () => {
  const database = await createTestDatabase();
  const port = 19317;
  const base = `http://127.0.0.1:${port}`;
  const origin = 'http://localhost:5173';
  const server = spawn(process.execPath, ['--import', 'tsx', 'index.ts'], {
    env: {
      ...process.env, DATABASE_URL: database.url, PORT: String(port),
      APP_ORIGIN: `${origin},http://127.0.0.1:5173`, GROQ_API_KEY: '', GROQ_MODEL: '', NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  server.stderr.on('data', data => { stderr += data.toString(); });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Startup timed out: ${stderr}`)), 12_000);
      server.stdout.on('data', data => {
        if (data.toString().includes('DocAgent backend:')) { clearTimeout(timer); resolve(); }
      });
      server.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited: ${code}; ${stderr}`)); });
    });
    async function call(path: string, method = 'GET', body?: unknown, cookie = '', requestOrigin = origin) {
      return fetch(`${base}/api${path}`, {
        method,
        headers: { Origin: requestOrigin, 'Content-Type': 'application/json', Cookie: cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    assert.equal((await call('/documents')).status, 401);
    assert.equal((await call('/auth/register', 'POST', { email: 'a@example.com', password: 'test-password-123' }, '', 'http://evil.test')).status, 403);
    for (const blocked of ['null', 'http://localhost:5174', 'http://127.0.0.1.evil.test:5173']) {
      assert.equal((await call('/auth/register', 'POST', { email: 'a@example.com', password: 'test-password-123' }, '', blocked)).status, 403);
    }
    assert.equal((await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@example.com', password: 'test-password-123' }),
    })).status, 403);
    const register = await call('/auth/register', 'POST', { email: 'a@example.com', password: 'test-password-123' });
    assert.equal(register.status, 201);
    const cookie = register.headers.get('set-cookie')!.split(';')[0];
    assert.match(register.headers.get('set-cookie')!, /HttpOnly/i);
    assert.equal((await call('/auth/me', 'GET', undefined, cookie)).status, 200);
    assert.equal((await call('/auth/login', 'POST', { email: 'a@example.com', password: 'wrong-password-123' })).status, 401);
    const login = await call('/auth/login', 'POST', { email: 'a@example.com', password: 'test-password-123' }, '', 'http://127.0.0.1:5173');
    assert.equal(login.status, 200);
    const create = await call('/documents', 'POST', { title: 'اختبار', content: 'Hello world.' }, cookie);
    assert.equal(create.status, 201);
    const doc = await create.json() as { id: string };
    const updated = await call(`/documents/${doc.id}`, 'PUT', { title: 'Test', content: 'Updated.', version: 1 }, cookie);
    assert.equal(updated.status, 200);
    assert.equal((await updated.json() as { version: number }).version, 2);
    assert.equal((await call(`/documents/${doc.id}`, 'PUT', { title: 'Test', content: 'Conflict', version: 1 }, cookie)).status, 409);
    const concurrent = await Promise.all([
      call(`/documents/${doc.id}`, 'PUT', { title: 'Test A', content: 'A', version: 2 }, cookie),
      call(`/documents/${doc.id}`, 'PUT', { title: 'Test B', content: 'B', version: 2 }, cookie),
    ]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
    const versions = await call(`/documents/${doc.id}/versions`, 'GET', undefined, cookie);
    assert.equal((await versions.json() as unknown[]).length, 3);
    const other = await call('/auth/register', 'POST', { email: 'b@example.com', password: 'test-password-123' });
    const otherCookie = other.headers.get('set-cookie')!.split(';')[0];
    assert.equal((await call(`/documents/${doc.id}/versions`, 'GET', undefined, otherCookie)).status, 404);
    assert.equal((await call(`/documents/${doc.id}`, 'DELETE', undefined, otherCookie)).status, 404);
    assert.equal((await call(`/documents/${doc.id}/run`, 'POST', { action: 'correct', language: 'fr', version: 3 }, cookie)).status, 503);
    const form = new FormData();
    form.append('file', new Blob(['مرحبا\nHello'], { type: 'text/plain' }), 'test.txt');
    const imported = await fetch(`${base}/api/import`, { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: form });
    assert.equal(imported.status, 200);
    assert.equal((await imported.json() as { content: string }).content, 'مرحبا\nHello');
    const unsupported = new FormData();
    unsupported.append('file', new Blob(['old doc']), 'test.doc');
    assert.equal((await fetch(`${base}/api/import`, { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: unsupported })).status, 400);
    const importedDoc = await call('/documents', 'POST', {
      title: 'Rapport', content: '24 inscrits', source_format: 'docx',
    }, cookie);
    const importedData = await importedDoc.json() as { id: string; source_format: string };
    assert.equal(importedData.source_format, 'docx');
    const listed = await call('/documents', 'GET', undefined, cookie);
    assert.ok((await listed.json() as { source_format?: string }[]).some(item => item.source_format === 'docx'));
    const exported = await call('/export', 'POST', { title: 'Rapport', content: '24 inscrits', format: 'pdf' }, cookie);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-type')!, /application\/pdf/);
    assert.match(exported.headers.get('content-disposition')!, /attachment/);
    assert.equal(Buffer.from(await exported.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    assert.equal((await call('/export', 'POST', { title: 'Rapport', content: 'x', format: 'exe' }, cookie)).status, 400);
    assert.equal((await call(`/documents/${importedData.id}`, 'DELETE', undefined, cookie)).status, 200);
    assert.equal((await call(`/documents/${doc.id}`, 'DELETE', undefined, cookie)).status, 200);
    assert.equal((await call(`/documents/${doc.id}/versions`, 'GET', undefined, cookie)).status, 404);
    await call('/auth/logout', 'POST', {}, cookie);
    assert.equal((await call('/auth/me', 'GET', undefined, cookie)).status, 401);
    assert.equal((await call('/health')).status, 200);
    let limited: Response | undefined;
    for (let i = 0; i < 26; i++) {
      limited = await call('/auth/login', 'POST', {});
      if (limited.status === 429) break;
    }
    assert.equal(limited?.status, 429);
    assert.match(limited!.headers.get('content-type')!, /application\/json/);
    assert.equal((await limited!.json() as { code: string }).code, 'RATE_LIMITED');
  } finally {
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      await exited;
    }
    await database.cleanup();
  }
});
