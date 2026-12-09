-- Wiremit transfers service: database schema (PostgreSQL).
-- Money is stored as NUMERIC(10,2), never as a floating point type,
-- so amounts are exact to the cent.

DROP TABLE IF EXISTS transfers;
DROP TABLE IF EXISTS recipients;
DROP TABLE IF EXISTS customers;

CREATE TABLE customers (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name  VARCHAR(100) NOT NULL,
    email      VARCHAR(255) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE recipients (
    id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id INTEGER      NOT NULL REFERENCES customers (id),
    full_name   VARCHAR(100) NOT NULL,
    phone       VARCHAR(20)  NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),

    -- Needed so transfers can reference (id, customer_id) together.
    UNIQUE (id, customer_id)
);

CREATE TABLE transfers (
    id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  INTEGER        NOT NULL REFERENCES customers (id),
    recipient_id INTEGER        NOT NULL,
    amount       NUMERIC(10, 2) NOT NULL,
    fee          NUMERIC(10, 2) NOT NULL,
    total        NUMERIC(10, 2) NOT NULL,
    status       VARCHAR(10)    NOT NULL DEFAULT 'PENDING',
    created_at   TIMESTAMPTZ    NOT NULL DEFAULT now(),

    -- The recipient must belong to the same customer who is sending.
    -- The database enforces this even if the API check is bypassed.
    FOREIGN KEY (recipient_id, customer_id)
        REFERENCES recipients (id, customer_id),

    CONSTRAINT transfers_amount_range CHECK (amount BETWEEN 10.00 AND 1000.00),
    CONSTRAINT transfers_fee_minimum  CHECK (fee >= 2.00),
    CONSTRAINT transfers_total_sum    CHECK (total = amount + fee),
    CONSTRAINT transfers_status_valid CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED'))
);

-- Speeds up "a customer's transfers, newest first".
CREATE INDEX transfers_customer_created_idx ON transfers (customer_id, created_at DESC);

-- Speeds up looking for stuck PENDING transfers.
CREATE INDEX transfers_pending_created_idx ON transfers (created_at) WHERE status = 'PENDING';
