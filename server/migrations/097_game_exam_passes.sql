-- 097 考试通过记录（契约 §E9，任务指导 V1.6）：21 场考试，考过记 1 行，终身 1 次。
-- rewards_json：通过时发的奖励快照 {cash, exp, lottery_ticket, title?, outfit?, team: [staff_key]}，供幂等重放兜底口径原样返回。
CREATE TABLE IF NOT EXISTS game_exam_passes (
  user_id     INTEGER NOT NULL,
  exam_id     TEXT    NOT NULL,
  passed_at   INTEGER NOT NULL,
  rewards_json TEXT   NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, exam_id)
);
