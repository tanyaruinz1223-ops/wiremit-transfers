import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

// Loads schema.sql and seed.sql into an in-memory PostgreSQL, then checks the
// constraints and runs the three queries from queries.sql against the sample data.

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

let db;
let queryResults;

before(async () => {
  db = new PGlite();
  await db.exec(await read('schema.sql'));
  await db.exec(await read('seed.sql'));
  // exec() returns one result per statement, in file order: (a), (b), (c).
  queryResults = await db.exec(await read('queries.sql'));
});

after(async () => {
  await db.close();
});

test('sample data has at least 3 customers, 4 recipients and 10 transfers', async () => {
  const counts = await db.query(`SELECT
    (SELECT count(*) FROM customers)::int  AS customers,
    (SELECT count(*) FROM recipients)::int AS recipients,
    (SELECT count(*) FROM transfers)::int  AS transfers,
    (SELECT count(DISTINCT status) FROM transfers)::int AS statuses`);
  const row = counts.rows[0];
  assert.ok(row.customers >= 3);
  assert.ok(row.recipients >= 4);
  assert.ok(row.transfers >= 10);
  assert.equal(row.statuses, 4);
});

test('query (a) lists PENDING transfers older than 1 hour, oldest first', () => {
  const rows = queryResults[0].rows;
  assert.deepEqual(rows.map((r) => r.id), [6, 2]);
  assert.equal(rows[0].customer_name, 'Rudo Ncube');
  assert.equal(rows[0].recipient_name, 'Blessing Ncube');
});

test('query (b) orders customers by total amount, highest first', () => {
  const totals = queryResults[1].rows.map((r) => Number(r.total_amount));
  const sorted = [...totals].sort((x, y) => y - x);
  assert.deepEqual(totals, sorted);
});

test('query (c) lists customers who have never sent a transfer', () => {
  const rows = queryResults[2].rows;
  assert.deepEqual(rows.map((r) => r.full_name), ['Nyasha Dube']);
});

test('the database rejects a status outside the four allowed values', async () => {
  await assert.rejects(
    db.query(`INSERT INTO transfers (customer_id, recipient_id, amount, fee, total, status)
              VALUES (1, 1, 100, 3, 103, 'DONE')`),
    /transfers_status_valid/,
  );
});

test('the database rejects an amount outside 10 to 1000', async () => {
  await assert.rejects(
    db.query(`INSERT INTO transfers (customer_id, recipient_id, amount, fee, total)
              VALUES (1, 1, 5, 2, 7)`),
    /transfers_amount_range/,
  );
});

test('the database rejects a total that is not amount plus fee', async () => {
  await assert.rejects(
    db.query(`INSERT INTO transfers (customer_id, recipient_id, amount, fee, total)
              VALUES (1, 1, 100, 3, 100)`),
    /transfers_total_sum/,
  );
});

test('the database rejects a recipient that belongs to another customer', async () => {
  // Recipient 3 belongs to customer 2, not customer 1.
  await assert.rejects(
    db.query(`INSERT INTO transfers (customer_id, recipient_id, amount, fee, total)
              VALUES (1, 3, 100, 3, 103)`),
    /foreign key/,
  );
});
