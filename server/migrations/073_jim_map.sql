-- 073 JuggleIM 映射表（聊天引擎换 JuggleIM）。只新增表，不改已有表。
-- 背景：NOVA 的消息 id（mg_…）是 21 字符，JuggleIM 的 msg_id 上限 20 字
-- 符，装不下；会话 id 也不一样。映射关系记在 SQLite 里，JuggleIM 只存
-- 自己的 id。e2ee=1 的行是端到端加密会话，JuggleIM 里只有密文。
CREATE TABLE IF NOT EXISTS jim_conv_map (
  nova_conv_id TEXT PRIMARY KEY,
  jim_conver_id TEXT NOT NULL,
  jim_group_id TEXT,
  kind TEXT NOT NULL DEFAULT 'dm',
  e2ee INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  migrated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jim_conv_map_jim ON jim_conv_map(jim_conver_id);
CREATE TABLE IF NOT EXISTS jim_msg_map (
  nova_msg_id TEXT PRIMARY KEY,
  jim_msg_id TEXT NOT NULL,
  nova_conv_id TEXT NOT NULL,
  migrated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jim_msg_map_jim ON jim_msg_map(jim_msg_id);
CREATE INDEX IF NOT EXISTS idx_jim_msg_map_conv ON jim_msg_map(nova_conv_id, migrated_at);
