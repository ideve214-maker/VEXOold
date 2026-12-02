-- 098: 小游戏结算 V1（minigame-settlement-design-v1.md）双倍次数按店算——
-- game_minigame_records 加 shop_key（对局在哪家店结算），当日按店计数用。
-- 旧行 shop_key 为 NULL，不计入任何店的当日次数（上线当天一次性影响）。
ALTER TABLE game_minigame_records ADD COLUMN shop_key TEXT;
CREATE INDEX IF NOT EXISTS idx_game_records_user_shop_day ON game_minigame_records(user_id, shop_key, played_at);
