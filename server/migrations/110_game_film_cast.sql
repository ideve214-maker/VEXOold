-- 配角接口（拍戏 V1.2 §5.1/§5.2，2026-12-03 后端一号）：game_film_cast 存当前已定配角（单行/人：剧本 + 主演 + 配角 JSON；换剧本重随、换主演不重随；filmShoot 优先用它，显示的 = 拍的）。
CREATE TABLE IF NOT EXISTS game_film_cast (
  user_id INTEGER PRIMARY KEY,
  script_key TEXT NOT NULL DEFAULT 'small',
  lead_key TEXT NOT NULL DEFAULT '',
  supporting_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);
