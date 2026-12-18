-- 外貨ウォレット対応。既存の両替履歴は source_wallet_id = NULL（現金）のまま互換を保つ。
CREATE TABLE wallets (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

ALTER TABLE currency_exchanges ADD COLUMN source_wallet_id TEXT;

-- expenses.method の CHECK 制約に 'wallet' を足すため、テーブルを作り直す（既存の行はそのまま移す）。
CREATE TABLE expenses_new (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL CHECK (method IN ('card', 'cash', 'wallet')),
  wallet_id TEXT,
  currency TEXT NOT NULL CHECK (currency IN ('JPY', 'EUR', 'CZK')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  confirmed_jpy INTEGER,
  shares TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO expenses_new (id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at)
  SELECT id, trip_id, payer_id, date, title, method, currency, amount, confirmed_jpy, shares, version, created_at, updated_at FROM expenses;

DROP TABLE expenses;
ALTER TABLE expenses_new RENAME TO expenses;
CREATE INDEX expenses_trip_date_idx ON expenses (trip_id, date);
