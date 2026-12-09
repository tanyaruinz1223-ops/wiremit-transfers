import { fileURLToPath } from 'node:url';
import express from 'express';
import { calculateFeeCents, hasAtMostTwoDecimals, toCents, toDollars } from './fee.js';

const MIN_AMOUNT = 10;
const MAX_AMOUNT = 1000;
const STATUSES = ['PENDING', 'PAID', 'FAILED', 'CANCELLED'];
const MAX_ID = 2147483647; // largest value a PostgreSQL INTEGER can hold
// A "+", then a country code that does not start with 0, then 7 to 14 more digits.
const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/;
const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));

// An error that carries the HTTP status code to send back.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isValidId(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_ID;
}

// Reads an id from the URL (always a string) and checks it.
function parseIdParam(value, name) {
  const id = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!isValidId(id)) {
    throw new HttpError(400, `${name} must be a positive whole number`);
  }
  return id;
}

// Formats cents like 6667 as the string "66.67" for the database.
function centsToSql(cents) {
  return (cents / 100).toFixed(2);
}

// Turns a database row (snake_case, money as strings) into the JSON we return.
function toTransfer(row) {
  return {
    id: row.id,
    customerId: row.customer_id,
    recipientId: row.recipient_id,
    amount: Number(row.amount),
    fee: Number(row.fee),
    total: Number(row.total),
    status: row.status,
    createdAt: row.created_at,
  };
}

function toRecipient(row) {
  return { id: row.id, fullName: row.full_name, phone: row.phone };
}

