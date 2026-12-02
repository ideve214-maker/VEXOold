-- 096: 成长基金 + 等级礼包领取记录（设计 level-gift-growth-fund-v1.md，G8 缺口）。
-- 成长基金：30 VB 终身买 1 次（game_growth_fund 一行/人），9 档钻石按身份等级分次领
-- （game_growth_fund_claims 一行/档）；等级礼包：10 档每档终身领 1 次
-- （game_level_gift_claims 一行/档）。领取规则都是“达到等级可领，已达可立即补领”。
CREATE TABLE IF NOT EXISTS game_growth_fund (
  user_id INTEGER PRIMARY KEY,
  purchased_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS game_growth_fund_claims (
  user_id INTEGER NOT NULL,
  level INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, level)
);
CREATE TABLE IF NOT EXISTS game_level_gift_claims (
  user_id INTEGER NOT NULL,
  level INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, level)
);
