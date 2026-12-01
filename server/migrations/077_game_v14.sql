-- 077 时尚都市 V1.4 第一批：分段费率（配置）/ 进货货架 / 每日结算 / VB 加速卡 / 人才档位
-- 只新增表和列，不改现有表结构；已有数据靠代码惰性补齐（货架 12h、商场 1 级、派驻等级 0）。
CREATE TABLE IF NOT EXISTS game_shop_stock (
  user_id     INTEGER NOT NULL,
  shop_key    TEXT    NOT NULL,
  stock_hours REAL    NOT NULL DEFAULT 12,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, shop_key)
);
CREATE TABLE IF NOT EXISTS game_settlements (
  user_id      INTEGER NOT NULL,
  day_key      TEXT    NOT NULL,
  income       REAL    NOT NULL DEFAULT 0,
  restock_cost REAL    NOT NULL DEFAULT 0,
  wages        REAL    NOT NULL DEFAULT 0,
  rent         REAL    NOT NULL DEFAULT 0,
  tax          REAL    NOT NULL DEFAULT 0,
  net_profit   REAL    NOT NULL DEFAULT 0,
  cash_after   REAL    NOT NULL DEFAULT 0,
  loss_days    INTEGER NOT NULL DEFAULT 0,
  status       TEXT    NOT NULL DEFAULT 'settled',
  detail_json  TEXT    NOT NULL DEFAULT '{}',
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day_key)
);
CREATE TABLE IF NOT EXISTS game_boosts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  boost_key  TEXT    NOT NULL,
  expires_at INTEGER,
  data_json  TEXT    NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_boosts_user ON game_boosts(user_id, boost_key, expires_at);
CREATE TABLE IF NOT EXISTS game_mall (
  user_id        INTEGER PRIMARY KEY,
  mall_level     INTEGER NOT NULL DEFAULT 1,
  popularity     INTEGER NOT NULL DEFAULT 0,
  popularity_cap INTEGER NOT NULL DEFAULT 100000,
  shop_limit     INTEGER NOT NULL DEFAULT 6
);
ALTER TABLE game_profiles ADD COLUMN restock_left INTEGER NOT NULL DEFAULT 10;
ALTER TABLE game_profiles ADD COLUMN restock_recover_at INTEGER;
ALTER TABLE game_profiles ADD COLUMN restock_day TEXT;
ALTER TABLE game_profiles ADD COLUMN auto_restock_on INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_profiles ADD COLUMN auto_restock_at INTEGER;
ALTER TABLE game_staff ADD COLUMN dispatch_level INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_staff ADD COLUMN on_leave INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_staff ADD COLUMN leave_wage REAL NOT NULL DEFAULT 0;
ALTER TABLE game_staff ADD COLUMN assigned_at INTEGER;
ALTER TABLE game_shops ADD COLUMN total_upgrade_spent REAL NOT NULL DEFAULT 0;
-- 已有店的累计升级投入从流水回填（升级流水 ref_id = 店 key 或 店 key:设备 key）
UPDATE game_shops SET total_upgrade_spent = (
  SELECT COALESCE(SUM(-delta_cash), 0) FROM game_ledger
  WHERE user_id = game_shops.user_id AND reason = 'upgrade'
    AND (ref_id = game_shops.shop_key OR ref_id LIKE game_shops.shop_key || ':%')
);
