-- 088 福利在线时长服务端记（2026-12-02 主聊派单）：按游戏接口活跃时间累积，每天一行。
-- seconds = 当天已累积在线秒数；last_seen_at = 上次游戏接口调用时间（毫秒）。
-- 注意：不用 game_profiles.last_seen_at（那是离线结算的窗口起点，动了会坏离线收入），
-- 这里单独记一份。state() 返回 online_seconds_today / online_minutes_today，前端用服务端值当准数。
CREATE TABLE IF NOT EXISTS game_online_daily (
  user_id     INTEGER NOT NULL,
  day_key     TEXT    NOT NULL,
  seconds     INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day_key)
);
