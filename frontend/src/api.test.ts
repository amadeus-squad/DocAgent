import test from 'node:test';
import assert from 'node:assert/strict';
import { request, ApiError } from './api.js';

async function withResponse(response: Response | Error, check: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    if (response instanceof Error) throw response;
    return response;
  };
  try { await check(); } finally { globalThis.fetch = original; }
}
test('accepts real JSON arrays and objects', async () => {
  await withResponse(Response.json([{ id: 'document' }]), async () => {
    assert.deepEqual(await request('/documents'), [{ id: 'document' }]);
  });
});
test('plain-text rate limit is not mislabeled as unavailable', async () => {
  await withResponse(new Response('Too many requests', { status: 429 }), async () => {
    await assert.rejects(request('/auth/login'), (error: unknown) => error instanceof ApiError && error.status === 429 && /Trop de requêtes/.test(error.message));
  });
});
test('rejects a successful HTML page instead of authenticating with an invalid object', async () => {
  await withResponse(new Response('<html>Vite fallback</html>'), async () => {
    await assert.rejects(request('/auth/login'), (error: unknown) => error instanceof ApiError && error.code === 'INVALID_RESPONSE');
  });
});
test('preserves actionable backend JSON errors', async () => {
  await withResponse(Response.json({ error: 'Renseignez Groq', code: 'GROQ_CONFIG' }, { status: 503 }), async () => {
    await assert.rejects(request('/run'), /Renseignez Groq/);
  });
});
test('diagnoses refused proxy and network errors', async () => {
  await withResponse(new Response('', { status: 502 }), async () => { await assert.rejects(request('/auth/me'), /Backend inaccessible/); });
  await withResponse(new TypeError('Failed to fetch'), async () => {
    await assert.rejects(request('/auth/me'), (error: unknown) => error instanceof ApiError && error.code === 'NETWORK_ERROR');
  });
});
