# Wiremit transfers service

First version of a transfers service for the Wiremit graduate trainee practical.
Customers send money in USD to recipients they have saved. The fee is 3% of the
amount with a minimum of USD 2.00, and amounts must be between USD 10 and USD 1,000.

Built with Node.js, Express and PostgreSQL.

## Where I focused and why

I focused on the **backend and the data**: the schema constraints, exact money
handling, input validation and tests. A transfers service is about money, so I
wanted wrong data to be impossible to save, not only unlikely. The same rules
are enforced twice, once in the API (clear error messages) and once in the
database (constraints), and the tests run against the real `schema.sql`.

I also added a **simple web page** at http://localhost:3000/ where a customer
can send, view, filter and cancel their transfers and add recipients, because
I have web experience and it makes the service easy to try. It is one plain HTML file with no build step, and it shows
the API's own error messages, so all the checking stays in the API.

Docker and CI are covered at a working level: CI runs the tests on every push
and also starts the whole stack with Docker Compose and calls the API.

## How to start the service

### With Docker (PostgreSQL)

```bash
cp .env.example .env        # then set your own DB_PASSWORD
docker compose up --build
```

This starts PostgreSQL, loads `schema.sql` and `seed.sql`, and starts the API on
http://localhost:3000. Open that address in a browser for the web page.

To start again with a fresh database: `docker compose down --volumes`.

### Without Docker

Needs Node.js 22 or newer. This uses PGlite, which is PostgreSQL running inside
Node, with the same schema and sample data held in memory.

```bash
npm install
cp .env.example .env        # then uncomment DB_DRIVER=pglite
npm start
```

### In GitHub Codespaces (Docker in the browser)

If Docker is not available on your machine, a codespace already has it.

1. On the repository page, click **Code → Codespaces → Create codespace on main**.
2. In the terminal at the bottom of the codespace, run:

   ```bash
   cp .env.example .env
   docker compose up --build -d --wait
   ```

3. When port 3000 is offered, click **Open in Browser** (or use the **Ports** tab).
4. Stop with `docker compose down`, then stop the codespace from
   https://github.com/codespaces so it does not use up free hours.

## How to see the results of the three queries

With Docker running, this runs `queries.sql` against the live database, so it
includes any transfers you created through the API or the web page:

```bash
docker compose exec db psql -U wiremit -d transfers -f /queries.sql
```

(Use your own `DB_USER` and `DB_NAME` if you changed them in `.env`.)

Without Docker, `npm run queries` prints the same three results as tables.
With `DB_DRIVER=pglite` it uses a fresh copy of the sample data, so it does not
see transfers created in a running API.

## How to run the tests

```bash
npm install
npm test
```

No database is needed. The tests load `schema.sql` into an in-memory PostgreSQL
(PGlite), so they also check the constraints and the SQL in `queries.sql`.

- `test/fee.test.js`: the fee function, including the five cases from the brief
- `test/api.test.js`: all the endpoints, including invalid input, and that the web page is served
- `test/sql.test.js`: the sample data, the three queries and the database constraints

GitHub Actions runs these on every push. A second CI job builds the Docker
image, starts the stack with Docker Compose, calls the API and runs
`queries.sql` against real PostgreSQL.

## Endpoints

| Endpoint | What it does |
| --- | --- |
| `GET /health` | `{"status":"ok"}`, or 503 if the database cannot be reached |
| `POST /transfers` | Creates a PENDING transfer. Body: `customerId`, `recipientId`, `amount`. Returns 201, or 400 with a message |
| `GET /transfers/{id}` | One transfer, or 404 |
| `PATCH /transfers/{id}/cancel` | Cancels a PENDING transfer. 409 if it is not PENDING, 404 if it does not exist |
| `GET /customers/{id}/transfers` | A customer's transfers, newest first. Optional `?status=` filter |
| `GET /customers/{id}` | Extra, for the web page: one customer's name, or 404 |
| `GET /customers/{id}/recipients` | Extra, for the web page: a customer's recipients, or 404 |
| `POST /customers/{id}/recipients` | Extra: adds a recipient. Body: `fullName`, `phone` (international format, e.g. `+263771234567`). Returns 201, 400 or 404 |

Example:

```bash
curl -X POST http://localhost:3000/transfers \
  -H "Content-Type: application/json" \
  -d '{"customerId": 1, "recipientId": 1, "amount": 100}'
```

```json
{
  "id": 11,
  "customerId": 1,
  "recipientId": 1,
  "amount": 100,
  "fee": 3,
  "total": 103,
  "status": "PENDING",
  "createdAt": "2026-12-08T10:50:40.441Z"
}
```

## Task 2: what was wrong with the fee function

| Problem in the original | Fix |
| --- | --- |
| `amount * 0.3` is 30%, not 3% | Use 3% |
| `fee == 2` compares and does nothing, so the minimum was never applied | Assign the minimum |
| `round(fee)` rounds to whole dollars, so 7.50 became 8 | Round to the cent |
| Floating point maths on money (66.67 × 0.03 is not exactly 2.0001) | Do the maths in whole cents |
| No check on the input | Reject values that are not positive numbers |

The fixed function is in `src/fee.js` and `POST /transfers` uses it.

## Project layout

```
schema.sql            tables, keys and constraints
seed.sql              sample data (4 customers, 5 recipients, 10 transfers)
queries.sql           the three queries from Task 1
src/fee.js            fee calculation
src/app.js            the API routes and validation
src/db.js             database connection, settings from environment variables
src/server.js         starts the HTTP server
scripts/queries.js    prints the results of queries.sql (npm run queries)
public/index.html     the web page (HTML, CSS and plain JavaScript)
test/                 automated tests
Dockerfile, docker-compose.yml, .env.example
.github/workflows/ci.yml
```

## Assumptions

- **Rounding:** fees are rounded to the nearest cent, and half a cent rounds up
  (3% of 75.50 is 2.265, charged as 2.27).
- **Amount format:** `amount` must be a JSON number with at most 2 decimal
  places. `10.005` and `"100"` are rejected, not silently rounded or converted.
- **Range is inclusive:** exactly 10.00 and exactly 1,000.00 are allowed.
- **Unknown customer or recipient on `POST /transfers`** returns 400, because
  the brief asks for 400 on invalid input. On the other endpoints, an id in the
  URL that does not exist returns 404.
- **Query (b)** counts PENDING and PAID transfers only. FAILED and CANCELLED
  are left out because no money moved.
- **`?status=`** is not case sensitive. A value that is not one of the four statuses returns 400.
- **Sample data dates** are relative to `now()`, so the queries always return
  rows. In the first days of a month, fewer rows fall into "this month" for query (b).
- **No authentication**, as the brief does not ask for it. Because there is no
  login, the web page acts as one customer: customer 1 by default, or another
  one through the address, for example http://localhost:3000/?customer=2.
- The default password in `docker-compose.yml` is a local placeholder so the
  stack starts with one command. Real settings go in `.env`, which is not committed.

## Not finished

- No endpoint to create customers. They come from `seed.sql`. Recipients can be added through the API and the web page.
- Transfers only move from PENDING to CANCELLED through the API. Nothing marks them PAID or FAILED yet.

## What I would do next

1. Authentication, so a customer can only see and cancel their own transfers.
2. An idempotency key on `POST /transfers`, so a retried request cannot create the same transfer twice.
3. A payment step that moves transfers to PAID or FAILED, with a history table that records every status change.
4. Pagination on `GET /customers/{id}/transfers`.
5. Versioned database migrations instead of one `schema.sql`.
6. Structured logs and request ids.
7. Editing and removing recipients on the web page.
