-- 070 评论/回复单独排期（2.1.4 R2-11）。next_comment_at：下次可评论/回复的时间戳（毫秒）；0 = 马上可做。
-- 只增列，不改已有数据。已有账号第一次评论排期按 user_id 尾数错开到未来 0–55 分钟，
-- 避免上线瞬间全部账号一起评论（每轮上限 maxCommentsPerTick 也会拦，但错开更稳）。
ALTER TABLE ai_personas ADD COLUMN next_comment_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ai_personas_comment_due ON ai_personas(status, next_comment_at);
UPDATE ai_personas SET next_comment_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) + (user_id % 12) * 300000 WHERE next_comment_at = 0;
