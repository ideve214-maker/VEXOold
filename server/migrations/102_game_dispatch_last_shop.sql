-- 派驻等级清零修复（时光机制第二批 2.x 插队，主聊 2026-12-03 15:06 派单“是 bug 就修掉”）：
-- 取消派驻再派回同一家店时派驻等级被清 0（bug：unassign 把 assigned_shop_key 置空，
-- 下次派驻时 sameShop 判 false 就清了等级；按契约 V1.4 §C/§H④，派回同店应保留等级与 assigned_at，
-- 只有改派到别的店才清零）。修法：取消派驻时记下原店 + 原派驻时间（last_shop_key/last_assigned_at），
-- 派驻时若目标店 = last_shop_key 则按同店处理（保留等级、恢复 assigned_at）；改派他店仍清零并清掉 last_*。
-- 注意：102 号是 war 批（103）预留时就定好的本修复专用号。
ALTER TABLE game_staff ADD COLUMN last_shop_key TEXT;
ALTER TABLE game_staff ADD COLUMN last_assigned_at INTEGER;
