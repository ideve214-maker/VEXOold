-- 109: 自动入账收钱任务节流（主聊 2026-12-03 定，10 分钟桶）：
-- game_profiles 加 auto_credit_bump_at（上次 bump 收钱任务的时间戳毫秒，默认 0 = 首次不限）。
-- settleIncome（到账）与 collect()（空收的 guild 补记）共用这个桶：两次 bump 之间至少隔
-- CFG.autoCredit.bumpBucketMs（10 分钟），防每次读路径结算连点刷任务；目标 3/5 不变。
ALTER TABLE game_profiles ADD COLUMN auto_credit_bump_at INTEGER NOT NULL DEFAULT 0;
