-- 111 活动系统 + 活跃宝箱（2026-12-03 主聊派单，设计 event-system-activity-chest-design-v1.md）
-- game_activity_daily 加 6 列来源账（travel_points 已有；points 是 7 列之和，钩子两列一起写）
ALTER TABLE game_activity_daily ADD COLUMN daily_tasks_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_activity_daily ADD COLUMN checkin_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_activity_daily ADD COLUMN event_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_activity_daily ADD COLUMN film_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_activity_daily ADD COLUMN war_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_activity_daily ADD COLUMN main_points INTEGER NOT NULL DEFAULT 0;
-- 活跃宝箱领取记录（每档每天 1 次；主键防重领）
CREATE TABLE IF NOT EXISTS game_activity_chest_claims (
  user_id INTEGER NOT NULL,
  day_key TEXT NOT NULL,
  tier INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day_key, tier)
);
