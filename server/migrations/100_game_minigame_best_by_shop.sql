-- best_score 按店算（主聊 2026-12-03 07:57 派单）：game_minigame_records 的最佳按 (shop_key, game_key) 查，补索引。
-- 旧行 shop_key 为 NULL 的只存在于 098 之前的数据（线上 0 行），不影响。
CREATE INDEX IF NOT EXISTS idx_game_records_user_shop_game ON game_minigame_records(user_id, shop_key, game_key, score DESC);
