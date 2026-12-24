-- Web Push 通知と旅行の期間・タイムゾーン。追加のみ: 既存の列・行（支出・両替・精算）は変更しない。

-- 旅行の期間と現地タイムゾーン（nullable）。今回の旅行（まだ空の行）にだけ値を入れる。何度流しても同じ結果。
ALTER TABLE trips ADD COLUMN start_date TEXT;
ALTER TABLE trips ADD COLUMN end_date TEXT;
ALTER TABLE trips ADD COLUMN timezone TEXT;
UPDATE trips SET start_date = '2026-12-20', end_date = '2026-12-29', timezone = 'Europe/Berlin'
  WHERE start_date IS NULL AND end_date IS NULL AND timezone IS NULL;

-- 端末（クライアント生成UUID）。所有者メンバーと通知設定（JSON）を端末ごとに持つ。表示目線(viewer)とは独立。
CREATE TABLE push_devices (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  owner_member_id TEXT NOT NULL,
  prefs TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX push_devices_trip_idx ON push_devices (trip_id);

-- Push 購読。endpoint は一意。送信失敗の連続回数を持つ。
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_success_at TEXT,
  last_failure_at TEXT
);
CREATE INDEX push_subscriptions_device_idx ON push_subscriptions (device_id);

-- 受信者メンバーごとの通知履歴（アプリ内ベル + push の元）。event_key の UNIQUE で重複通知を防ぐ。
-- 支出の削除後も履歴は残すため外部キーは張らない。既読はメンバー単位。
CREATE TABLE notifications (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  recipient_member_id TEXT NOT NULL,
  actor_member_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('expense_added', 'expense_updated', 'expense_deleted', 'settlement_complete')),
  expense_id TEXT,
  event_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  amount_line TEXT,
  body TEXT NOT NULL DEFAULT '',
  reaction_id TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX notifications_recipient_idx ON notifications (recipient_member_id, created_at);

-- コットの抽選にひとことと出会った都市を記録（nullable）。effect_id など既存の値は変えない。
ALTER TABLE kot_draws ADD COLUMN message_id TEXT;
ALTER TABLE kot_draws ADD COLUMN area_id TEXT;
