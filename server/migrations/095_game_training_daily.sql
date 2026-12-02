-- 095: 特训每日计数（用户 2026-12-02 23:44 决定⑦：每人每天 5 次培训按压）。
-- 按上海日记数（day_key = YYYY-MM-DD），与 mock 的 trainingToday 同口径：
-- 计数在玩家身上（工厂按压上的 training 标记），不是按伙伴分——mock 也是工厂对象上的
-- 单计数器（trainingToday），错误文案虽写“每人每天 5 次”，实际是每玩家每天 5 次。
CREATE TABLE IF NOT EXISTS game_training_daily (
  user_id INTEGER NOT NULL,
  day_key TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_key)
);
