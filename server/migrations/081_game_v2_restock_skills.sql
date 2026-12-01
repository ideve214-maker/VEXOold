-- 真实经营 V2 + 伙伴详情页 V2（2026-12-02）：补货只限生鲜超市；技能单独升级；能力值新公式字段
-- game_staff：人才等级（本体等级，开局 1 级）/ 晋升次数（开局 0）/ 委派技能等级（开局 1）/ 打理技能等级（开局 1）
ALTER TABLE game_staff ADD COLUMN talent_level INTEGER NOT NULL DEFAULT 1;
ALTER TABLE game_staff ADD COLUMN promotions INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_staff ADD COLUMN skill_delegate INTEGER NOT NULL DEFAULT 1;
ALTER TABLE game_staff ADD COLUMN skill_manage INTEGER NOT NULL DEFAULT 1;
-- game_shop_stock 只记生鲜超市的小时数（真实经营 V2）：清掉其他店的历史库存行（改口径后不再读）
DELETE FROM game_shop_stock WHERE shop_key <> 'supermarket';
