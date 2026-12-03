-- 时光机制第二批 2.3 艺人羁绊：game_artists 加 bond_level（羁绊技能等级，默认 1，上限 10）。
-- 配对表与技能类型在配置里（CFG.bonds），不另加列；升级消耗宣传经验（promo_exp 材料）。
ALTER TABLE game_artists ADD COLUMN bond_level INTEGER NOT NULL DEFAULT 1;
