-- 085 影视城作品表（§J 拍戏骨架，主聊 2026-12-02 04:29 派单）
CREATE TABLE IF NOT EXISTS game_works (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  artist_key TEXT NOT NULL,
  script_key TEXT NOT NULL DEFAULT 'small',
  stars INTEGER NOT NULL,
  income REAL NOT NULL,
  charm_gained REAL NOT NULL,
  supporting_json TEXT NOT NULL DEFAULT '[]',
  idem_key TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_works_user ON game_works(user_id);
CREATE INDEX IF NOT EXISTS idx_game_works_artist ON game_works(user_id, artist_key, stars);
