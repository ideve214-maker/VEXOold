-- 107: 工厂招工—培训—奸商对决（Batch 3-1，设计 files/batch3-factory-recruit-train-duel-design-v1.md；
-- 总指挥 2026-12-03 17:40 定：按压先不动、新系统并行；招工扁平 N×100；对决每下给 Boss 血量上限/100；
-- 鼓舞存 inspire_boost，下次对决用掉清零；培训经验用现成 school_exp 键，心得经验/培训币是新材料）：
-- game_levels 加员工/进度/鼓舞三列；新表 game_factory_daily 记每天培训/鼓舞次数（上海日，与
-- game_training_daily 同口径但不同表、不同计数器——新培训与现行特训各走各的 5 次/天）。
ALTER TABLE game_levels ADD COLUMN workers INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_levels ADD COLUMN progress INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_levels ADD COLUMN inspire_boost INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS game_factory_daily (
  user_id INTEGER NOT NULL,
  day_key TEXT NOT NULL,
  train_used INTEGER NOT NULL DEFAULT 0,
  inspire_used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_key)
);
