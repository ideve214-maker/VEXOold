-- 076 盲盒开盒（契约 V1.3，主聊 2026-12-01 04:00 裁决）：第 10 张 game_ 前缀表，只新增，不改现有表。
-- 可重复执行（CREATE TABLE IF NOT EXISTS + IF NOT EXISTS 索引）。
CREATE TABLE IF NOT EXISTS game_blindbox_items (
  user_id     INTEGER NOT NULL,
  item_key    TEXT    NOT NULL,
  obtained_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_key)
);
CREATE INDEX IF NOT EXISTS idx_blindbox_user ON game_blindbox_items(user_id);
