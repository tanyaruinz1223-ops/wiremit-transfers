// Database access. The rest of the code only uses db.query(sql, params) and
// db.close(), so it does not care which database driver is behind it.
//
// - Default: a real PostgreSQL server, settings read from environment variables.
// - DB_DRIVER=pglite: PGlite, which is PostgreSQL running inside Node with
//   nothing to install. Used by the tests and for running without Docker.

import { readFile } from 'node:fs/promises';

const SCHEMA_FILE = new URL('../schema.sql', import.meta.url);
const SEED_FILE = new URL('../seed.sql', import.meta.url);

export async function createPostgresDb() {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  return {
    query: (sql, params) => pool.query(sql, params),
    close: () => pool.end(),
  };
}

// Starts an empty in-memory database and loads schema.sql into it.
// The data is lost when the process stops.
export async function createPgliteDb({ seed = true } = {}) {
  const { PGlite } = await import('@electric-sql/pglite');
  const pglite = new PGlite();
  await pglite.exec(await readFile(SCHEMA_FILE, 'utf8'));
  if (seed) {
    await pglite.exec(await readFile(SEED_FILE, 'utf8'));
  }
  return {
    query: (sql, params) => pglite.query(sql, params),
    close: () => pglite.close(),
  };
}

export function createDb() {
  if (process.env.DB_DRIVER === 'pglite') {
    return createPgliteDb();
  }
  return createPostgresDb();
}
