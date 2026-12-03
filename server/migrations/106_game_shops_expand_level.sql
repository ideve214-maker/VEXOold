-- 时光机制第二批 2.5 拓展等级 + 致富经：game_shops 加 expand_level（拓展等级，默认 0）。
-- 店铺等级上限 = 50 × (expand_level + 1)；拓展费用表与加成见 CFG.shopExpand；致富经 = 现有材料 blueprint（拓展图纸），不新做道具。
ALTER TABLE game_shops ADD COLUMN expand_level INTEGER NOT NULL DEFAULT 0;
