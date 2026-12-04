import './env.js';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { db, initializeDatabase } from './db.js';

const sourceFile = process.argv[2];
if (!sourceFile || !existsSync(sourceFile)) {
  console.error('Usage: npm run migrate:sqlite -- /absolute/path/to/docagent.sqlite');
  process.exitCode = 1;
} else {
  const sqlite = new DatabaseSync(resolve(sourceFile), { readOnly: true });
  try {
    await initializeDatabase();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      // Fail rather than silently merging or overwriting existing accounts/documents.
      for (const table of ['users', 'sessions', 'documents', 'versions', 'runs']) {
        if ((await client.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount) {
          throw new Error('PostgreSQL destination must be empty. No data was changed.');
        }
      }
      const columns = (sqlite.prepare('PRAGMA table_info(documents)').all() as { name: string }[]).map(row => row.name);
      const format = columns.includes('source_format') ? 'source_format' : 'NULL AS source_format';
      const tables = [
        { name: 'users', fields: 'id, email, password' },
        { name: 'sessions', fields: 'token, user_id, expires' },
        { name: 'documents', fields: `id, user_id, title, content, version, updated_at, ${format}` },
        { name: 'versions', fields: 'document_id, version, title, content, created_at' },
        { name: 'runs', fields: 'id, document_id, action, document_version, result, created_at' },
      ];
      for (const table of tables) {
        const rows = sqlite.prepare(`SELECT ${table.fields} FROM ${table.name}`).all() as Record<string, unknown>[];
        for (const row of rows) {
          const fields = Object.keys(row);
          await client.query(
            `INSERT INTO ${table.name} (${fields.join(', ')}) VALUES (${fields.map((_, index) => `$${index + 1}`).join(', ')})`,
            Object.values(row),
          );
        }
        console.log(`${table.name}: ${rows.length} imported`);
      }
      await client.query('COMMIT');
      console.log('Migration completed. Keep the SQLite file as a backup.');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Migration failed:', error instanceof Error ? error.message : 'Unknown error');
    process.exitCode = 1;
  } finally {
    sqlite.close();
    await db.end();
  }
}
