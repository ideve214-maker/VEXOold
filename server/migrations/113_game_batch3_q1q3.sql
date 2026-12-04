-- 113 第三批 Q1–Q3（artist-training-final-design-v1.md V1.1，2026-12-04 定稿；契约 §A36）
-- Q1 档位晋升：配置改（game-config.mjs artistTiers 星光卡列 + 6 档 6 部），无新表。
-- Q2 人气值：game_popularity（一艺人一行，懒结算：每天掉 2% + 每日次数重置）。
-- Q3 换装：game_outfits（服装实例；owner 为空 = 衣橱库存，有 owner = 已穿戴）。
-- Q4 三个房间：game_rooms（一房间一行，默认 1 级）。——最小集 Q4 代码延后，表先随迁移进库。
-- Q6 科技树：game_tech_tree（节点等级）+ game_tech_state（研发点/洗点/累计消耗）。——最小集 Q6 代码延后，表先随迁移进库。
-- Q5 商战鼓舞：game_war_inspire（一人一行，鼓舞次数，下一次出战用掉清零）。——Q5 已跳过（live V1.2 挑战内鼓舞为准），空表留着，live 脚本引用它。
-- Q7 工厂研发：game_factory_rd（一人一行，委派研发位 + 每日研发次数）。——最小集 Q7 代码延后，表先随迁移进库。
CREATE TABLE IF NOT EXISTS game_popularity (
  user_id INTEGER NOT NULL,
  artist_key TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  used_promo INTEGER NOT NULL DEFAULT 0,
  used_event INTEGER NOT NULL DEFAULT 0,
  used_gift INTEGER NOT NULL DEFAULT 0,
  used_travel INTEGER NOT NULL DEFAULT 0,
  used_meet INTEGER NOT NULL DEFAULT 0,
  used_like INTEGER NOT NULL DEFAULT 0,
  used_date TEXT NOT NULL DEFAULT '',
  last_decay_date TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, artist_key)
);
CREATE TABLE IF NOT EXISTS game_outfits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  item_key TEXT NOT NULL,
  slot TEXT NOT NULL,
  quality INTEGER NOT NULL,
  set_key TEXT NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  owner_type TEXT,
  owner_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_game_outfits_user ON game_outfits(user_id);
CREATE INDEX IF NOT EXISTS idx_game_outfits_owner ON game_outfits(user_id, owner_type, owner_key);
CREATE TABLE IF NOT EXISTS game_rooms (
  user_id INTEGER NOT NULL,
  room_key TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, room_key)
);
CREATE TABLE IF NOT EXISTS game_tech_tree (
  user_id INTEGER NOT NULL,
  node_key TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, node_key)
);
CREATE TABLE IF NOT EXISTS game_tech_state (
  user_id INTEGER PRIMARY KEY,
  research_points INTEGER NOT NULL DEFAULT 0,
  spent_points INTEGER NOT NULL DEFAULT 0,
  spent_cash INTEGER NOT NULL DEFAULT 0,
  last_free_reset_at INTEGER,
  last_reset_at INTEGER,
  last_duel_points_date TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS game_war_inspire (
  user_id INTEGER PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_factory_rd (
  user_id INTEGER PRIMARY KEY,
  staff_key TEXT,
  rd_day_key TEXT NOT NULL DEFAULT '',
  rd_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
-- Q4 特训室潜能课“主属性 +500”：能力是派生值（abilityOf），需一处永久加成列；默认 0，不影响现有一切数值。
ALTER TABLE game_staff ADD COLUMN bonus_ability INTEGER NOT NULL DEFAULT 0;
