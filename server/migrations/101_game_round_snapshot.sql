-- 时光机制第一批（主聊 2026-12-03 13:16 派单，用户 13:10 定；V3 实施方案 §一 2）：冲榜积分纯增量。
-- game_leaderboard_rounds 加开轮快照列：开轮时记每人各榜指标的当前值（JSON {user_id: {mall_level, assets, popularity, eps}}），
-- 结算/读榜时榜单积分 = 当前值 − 快照值（纯增量）。第 1 轮（2026-12-02 开，4 天，12-06 15:15 结）开轮时无此列、
-- 快照为 NULL——computeBoard 遇 NULL 快照走绝对值老口径，第 1 轮全程不动；第 2 轮起（开轮时写快照）走增量。
ALTER TABLE game_leaderboard_rounds ADD COLUMN start_snapshot TEXT;
