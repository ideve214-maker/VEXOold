-- 075 时尚都市小游戏（策划书 V1.3 §10）：9 张 game_ 前缀表，只新增，不改现有表。
-- 可重复执行（CREATE TABLE IF NOT EXISTS + IF NOT EXISTS 索引）。
-- V1.3 改动：钞票金额列用 REAL（float64，上限 1e308；用户要冲几千级，INTEGER 9.2e18 在约 435 级顶到头）；
-- 卡改双卡并行：card_type/card_expires_at 换成 monthly_expires_at / yearly_expires_at 两列。
CREATE TABLE IF NOT EXISTS game_profiles (
  user_id            INTEGER PRIMARY KEY,
  level              INTEGER NOT NULL DEFAULT 1,
  exp                INTEGER NOT NULL DEFAULT 0,
  cash               REAL NOT NULL DEFAULT 0,
  diamond            INTEGER NOT NULL DEFAULT 0,
  vb                 INTEGER NOT NULL DEFAULT 0,
  reputation_total   INTEGER NOT NULL DEFAULT 0,
  reputation_avail   INTEGER NOT NULL DEFAULT 0,
  outfit_id          TEXT    NOT NULL DEFAULT 'default',
  monthly_expires_at INTEGER,
  yearly_expires_at  INTEGER,
  music_on           INTEGER NOT NULL DEFAULT 1,
  sfx_on             INTEGER NOT NULL DEFAULT 1,
  last_seen_at       INTEGER NOT NULL,
  created_at         INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_shops (
  user_id            INTEGER NOT NULL,
  shop_key           TEXT    NOT NULL,
  level              INTEGER NOT NULL DEFAULT 1,
  unlocked_at        INTEGER NOT NULL,
  accrued_cash       REAL NOT NULL DEFAULT 0,
  accrued_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, shop_key)
);
CREATE TABLE IF NOT EXISTS game_shop_items (
  user_id  INTEGER NOT NULL,
  shop_key TEXT    NOT NULL,
  item_key TEXT    NOT NULL,
  level    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, shop_key, item_key)
);
CREATE TABLE IF NOT EXISTS game_staff (
  user_id          INTEGER NOT NULL,
  staff_key        TEXT    NOT NULL,
  star             INTEGER NOT NULL DEFAULT 1,
  assigned_shop_key TEXT,
  obtained_at      INTEGER NOT NULL,
  obtained_via     TEXT    NOT NULL,
  PRIMARY KEY (user_id, staff_key)
);
CREATE INDEX IF NOT EXISTS idx_game_staff_assigned ON game_staff(user_id, assigned_shop_key);
CREATE TABLE IF NOT EXISTS game_materials (
  user_id      INTEGER NOT NULL,
  material_key TEXT    NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, material_key)
);
CREATE TABLE IF NOT EXISTS game_tasks (
  user_id  INTEGER NOT NULL,
  task_key TEXT    NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  status   TEXT    NOT NULL DEFAULT 'active',
  day_key  TEXT    NOT NULL DEFAULT 'main',
  PRIMARY KEY (user_id, task_key, day_key)
);
CREATE INDEX IF NOT EXISTS idx_game_tasks_day ON game_tasks(user_id, day_key, status);
CREATE TABLE IF NOT EXISTS game_minigame_records (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  game_key    TEXT    NOT NULL,
  score       INTEGER NOT NULL,
  stars       INTEGER NOT NULL DEFAULT 0,
  cash_earned REAL NOT NULL DEFAULT 0,
  played_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_records_user_game ON game_minigame_records(user_id, game_key, score DESC);
CREATE TABLE IF NOT EXISTS game_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  event_key   TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'pending',
  created_at  INTEGER NOT NULL,
  resolved_at INTEGER,
  reward_json TEXT    NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_game_events_pending ON game_events(user_id, status, created_at);
CREATE TABLE IF NOT EXISTS game_ledger (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL,
  delta_cash      REAL NOT NULL DEFAULT 0,
  delta_diamond   INTEGER NOT NULL DEFAULT 0,
  delta_vb        INTEGER NOT NULL DEFAULT 0,
  delta_reputation INTEGER NOT NULL DEFAULT 0,
  reason          TEXT    NOT NULL,
  ref_id          TEXT,
  idem_key        TEXT    NOT NULL UNIQUE,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_ledger_user ON game_ledger(user_id, created_at DESC);
