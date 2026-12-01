-- §E3 排行榜 + 邮件（契约 V1.4 §A2/§A3；用户 2026-12-01 23:19 定 4 天一轮 + 官方排期）
-- 轮次由管理端开启（POST /api/admin/game/leaderboard/start-round），到期后在 #20/#21/开轮入口处惰性结算一次；
-- 奖励发进游戏内邮件（game_mail），领奖时才进余额（MIL-02 / LB-07）。
CREATE TABLE IF NOT EXISTS game_leaderboard_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  boards TEXT NOT NULL,              -- JSON 数组，如 ["mall","popularity","income","friends"]
  starts_at INTEGER NOT NULL,        -- 毫秒时间戳
  ends_at INTEGER NOT NULL,          -- 毫秒时间戳；到期结算
  status TEXT NOT NULL DEFAULT 'active', -- active | settled
  created_by INTEGER,                -- 管理端 admin id
  created_at INTEGER NOT NULL,
  settled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_lbr_status_ends ON game_leaderboard_rounds(status, ends_at);

CREATE TABLE IF NOT EXISTS game_mail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  reward_json TEXT NOT NULL DEFAULT '{}',
  read_at INTEGER,
  claimed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mail_user ON game_mail(user_id, created_at);

-- 限时称号（LB-06：「商场之星」自发奖起 7 天有效；到期后称号消失；重得重算 7 天，不叠加天数）
CREATE TABLE IF NOT EXISTS game_titles (
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, title)
);
