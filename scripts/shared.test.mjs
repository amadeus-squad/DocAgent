import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test('standalone frontend and backend keep their API contracts in sync', async () => {
  for (const name of ['types', 'formats', 'reports', 'text']) {
    const backend = await readFile(resolve(import.meta.dirname, `../backend/shared/${name}.ts`), 'utf8');
    const frontend = await readFile(resolve(import.meta.dirname, `../frontend/src/shared/${name}.ts`), 'utf8');
    assert.equal(frontend, backend, `Shared ${name}.ts differs between applications`);
  }
});
