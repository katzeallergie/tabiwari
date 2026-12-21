-- 支出の分類（エリア・カテゴリ・自由タグ）。追加のみ: 既存の列・行は変更しない。
-- 既存の支出は area_id / category_id = NULL（未分類）のまま。推測による自動分類はしない。
CREATE TABLE areas (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('country', 'city', 'common')),
  parent_id TEXT,
  name TEXT NOT NULL,
  flag TEXT,
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX areas_trip_idx ON areas (trip_id);
-- 「共通・移動」は旅行ごとに1つ
CREATE UNIQUE INDEX areas_common_uniq ON areas (trip_id) WHERE kind = 'common';

CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT,
  color TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX categories_trip_idx ON categories (trip_id);

CREATE TABLE tags (
  id TEXT PRIMARY KEY NOT NULL,
  trip_id TEXT NOT NULL,
  name TEXT NOT NULL,
  emoji TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX tags_trip_idx ON tags (trip_id);

-- 同じ支出に同じタグは1回だけ（複合主キー）。支出の削除時はアプリ側で消す。
CREATE TABLE expense_tags (
  expense_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (expense_id, tag_id)
);
CREATE INDEX expense_tags_tag_idx ON expense_tags (tag_id);

ALTER TABLE expenses ADD COLUMN area_id TEXT;
ALTER TABLE expenses ADD COLUMN category_id TEXT;

-- 今回の旅行の初期エリア。既存の trips 行を元に、決定的IDで INSERT OR IGNORE（何度流しても同じ結果）。
-- カテゴリ・タグの初期データは作らない。
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0001', t.id, 'country', NULL, 'オーストリア', '🇦🇹', NULL, 0, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0002', t.id, 'country', NULL, 'チェコ', '🇨🇿', NULL, 1, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0003', t.id, 'country', NULL, 'ドイツ', '🇩🇪', NULL, 2, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0004', t.id, 'common', NULL, '共通・移動', '🌍', NULL, 3, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0101', t.id, 'city', '00000000-0000-4000-8000-0000000c0001', 'ウィーン', NULL, NULL, 0, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0102', t.id, 'city', '00000000-0000-4000-8000-0000000c0001', 'ザルツブルク', NULL, NULL, 1, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0103', t.id, 'city', '00000000-0000-4000-8000-0000000c0001', 'ハルシュタット', NULL, NULL, 2, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0201', t.id, 'city', '00000000-0000-4000-8000-0000000c0002', 'プラハ', NULL, NULL, 0, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0301', t.id, 'city', '00000000-0000-4000-8000-0000000c0003', 'ドレスデン', NULL, NULL, 0, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0302', t.id, 'city', '00000000-0000-4000-8000-0000000c0003', 'ベルリン', NULL, NULL, 1, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0303', t.id, 'city', '00000000-0000-4000-8000-0000000c0003', 'ミュンヘン', NULL, NULL, 2, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
INSERT OR IGNORE INTO areas (id, trip_id, kind, parent_id, name, flag, note, sort_order, archived_at, created_at)
SELECT '00000000-0000-4000-8000-0000000c0304', t.id, 'city', '00000000-0000-4000-8000-0000000c0003', 'フュッセン', NULL, 'ノイシュヴァンシュタイン城周辺を含む', 3, NULL, '2026-01-01T00:00:00.000Z' FROM (SELECT id FROM trips ORDER BY id LIMIT 1) AS t;
