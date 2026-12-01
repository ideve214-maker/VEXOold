-- 084: 工厂/研发线状态（关卡 GET /api/game/levels + POST /api/game/levels/collect）
-- §J 关卡占位落地：单厂生鲜食品厂（factory_1），按 (user_id, factory_key) 一行；
-- level/presses/last_collect_at 即工厂状态，收入按配置 factory.incomePerSec × level / 秒、
-- 气泡上限 factory.bubbleCapSec（2 小时）算，不另存 accrued（读时按 last_collect_at 现算）。
CREATE TABLE IF NOT EXISTS game_levels (
  user_id         INTEGER NOT NULL,
  factory_key     TEXT    NOT NULL DEFAULT 'factory_1',
  level           INTEGER NOT NULL DEFAULT 1,
  presses         INTEGER NOT NULL DEFAULT 0,
  last_collect_at INTEGER NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (user_id, factory_key)
);
