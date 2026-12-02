-- 089 商城限购计数（2026-12-02 主聊派单，商城新增 V1）：钻石礼包/商战商城/会馆商城/宴会商城
-- 每件商品的日/周/月限购次数。period_key 按限购周期编码，每天 0 点刷新：
--   日限购：d:YYYY-MM-DD（上海日期，与 dayKey 同口径）；
--   周限购：w:YYYY-MM-DD（本周周一的 day_key，与 weekStartKey 同口径，周一起算）；
--   月限购：m:YYYY-MM（上海年月）。
-- 同一周期内同一商品只记一行，count 累加；周期一过换新 key，旧行自然失效（不删）。
CREATE TABLE IF NOT EXISTS game_store_purchases (
  user_id    INTEGER NOT NULL,
  sku        TEXT    NOT NULL,
  period_key TEXT    NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, sku, period_key)
);
