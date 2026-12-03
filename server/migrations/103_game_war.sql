-- 商战六人阵容 + 绝活（时光 V3 §2.2，第二批 2.2；主聊 2026-12-03 14:26 派单，用户 13:10 定六人阵容 + 绝活 + 挑战卡 + 6 小时恢复）。
-- game_war：一人一行（段位 0–6 / 星 0–3 / 积分 / 挑战次数 / 恢复时间 / 每日首胜日 / 周结算周）。
-- game_staff 加绝活等级列（默认 1 级，人人有绝活；绝活类型按 domain 由 game-config 定，不存库）。
-- 注意：102 预留给派驻等级清零修复（game_staff 加 last_shop_key + last_assigned_at），故本批用 103。
CREATE TABLE IF NOT EXISTS game_war (
  user_id         INTEGER PRIMARY KEY,
  tier            INTEGER NOT NULL DEFAULT 0,
  stars           INTEGER NOT NULL DEFAULT 0,
  score           INTEGER NOT NULL DEFAULT 0,
  challenges      INTEGER NOT NULL DEFAULT 1,
  next_recover_at INTEGER,
  last_daily_win  TEXT,
  last_settle_week TEXT
);
ALTER TABLE game_staff ADD COLUMN war_skill_level INTEGER NOT NULL DEFAULT 1;
