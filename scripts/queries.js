// Runs the three queries in queries.sql and prints the results as tables.
//
//   npm run queries
//
// Uses the same database settings as the API (see .env.example). With
// DB_DRIVER=pglite it runs against a fresh in-memory copy of the sample data,
// so it does not see transfers created in a running API.

import { readFile } from 'node:fs/promises';
import { createDb } from '../src/db.js';

const sql = await readFile(new URL('../queries.sql', import.meta.url), 'utf8');

// Split the file into one piece per query: each query ends with ";" at the end of a line.
const queries = sql
  .split(/;\s*$/m)
  .map((text) => text.trim())
  .filter((text) => text.length > 0);

const db = await createDb();
try {
  for (const query of queries) {
    // Use the first comment line of each query, e.g. "(a) PENDING transfers ...", as its title.
    const title = query.split('\n')[0].replace(/^--\s*/, '');
    const result = await db.query(query);
    console.log(`\n${title}`);
    if (result.rows.length === 0) {
      console.log('(no rows)');
    } else {
      console.table(result.rows);
    }
  }
} finally {
  await db.close();
}
