-- Boss 战 V1（boss-battle-v1.md + boss-battle-numbers-v1.md + boss-hp-fix-v1.md (b)，主聊 2026-12-03 00:37 定 (b)）：
-- 每用户每关一个 Boss 态；满 120 次按压进 Boss 战，Boss 血归零才升关（+20 阅历）；玩家血归零卡住，Boss 血不重置；
-- 再打一次（enter）只回满玩家血，不动 Boss 血。Boss 每 10 秒攻击一次用懒结算（读态时按 last_boss_tick_at 补算，不用 cron）。
CREATE TABLE IF NOT EXISTS game_boss_fights (
  user_id INTEGER NOT NULL,
  factory_key TEXT NOT NULL,
  level INTEGER NOT NULL,
  boss_key TEXT NOT NULL,
  boss_hp REAL NOT NULL,
  boss_hp_max REAL NOT NULL,
  player_hp INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'fighting',
  last_boss_tick_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, factory_key, level)
);
