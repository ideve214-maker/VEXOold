-- 099 差旅系统 V4（2026-12-03 主聊派单，按 V4/V4.1 + V3 §三建；单按钮随机 40 城）
-- game_travel_state：次数恢复池（pool_remaining + last_recover_at；上限/恢复由身份+卡算，不存）
CREATE TABLE IF NOT EXISTS game_travel_state (
  user_id INTEGER PRIMARY KEY,
  pool_remaining INTEGER NOT NULL DEFAULT 0,
  last_recover_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
-- game_travel_progress：结识城进度（10 城各 n/m 次，永久保留）
CREATE TABLE IF NOT EXISTS game_travel_progress (
  user_id INTEGER NOT NULL,
  city_key TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, city_key)
);
-- game_travel_pending：抽中魅力/人才能力城后待指定的行程（两段式：go 抽城扣次数，confirm 指定后结算）
CREATE TABLE IF NOT EXISTS game_travel_pending (
  trip_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  city_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS idx_travel_pending_user ON game_travel_pending(user_id, status);
-- game_activity_daily：活跃度（差旅 +5/次、差旅贡献每天最多 +30；宝箱另批）
CREATE TABLE IF NOT EXISTS game_activity_daily (
  user_id INTEGER NOT NULL,
  day_key TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  travel_points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_key)
);
-- 人才临时能力值（人才能力城：指定人才随机 +1,000–20,000，临时 24 小时；abilityOf 读过期即 0）
ALTER TABLE game_staff ADD COLUMN temp_ability INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_staff ADD COLUMN temp_ability_expires_at INTEGER NOT NULL DEFAULT 0;
