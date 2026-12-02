-- 086：福利补口 + 开局安琪补发（2026-12-02）
-- (1) game_profiles 加 avatar_id（设置页头像选择，默认 protagonist）；profile() 经 pubProfile 返回。
--     （auto_restock_on 在迁移 077 已有，不重复加。）
-- (2) 开局安琪补发：策划定开局送安琪（艺人名 V2：1 档新人，魅力 0），但 seed 一直没插
--     game_artists，live 上 getFilm() 返回 artists:[]、shoot 报 ARTIST_NOT_OWNED。
--     此处给所有艺人为空的游戏档案补发安琪（含真实玩家）；新档案由 seedNewProfile 直接送。
--     INSERT OR IGNORE + NOT IN 双保险，重复跑也不会多插。
ALTER TABLE game_profiles ADD COLUMN avatar_id TEXT NOT NULL DEFAULT 'protagonist';
INSERT OR IGNORE INTO game_artists(user_id, artist_key, tier, charm, obtained_via, obtained_at)
SELECT user_id, 'anqi', 1, 0, 'opening_gift', CAST(strftime('%s','now') AS INTEGER) * 1000
FROM game_profiles
WHERE user_id NOT IN (SELECT user_id FROM game_artists);