// The app is built by a function that receives the database, so the tests
// can pass in a test database.
export function createApp(db) {
  const app = express();
  app.use(express.json());

  // Serves the web page in the public folder at http://localhost:3000/
  app.use(express.static(PUBLIC_DIR));

  app.get('/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (err) {
      res.status(503).json({ status: 'error', error: 'database cannot be reached' });
    }
  });

  app.post('/transfers', async (req, res) => {
    const { customerId, recipientId, amount } = req.body ?? {};

    if (!isValidId(customerId)) {
      throw new HttpError(400, 'customerId is required and must be a positive whole number');
    }
    if (!isValidId(recipientId)) {
      throw new HttpError(400, 'recipientId is required and must be a positive whole number');
    }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      throw new HttpError(400, 'amount is required and must be a number');
    }
    if (!hasAtMostTwoDecimals(amount)) {
      throw new HttpError(400, 'amount must have at most 2 decimal places');
    }
    if (amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
      throw new HttpError(400, `amount must be between ${MIN_AMOUNT} and ${MAX_AMOUNT} USD`);
    }

    const customer = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (customer.rows.length === 0) {
      throw new HttpError(400, `customer ${customerId} does not exist`);
    }

    const recipient = await db.query('SELECT customer_id FROM recipients WHERE id = $1', [recipientId]);
    if (recipient.rows.length === 0) {
      throw new HttpError(400, `recipient ${recipientId} does not exist`);
    }
    if (recipient.rows[0].customer_id !== customerId) {
      throw new HttpError(400, `recipient ${recipientId} does not belong to customer ${customerId}`);
    }

    const amountCents = toCents(amount);
    const feeCents = calculateFeeCents(amountCents);
    const totalCents = amountCents + feeCents;

    const inserted = await db.query(
      `INSERT INTO transfers (customer_id, recipient_id, amount, fee, total, status)
       VALUES ($1, $2, $3, $4, $5, 'PENDING')
       RETURNING *`,
      [customerId, recipientId, centsToSql(amountCents), centsToSql(feeCents), centsToSql(totalCents)],
    );
    res.status(201).json(toTransfer(inserted.rows[0]));
  });

  app.get('/transfers/:id', async (req, res) => {
    const id = parseIdParam(req.params.id, 'transfer id');
    const found = await db.query('SELECT * FROM transfers WHERE id = $1', [id]);
    if (found.rows.length === 0) {
      throw new HttpError(404, `transfer ${id} not found`);
    }
    res.json(toTransfer(found.rows[0]));
  });

  app.patch('/transfers/:id/cancel', async (req, res) => {
    const id = parseIdParam(req.params.id, 'transfer id');

    // One statement checks the status and changes it, so two cancel requests
    // arriving at the same moment cannot both succeed.
    const cancelled = await db.query(
      `UPDATE transfers SET status = 'CANCELLED'
       WHERE id = $1 AND status = 'PENDING'
       RETURNING *`,
      [id],
    );
    if (cancelled.rows.length === 1) {
      res.json(toTransfer(cancelled.rows[0]));
      return;
    }

    // Nothing was updated: either the transfer is missing or it is not PENDING.
    const found = await db.query('SELECT status FROM transfers WHERE id = $1', [id]);
    if (found.rows.length === 0) {
      throw new HttpError(404, `transfer ${id} not found`);
    }
    throw new HttpError(409, `transfer ${id} is ${found.rows[0].status} and only PENDING transfers can be cancelled`);
  });

  // The next three endpoints are extra (not in the brief). The web page uses
  // them to show the customer's name, fill the recipient dropdown and add a new recipient.
  app.get('/customers/:id', async (req, res) => {
    const customerId = parseIdParam(req.params.id, 'customer id');
    const found = await db.query('SELECT id, full_name FROM customers WHERE id = $1', [customerId]);
    if (found.rows.length === 0) {
      throw new HttpError(404, `customer ${customerId} not found`);
    }
    res.json({ id: found.rows[0].id, fullName: found.rows[0].full_name });
  });

  app.get('/customers/:id/recipients', async (req, res) => {
    const customerId = parseIdParam(req.params.id, 'customer id');
    const customer = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (customer.rows.length === 0) {
      throw new HttpError(404, `customer ${customerId} not found`);
    }
    const found = await db.query(
      'SELECT id, full_name, phone FROM recipients WHERE customer_id = $1 ORDER BY id',
      [customerId],
    );
    res.json(found.rows.map(toRecipient));
  });

  app.post('/customers/:id/recipients', async (req, res) => {
    const customerId = parseIdParam(req.params.id, 'customer id');
    const { fullName, phone } = req.body ?? {};

    if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
      throw new HttpError(400, 'fullName is required and must be 2 to 100 characters');
    }
    // Spaces are allowed when typing (+263 77 123 4567) but are removed before saving.
    const cleanPhone = typeof phone === 'string' ? phone.replace(/\s+/g, '') : '';
    if (!PHONE_PATTERN.test(cleanPhone)) {
      throw new HttpError(400, 'phone is required in international format, for example +263771234567');
    }

    const customer = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (customer.rows.length === 0) {
      throw new HttpError(404, `customer ${customerId} not found`);
    }

    const inserted = await db.query(
      `INSERT INTO recipients (customer_id, full_name, phone)
       VALUES ($1, $2, $3)
       RETURNING id, full_name, phone`,
      [customerId, fullName.trim(), cleanPhone],
    );
    res.status(201).json(toRecipient(inserted.rows[0]));
  });

  app.get('/customers/:id/transfers', async (req, res) => {
    const customerId = parseIdParam(req.params.id, 'customer id');

    let status = null;
    if (req.query.status !== undefined) {
      status = String(req.query.status).toUpperCase();
      if (!STATUSES.includes(status)) {
        throw new HttpError(400, `status must be one of ${STATUSES.join(', ')}`);
      }
    }

    const customer = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
    if (customer.rows.length === 0) {
      throw new HttpError(404, `customer ${customerId} not found`);
    }

    // When no status filter is given, $2 is NULL and every status matches.
    const found = await db.query(
      `SELECT * FROM transfers
       WHERE customer_id = $1
         AND ($2::text IS NULL OR status = $2)
       ORDER BY created_at DESC, id DESC`,
      [customerId, status],
    );
    res.json(found.rows.map(toTransfer));
  });

  // Any URL that did not match a route above.
  app.use((req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  // Every error thrown in a route ends up here.
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'request body must be valid JSON' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'internal server error' });
  });

  return app;
}
