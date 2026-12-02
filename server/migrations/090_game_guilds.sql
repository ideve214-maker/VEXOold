-- 090 会馆系统（2026-12-02 主聊派单，item 4 会馆先；Guild V1.2 已批）：
--   game_guilds 会馆表；game_guild_members 成员表（角色/个人贡献/本周任务数/最后活跃）；
--   game_guild_tasks 每日会馆任务进度（每人每天 3 个，0 点刷新）；
--   game_guild_applications 审核型会馆的加入申请（24h 内不批自动过期）；
--   game_guild_chat 会馆频道消息；game_guild_builds 每日贡献度建设次数；
--   game_guild_managers 会馆派遣人才（管理层，每成员最多 1 名）；
--   game_guild_cooldowns 退出/被踢后 24h 内不能加新会馆（按人记）。
-- 贡献度只存一个数：guilds.contribution 累计（升级用）+ contribution_week 本周（排行用，
-- 每周一 00:00 清零重算）；“建设度”已退役，不另存。会馆币是材料 club_coin（game_materials），
-- 前端显示键 guild_coin，后端在 balances 里映射（见 store() shopCoinBalances）。
CREATE TABLE IF NOT EXISTS game_guilds (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT    NOT NULL UNIQUE,
  motto               TEXT    NOT NULL DEFAULT '',
  type                TEXT    NOT NULL DEFAULT 'public',
  level               INTEGER NOT NULL DEFAULT 1,
  contribution        INTEGER NOT NULL DEFAULT 0,
  contribution_week   INTEGER NOT NULL DEFAULT 0,
  week_key            TEXT    NOT NULL DEFAULT '',
  leader_id           INTEGER NOT NULL,
  announcement        TEXT    NOT NULL DEFAULT '',
  last_rename_at      INTEGER,
  last_weekly_settled TEXT    NOT NULL DEFAULT '',
  created_at          INTEGER NOT NULL,
  FOREIGN KEY (leader_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_guilds_week ON game_guilds(contribution_week DESC);
CREATE INDEX IF NOT EXISTS idx_guilds_name ON game_guilds(name);

CREATE TABLE IF NOT EXISTS game_guild_members (
  guild_id          INTEGER NOT NULL,
  user_id           INTEGER NOT NULL,
  role              TEXT    NOT NULL DEFAULT 'member',
  contribution      INTEGER NOT NULL DEFAULT 0,
  contribution_week INTEGER NOT NULL DEFAULT 0,
  tasks_done_week   INTEGER NOT NULL DEFAULT 0,
  joined_at         INTEGER NOT NULL,
  last_seen_at      INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id),
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_guild_members_user ON game_guild_members(user_id);

CREATE TABLE IF NOT EXISTS game_guild_tasks (
  user_id  INTEGER NOT NULL,
  guild_id INTEGER NOT NULL,
  day_key  TEXT    NOT NULL,
  task_key TEXT    NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  target   INTEGER NOT NULL,
  status   TEXT    NOT NULL DEFAULT 'todo',
  PRIMARY KEY (user_id, guild_id, day_key, task_key),
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS game_guild_applications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id   INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by INTEGER,
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_guild_apps_pending
  ON game_guild_applications(guild_id, user_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS game_guild_chat (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id   INTEGER NOT NULL,
  user_id    INTEGER NOT NULL,
  text       TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_guild_chat ON game_guild_chat(guild_id, created_at DESC);

CREATE TABLE IF NOT EXISTS game_guild_builds (
  user_id  INTEGER NOT NULL,
  guild_id INTEGER NOT NULL,
  day_key  TEXT    NOT NULL,
  kind     TEXT    NOT NULL,
  count    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, guild_id, day_key, kind),
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS game_guild_managers (
  guild_id    INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  staff_key   TEXT    NOT NULL,
  position    TEXT    NOT NULL DEFAULT '',
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id),
  FOREIGN KEY (guild_id) REFERENCES game_guilds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS game_guild_cooldowns (
  user_id        INTEGER PRIMARY KEY,
  cooldown_until INTEGER NOT NULL
);
