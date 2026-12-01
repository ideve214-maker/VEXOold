-- 排行榜结算邮件领奖窗口 1 天（2026-12-02，主聊按 01:48 裁决派单）：game_mail 加 expires_at 列；
-- settleRound 发结算邮件时 expires_at = 结算时间 + 1 天；mailClaim 查过期，过期返回 MAIL_EXPIRED，邮件保留不删；
-- 只给排行榜结算邮件定窗口，其他邮件的 expires_at 保持 NULL（不过期）；缓冲期天数以后走管理端配置（未落地，不编数）。
ALTER TABLE game_mail ADD COLUMN expires_at INTEGER;
