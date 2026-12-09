import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createPgliteDb } from '../src/db.js';

// These tests run the real schema.sql in an in-memory PostgreSQL (PGlite),
// so the constraints and SQL are tested too, with no database to install.

let db;
let app;

before(async () => {
  db = await createPgliteDb({ seed: false });
  await db.query(`INSERT INTO customers (full_name, email) VALUES
    ('Test Customer One', 'one@example.com'),
    ('Test Customer Two', 'two@example.com')`);
  await db.query(`INSERT INTO recipients (customer_id, full_name, phone) VALUES
    (1, 'Recipient Of One', '+263770000001'),
    (2, 'Recipient Of Two', '+263770000002')`);
  app = createApp(db);
});

after(async () => {
  await db.close();
});

async function createTransfer(amount = 100) {
  const res = await request(app).post('/transfers').send({ customerId: 1, recipientId: 1, amount });
  assert.equal(res.status, 201);
  return res.body;
}

describe('GET /health', () => {
  test('returns ok when the database answers', async () => {
    const res = await request(app).get('/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  test('returns an error when the database cannot be reached', async () => {
    const brokenDb = {
      query: async () => {
        throw new Error('connection refused');
      },
    };
    const res = await request(createApp(brokenDb)).get('/health');
    assert.equal(res.status, 503);
    assert.equal(res.body.status, 'error');
  });
});

describe('POST /transfers', () => {
  test('creates a PENDING transfer with the fee and total worked out', async () => {
    const res = await request(app).post('/transfers').send({ customerId: 1, recipientId: 1, amount: 100 });
    assert.equal(res.status, 201);
    assert.equal(res.body.customerId, 1);
    assert.equal(res.body.recipientId, 1);
    assert.equal(res.body.amount, 100);
    assert.equal(res.body.fee, 3);
    assert.equal(res.body.total, 103);
    assert.equal(res.body.status, 'PENDING');
    assert.ok(Number.isInteger(res.body.id));
    assert.ok(res.body.createdAt);
  });

  test('uses the minimum fee for small amounts', async () => {
    const transfer = await createTransfer(66.67);
    assert.equal(transfer.fee, 2);
    assert.equal(transfer.total, 68.67);
  });

  test('accepts the lowest and highest allowed amounts', async () => {
    assert.equal((await createTransfer(10)).total, 12);
    assert.equal((await createTransfer(1000)).total, 1030);
  });

  const invalidBodies = [
    ['amount below 10', { customerId: 1, recipientId: 1, amount: 9.99 }, /between 10 and 1000/],
    ['amount above 1000', { customerId: 1, recipientId: 1, amount: 1000.01 }, /between 10 and 1000/],
    ['amount with 3 decimal places', { customerId: 1, recipientId: 1, amount: 10.005 }, /2 decimal places/],
    ['amount sent as text', { customerId: 1, recipientId: 1, amount: '100' }, /amount/],
    ['missing amount', { customerId: 1, recipientId: 1 }, /amount/],
    ['missing customerId', { recipientId: 1, amount: 100 }, /customerId/],
    ['missing recipientId', { customerId: 1, amount: 100 }, /recipientId/],
    ['customer that does not exist', { customerId: 999, recipientId: 1, amount: 100 }, /customer 999 does not exist/],
    ['recipient that does not exist', { customerId: 1, recipientId: 999, amount: 100 }, /recipient 999 does not exist/],
    ['recipient of another customer', { customerId: 1, recipientId: 2, amount: 100 }, /does not belong/],
  ];

  for (const [name, body, expectedMessage] of invalidBodies) {
    test(`returns 400 for ${name}`, async () => {
      const res = await request(app).post('/transfers').send(body);
      assert.equal(res.status, 400);
      assert.match(res.body.error, expectedMessage);
    });
  }

  test('returns 400 when the body is not valid JSON', async () => {
    const res = await request(app).post('/transfers').set('Content-Type', 'application/json').send('{not json');
    assert.equal(res.status, 400);
  });
});

describe('GET /transfers/:id', () => {
  test('returns one transfer', async () => {
    const created = await createTransfer(50);
    const res = await request(app).get(`/transfers/${created.id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, created);
  });

  test('returns 404 when the transfer does not exist', async () => {
    const res = await request(app).get('/transfers/999999');
    assert.equal(res.status, 404);
  });

  test('returns 400 when the id is not a number', async () => {
    const res = await request(app).get('/transfers/abc');
    assert.equal(res.status, 400);
  });
});

describe('PATCH /transfers/:id/cancel', () => {
  test('cancels a PENDING transfer', async () => {
    const created = await createTransfer();
    const res = await request(app).patch(`/transfers/${created.id}/cancel`);
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'CANCELLED');
  });

  test('returns 409 when the transfer is already cancelled', async () => {
    const created = await createTransfer();
    await request(app).patch(`/transfers/${created.id}/cancel`);
    const res = await request(app).patch(`/transfers/${created.id}/cancel`);
    assert.equal(res.status, 409);
  });

  test('returns 409 when the transfer is PAID', async () => {
    const created = await createTransfer();
    await db.query("UPDATE transfers SET status = 'PAID' WHERE id = $1", [created.id]);
    const res = await request(app).patch(`/transfers/${created.id}/cancel`);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /PAID/);
  });

  test('returns 404 when the transfer does not exist', async () => {
    const res = await request(app).patch('/transfers/999999/cancel');
    assert.equal(res.status, 404);
  });
});

describe('GET /customers/:id/transfers', () => {
  test('lists only that customer\'s transfers, newest first', async () => {
    const older = await request(app).post('/transfers').send({ customerId: 2, recipientId: 2, amount: 20 });
    const newer = await request(app).post('/transfers').send({ customerId: 2, recipientId: 2, amount: 30 });
    // Make the order certain even if both rows were created in the same instant.
    await db.query("UPDATE transfers SET created_at = now() - INTERVAL '1 hour' WHERE id = $1", [older.body.id]);

    const res = await request(app).get('/customers/2/transfers');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((t) => t.id), [newer.body.id, older.body.id]);
    assert.ok(res.body.every((t) => t.customerId === 2));
  });

  test('filters by status', async () => {
    const created = await createTransfer();
    await request(app).patch(`/transfers/${created.id}/cancel`);

    const res = await request(app).get('/customers/1/transfers?status=cancelled');
    assert.equal(res.status, 200);
    assert.ok(res.body.length >= 1);
    assert.ok(res.body.every((t) => t.status === 'CANCELLED'));
  });

  test('returns 400 for a status that does not exist', async () => {
    const res = await request(app).get('/customers/1/transfers?status=DONE');
    assert.equal(res.status, 400);
  });

  test('returns 404 when the customer does not exist', async () => {
    const res = await request(app).get('/customers/999/transfers');
    assert.equal(res.status, 404);
  });
});

describe('web page and the endpoints it uses', () => {
  test('GET / serves the web page', async () => {
    const res = await request(app).get('/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
  });

  test('GET /customers/:id returns one customer', async () => {
    const res = await request(app).get('/customers/1');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { id: 1, fullName: 'Test Customer One' });
  });

  test('GET /customers/:id returns 404 for a customer that does not exist', async () => {
    const res = await request(app).get('/customers/999');
    assert.equal(res.status, 404);
  });

  test('GET /customers/:id/recipients lists only that customer\'s recipients', async () => {
    const res = await request(app).get('/customers/1/recipients');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((r) => r.fullName), ['Recipient Of One']);
  });

  test('GET /customers/:id/recipients returns 404 for a customer that does not exist', async () => {
    const res = await request(app).get('/customers/999/recipients');
    assert.equal(res.status, 404);
  });
});

describe('POST /customers/:id/recipients', () => {
  test('adds a recipient that can then receive a transfer', async () => {
    const res = await request(app)
      .post('/customers/1/recipients')
      .send({ fullName: '  New Recipient ', phone: '+263 77 123 4567' });
    assert.equal(res.status, 201);
    assert.equal(res.body.fullName, 'New Recipient');
    assert.equal(res.body.phone, '+263771234567');

    const transfer = await request(app)
      .post('/transfers')
      .send({ customerId: 1, recipientId: res.body.id, amount: 100 });
    assert.equal(transfer.status, 201);
  });

  const invalidBodies = [
    ['missing name', { phone: '+263771234567' }, /fullName/],
    ['name too short', { fullName: 'A', phone: '+263771234567' }, /fullName/],
    ['missing phone', { fullName: 'New Recipient' }, /phone/],
    ['phone without +', { fullName: 'New Recipient', phone: '0771234567' }, /phone/],
    ['phone with letters', { fullName: 'New Recipient', phone: '+26377abc4567' }, /phone/],
  ];

  for (const [name, body, expectedMessage] of invalidBodies) {
    test(`returns 400 for ${name}`, async () => {
      const res = await request(app).post('/customers/1/recipients').send(body);
      assert.equal(res.status, 400);
      assert.match(res.body.error, expectedMessage);
    });
  }

  test('returns 404 when the customer does not exist', async () => {
    const res = await request(app)
      .post('/customers/999/recipients')
      .send({ fullName: 'New Recipient', phone: '+263771234567' });
    assert.equal(res.status, 404);
  });
});
