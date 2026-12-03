-- 拍摄槽位 12 个（拍戏 V1.2 §5.3，2026-12-03 后端一号）：game_filming 存 2–10 号槽位付费旗标 + 换主演终身累计（提案 §十）；game_works 加 slot 列（拍戏用的槽位号，默认 1 号）。
CREATE TABLE IF NOT EXISTS game_filming (
  user_id INTEGER PRIMARY KEY,
  slot_2_paid INTEGER NOT NULL DEFAULT 0,
  slot_3_paid INTEGER NOT NULL DEFAULT 0,
  slot_4_paid INTEGER NOT NULL DEFAULT 0,
  slot_5_paid INTEGER NOT NULL DEFAULT 0,
  slot_6_paid INTEGER NOT NULL DEFAULT 0,
  slot_7_paid INTEGER NOT NULL DEFAULT 0,
  slot_8_paid INTEGER NOT NULL DEFAULT 0,
  slot_9_paid INTEGER NOT NULL DEFAULT 0,
  slot_10_paid INTEGER NOT NULL DEFAULT 0,
  lead_change_total INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE game_works ADD COLUMN slot INTEGER NOT NULL DEFAULT 1;
