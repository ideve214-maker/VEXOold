-- 时光机制第二批 2.4 影视推广部门：每用户每部门 1 行（宣传部/公关部/美工部/剪辑部），等级 1–10，默认 1。
-- 部门→类型映射与费率在配置里（CFG.filmDepartments）；升级费用 = 当前等级 × 10,000 钞票 + 当前等级 × 10 钻石。
CREATE TABLE IF NOT EXISTS game_film_departments (
  user_id INTEGER NOT NULL,
  dept_key TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, dept_key)
);
