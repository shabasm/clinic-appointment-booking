CREATE TABLE IF NOT EXISTS doctors (
    id        SERIAL PRIMARY KEY,
    name      TEXT NOT NULL,
    specialty TEXT NOT NULL,
    fee       NUMERIC(10, 2) NOT NULL CHECK (fee > 0)
);