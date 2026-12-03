-- 112 人才第三技能（2026-12-04 主聊派单，设计 talent-third-skill-design-v1.md V1.1）
-- game_staff 加第三技能等级列：获得即 Lv.1，上限 10，升级花伙伴经验 10×当前级（复用 #60 skill= special）
ALTER TABLE game_staff ADD COLUMN skill_special INTEGER NOT NULL DEFAULT 1;
