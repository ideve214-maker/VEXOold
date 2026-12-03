-- 创建角色两步流程（2026-12-04，用户定“加上创建页”）：game_profiles 存性别 + 店长名（NULL = 未创建，路由门按 state().gender 拦）。
-- 113 预留给第三批 Q1–Q3 的待集成 patch（113_game_batch3_q1q3.sql），本批用 114。
ALTER TABLE game_profiles ADD COLUMN gender TEXT;
ALTER TABLE game_profiles ADD COLUMN display_name TEXT;
