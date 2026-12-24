-- フィナーレ: 登録者の記録・コットの割り当て（バックフィル）・図鑑の確認状態・マイルストーン。
-- 既存の行（支出・両替・精算・図鑑・通知）は消さない・変えない。追加のみ。

-- 支出の登録者（端末の所有者メンバー）。既存の行は null = 不明
ALTER TABLE expenses ADD COLUMN created_by_member_id TEXT;

-- 既存の支出への割り当て（バックフィル）で作られた図鑑の行は 1。通常の抽選は null
ALTER TABLE kot_draws ADD COLUMN backfilled INTEGER;

-- 図鑑の NEW の確認状態（メンバー単位）
CREATE TABLE kot_seen (
  member_id TEXT NOT NULL,
  effect_id TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (member_id, effect_id)
);

-- マイルストーン。同じ実績は旅行ごとに 1 回だけ（UNIQUE）。expense_id は削除後も残すため外部キーは張らない
CREATE TABLE milestones (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  key TEXT NOT NULL,
  achieved_at TEXT NOT NULL,
  member_id TEXT,
  expense_id TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  UNIQUE (trip_id, key)
);

-- 通知の種類に milestone を足す。SQLite は CHECK 制約を ALTER できないため、同じ形のテーブルを作って全行をそのままコピーする。
CREATE TABLE notifications_new (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  recipient_member_id TEXT NOT NULL,
  actor_member_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('expense_added', 'expense_updated', 'expense_deleted', 'settlement_complete', 'milestone')),
  expense_id TEXT,
  event_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  amount_line TEXT,
  body TEXT NOT NULL DEFAULT '',
  reaction_id TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
INSERT INTO notifications_new (id, trip_id, recipient_member_id, actor_member_id, kind, expense_id, event_key, title, amount_line, body, reaction_id, created_at, read_at)
  SELECT id, trip_id, recipient_member_id, actor_member_id, kind, expense_id, event_key, title, amount_line, body, reaction_id, created_at, read_at FROM notifications;
DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;
CREATE INDEX notifications_recipient_idx ON notifications (recipient_member_id, created_at);
