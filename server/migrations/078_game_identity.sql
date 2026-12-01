-- §E8 身份 100 级：累计收入 total_earned（历史累计获得的钞票总数，含已花掉的）
-- 口径 = 流水 reasons collect / offline / minigame / event / task_claim 的正向钞票之和
-- （收钱 + 离线 + 小游戏 + 事件 + 任务；卖店 shop_sell、结算 settlement 不计入）。
-- 回填只对迁移前已存在的档案生效（线上尚无游戏档案；测试库建库时为空表）。
ALTER TABLE game_profiles ADD COLUMN total_earned REAL NOT NULL DEFAULT 0;
UPDATE game_profiles SET total_earned = (
  SELECT COALESCE(SUM(delta_cash), 0) FROM game_ledger
  WHERE game_ledger.user_id = game_profiles.user_id
    AND reason IN ('collect', 'offline', 'minigame', 'event', 'task_claim')
    AND delta_cash > 0
);
