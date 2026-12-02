-- 087：幸运扭蛋每日免费次数（2026-12-02）
-- 每天免费 10 次（上海日期 day_key），free_used 记当天已用免费次数；单抽优先扣免费次数。
CREATE TABLE IF NOT EXISTS game_gacha_free (
  user_id INTEGER NOT NULL,
  day_key TEXT NOT NULL,
  free_used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_key)
);
