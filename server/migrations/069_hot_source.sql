-- Bug 7（2.1.3）：热门帖子标明来源：manual = 管理员手动挑，auto = AI 自动补齐。
-- 旧数据默认 manual；旧库没有这列时 featured.mjs 会按 manual 处理，自动补齐照常写（只是不持久化来源）。
ALTER TABLE hot_posts ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
CREATE INDEX IF NOT EXISTS idx_hot_posts_source ON hot_posts(source);
