import pg from 'pg';
import { randomUUID } from 'node:crypto';

// Tests never connect to the application's DATABASE_URL, even when it is set.
const localTestUrl = 'postgresql://docagent:docagent_dev_only@127.0.0.1:55432/docagent';

export async function createTestDatabase() {
  const connectionString = process.env.TEST_DATABASE_URL || localTestUrl;
  const name = `docagent_test_${randomUUID().replace(/-/g, '')}`;
  const admin = new pg.Client({ connectionString });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const database = new URL(connectionString);
  database.pathname = `/${name}`;
  return {
    url: database.toString(),
    async cleanup() {
      const client = new pg.Client({ connectionString });
      await client.connect();
      try {
        await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await client.end();
      }
    },
  };
}
