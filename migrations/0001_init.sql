CREATE TABLE trips (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE members (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);

CREATE TABLE expenses (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL CHECK (method IN ('card', 'cash')),
  currency TEXT NOT NULL CHECK (currency IN ('JPY', 'EUR', 'CZK')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  confirmed_jpy INTEGER,
  shares TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX expenses_trip_date_idx ON expenses (trip_id, date);

CREATE TABLE currency_exchanges (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  jpy_paid INTEGER NOT NULL CHECK (jpy_paid > 0),
  foreign_amount INTEGER NOT NULL CHECK (foreign_amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('EUR', 'CZK')),
  memo TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX exchanges_trip_date_idx ON currency_exchanges (trip_id, date);

CREATE TABLE exchange_rate_settings (
  trip_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('EUR', 'CZK')),
  rate_micro INTEGER NOT NULL CHECK (rate_micro > 0),
  PRIMARY KEY (trip_id, currency)
);

-- 初期セットアップ（サンプル支出は登録しない）。名前は設定画面で変更できる。
INSERT INTO trips (id, name) VALUES ('00000000-0000-4000-8000-000000000001', 'ヨーロッパ旅行 2026');
INSERT INTO members (id, trip_id, name, sort_order) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'たつひこ', 0),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'ちか', 1);
