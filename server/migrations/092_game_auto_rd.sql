-- 092 自动研发 V1（auto-rd-v1.md，主聊 2026-12-02 23:10 派单，全按建议值）：
-- 月卡/年卡权益，系统自动按压（懒结算：levels()/state() 读时按 elapsed 补算）。
-- game_auto_rd：每用户一行；无行 = 开关默认开（有卡才生效）；last_press_at 为 NULL 时首次 tick 只锚定时间，不补算。
CREATE TABLE IF NOT EXISTS game_auto_rd (
  user_id      INTEGER PRIMARY KEY,
  enabled      INTEGER NOT NULL DEFAULT 1,
  last_press_at INTEGER
);
