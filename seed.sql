-- Sample data. All names, emails and phone numbers are made up.
-- Ids are generated in insert order, so the first customer is id 1, and so on.
-- Dates are relative to now() so the queries in queries.sql always return rows.

INSERT INTO customers (full_name, email) VALUES
    ('Tendai Moyo',     'tendai.moyo@example.com'),      -- id 1
    ('Rudo Ncube',      'rudo.ncube@example.com'),       -- id 2
    ('Farai Chikwanha', 'farai.chikwanha@example.com'),  -- id 3
    ('Nyasha Dube',     'nyasha.dube@example.com');      -- id 4, has never sent a transfer

INSERT INTO recipients (customer_id, full_name, phone) VALUES
    (1, 'Chipo Moyo',      '+263770000001'),  -- id 1
    (1, 'Tatenda Sibanda', '+263770000002'),  -- id 2
    (2, 'Blessing Ncube',  '+263770000003'),  -- id 3
    (3, 'Kudzai Mutasa',   '+263770000004'),  -- id 4
    (4, 'Simba Dube',      '+263770000005');  -- id 5

INSERT INTO transfers (customer_id, recipient_id, amount, fee, total, status, created_at) VALUES
    (1, 1,  100.00,  3.00,  103.00, 'PAID',      now() - INTERVAL '2 days'),
    (1, 2,   50.00,  2.00,   52.00, 'PENDING',   now() - INTERVAL '3 hours'),
    (1, 1,   66.67,  2.00,   68.67, 'PENDING',   now() - INTERVAL '10 minutes'),
    (2, 3, 1000.00, 30.00, 1030.00, 'PAID',      now() - INTERVAL '1 day'),
    (2, 3,  250.00,  7.50,  257.50, 'FAILED',    now() - INTERVAL '5 hours'),
    (2, 3,   10.00,  2.00,   12.00, 'PENDING',   now() - INTERVAL '26 hours'),
    (3, 4,  500.00, 15.00,  515.00, 'CANCELLED', now() - INTERVAL '4 days'),
    (3, 4,   75.50,  2.27,   77.77, 'PAID',      now() - INTERVAL '40 days'),
    (1, 2,  320.00,  9.60,  329.60, 'PAID',      now() - INTERVAL '35 days'),
    (3, 4,   20.00,  2.00,   22.00, 'PENDING',   now() - INTERVAL '30 minutes');
