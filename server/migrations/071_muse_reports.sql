-- 070 向慕斯报问题（管理端报问题入口，异步对话）。只新增表，不改已有表。
CREATE TABLE IF NOT EXISTS muse_reports (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  admin_username TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT '',
  steps TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_muse_reports_status ON muse_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_muse_reports_admin ON muse_reports(admin_id, created_at DESC);
CREATE TABLE IF NOT EXISTS muse_report_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id TEXT NOT NULL REFERENCES muse_reports(id),
  author TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_muse_report_replies_report ON muse_report_replies(report_id, created_at ASC);
