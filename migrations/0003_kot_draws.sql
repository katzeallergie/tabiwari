-- コット図鑑: 新しい支出ごとの抽選結果。追加のみで、既存テーブルには触れない（旧アプリと互換）。
-- expense_id は支出の UUID を保存するだけで外部キーは張らない: 支出を削除しても発見は図鑑に残す。
-- 金額・支払者・タイトルなどの支出内容は複製しない。
CREATE TABLE kot_draws (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_id TEXT NOT NULL UNIQUE,
  effect_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX kot_draws_effect_idx ON kot_draws (effect_id);
