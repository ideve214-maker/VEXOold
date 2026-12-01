-- 管理端接口 #34–#59 + 礼包码 #37–#40（2026-12-02，主聊派单）：新表 + 轮次/邮件/账本补列
-- game_gift_codes / game_gift_redemptions（§A15 礼包码；idem_key 供 #37 重放返回首次结果）
CREATE TABLE IF NOT EXISTS game_gift_codes (
  code TEXT PRIMARY KEY,
  rewards_json TEXT NOT NULL DEFAULT '{}',
  max_uses INTEGER,
  per_user_limit INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  idem_key TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS game_gift_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL REFERENCES game_gift_codes(code),
  user_id INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL,
  channel TEXT NOT NULL DEFAULT 'redeem',
  UNIQUE(code, user_id)
);
-- game_admin_config（§A17 #42–#43 档位表 + §A19 G1 通用配置；读时 store 优先、配置默认值兜底）
CREATE TABLE IF NOT EXISTS game_admin_config (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);
-- game_announcements（§A19 公告；idem_key 供 #49 重放返回首次结果）
CREATE TABLE IF NOT EXISTS game_announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER,
  popup INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  idem_key TEXT UNIQUE
);
-- game_account_bans（§A19 G6 封禁；expires_at NULL = 永久）
CREATE TABLE IF NOT EXISTS game_account_bans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  banned_by INTEGER,
  banned_at INTEGER NOT NULL,
  expires_at INTEGER,
  unbanned_at INTEGER,
  unbanned_by INTEGER,
  status TEXT NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS idx_game_account_bans_user ON game_account_bans(user_id, status);
-- game_prop_grants（§A19 #47 给道具/补偿批次记录；idem_key + granted_count 供重放返回首次结果）
CREATE TABLE IF NOT EXISTS game_prop_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  target_user_id INTEGER,
  items_json TEXT NOT NULL DEFAULT '{}',
  reason TEXT NOT NULL,
  note TEXT,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  idem_key TEXT UNIQUE,
  granted_count INTEGER NOT NULL DEFAULT 0
);
-- 轮次表补列：settlement_json（#35 结算摘要）+ rewards_json（#32 开轮档位快照）
ALTER TABLE game_leaderboard_rounds ADD COLUMN settlement_json TEXT;
ALTER TABLE game_leaderboard_rounds ADD COLUMN rewards_json TEXT;
-- 邮件补列：round_id（结算轮次归属，#35 用；旧行 NULL）+ idem_key（#48 发邮件重放标记）
ALTER TABLE game_mail ADD COLUMN round_id INTEGER;
ALTER TABLE game_mail ADD COLUMN idem_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_idem_key ON game_mail(idem_key) WHERE idem_key IS NOT NULL;
-- 账本补列：note（管理端发放备注，#41 读）
ALTER TABLE game_ledger ADD COLUMN note TEXT;
-- 礼包码补列：invalidated_at（#40 作废响应要它）
ALTER TABLE game_gift_codes ADD COLUMN invalidated_at INTEGER;
-- game_admin_logs 不另建：audit() 写的是 VEXO 现成 audit_log 表（001），#59 直接读 audit_log。
