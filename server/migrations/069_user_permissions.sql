-- 069 用户发帖 / 评论单独开关（2.1.3）。默认允许（1）；只增列，不改已有数据。
-- 封禁仍以 users.status 为准；can_post / can_comment 只在 status='active' 时起作用。
ALTER TABLE users ADD COLUMN can_post INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN can_comment INTEGER NOT NULL DEFAULT 1;
