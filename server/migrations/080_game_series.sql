-- 080 系列系统 V1.5（#28–#31）：game_series / game_series_events / game_artists / game_series_event_claims
-- 口径：系列 V1.2 + 契约 V1.5 §A10–§A13 / §B。
-- 注意：系列碎片数以 game_materials 为准（键 series_fragment:<series_id>，背包同一份数据），
-- game_series.fragments 列只保留契约形状、不作数据源，避免两处记账漂移。
CREATE TABLE IF NOT EXISTS game_series (
  user_id INTEGER NOT NULL,
  series_id TEXT NOT NULL,
  fragments INTEGER NOT NULL DEFAULT 0,
  card_obtained INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  bonus_active INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, series_id)
);
CREATE TABLE IF NOT EXISTS game_series_events (
  series_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'upcoming',
  starts_at INTEGER,
  ends_at INTEGER,
  daily_cap INTEGER NOT NULL DEFAULT 3,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_series_events_status ON game_series_events(status, ends_at);
CREATE TABLE IF NOT EXISTS game_artists (
  user_id INTEGER NOT NULL,
  artist_key TEXT NOT NULL,
  tier INTEGER NOT NULL,
  charm REAL NOT NULL DEFAULT 0,
  obtained_via TEXT NOT NULL DEFAULT '',
  obtained_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, artist_key)
);
CREATE TABLE IF NOT EXISTS game_series_event_claims (
  user_id INTEGER NOT NULL,
  series_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  task_key TEXT NOT NULL DEFAULT '',
  claims INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, series_id, day_key, task_key)
);
