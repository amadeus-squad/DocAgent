import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { createTestDatabase } from './test-db.js';

test('SQLite data migrates once into an empty PostgreSQL database without deleting the source', async () => {
  const folder = mkdtempSync('/tmp/opencode/docagent-migrate-');
  const source = join(folder, 'old.sqlite');
  const sqlite = new DatabaseSync(source);
  const database = await createTestDatabase();
  try {
    sqlite.exec(`
      CREATE TABLE users (id TEXT, email TEXT, password TEXT);
      CREATE TABLE sessions (token TEXT, user_id TEXT, expires INTEGER);
      CREATE TABLE documents (id TEXT, user_id TEXT, title TEXT, content TEXT, version INTEGER, updated_at TEXT);
      CREATE TABLE versions (document_id TEXT, version INTEGER, title TEXT, content TEXT, created_at TEXT);
      CREATE TABLE runs (id TEXT, document_id TEXT, action TEXT, document_version INTEGER, result TEXT, created_at TEXT);
      INSERT INTO users VALUES ('u1', 'user@example.com', 'hash');
      INSERT INTO documents VALUES ('d1', 'u1', 'Titre', 'Contenu original', 1, '2026-12-04T00:00:00.000Z');
      INSERT INTO versions VALUES ('d1', 1, 'Titre', 'Contenu original', '2026-12-04T00:00:00.000Z');
      INSERT INTO runs VALUES ('r1', 'd1', 'analyze', 1, '{"summary":"OK","issues":[],"suggestions":[]}', '2026-12-04T00:00:00.000Z');
    `);
    sqlite.close();
    const migrate = () => spawnSync(process.execPath, ['--import', 'tsx', 'migrate-sqlite.ts', source], {
      cwd: import.meta.dirname, env: { ...process.env, DATABASE_URL: database.url }, encoding: 'utf8',
    });
    const first = migrate();
    assert.equal(first.status, 0, first.stderr);
    const client = new pg.Client({ connectionString: database.url });
    await client.connect();
    try {
      const { rows } = await client.query('SELECT title, content, source_format FROM documents WHERE id = $1', ['d1']);
      assert.deepEqual(rows, [{ title: 'Titre', content: 'Contenu original', source_format: null }]);
      assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM versions')).rows[0].count, 1);
      assert.equal((await client.query('SELECT COUNT(*)::int AS count FROM runs')).rows[0].count, 1);
    } finally { await client.end(); }
    const second = migrate();
    assert.notEqual(second.status, 0);
    assert.match(second.stderr, /destination must be empty/);
    const original = new DatabaseSync(source, { readOnly: true });
    assert.equal(original.prepare('SELECT COUNT(*) AS count FROM users').get()?.count, 1);
    original.close();
  } finally {
    await database.cleanup();
    rmSync(folder, { recursive: true, force: true });
  }
});
