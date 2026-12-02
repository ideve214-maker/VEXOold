-- 093 扭蛋保底 V3（gacha-probability-pity-v1.md，主聊 2026-12-03 00:05 派单，三方案之③）：
-- game_profiles.gacha_pity：当前保底计数（0–499）；每抽 +1，满 500 触发时 −500 并额外送人资卡 ×1；
-- 随机抽中人资卡不重置计数；免费抽也算；计数跨天、单池子（只算幸运扭蛋 gachaDraw，不算 staffDraw）。
ALTER TABLE game_profiles ADD COLUMN gacha_pity INTEGER NOT NULL DEFAULT 0;
