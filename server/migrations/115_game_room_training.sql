-- 第三批 Q4 特训室计时课（2026-12-04，主聊裁决：特训课按计时做，不做即时）：在学状态表。
-- 一人在学一门（PK user_id + staff_key）；容量 1→5 人是同时在学人数上限（roomsSpecialTrain 校验）；
-- 领取时清行（DELETE），重放从领取流水 ref（staff:course:claim）找回课程；收益加成按领取时特训室等级算。
CREATE TABLE IF NOT EXISTS game_room_training (
  user_id INTEGER NOT NULL,
  staff_key TEXT NOT NULL,
  course TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, staff_key)
);
CREATE INDEX IF NOT EXISTS idx_game_room_training_user ON game_room_training(user_id);
