-- 091 宴会系统（2026-12-02 主聊派单，item 4 宴会后；Banquet V3 已批）：
--   game_banquets 宴会表（一人同时只能有 1 场进行中的宴会，见 game.mjs banquetHost）；
--   game_banquet_gifts 随礼表（每人每宴只能随礼 1 次，UNIQUE(banquet_id, guest_id)，防重复随礼刷币）。
-- 办宴：扣 1 对鱼+酒（材料 fish_*/wine_*），每周手动最多 2 次（is_auto=0 才计数，触发宴会 is_auto=1
-- 不占名额、不耗道具）；宴会只存在 6 小时，ends_at 后懒结算（档位奖 + 保底 +100 宴会币直接发主人，
-- 人气按到场比例记 popularity_gained，仅展示，不进 popularityOf/榜单口径）。
-- 随礼：客人得与主人相同 100% 宴会币（diamond 100 / gift_small 50 / gift_medium 100 /
-- gift_high 200 / gift_luxury 1000），主人另得 +50 阅历；随礼收益实时进账，不等结算。
-- 宴会币是材料 banquet_coin（game_materials），宴会商店 15 件已在 game-config banquetShop（迁移 089 前置）。
CREATE TABLE IF NOT EXISTS game_banquets (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  host_id          INTEGER NOT NULL,
  tier             TEXT    NOT NULL,
  status           TEXT    NOT NULL DEFAULT 'active',
  is_auto          INTEGER NOT NULL DEFAULT 0,
  week_key         TEXT    NOT NULL DEFAULT '',
  starts_at        INTEGER NOT NULL,
  ends_at          INTEGER NOT NULL,
  settled_at       INTEGER,
  popularity_gained INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  FOREIGN KEY (host_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_banquets_host ON game_banquets(host_id, status);
CREATE INDEX IF NOT EXISTS idx_banquets_active ON game_banquets(status, ends_at);

CREATE TABLE IF NOT EXISTS game_banquet_gifts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  banquet_id INTEGER NOT NULL,
  guest_id   INTEGER NOT NULL,
  kind       TEXT    NOT NULL,
  gain       INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (banquet_id) REFERENCES game_banquets(id),
  FOREIGN KEY (guest_id) REFERENCES users(id),
  UNIQUE (banquet_id, guest_id)
);
CREATE INDEX IF NOT EXISTS idx_banquet_gifts ON game_banquet_gifts(banquet_id);
