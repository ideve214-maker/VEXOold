// 时尚都市 · 后端接口组（策划书 V1.3 §9.2，最终契约 V1.3；V1.4 续接 #18–#21）
// 玩家端 26 个接口（#1–#18 + #20 排行榜 + #20b 轮次状态 + #21 邮件读/领奖 + #28–#31 系列 + #60 技能升级）+ 管理端 3 个（vb-grant、排行榜开轮、系列活动管理）。
// 零依赖，只用 node:sqlite + node:crypto。
// 约定：钞票金额为数值（REAL 列，阶段 1 仍为整数值）；VB/钻石为整数；时间一律服务器毫秒时间戳；货币增减只在服务端事务里完成并写 game_ledger；
// 玩家端不得自选增加 vb / diamond（服务端断言，见 applyDelta）；例外只有服务端定额的三条：具名奖励（mailClaim，admin:true）、官方发放（vb-grant，admin:true）、VB 礼包里的钻石（store_buy，admin:true，§E10）；写接口全带 idem_key 幂等。
import {randomUUID, randomInt} from 'node:crypto';
import {ApiError} from './errors.mjs';
import {GAME_CONFIG as CFG} from './game-config.mjs';

const fail = (status, code, message, extra) => { throw new ApiError(status, code, message, extra || {}); }; // extra 进回包 error 对象（index 按 e.extra 展开），如 INSUFFICIENT_CASH 的 required/cash
const isInt = v => Number.isInteger(v);
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 差旅单城抽取权重（纯函数，供测试/蒙特卡洛模拟用）：基础权重 × 未结识艺人城加成。
// obtained = 该城艺人已结识（拥有艺人或结识进度已满）；其余城与已结识城只取基础权重。
// 用户 2026-12-03 定：未结识艺人城 ×4（CFG.travel.unmetMeetWeight），其余 ×1。
export function travelCityWeightValue(city, obtained) {
  const base = CFG.travel.weights[city.key] ?? 1;
  return city.kind === 'meet' && !obtained ? base * CFG.travel.unmetMeetWeight : base;
}

// 每日重置按亚洲/上海日期（day_key = YYYY-MM-DD）
const dayFmt = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});
const dayKey = ts => dayFmt.format(new Date(ts));
function shanghaiDayStart(ts) {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric'}).formatToParts(new Date(ts));
  const get = t => Number(parts.find(p => p.type === t).value);
  return Date.UTC(get('year'), get('month') - 1, get('day')) - 8 * 3600 * 1000;
}

export function createGame(db, {now, audit}) {
  const sessions = new Map(); // 对局只放内存：session_id -> {userId, gameKey, shopKey, seed, createdAt, expiresAt}
  const idemCache = new Map(); // idem_key -> 首次响应（进程内精确重放；重启后退化为现状汇总 + idempotent:true）
  const idemPut = (key, val) => { idemCache.set(key, val); if (idemCache.size > 1000) idemCache.delete(idemCache.keys().next().value); };

  // 第三技能②人气引流（设计 V1.1 §三）：人气 = 店等级×2000 + 人数×5000 + ②类人才每人另加 600×级 + 艺人总魅力；
  // 人气 SQL 字面量与配置同值是既有做法（5000 本就是 SQL 里的字面量）；②类键表与费率取启动时配置，G1 改费率后重启才进 SQL。
  const specialType2Keys = CFG.staff.filter(x => x.special && x.special.type === 2).map(x => `'${x.key}'`).join(',');
  const q = {
    profile: db.prepare('SELECT * FROM game_profiles WHERE user_id=?'),
    insProfile: db.prepare('INSERT OR IGNORE INTO game_profiles(user_id,level,exp,cash,diamond,vb,reputation_total,reputation_avail,outfit_id,monthly_expires_at,yearly_expires_at,music_on,sfx_on,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'), // 建档容错（2026-12-03：预插行不再砖号；只在 seedNewProfile 用）
    updProfile: db.prepare('UPDATE game_profiles SET level=?,exp=?,cash=?,diamond=?,vb=?,reputation_total=?,reputation_avail=?,monthly_expires_at=?,yearly_expires_at=?,last_seen_at=? WHERE user_id=?'),
    updBumpAt: db.prepare('UPDATE game_profiles SET auto_credit_bump_at=? WHERE user_id=?'),
    updCardMonthly: db.prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?'),
    updCardYearly: db.prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?'),
    updCash: db.prepare('UPDATE game_profiles SET cash=? WHERE user_id=?'),
    addEarned: db.prepare('UPDATE game_profiles SET total_earned=total_earned+? WHERE user_id=?'),
    userExists: db.prepare('SELECT id FROM users WHERE id=?'),
    shops: db.prepare('SELECT * FROM game_shops WHERE user_id=? ORDER BY shop_key'),
    shop: db.prepare('SELECT * FROM game_shops WHERE user_id=? AND shop_key=?'),
    insShop: db.prepare('INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)'),
    // 建档专用 OR IGNORE 变体（2026-12-03：预插店行/人才行/艺人行不再砖号；共享 insShop/insStaff/insArtist 不动——抽卡/开店/系列发人依赖冲突报错，改全局会改行为）
    insShopSeed: db.prepare('INSERT OR IGNORE INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)'),
    updShop: db.prepare('UPDATE game_shops SET level=?,accrued_cash=?,accrued_updated_at=? WHERE user_id=? AND shop_key=?'),
    items: db.prepare('SELECT * FROM game_shop_items WHERE user_id=?'),
    item: db.prepare('SELECT * FROM game_shop_items WHERE user_id=? AND shop_key=? AND item_key=?'),
    upsertItem: db.prepare('INSERT INTO game_shop_items(user_id,shop_key,item_key,level) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key,item_key) DO UPDATE SET level=excluded.level'),
    staff: db.prepare('SELECT * FROM game_staff WHERE user_id=? ORDER BY obtained_at'),
    staffOne: db.prepare('SELECT * FROM game_staff WHERE user_id=? AND staff_key=?'),
    insStaff: db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)'),
    insStaffSeed: db.prepare('INSERT OR IGNORE INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)'),
    updStaff: db.prepare('UPDATE game_staff SET star=?,assigned_shop_key=? WHERE user_id=? AND staff_key=?'),
    staffInShop: db.prepare('SELECT * FROM game_staff WHERE user_id=? AND assigned_shop_key=?'),
    materials: db.prepare('SELECT * FROM game_materials WHERE user_id=?'),
    material: db.prepare('SELECT * FROM game_materials WHERE user_id=? AND material_key=?'),
    upsertMaterial: db.prepare('INSERT INTO game_materials(user_id,material_key,count) VALUES(?,?,?) ON CONFLICT(user_id,material_key) DO UPDATE SET count=excluded.count'),
    tasks: db.prepare('SELECT * FROM game_tasks WHERE user_id=? ORDER BY day_key, task_key'),
    task: db.prepare('SELECT * FROM game_tasks WHERE user_id=? AND task_key=? AND day_key=?'),
    insTask: db.prepare('INSERT OR IGNORE INTO game_tasks(user_id,task_key,progress,status,day_key) VALUES(?,?,?,?,?)'),
    updTask: db.prepare('UPDATE game_tasks SET progress=?,status=? WHERE user_id=? AND task_key=? AND day_key=?'),
    records: db.prepare('SELECT * FROM game_minigame_records WHERE user_id=? ORDER BY played_at DESC LIMIT 100'),
    insRecord: db.prepare('INSERT INTO game_minigame_records(user_id,game_key,shop_key,score,stars,cash_earned,played_at) VALUES(?,?,?,?,?,?,?)'),
    // best_score 按 (shop_key, game_key) 计（主聊 2026-12-03 07:57 派单：结算和双倍都按店算，最佳也按店算，
    // 快餐店 cook 3600 不再出现在甜品店结算页的历史最佳里）；写侧 insRecord 早已记 shop_key（迁移 098）。
    bestScore: db.prepare('SELECT score, stars FROM game_minigame_records WHERE user_id=? AND shop_key=? AND game_key=? ORDER BY score DESC LIMIT 1'),
    // 我的纪录：各店各款的最佳（只列有过对局的组合）；stars 随 score 单调，MAX(stars) 即最高分那局的星。
    bestByShop: db.prepare('SELECT shop_key, game_key, MAX(score) AS score, MAX(stars) AS stars FROM game_minigame_records WHERE user_id=? GROUP BY shop_key, game_key ORDER BY shop_key, game_key'),
    // 主线「小游戏拿到三星」仍按款算（任务定义只有 game_key，任意店三星都算），与展示的最佳分开。
    bestStarsByGame: db.prepare('SELECT MAX(stars) AS stars FROM game_minigame_records WHERE user_id=? AND game_key=?'),
    // 小游戏结算 V1：双倍次数按店算（无卡 5/月卡 7/年卡 10，双卡取高）——当日按店计数，旧行 shop_key 为 NULL 不计入
    todayCountByShop: db.prepare('SELECT COUNT(*) AS n FROM game_minigame_records WHERE user_id=? AND shop_key=? AND played_at>=?'),
    totals: db.prepare('SELECT COUNT(*) AS games, COALESCE(SUM(cash_earned),0) AS cash FROM game_minigame_records WHERE user_id=?'),
    pendingEvent: db.prepare("SELECT * FROM game_events WHERE user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1"),
    eventById: db.prepare('SELECT * FROM game_events WHERE id=? AND user_id=?'),
    lastEvent: db.prepare('SELECT * FROM game_events WHERE user_id=? ORDER BY created_at DESC LIMIT 1'),
    eventsToday: db.prepare('SELECT event_key, COUNT(*) AS n FROM game_events WHERE user_id=? AND created_at>=? GROUP BY event_key'),
    eventsWeek: db.prepare('SELECT event_key, COUNT(*) AS n FROM game_events WHERE user_id=? AND created_at>=? GROUP BY event_key'),
    insEvent: db.prepare("INSERT INTO game_events(user_id,event_key,status,created_at,resolved_at,reward_json) VALUES(?,?,'pending',?,NULL,'{}')"),
    updEvent: db.prepare("UPDATE game_events SET status='resolved',resolved_at=?,reward_json=? WHERE id=?"),
    ledgerByIdem: db.prepare('SELECT * FROM game_ledger WHERE idem_key=? AND user_id=?'),
    insLedger: db.prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at,note) VALUES(?,?,?,?,?,?,?,?,?,?)'),
    upsertAutoCreditLedger: db.prepare("INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at,note) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(idem_key) DO UPDATE SET delta_cash=game_ledger.delta_cash+excluded.delta_cash"),
    cashEarnedTotal: db.prepare('SELECT COALESCE(SUM(delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND delta_cash>0'),
    shopsMaxed: db.prepare('SELECT COUNT(*) AS n FROM game_shops WHERE user_id=? AND level>=?'),
    staffCount: db.prepare('SELECT COUNT(*) AS n FROM game_staff WHERE user_id=?'),
    staffAll: db.prepare('SELECT * FROM game_staff WHERE user_id=?'),
    blindboxAll: db.prepare('SELECT * FROM game_blindbox_items WHERE user_id=? ORDER BY obtained_at'),
    blindboxOne: db.prepare('SELECT * FROM game_blindbox_items WHERE user_id=? AND item_key=?'),
    insBlindbox: db.prepare('INSERT OR IGNORE INTO game_blindbox_items(user_id,item_key,obtained_at) VALUES(?,?,?)'),
    // V1.4：货架 / 加速卡 / 商场 / 每日结算
    stockOne: db.prepare('SELECT * FROM game_shop_stock WHERE user_id=? AND shop_key=?'),
    upsertStock: db.prepare('INSERT INTO game_shop_stock(user_id,shop_key,stock_hours,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key) DO UPDATE SET stock_hours=excluded.stock_hours, updated_at=excluded.updated_at'),
    delStock: db.prepare('DELETE FROM game_shop_stock WHERE user_id=? AND shop_key=?'),
    updRestock: db.prepare('UPDATE game_profiles SET restock_left=?, restock_recover_at=?, restock_day=? WHERE user_id=?'),
    updAutoRestock: db.prepare('UPDATE game_profiles SET auto_restock_on=?, auto_restock_at=? WHERE user_id=?'),
    // 自动研发 V1（auto-rd-v1.md）：当日按压数 = 手动 factory_press + 自动 factory_press_auto 两路流水之和；
    // last_press_at 存 game_auto_rd（无行 = 开关默认开，首次 tick 只锚定不补算）。
    pressesToday: db.prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason IN ('factory_press','factory_press_auto') AND created_at>=?"),
    cheerTodayCount: db.prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='artist_cheer' AND ref_id=? AND created_at>=?"),
    autoRdGet: db.prepare('SELECT * FROM game_auto_rd WHERE user_id=?'),
    autoRdClear: db.prepare('UPDATE game_auto_rd SET last_press_at=NULL WHERE user_id=?'),
    autoRdUpsert: db.prepare('INSERT INTO game_auto_rd(user_id,enabled,last_press_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled, last_press_at=excluded.last_press_at'),
    // 特训每日计数（迁移 095，用户 23:44 决定⑦：每人每天 5 次；按上海日记数）
    trainingGet: db.prepare('SELECT used FROM game_training_daily WHERE user_id=? AND day_key=?'),
    trainingBump: db.prepare('INSERT INTO game_training_daily(user_id,day_key,used) VALUES(?,?,1) ON CONFLICT(user_id,day_key) DO UPDATE SET used=used+1'),
    // 第三批 Q1–Q3 最小集（迁移 113，契约 §A36；Q4/Q6/Q7 的语句均已随各自代码落地；Q5 独立端点版作废，无语句）
    popGet: db.prepare('SELECT * FROM game_popularity WHERE user_id=? AND artist_key=?'),
    popIns: db.prepare('INSERT INTO game_popularity(user_id,artist_key,value,used_promo,used_event,used_gift,used_travel,used_meet,used_like,used_date,last_decay_date) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,artist_key) DO NOTHING'),
    popUpd: db.prepare('UPDATE game_popularity SET value=?,used_promo=?,used_event=?,used_gift=?,used_travel=?,used_meet=?,used_like=?,used_date=?,last_decay_date=? WHERE user_id=? AND artist_key=?'),
    outfitAll: db.prepare('SELECT * FROM game_outfits WHERE user_id=? ORDER BY id'),
    outfitOne: db.prepare('SELECT * FROM game_outfits WHERE user_id=? AND id=?'),
    outfitIns: db.prepare('INSERT INTO game_outfits(user_id,item_key,slot,quality,set_key,stars,owner_type,owner_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)'),
    outfitUpd: db.prepare('UPDATE game_outfits SET stars=?,owner_type=?,owner_key=? WHERE id=? AND user_id=?'),
    // 第三批 Q4 三个房间（迁移 113 game_rooms + 迁移 115 game_room_training，契约 §A36 #103–#106）
    roomGet: db.prepare('SELECT * FROM game_rooms WHERE user_id=? AND room_key=?'),
    roomAll: db.prepare('SELECT * FROM game_rooms WHERE user_id=?'),
    roomIns: db.prepare('INSERT INTO game_rooms(user_id,room_key,level,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,room_key) DO NOTHING'),
    roomUpd: db.prepare('UPDATE game_rooms SET level=?,updated_at=? WHERE user_id=? AND room_key=?'),
    roomTrainGet: db.prepare('SELECT * FROM game_room_training WHERE user_id=? AND staff_key=?'),
    roomTrainAll: db.prepare('SELECT * FROM game_room_training WHERE user_id=?'),
    roomTrainIns: db.prepare('INSERT INTO game_room_training(user_id,staff_key,course,started_at,ends_at) VALUES(?,?,?,?,?)'),
    roomTrainDel: db.prepare('DELETE FROM game_room_training WHERE user_id=? AND staff_key=?'),
    staffBonusAbilityUpd: db.prepare('UPDATE game_staff SET bonus_ability=? WHERE user_id=? AND staff_key=?'),
    // Q6 研发科技树（迁移 113，契约 §A36；表 game_tech_tree/game_tech_state）
    techGet: db.prepare('SELECT * FROM game_tech_tree WHERE user_id=? AND node_key=?'),
    techAll: db.prepare('SELECT * FROM game_tech_tree WHERE user_id=?'),
    techUpd: db.prepare('INSERT INTO game_tech_tree(user_id,node_key,level) VALUES(?,?,?) ON CONFLICT(user_id,node_key) DO UPDATE SET level=excluded.level'),
    techClear: db.prepare('DELETE FROM game_tech_tree WHERE user_id=?'),
    techStateGet: db.prepare('SELECT * FROM game_tech_state WHERE user_id=?'),
    techStateIns: db.prepare('INSERT INTO game_tech_state(user_id,research_points,spent_points,spent_cash,last_free_reset_at,last_reset_at,last_duel_points_date) VALUES(?,0,0,0,NULL,NULL,?) ON CONFLICT(user_id) DO NOTHING'),
    techStateUpd: db.prepare('UPDATE game_tech_state SET research_points=?,spent_points=?,spent_cash=?,last_free_reset_at=?,last_reset_at=?,last_duel_points_date=? WHERE user_id=?'),
    worksTopStars: db.prepare('SELECT stars FROM game_works WHERE user_id=? AND artist_key=? ORDER BY stars DESC LIMIT ?'),
    // Q7 工厂研发（契约 §A36 #110–#112；techState/techGet 两组语句由 Q6 共用，game_tech_state/game_tech_tree 表在迁移 113）
    factoryRdGet: db.prepare('SELECT * FROM game_factory_rd WHERE user_id=?'),
    factoryRdIns: db.prepare('INSERT INTO game_factory_rd(user_id,staff_key,rd_day_key,rd_count,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO NOTHING'),
    factoryRdUpd: db.prepare('UPDATE game_factory_rd SET staff_key=?,rd_day_key=?,rd_count=?,updated_at=? WHERE user_id=?'),
    // 成长基金 + 等级礼包领取记录（迁移 096，设计 level-gift-growth-fund-v1.md）
    fundGet: db.prepare('SELECT * FROM game_growth_fund WHERE user_id=?'),
    fundIns: db.prepare('INSERT INTO game_growth_fund(user_id, purchased_at) VALUES(?,?)'),
    fundClaims: db.prepare('SELECT level FROM game_growth_fund_claims WHERE user_id=?'),
    fundClaimIns: db.prepare('INSERT INTO game_growth_fund_claims(user_id, level, claimed_at) VALUES(?,?,?)'),
    levelGiftClaims: db.prepare('SELECT level FROM game_level_gift_claims WHERE user_id=?'),
    levelGiftClaimIns: db.prepare('INSERT INTO game_level_gift_claims(user_id, level, claimed_at) VALUES(?,?,?)'),
    boostActive: db.prepare('SELECT * FROM game_boosts WHERE user_id=? AND boost_key=? AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at DESC LIMIT 1'),
    boostsAll: db.prepare('SELECT * FROM game_boosts WHERE user_id=? AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at'),
    boostsByKey: db.prepare('SELECT * FROM game_boosts WHERE user_id=? AND boost_key=? ORDER BY created_at DESC'),
    insBoost: db.prepare('INSERT INTO game_boosts(user_id,boost_key,expires_at,data_json,created_at) VALUES(?,?,?,?,?)'),
    delBoost: db.prepare('DELETE FROM game_boosts WHERE id=?'),
    mallOne: db.prepare('SELECT * FROM game_mall WHERE user_id=?'),
    insMall: db.prepare('INSERT OR IGNORE INTO game_mall(user_id,mall_level,popularity,popularity_cap,shop_limit) VALUES(?,1,0,100000,6)'),
    updMallLevel: db.prepare('UPDATE game_mall SET mall_level=? WHERE user_id=?'),
    settlementOne: db.prepare('SELECT * FROM game_settlements WHERE user_id=? AND day_key=?'),
    lastSettlement: db.prepare('SELECT MAX(day_key) AS d FROM game_settlements WHERE user_id=?'),
    insSettlement: db.prepare('INSERT INTO game_settlements(user_id,day_key,income,restock_cost,wages,rent,tax,net_profit,cash_after,loss_days,status,detail_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)'),
    settlementsAll: db.prepare('SELECT * FROM game_settlements WHERE user_id=? ORDER BY day_key DESC LIMIT 30'),
    incomeByShopDay: db.prepare("SELECT ref_id AS shop_key, SUM(delta_cash) AS n FROM game_ledger WHERE user_id=? AND reason IN ('collect','offline','auto_credit') AND delta_cash>0 AND created_at>=? AND created_at<? GROUP BY ref_id"),
    incomeTotalDay: db.prepare("SELECT COALESCE(SUM(delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND reason IN ('collect','offline','auto_credit','minigame','event','task_claim') AND delta_cash>0 AND created_at>=? AND created_at<?"),
    restockCostDay: db.prepare("SELECT COALESCE(SUM(-delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND reason='restock' AND delta_cash<0 AND created_at>=? AND created_at<?"),
    delShop: db.prepare('DELETE FROM game_shops WHERE user_id=? AND shop_key=?'),
    delShopItems: db.prepare('DELETE FROM game_shop_items WHERE user_id=? AND shop_key=?'),
    unassignShopStaff: db.prepare('UPDATE game_staff SET assigned_shop_key=NULL, assigned_at=NULL WHERE user_id=? AND assigned_shop_key=?'),
    addShopSpent: db.prepare('UPDATE game_shops SET total_upgrade_spent=total_upgrade_spent+? WHERE user_id=? AND shop_key=?'),
    updStaffAssign: db.prepare('UPDATE game_staff SET star=?,assigned_shop_key=?,assigned_at=? WHERE user_id=? AND staff_key=?'),
    updStaffLastShop: db.prepare('UPDATE game_staff SET last_shop_key=?,last_assigned_at=? WHERE user_id=? AND staff_key=?'), // 迁移 102：取消派驻时记原店
    updStaffLeave: db.prepare('UPDATE game_staff SET on_leave=?,leave_wage=? WHERE user_id=? AND staff_key=?'),
    updStaffDispatch: db.prepare('UPDATE game_staff SET dispatch_level=? WHERE user_id=? AND staff_key=?'),
    updSkill: db.prepare('UPDATE game_staff SET skill_delegate=?, skill_manage=? WHERE user_id=? AND staff_key=?'),
    updSkillSpecial: db.prepare('UPDATE game_staff SET skill_special=? WHERE user_id=? AND staff_key=?'),
    updStaffTalentLevel: db.prepare('UPDATE game_staff SET talent_level=? WHERE user_id=? AND staff_key=?'), // 人才升级（V1 §二）
    updStaffPromotions: db.prepare('UPDATE game_staff SET promotions=? WHERE user_id=? AND staff_key=?'), // 人才晋升（V3 §14）
    updCharacter: db.prepare('UPDATE game_profiles SET gender=?, display_name=? WHERE user_id=?'), // 创建角色 #89（迁移 114）
    // §E3 排行榜 + 邮件（契约 V1.4 §A2/§A3）
    mailAll: db.prepare('SELECT * FROM game_mail WHERE user_id=? ORDER BY created_at DESC, id DESC'),
    mailOne: db.prepare('SELECT * FROM game_mail WHERE id=? AND user_id=?'),
    insMail: db.prepare('INSERT INTO game_mail(user_id,title,body,reward_json,created_at,expires_at,round_id) VALUES(?,?,?,?,?,?,?)'),
    insMailIdem: db.prepare('INSERT INTO game_mail(user_id,title,body,reward_json,created_at,expires_at,round_id,idem_key) VALUES(?,?,?,?,?,?,?,?)'),
    insMailNotify: db.prepare('INSERT INTO game_mail(user_id,title,body,reward_json,created_at,expires_at,round_id,claimed_at) VALUES(?,?,?,?,?,?,?,?)'),
    mailByIdemPrefix: db.prepare("SELECT id FROM game_mail WHERE idem_key LIKE ? ESCAPE '\\' ORDER BY id"),
    mailCountByRound: db.prepare('SELECT COUNT(*) AS n FROM game_mail WHERE round_id=?'),
    updMailClaim: db.prepare('UPDATE game_mail SET claimed_at=? WHERE id=?'),
    roundActive: db.prepare("SELECT * FROM game_leaderboard_rounds WHERE status='active' ORDER BY ends_at ASC LIMIT 1"),
    roundLastSettled: db.prepare("SELECT * FROM game_leaderboard_rounds WHERE status='settled' ORDER BY settled_at DESC, id DESC LIMIT 1"),
    insRound: db.prepare("INSERT INTO game_leaderboard_rounds(boards,starts_at,ends_at,status,created_by,created_at,rewards_json) VALUES(?,?,?,'active',?,?,?)"),
    updRoundSettled: db.prepare("UPDATE game_leaderboard_rounds SET status='settled', settled_at=? WHERE id=? AND status='active'"),
    updRoundSettlement: db.prepare('UPDATE game_leaderboard_rounds SET settlement_json=? WHERE id=?'),
    updRoundSnapshot: db.prepare('UPDATE game_leaderboard_rounds SET start_snapshot=? WHERE id=?'),
    roundOne: db.prepare('SELECT * FROM game_leaderboard_rounds WHERE id=?'),
    roundsAll: db.prepare('SELECT * FROM game_leaderboard_rounds ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?'),
    roundsAllByStatus: db.prepare('SELECT * FROM game_leaderboard_rounds WHERE status=? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?'),
    roundsCount: db.prepare('SELECT COUNT(*) AS n FROM game_leaderboard_rounds'),
    roundsCountByStatus: db.prepare('SELECT COUNT(*) AS n FROM game_leaderboard_rounds WHERE status=?'),
    // 管理端配置 store（#42–#43 档位表、#45–#46 G1）
    cfgGet: db.prepare('SELECT * FROM game_admin_config WHERE key=?'),
    cfgSet: db.prepare("INSERT INTO game_admin_config(key,value_json,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at"),
    // 礼包码（#37–#40）
    giftCodeOne: db.prepare('SELECT * FROM game_gift_codes WHERE code=?'),
    giftCodeByIdem: db.prepare('SELECT * FROM game_gift_codes WHERE idem_key=?'),
    insGiftCode: db.prepare('INSERT INTO game_gift_codes(code,rewards_json,max_uses,per_user_limit,used_count,expires_at,status,note,created_by,created_at,idem_key) VALUES(?,?,?,?,0,?,?,?,?,?,?)'),
    updGiftCodeInvalidate: db.prepare("UPDATE game_gift_codes SET status='invalidated', invalidated_at=? WHERE code=? AND status='active'"),
    giftClaims: db.prepare('SELECT r.*, COALESCE(NULLIF(p.display_name, \'\'), u.username) AS nickname FROM game_gift_redemptions r JOIN users u ON u.id=r.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE r.code=? ORDER BY r.claimed_at DESC, r.id DESC LIMIT ? OFFSET ?'),
    giftClaimsCount: db.prepare('SELECT COUNT(*) AS n FROM game_gift_redemptions WHERE code=?'),
    // 公告（#49–#53）
    insAnnouncement: db.prepare('INSERT INTO game_announcements(title,body,starts_at,ends_at,popup,status,created_by,created_at,updated_at,idem_key) VALUES(?,?,?,?,?,?,?,?,?,?)'),
    announcementOne: db.prepare('SELECT * FROM game_announcements WHERE id=?'),
    announcementByIdem: db.prepare('SELECT * FROM game_announcements WHERE idem_key=?'),
    updAnnouncement: db.prepare('UPDATE game_announcements SET title=?,body=?,starts_at=?,ends_at=?,popup=?,status=?,updated_at=? WHERE id=?'),
    updAnnouncementRetract: db.prepare("UPDATE game_announcements SET status='retracted',updated_at=? WHERE id=? AND status<>'retracted'"),
    announcementsPlayer: db.prepare("SELECT * FROM game_announcements WHERE status='published' AND starts_at<=? AND (ends_at IS NULL OR ends_at>=?) ORDER BY starts_at DESC, id DESC"),
    // 封禁（#56–#57）
    insBan: db.prepare('INSERT INTO game_account_bans(user_id,reason,banned_by,banned_at,expires_at,status) VALUES(?,?,?,?,?,?)'),
    banActive: db.prepare("SELECT * FROM game_account_bans WHERE user_id=? AND status='active' AND (expires_at IS NULL OR expires_at>?) ORDER BY banned_at DESC LIMIT 1"),
    banAny: db.prepare("SELECT * FROM game_account_bans WHERE user_id=? AND status='active' ORDER BY banned_at DESC LIMIT 1"),
    updBanLift: db.prepare("UPDATE game_account_bans SET status='lifted', unbanned_at=?, unbanned_by=? WHERE user_id=? AND status='active'"),
    // 给道具批次（#47）
    insPropGrant: db.prepare('INSERT INTO game_prop_grants(kind,target_user_id,items_json,reason,note,created_by,created_at,idem_key,granted_count) VALUES(?,?,?,?,?,?,?,?,?)'),
    propGrantByIdem: db.prepare('SELECT * FROM game_prop_grants WHERE idem_key=?'),
    titleOne: db.prepare('SELECT * FROM game_titles WHERE user_id=? AND title=?'),
    upsertTitle: db.prepare('INSERT INTO game_titles(user_id,title,expires_at) VALUES(?,?,?) ON CONFLICT(user_id,title) DO UPDATE SET expires_at=excluded.expires_at'),
    delTitle: db.prepare('DELETE FROM game_titles WHERE user_id=? AND title=?'),
    delMaterial: db.prepare('DELETE FROM game_materials WHERE user_id=? AND material_key=?'),
    titlesAll: db.prepare('SELECT * FROM game_titles WHERE user_id=?'),
    titleKeys: db.prepare("SELECT material_key FROM game_materials WHERE user_id=? AND material_key LIKE 'title:%' ORDER BY rowid"),
    // 关卡/工厂（§J 关卡 + POST /api/game/levels/collect）：game_levels 一行一厂
    factoryGet: db.prepare('SELECT * FROM game_levels WHERE user_id=? AND factory_key=?'),
    insFactory: db.prepare('INSERT INTO game_levels(user_id,factory_key,level,presses,last_collect_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)'),
    updFactoryCollect: db.prepare('UPDATE game_levels SET last_collect_at=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    // 工厂按压（POST /api/game/levels/press）：等级 + 按压次数一起写
    updFactoryPress: db.prepare('UPDATE game_levels SET level=?, presses=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    // Boss 战 V1（迁移 094）：每用户每关一个 Boss 态；满 120 次按压进 Boss 战，Boss 血归零才升关。
    // game_boss_fights 表已退役（奸商对决重做，一次比不写血/玩家血/状态；旧行留作历史，不再读、不再写）。
    // 工厂招工—培训—奸商对决（Batch 3-1，迁移 107）：员工/进度/鼓舞列 + 每日培训/鼓舞计数
    updFactoryWorkers: db.prepare('UPDATE game_levels SET workers=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    updFactoryProgress: db.prepare('UPDATE game_levels SET progress=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    updFactoryBoost: db.prepare('UPDATE game_levels SET inspire_boost=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    updFactoryLevelReset: db.prepare('UPDATE game_levels SET level=?, presses=?, progress=?, updated_at=? WHERE user_id=? AND factory_key=?'),
    factoryDailyGet: db.prepare('SELECT * FROM game_factory_daily WHERE user_id=? AND day_key=?'),
    factoryDailyBump: db.prepare('INSERT INTO game_factory_daily(user_id,day_key,train_used,inspire_used) VALUES(?,?,?,?) ON CONFLICT(user_id,day_key) DO UPDATE SET train_used=train_used+excluded.train_used, inspire_used=inspire_used+excluded.inspire_used'),
    warGet: db.prepare('SELECT * FROM game_war WHERE user_id=?'),
    warIns: db.prepare('INSERT INTO game_war(user_id,tier,stars,score,challenges,next_recover_at,last_daily_win,last_settle_week) VALUES(?,0,0,0,1,NULL,NULL,NULL)'),
    warUpd: db.prepare('UPDATE game_war SET tier=?, stars=?, score=?, challenges=?, next_recover_at=?, last_daily_win=?, last_settle_week=? WHERE user_id=?'),
    deptAll: db.prepare('SELECT dept_key, level FROM game_film_departments WHERE user_id=?'), // 影视推广部门 2.4
    deptOne: db.prepare('SELECT level FROM game_film_departments WHERE user_id=? AND dept_key=?'),
    deptIns: db.prepare('INSERT INTO game_film_departments(user_id,dept_key,level) VALUES(?,?,?) ON CONFLICT(user_id,dept_key) DO UPDATE SET level=excluded.level'),
    filmCastOne: db.prepare('SELECT * FROM game_film_cast WHERE user_id=?'), // 配角接口（拍戏 V1.2 §5.1/§5.2）：当前已定配角
    filmCastUpsert: db.prepare('INSERT INTO game_film_cast(user_id,script_key,lead_key,supporting_json,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET script_key=excluded.script_key,lead_key=excluded.lead_key,supporting_json=excluded.supporting_json,updated_at=excluded.updated_at'),
    filmCastDel: db.prepare('DELETE FROM game_film_cast WHERE user_id=?'), // 配角接口：拍完清空定角（总指挥 2026-12-03 定）
    filmingOne: db.prepare('SELECT * FROM game_filming WHERE user_id=?'), // 拍摄槽位 12 个（拍戏 V1.2 §5.3）
    filmingUpsert: db.prepare('INSERT INTO game_filming(user_id,slot_2_paid,slot_3_paid,slot_4_paid,slot_5_paid,slot_6_paid,slot_7_paid,slot_8_paid,slot_9_paid,slot_10_paid,lead_change_total,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET slot_2_paid=excluded.slot_2_paid,slot_3_paid=excluded.slot_3_paid,slot_4_paid=excluded.slot_4_paid,slot_5_paid=excluded.slot_5_paid,slot_6_paid=excluded.slot_6_paid,slot_7_paid=excluded.slot_7_paid,slot_8_paid=excluded.slot_8_paid,slot_9_paid=excluded.slot_9_paid,slot_10_paid=excluded.slot_10_paid,lead_change_total=excluded.lead_change_total,updated_at=excluded.updated_at'),
    updShopExpand: db.prepare('UPDATE game_shops SET expand_level=? WHERE user_id=? AND shop_key=?'), // 拓展等级 2.5
    warSkillUpd: db.prepare('UPDATE game_staff SET war_skill_level=? WHERE user_id=? AND staff_key=?'),
    // 幸运扭蛋 V3：每日免费次数（game_gacha_free；迁移 087）
    gachaFreeGet: db.prepare('SELECT * FROM game_gacha_free WHERE user_id=? AND day_key=?'),
    gachaFreeUse: db.prepare('INSERT INTO game_gacha_free(user_id,day_key,free_used) VALUES(?,?,1) ON CONFLICT(user_id,day_key) DO UPDATE SET free_used=free_used+1'),
    // 扭蛋保底 V3（迁移 093）：game_profiles.gacha_pity，当前保底计数（0–499）。
    gachaPityGet: db.prepare('SELECT gacha_pity FROM game_profiles WHERE user_id=?'),
    gachaPitySet: db.prepare('UPDATE game_profiles SET gacha_pity=? WHERE user_id=?'),
    // 福利在线时长服务端记（2026-12-02 主聊派单，迁移 088）：每天一行，seconds = 当天已累积在线秒数。
    onlineGet: db.prepare('SELECT * FROM game_online_daily WHERE user_id=? AND day_key=?'),
    onlineIns: db.prepare('INSERT INTO game_online_daily(user_id,day_key,seconds,last_seen_at) VALUES(?,?,0,?)'),
    onlineAdd: db.prepare('UPDATE game_online_daily SET seconds=?, last_seen_at=? WHERE user_id=? AND day_key=?'),
    onlineTouch: db.prepare('UPDATE game_online_daily SET last_seen_at=? WHERE user_id=? AND day_key=?'),
    // 考试通过记录（2026-12-03 主聊派单 P1 ④，契约 §E9，迁移 097）：21 场考试，考过记 1 行，终身 1 次。
    examPassGet: db.prepare('SELECT * FROM game_exam_passes WHERE user_id=? AND exam_id=?'),
    examPassAll: db.prepare('SELECT exam_id, passed_at, rewards_json FROM game_exam_passes WHERE user_id=?'),
    examPassIns: db.prepare('INSERT INTO game_exam_passes(user_id,exam_id,passed_at,rewards_json) VALUES(?,?,?,?)'),
    // 第 2 章考试附加锁：进货次数（进货小游戏开局数，ledger reason='shop_restock' 计；开局即记，未打完也算 1 次）。
    restockCount: db.prepare("SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason='shop_restock'"),
    // 60/65/90/100 级考试附加锁：拥有艺人的最高晋升档位。
    maxArtistTier: db.prepare('SELECT COALESCE(MAX(tier),0) AS n FROM game_artists WHERE user_id=?'),
    // 差旅 V4（2026-12-03 主聊派单，迁移 099）：次数恢复池 + 结识进度 + 待指定行程 + 活跃度。
    travelStateGet: db.prepare('SELECT * FROM game_travel_state WHERE user_id=?'),
    travelStateIns: db.prepare('INSERT INTO game_travel_state(user_id,pool_remaining,last_recover_at,updated_at) VALUES(?,?,?,?)'),
    travelStateUpd: db.prepare('UPDATE game_travel_state SET pool_remaining=?, last_recover_at=?, updated_at=? WHERE user_id=?'),
    travelProgressGet: db.prepare('SELECT progress FROM game_travel_progress WHERE user_id=? AND city_key=?'),
    travelProgressAll: db.prepare('SELECT city_key, progress FROM game_travel_progress WHERE user_id=?'),
    travelProgressUpsert: db.prepare('INSERT INTO game_travel_progress(user_id,city_key,progress) VALUES(?,?,?) ON CONFLICT(user_id,city_key) DO UPDATE SET progress=excluded.progress'),
    travelPendingGet: db.prepare('SELECT * FROM game_travel_pending WHERE trip_id=?'),
    travelPendingByUser: db.prepare("SELECT * FROM game_travel_pending WHERE user_id=? AND status='pending' ORDER BY created_at"),
    travelPendingIns: db.prepare('INSERT INTO game_travel_pending(trip_id,user_id,city_key,created_at,status) VALUES(?,?,?,?,?)'),
    travelPendingConfirm: db.prepare("UPDATE game_travel_pending SET status='confirmed' WHERE trip_id=?"),
    travelPendingDel: db.prepare('DELETE FROM game_travel_pending WHERE trip_id=?'),
    activityGet: db.prepare('SELECT * FROM game_activity_daily WHERE user_id=? AND day_key=?'),
    activityIns: db.prepare('INSERT INTO game_activity_daily(user_id,day_key,points,travel_points) VALUES(?,?,?,?)'),
    activityUpd: db.prepare('UPDATE game_activity_daily SET points=?, travel_points=? WHERE user_id=? AND day_key=?'),
    // 活动系统 V1.2（迁移 111：6 列来源账 + 宝箱领取记录表）：钩子两列一起写（points + 来源列），
    // 差旅沿用上面的 activityIns/activityUpd（已实现不改）；其余 6 来源走下面的增量语句。
    activityIns7: db.prepare('INSERT INTO game_activity_daily(user_id,day_key,points,travel_points,daily_tasks_points,checkin_points,event_points,film_points,war_points,main_points) VALUES(?,?,?,?,?,?,?,?,?,?)'),
    activityUpdDailyTasks: db.prepare('UPDATE game_activity_daily SET points=points+?, daily_tasks_points=daily_tasks_points+? WHERE user_id=? AND day_key=?'),
    activityUpdCheckin: db.prepare('UPDATE game_activity_daily SET points=points+?, checkin_points=checkin_points+? WHERE user_id=? AND day_key=?'),
    activityUpdEvent: db.prepare('UPDATE game_activity_daily SET points=points+?, event_points=event_points+? WHERE user_id=? AND day_key=?'),
    activityUpdFilm: db.prepare('UPDATE game_activity_daily SET points=points+?, film_points=film_points+? WHERE user_id=? AND day_key=?'),
    activityUpdWar: db.prepare('UPDATE game_activity_daily SET points=points+?, war_points=war_points+? WHERE user_id=? AND day_key=?'),
    activityUpdMain: db.prepare('UPDATE game_activity_daily SET points=points+?, main_points=main_points+? WHERE user_id=? AND day_key=?'),
    chestClaimOne: db.prepare('SELECT * FROM game_activity_chest_claims WHERE user_id=? AND day_key=? AND tier=?'),
    chestClaimIns: db.prepare('INSERT INTO game_activity_chest_claims(user_id,day_key,tier,claimed_at) VALUES(?,?,?,?)'),
    chestClaimsToday: db.prepare('SELECT tier FROM game_activity_chest_claims WHERE user_id=? AND day_key=?'),
    // 系列活动任务目录 V1.3：单任务重复领校验（每日任务按天、系列任务跨天查）
    claimTaskToday: db.prepare('SELECT * FROM game_series_event_claims WHERE user_id=? AND series_id=? AND day_key=? AND task_key=?'),
    claimTaskAny: db.prepare('SELECT * FROM game_series_event_claims WHERE user_id=? AND series_id=? AND task_key=? LIMIT 1'),
    // 任务目录检查源（按 §三/§四逐项查计数器；dayStartMs 起算当日）
    ledgerReasonDayCount: db.prepare('SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason=? AND created_at>=?'),
    ledgerReasonCount: db.prepare('SELECT COUNT(*) AS n FROM game_ledger WHERE user_id=? AND reason=?'),
    minigameDayCount: db.prepare('SELECT COUNT(*) AS n FROM game_minigame_records WHERE user_id=? AND played_at>=?'),
    minigameStarsCount: db.prepare('SELECT COUNT(*) AS n FROM game_minigame_records WHERE user_id=? AND stars>=?'),
    worksDayCount: db.prepare('SELECT COUNT(*) AS n FROM game_works WHERE user_id=? AND created_at>=?'),
    worksCount: db.prepare('SELECT COUNT(*) AS n FROM game_works WHERE user_id=?'),
    tasksClaimedDaily: db.prepare(`SELECT COUNT(*) AS n FROM game_tasks WHERE user_id=? AND day_key=? AND status='claimed' AND task_key IN (${CFG.dailyTasks.map(t => `'${t.key}'`).join(',')})`),
    gachaFreeTotal: db.prepare('SELECT COALESCE(SUM(free_used),0) AS n FROM game_gacha_free WHERE user_id=?'),
    tableExists: db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?"),
    // 人才临时能力值（差旅人才能力城，24 小时过期；abilityOf 读过期即 0）。
    staffTempUpd: db.prepare('UPDATE game_staff SET temp_ability=?, temp_ability_expires_at=? WHERE user_id=? AND staff_key=?'),
    // 商城限购计数（2026-12-02 主聊派单，商城新增 V1，迁移 089）：同一周期内同一商品只记一行，count 累加。
    storePurchaseGet: db.prepare('SELECT * FROM game_store_purchases WHERE user_id=? AND sku=? AND period_key=?'),
    storePurchasesAll: db.prepare('SELECT * FROM game_store_purchases WHERE user_id=?'),
    storePurchaseBump: db.prepare('INSERT INTO game_store_purchases(user_id,sku,period_key,count,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,sku,period_key) DO UPDATE SET count=count+excluded.count, updated_at=excluded.updated_at'),
    // 补签周 cap：本周（周一至今天，上海日期）已领的补签次数
    makeupWeekCount: db.prepare("SELECT COUNT(*) AS n FROM game_tasks WHERE user_id=? AND task_key='checkin_makeup' AND status='claimed' AND day_key>=?"),
    // 礼包码玩家兑换（POST /api/game/street/redeem）：game_gift_redemptions 的 UNIQUE(code,user_id)
    // 使每人每码最多领 1 次（per_user_limit>1 在此表结构下实际也是 1，见 giftRedeem 注释）
    giftRedemptionOne: db.prepare('SELECT * FROM game_gift_redemptions WHERE code=? AND user_id=?'),
    insGiftRedemption: db.prepare('INSERT INTO game_gift_redemptions(code,user_id,claimed_at,channel) VALUES(?,?,?,?)'),
    // 会馆系统（2026-12-02 主聊派单，item 4 会馆先；Guild V1.2 已批，迁移 090）
    guildById: db.prepare('SELECT * FROM game_guilds WHERE id=?'),
    guildByName: db.prepare('SELECT * FROM game_guilds WHERE name=?'),
    guildList: db.prepare('SELECT * FROM game_guilds ORDER BY level DESC, contribution_week DESC LIMIT ?'),
    guildMemberCount: db.prepare('SELECT COUNT(*) AS n FROM game_guild_members WHERE guild_id=?'),
    guildMember: db.prepare('SELECT * FROM game_guild_members WHERE guild_id=? AND user_id=?'),
    myGuildMember: db.prepare('SELECT * FROM game_guild_members WHERE user_id=?'),
    guildMembers: db.prepare('SELECT * FROM game_guild_members WHERE guild_id=? ORDER BY role, contribution DESC'),
    insGuild: db.prepare('INSERT INTO game_guilds(name,motto,type,level,contribution,contribution_week,week_key,leader_id,announcement,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)'),
    updGuild: db.prepare('UPDATE game_guilds SET name=?,motto=?,type=?,announcement=?,last_rename_at=? WHERE id=?'),
    updGuildContrib: db.prepare('UPDATE game_guilds SET level=?,contribution=?,contribution_week=?,week_key=? WHERE id=?'),
    updGuildLeader: db.prepare('UPDATE game_guilds SET leader_id=? WHERE id=?'),
    updGuildWeeklySettled: db.prepare('UPDATE game_guilds SET last_weekly_settled=? WHERE id=?'),
    delGuild: db.prepare('DELETE FROM game_guilds WHERE id=?'),
    insGuildMember: db.prepare('INSERT INTO game_guild_members(guild_id,user_id,role,contribution,contribution_week,tasks_done_week,joined_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?)'),
    updGuildMemberRole: db.prepare('UPDATE game_guild_members SET role=? WHERE guild_id=? AND user_id=?'),
    updGuildMemberContrib: db.prepare('UPDATE game_guild_members SET contribution=?,contribution_week=?,tasks_done_week=?,last_seen_at=? WHERE guild_id=? AND user_id=?'),
    delGuildMember: db.prepare('DELETE FROM game_guild_members WHERE guild_id=? AND user_id=?'),
    delGuildMembersAll: db.prepare('DELETE FROM game_guild_members WHERE guild_id=?'),
    guildTasks: db.prepare('SELECT * FROM game_guild_tasks WHERE user_id=? AND guild_id=? AND day_key=?'),
    guildTask: db.prepare('SELECT * FROM game_guild_tasks WHERE user_id=? AND guild_id=? AND day_key=? AND task_key=?'),
    insGuildTask: db.prepare('INSERT OR IGNORE INTO game_guild_tasks(user_id,guild_id,day_key,task_key,progress,target,status) VALUES(?,?,?,?,?,?,?)'),
    updGuildTask: db.prepare('UPDATE game_guild_tasks SET progress=?,status=? WHERE user_id=? AND guild_id=? AND day_key=? AND task_key=?'),
    guildTasksDoneWeek: db.prepare("SELECT COUNT(*) AS n FROM game_guild_tasks WHERE guild_id=? AND day_key>=? AND status='claimed'"),
    guildTasksDoneWeekRange: db.prepare("SELECT COUNT(*) AS n FROM game_guild_tasks WHERE guild_id=? AND day_key>=? AND day_key<? AND status='claimed'"),
    guildTasksDoneWeekByUser: db.prepare("SELECT COUNT(*) AS n FROM game_guild_tasks WHERE user_id=? AND guild_id=? AND day_key>=? AND status='claimed'"),
    delGuildTasks: db.prepare('DELETE FROM game_guild_tasks WHERE guild_id=?'),
    guildAppsPending: db.prepare("SELECT * FROM game_guild_applications WHERE guild_id=? AND status='pending' ORDER BY created_at"),
    guildApp: db.prepare('SELECT * FROM game_guild_applications WHERE id=?'),
    guildAppPending: db.prepare("SELECT * FROM game_guild_applications WHERE guild_id=? AND user_id=? AND status='pending'"),
    insGuildApp: db.prepare('INSERT INTO game_guild_applications(guild_id,user_id,status,created_at) VALUES(?,?,?,?)'),
    updGuildApp: db.prepare('UPDATE game_guild_applications SET status=?,decided_at=?,decided_by=? WHERE id=?'),
    expireGuildApps: db.prepare("UPDATE game_guild_applications SET status='expired' WHERE status='pending' AND created_at<?"),
    delGuildApps: db.prepare('DELETE FROM game_guild_applications WHERE guild_id=?'),
    guildChatRecent: db.prepare('SELECT * FROM game_guild_chat WHERE guild_id=? ORDER BY created_at DESC LIMIT ?'),
    insGuildChat: db.prepare('INSERT INTO game_guild_chat(guild_id,user_id,text,created_at) VALUES(?,?,?,?)'),
    delGuildChat: db.prepare('DELETE FROM game_guild_chat WHERE guild_id=?'),
    guildBuildGet: db.prepare('SELECT * FROM game_guild_builds WHERE user_id=? AND guild_id=? AND day_key=? AND kind=?'),
    guildBuildBump: db.prepare('INSERT INTO game_guild_builds(user_id,guild_id,day_key,kind,count) VALUES(?,?,?,?,1) ON CONFLICT(user_id,guild_id,day_key,kind) DO UPDATE SET count=count+1'),
    delGuildBuilds: db.prepare('DELETE FROM game_guild_builds WHERE guild_id=?'),
    guildManagers: db.prepare('SELECT * FROM game_guild_managers WHERE guild_id=?'),
    guildManager: db.prepare('SELECT * FROM game_guild_managers WHERE guild_id=? AND user_id=?'),
    insGuildManager: db.prepare('INSERT INTO game_guild_managers(guild_id,user_id,staff_key,position,assigned_at) VALUES(?,?,?,?,?)'),
    updGuildManager: db.prepare('UPDATE game_guild_managers SET staff_key=?,position=? WHERE guild_id=? AND user_id=?'),
    delGuildManager: db.prepare('DELETE FROM game_guild_managers WHERE guild_id=? AND user_id=?'),
    delGuildManagers: db.prepare('DELETE FROM game_guild_managers WHERE guild_id=?'),
    guildCooldown: db.prepare('SELECT * FROM game_guild_cooldowns WHERE user_id=?'),
    upsertGuildCooldown: db.prepare('INSERT INTO game_guild_cooldowns(user_id,cooldown_until) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET cooldown_until=excluded.cooldown_until'),
    delGuildCooldown: db.prepare('DELETE FROM game_guild_cooldowns WHERE user_id=?'),
    // 宴会系统（2026-12-02 主聊派单，item 4 宴会后；Banquet V3 已批，迁移 091）
    banquetById: db.prepare('SELECT * FROM game_banquets WHERE id=?'),
    banquetActiveByHost: db.prepare("SELECT * FROM game_banquets WHERE host_id=? AND status='active'"),
    banquetHostedWeekCount: db.prepare('SELECT COUNT(*) AS n FROM game_banquets WHERE host_id=? AND week_key=? AND is_auto=0'),
    banquetActiveList: db.prepare("SELECT * FROM game_banquets WHERE status='active' ORDER BY ends_at ASC LIMIT ?"),
    banquetExpiredActive: db.prepare("SELECT * FROM game_banquets WHERE status='active' AND ends_at<=?"),
    insBanquet: db.prepare('INSERT INTO game_banquets(host_id,tier,status,is_auto,week_key,starts_at,ends_at,created_at) VALUES(?,?,?,?,?,?,?,?)'),
    updBanquetSettled: db.prepare("UPDATE game_banquets SET status='settled', settled_at=?, popularity_gained=? WHERE id=?"),
    banquetGiftOne: db.prepare('SELECT * FROM game_banquet_gifts WHERE banquet_id=? AND guest_id=?'),
    banquetGiftCount: db.prepare('SELECT COUNT(*) AS n FROM game_banquet_gifts WHERE banquet_id=?'),
    insBanquetGift: db.prepare('INSERT INTO game_banquet_gifts(banquet_id,guest_id,kind,gain,created_at) VALUES(?,?,?,?,?)'),
    usernameById: db.prepare('SELECT username FROM users WHERE id=?'),
    guildRanking: db.prepare('SELECT id,name,level,contribution_week FROM game_guilds ORDER BY contribution_week DESC LIMIT ?'),
    guildMembersAll: db.prepare('SELECT user_id FROM game_guild_members WHERE guild_id=?'),
    resetGuildMembersWeek: db.prepare('UPDATE game_guild_members SET contribution_week=0, tasks_done_week=0 WHERE guild_id=?'),
    updGiftCodeUsed: db.prepare('UPDATE game_gift_codes SET used_count=used_count+1 WHERE code=?'),
    giftRedeemedCount: db.prepare('SELECT COUNT(*) AS n FROM game_gift_redemptions WHERE user_id=?'),
    // 设置/头像（POST /api/game/street/settings、POST /api/game/profile/avatar；迁移 086 加列）
    updProfileAvatar: db.prepare('UPDATE game_profiles SET avatar_id=? WHERE user_id=?'),
    updProfileSettings: db.prepare('UPDATE game_profiles SET music_on=?, sfx_on=?, auto_restock_on=? WHERE user_id=?'),
    // 商场（#19）：单人实时人气，与 boardMallAll 同口径（Σ店等级×2000 + 人才数×5000 + 艺人总魅力）
    popularityOf: db.prepare(`SELECT (SELECT COALESCE(SUM(level),0)*2000 FROM game_shops WHERE user_id=?) + (SELECT COUNT(*)*${CFG.specialSkill.popularityBase} FROM game_staff WHERE user_id=?) + (SELECT COALESCE(SUM(skill_special),0)*${CFG.specialSkill.popularityPerLevel} FROM game_staff WHERE user_id=? AND staff_key IN (${specialType2Keys})) + (SELECT COALESCE(SUM(charm),0) FROM game_artists WHERE user_id=?) AS popularity`),
    // 排行榜聚合：昵称（profiles.display_name 优先，缺省用 users.username）与 VEXO 双向好友/拉黑
    nicknameAll: db.prepare("SELECT u.id AS user_id, COALESCE(NULLIF(p.display_name, ''), u.username) AS nickname FROM users u LEFT JOIN profiles p ON p.user_id=u.id"),
    friendIds: db.prepare("SELECT CASE WHEN user_lo=? THEN user_hi ELSE user_lo END AS fid FROM friendships WHERE status='accepted' AND (user_lo=? OR user_hi=?)"),
    blockIds: db.prepare('SELECT CASE WHEN blocker_id=? THEN blocked_id ELSE blocker_id END AS bid FROM blocks WHERE blocker_id=? OR blocked_id=?'),
    // TEST-005：人气不再读 game_mall.popularity——该列插入写 0 后无任何路径更新，榜上恒 0。
    // 人气实时算，口径 = 商场等级提案 §二：Σ店等级×2000 + 人才数×5000 + 艺人总魅力。
    boardMallAll: db.prepare(`SELECT p.user_id, p.level, COALESCE(m.mall_level,1) AS mall_level, (SELECT COALESCE(SUM(level),0)*2000 FROM game_shops WHERE user_id=p.user_id) + (SELECT COUNT(*)*${CFG.specialSkill.popularityBase} FROM game_staff WHERE user_id=p.user_id) + (SELECT COALESCE(SUM(skill_special),0)*${CFG.specialSkill.popularityPerLevel} FROM game_staff WHERE user_id=p.user_id AND staff_key IN (${specialType2Keys})) + (SELECT COALESCE(SUM(charm),0) FROM game_artists WHERE user_id=p.user_id) AS popularity, p.cash + COALESCE(s.spent,0) AS assets FROM game_profiles p LEFT JOIN game_mall m ON m.user_id=p.user_id LEFT JOIN (SELECT user_id, COALESCE(SUM(total_upgrade_spent),0) AS spent FROM game_shops GROUP BY user_id) s ON s.user_id=p.user_id`),
    profileIds: db.prepare('SELECT user_id, level FROM game_profiles'),
    // 系列系统 V1.5（#28–#31）：碎片数以 game_materials 为准，game_series 只记卡/集齐/加成旗标
    seriesOne: db.prepare('SELECT * FROM game_series WHERE user_id=? AND series_id=?'),
    seriesCompleted: db.prepare('SELECT series_id FROM game_series WHERE user_id=? AND completed=1'),
    markSeriesComplete: db.prepare('INSERT INTO game_series(user_id,series_id,fragments,card_obtained,completed,bonus_active,updated_at) VALUES(?,?,0,0,1,1,?) ON CONFLICT(user_id,series_id) DO UPDATE SET completed=1, bonus_active=1, updated_at=excluded.updated_at'),
    markSeriesCard: db.prepare('INSERT INTO game_series(user_id,series_id,fragments,card_obtained,completed,bonus_active,updated_at) VALUES(?,?,0,1,1,1,?) ON CONFLICT(user_id,series_id) DO UPDATE SET card_obtained=1, completed=1, bonus_active=1, updated_at=excluded.updated_at'),
    eventOne: db.prepare('SELECT * FROM game_series_events WHERE series_id=?'),
    eventAll: db.prepare('SELECT * FROM game_series_events ORDER BY series_id'),
    eventAllByCreated: db.prepare('SELECT * FROM game_series_events ORDER BY created_at DESC'), // 管理端系列活动列表（2026-12-03 派单）
    eventUpsert: db.prepare('INSERT INTO game_series_events(series_id,status,starts_at,ends_at,daily_cap,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(series_id) DO UPDATE SET status=excluded.status, starts_at=excluded.starts_at, ends_at=excluded.ends_at, daily_cap=excluded.daily_cap, updated_at=excluded.updated_at'),
    artistOne: db.prepare('SELECT * FROM game_artists WHERE user_id=? AND artist_key=?'),
    artistsAll: db.prepare('SELECT * FROM game_artists WHERE user_id=? ORDER BY obtained_at'),
    artistBondLevels: db.prepare('SELECT artist_key, bond_level FROM game_artists WHERE user_id=?'),
    updArtistBond: db.prepare('UPDATE game_artists SET bond_level=? WHERE user_id=? AND artist_key=?'),
    cheerFirstToday: db.prepare("SELECT idem_key FROM game_ledger WHERE user_id=? AND reason='artist_cheer' AND ref_id=? AND created_at>=? ORDER BY created_at ASC, id ASC LIMIT 1"),
    insArtist: db.prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)'),
    insArtistSeed: db.prepare('INSERT OR IGNORE INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)'),
    updArtistCharm: db.prepare('UPDATE game_artists SET charm=? WHERE user_id=? AND artist_key=?'),
    artistCharmTotal: db.prepare('SELECT COALESCE(SUM(charm),0) AS n FROM game_artists WHERE user_id=?'), // 魅力榜：艺人魅力总值（2026-12-03 能力榜/魅力榜）
    updArtistTier: db.prepare('UPDATE game_artists SET tier=? WHERE user_id=? AND artist_key=?'),
    insWork: db.prepare('INSERT INTO game_works(user_id,artist_key,script_key,stars,income,charm_gained,supporting_json,idem_key,created_at,slot) VALUES(?,?,?,?,?,?,?,?,?,?)'),
    workByIdem: db.prepare('SELECT * FROM game_works WHERE user_id=? AND idem_key=?'),
    worksByUser: db.prepare('SELECT * FROM game_works WHERE user_id=? ORDER BY id DESC'),
    worksCountByArtist: db.prepare('SELECT COUNT(*) AS n FROM game_works WHERE user_id=? AND artist_key=?'),
    worksCountByArtistStars: db.prepare('SELECT COUNT(*) AS n FROM game_works WHERE user_id=? AND artist_key=? AND stars>=?'),
    claimUpsert: db.prepare('INSERT INTO game_series_event_claims(user_id,series_id,day_key,task_key,claims) VALUES(?,?,?,?,1) ON CONFLICT(user_id,series_id,day_key,task_key) DO UPDATE SET claims=claims+1'),
    claimsToday: db.prepare('SELECT COALESCE(SUM(claims),0) AS n FROM game_series_event_claims WHERE user_id=? AND series_id=? AND day_key=?'),
  };

  let txDepth = 0;
  function withTx(fn) {
    if (txDepth > 0) return fn(); // 可重入：内层直接复用外层事务
    txDepth++;
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
    finally { txDepth--; }
  }
  const reqIdem = b => {
    const k = b && typeof b.idem_key === 'string' ? b.idem_key.trim() : '';
    if (!k || k.length > 128) fail(400, 'BAD_IDEM_KEY', '请求缺少幂等键 idem_key');
    return k;
  };
  const reqStr = (b, key, max = 64) => {
    const v = b && typeof b[key] === 'string' ? b[key].trim() : '';
    if (!v || v.length > max) fail(400, 'BAD_PARAM', `参数 ${key} 不正确`);
    return v;
  };
  // 写接口幂等：先查流水 idem_key；命中则返回首次响应（进程内）或现状汇总（重启后）。
  function writeOp(userId, idemKey, fn, summaryFn) {
    if (q.ledgerByIdem.get(idemKey, userId)) {
      const cached = idemCache.get(`${userId}:${idemKey}`);
      if (cached) return {...cached, idempotent: true};
      return {...summaryFn(), idempotent: true};
    }
    const result = withTx(fn);
    idemPut(`${userId}:${idemKey}`, result);
    return result;
  }

  // ---- 会馆系统（Guild V1.2 已批，item 4 会馆先；迁移 090）----
  // 贡献度只存一个数：guilds.contribution 累计（升级用）+ contribution_week 本周（排行用）；
  // 得贡献度同时按 1:1 得等量会馆币（材料键 club_coin，前端显示键 guild_coin）。
  const GUILD = CFG.guild;
  const guildMaxMembers = level => GUILD.maxMembers[level] || GUILD.maxMembers[10];
  const guildLevelFor = contrib => {
    let lv = 1;
    for (let l = 2; l <= 10; l++) if (contrib >= GUILD.levelThresholds[l]) lv = l;
    return lv;
  };
  // 每日 3 任务：按日期确定性轮换（同日全员同 3 个；挑战系统未建，available=false 的不进池，
  // 等挑战系统落地后把 available 改 true 放回池子，见契约 §A22；差旅已落，guild_travel 已放回）。
  function guildDailyTasks(day) {
    const pool = GUILD.taskPool.filter(t => t.available);
    const dayNum = Math.floor(dayStartMs(day) / 86400000);
    const start = ((dayNum % pool.length) + pool.length) % pool.length;
    const out = [];
    for (let i = 0; i < 3; i++) out.push(pool[(start + i) % pool.length]);
    return out;
  }
  function myGuildRow(userId) { return q.myGuildMember.get(userId) || null; }
  function guildRow(guildId) { return q.guildById.get(guildId) || null; }
  function usernameOf(userId) { const r = q.usernameById.get(userId); return r ? r.username : ''; }
  // 本周周一的 day_key（上海时间；与 weekStartKey 同口径，周一起算）。
  function guildWeekKey(t) { return weekStartKey(t); }
  // 周滚动：contribution_week 只属于当前周；跨周读到时清零（懒重置，累计 contribution 不动）。
  function refreshGuildWeek(g) {
    const wk = weekStartKey(now());
    if (g.week_key !== wk) {
      q.updGuildContrib.run(g.level, g.contribution, 0, wk, g.id);
      q.resetGuildMembersWeek.run(g.id);
      return {...g, contribution_week: 0, week_key: wk};
    }
    return g;
  }
  // 升级：累计贡献度达到下一级阈值就升（可能连升多级）。
  function maybeLevelUp(g) {
    const lv = guildLevelFor(g.contribution);
    if (lv !== g.level) {
      q.updGuildContrib.run(lv, g.contribution, g.contribution_week, g.week_key, g.id);
      return {...g, level: lv};
    }
    return g;
  }
  // 加贡献度（核心）：会馆累计+本周、成员累计+本周、玩家 1:1 得会馆币；可能升级。返回更新后的会馆行。
  function grantContribution(guildId, userId, amount) {
    let g = guildRow(guildId);
    g = refreshGuildWeek(g);
    if (amount > 0) addMaterial(userId, 'club_coin', amount);
    const newContrib = g.contribution + amount;
    const newWeek = g.contribution_week + amount;
    const newLevel = guildLevelFor(newContrib);
    q.updGuildContrib.run(newLevel, newContrib, newWeek, g.week_key, g.id);
    const m = q.guildMember.get(guildId, userId);
    if (m) q.updGuildMemberContrib.run(m.contribution + amount, m.contribution_week + amount, m.tasks_done_week, m.last_seen_at, guildId, userId);
    return {...g, level: newLevel, contribution: newContrib, contribution_week: newWeek};
  }
  // 会馆展示形（前端 guild.js 读的字段：leader 是会长用户名，vice_leaders 是副会长用户名数组）。
  function guildView(g) {
    g = refreshGuildWeek(g);
    g = maybeLevelUp(g);
    const members = q.guildMembers.all(g.id);
    const vices = members.filter(m => m.role === 'vice').map(m => usernameOf(m.user_id));
    return {
      id: g.id, name: g.name, motto: g.motto, type: g.type, level: g.level,
      members: members.length, max_members: guildMaxMembers(g.level),
      contribution: g.contribution, weekly_contribution: g.contribution_week,
      leader: usernameOf(g.leader_id), leader_id: g.leader_id, vice_leaders: vices,
      announcement: g.announcement,
    };
  }
  // 会馆列表（未加会馆时显示；公开/审核都列，按等级+本周贡献度排）。
  function guildListView() {
    return q.guildList.all(50).map(g => {
      const n = q.guildMemberCount.get(g.id).n;
      return {id: g.id, name: g.name, motto: g.motto, type: g.type, level: g.level,
        members: n, max_members: guildMaxMembers(g.level)};
    });
  }
  // 当日任务行（不存在就按当日 3 个种出来；status todo/claimable/claimed）。
  function guildTasksToday(userId, guildId, today) {
    const defs = guildDailyTasks(today);
    for (const d of defs) q.insGuildTask.run(userId, guildId, today, d.key, 0, d.target, 'todo');
    const rows = q.guildTasks.all(userId, guildId, today);
    return rows.map(r => {
      const d = GUILD.taskPool.find(t => t.key === r.task_key);
      const base = d ? d.reward.guild_coin : 0;
      const mult = 1 + GUILD.taskCoinBonusPerLevel * (guildRow(guildId).level - 1);
      return {key: r.task_key, title: d ? d.title : r.task_key, progress: r.progress, target: r.target,
        status: r.status, reward: {guild_coin: Math.round(base * mult), contribution: d ? d.reward.contribution : 10}};
    });
  }
  // 会馆周任务（读时算：本周全会馆已领任务数 vs 成员数×10；周一 00:00 与排行同批结算，见 settleGuildWeek）。
  function guildWeeklyView(guildId) {
    const g = refreshGuildWeek(guildRow(guildId));
    const members = q.guildMemberCount.get(guildId).n;
    const target = Math.max(1, members * GUILD.weeklyTask.targetPerMember);
    const progress = q.guildTasksDoneWeek.get(guildId, guildWeekKey(now())).n;
    const settled = g.last_weekly_settled === guildWeekKey(now());
    return {key: 'guild_weekly', title: '全会馆本周累计完成会馆任务数 ≥ 成员数 × 10',
      progress, target, status: progress >= target ? 'done' : 'todo', settled,
      reward: {guild_coin: GUILD.weeklyTask.reward.guild_coin, contribution: GUILD.weeklyTask.reward.contribution}};
  }
  // 会馆排行（读时算：按本周贡献度排，前 10 + 自己会馆名次；奖励跟冲榜轮次走，见 settleGuildRanking）。
  function guildRankingView(myGuildId) {
    const rows = q.guildRanking.all(10);
    const ranking = rows.map((r, i) => ({rank: i + 1, guild_id: r.id, name: r.name, level: r.level, weekly_contribution: r.contribution_week}));
    let myRank = null;
    if (myGuildId) {
      const all = q.guildRanking.all(10000);
      const idx = all.findIndex(r => r.id === myGuildId);
      if (idx >= 0) myRank = idx + 1;
    }
    return {ranking, myRank};
  }
  // 会馆排行读口（GET /api/game/guild/leaderboard；主聊 2026-12-03 03:00 派单，按策划定口径：
  // 按周贡献排名，返回会馆列表 + 我的会馆排名 + 距上一名差多少 + VB 奖励 tiers）。
  // 结算已在 settleRound 里的 settleGuildRanking（按周贡献发奖），本批只补读口，不碰结算。
  // 排序与结算同一口径：q.guildRanking（contribution_week DESC）；读前先把所有会馆的周
  // 懒重置刷一遍（refreshGuildWeek），否则跨周未读的会馆会拿上周的数参排。
  // gap_to_prev 与 #20 leaderboard 同口径：上一名贡献度 − 我的贡献度，第 1 名或无会馆 → 0。
  function guildLeaderboard(user) {
    maybeSettleRounds();
    ensureProfile(user.id);
    for (const g of q.guildList.all(10000)) refreshGuildWeek(g);
    const my = myGuildRow(user.id);
    const {ranking, myRank} = guildRankingView(my ? my.guild_id : null);
    let gap = 0;
    let myGuild = null;
    if (myRank) {
      const all = q.guildRanking.all(10000);
      const idx = all.findIndex(r => r.id === my.guild_id);
      if (idx > 0) gap = all[idx - 1].contribution_week - all[idx].contribution_week;
      if (idx >= 0) myGuild = {guild_id: all[idx].id, name: all[idx].name, level: all[idx].level, rank: myRank, weekly_contribution: all[idx].contribution_week};
    }
    const rewards = GUILD.rankingRewards.map(r => ({rankMin: r.rankMin, rankMax: r.rankMax ?? null, vb: r.vb || 0, guild_coin: r.guild_coin || 0, diamond: r.diamond || 0}));
    return {top: ranking, my_guild: myGuild, my_rank: myRank, gap_to_prev: gap, rewards};
  }
  // 周任务结算（懒结算：周一 00:00 过后第一次读到时结算上周；同一周只结一次，事务内做）。
  // 贡献度直接加到会馆/成员（会馆级数据，不走邮件领）；会馆币进可领邮件（1 天有效，玩家领时才发，
  // 与排行榜结算同口径：settleRound 写 q.insMail、mailClaim 领时发币——结算时不直接发币，防双份）。
  // 周任务奖励 = 会馆币 ×100 + 贡献度 ×500；贡献度 1:1 转会馆币，所以邮件里是 100 + 500 = 600 会馆币。
  function settleGuildWeek(g) {
    const wk = guildWeekKey(now());
    if (g.last_weekly_settled === wk) return;
    withTx(() => {
      const prevWk = guildWeekKey(now() - 7 * 86400 * 1000);
      const target = Math.max(1, q.guildMemberCount.get(g.id).n * GUILD.weeklyTask.targetPerMember);
      const progress = q.guildTasksDoneWeekRange.get(g.id, prevWk, wk).n;
      q.updGuildWeeklySettled.run(wk, g.id);
      if (progress < target) return;
      const r = GUILD.weeklyTask.reward;
      const members = q.guildMembersAll.all(g.id);
      for (const m of members) {
        grantContributionOnly(g.id, m.user_id, r.contribution);
        sendGuildRewardMail(m.user_id, g, 'guild_weekly', r.guild_coin + r.contribution,
          0, 0, '会馆周任务完成', `上周会馆任务 ${progress}/${target}，全员奖励会馆币 ×${r.guild_coin + r.contribution}（任务奖 ×${r.guild_coin} + 贡献度 1:1 ×${r.contribution}）、贡献度 ×${r.contribution}。请在邮件中领取。`);
      }
    });
  }
  // 只加贡献度（不发会馆币）：周任务奖励的贡献度部分（会馆币已进可领邮件，不在这里发，防双份）。
  function grantContributionOnly(guildId, userId, amount) {
    const g = refreshGuildWeek(guildRow(guildId));
    const newContrib = g.contribution + amount;
    const newWeek = g.contribution_week + amount;
    const newLevel = guildLevelFor(newContrib);
    q.updGuildContrib.run(newLevel, newContrib, newWeek, g.week_key, g.id);
    const m = q.guildMember.get(guildId, userId);
    if (m) q.updGuildMemberContrib.run(m.contribution + amount, m.contribution_week + amount, m.tasks_done_week, m.last_seen_at, guildId, userId);
  }
  // 会馆奖励写可领邮件（1 天有效；会馆币走 materials.club_coin，mailClaim 领时经 grantMaterials 发；
  // VB/钻石是官方发放，mailClaim 领时 admin:true 发——与排行榜结算同口径）。
  function sendGuildRewardMail(userId, g, reason, guildCoin, vb, diamond, title, body) {
    const reward = {};
    if (vb > 0) reward.vb = vb;
    if (diamond > 0) reward.diamond = diamond;
    if (guildCoin > 0) reward.materials = {club_coin: guildCoin};
    q.insMail.run(userId, title, body, JSON.stringify(reward), now(), now() + 86400 * 1000, null);
  }
  // 会馆排行结算（跟冲榜轮次走：排行榜轮次结算时调；无轮次不发。奖励按名次全员各得，VB 不跟 4 榜统一；
  // 本周贡献度为 0 的会馆不参与（没做任务不发奖）；奖进可领邮件，1 天有效）。
  function settleGuildRanking() {
    withTx(() => {
      const rows = q.guildRanking.all(10000).filter(r => r.contribution_week > 0);
      for (let i = 0; i < rows.length; i++) {
        const rank = i + 1;
        const rw = GUILD.rankingRewards.find(r => rank >= r.rankMin && (r.rankMax == null || rank <= r.rankMax));
        if (!rw) continue;
        const g = guildRow(rows[i].id);
        const members = q.guildMembersAll.all(g.id);
        for (const m of members) {
          sendGuildRewardMail(m.user_id, g, 'guild_ranking', rw.guild_coin || 0, rw.vb || 0, rw.diamond || 0,
            '会馆排行奖励', `本轮会馆排行第 ${rank} 名（${g.name}），全员奖励${rw.vb ? ` VB ×${rw.vb}` : ''}${rw.guild_coin ? ` 会馆币 ×${rw.guild_coin}` : ''}${rw.diamond ? ` 钻石 ×${rw.diamond}` : ''}。请在邮件中领取。`);
        }
      }
    });
  }
  // ---- 会馆读（GET /api/game/guild；前端 getGuild() 的形状）----
  function guild(user) {
    const p = ensureProfile(user.id);
    const my = myGuildRow(user.id);
    let g = my ? guildRow(my.guild_id) : null;
    if (g) {
      g = refreshGuildWeek(g);
      g = maybeLevelUp(g);
      settleGuildWeek(g);
    }
    const today = dayKey(now());
    const coinRow = q.material.get(user.id, 'club_coin');
    const rankView = guildRankingView(g ? g.id : null);
    const out = {
      member: !!my,
      guild: g ? guildView(g) : null,
      guilds: guildListView(),
      tasks: g ? guildTasksToday(user.id, g.id, today) : [],
      weeklyTask: g ? guildWeeklyView(g.id) : null,
      shop: CFG.guildShop,
      ranking: rankView.ranking,
      myRank: rankView.myRank,
      coins: {guild_coin: coinRow ? coinRow.count : 0},
    };
    if (g) {
      out.chat = q.guildChatRecent.all(g.id, 20).reverse().map(r => ({user_id: r.user_id, username: usernameOf(r.user_id), text: r.text, created_at: r.created_at}));
      out.members = q.guildMembers.all(g.id).map(m => ({user_id: m.user_id, username: usernameOf(m.user_id), role: m.role, contribution: m.contribution, contribution_week: m.contribution_week}));
      out.applications = (my.role === 'leader' || my.role === 'vice')
        ? q.guildAppsPending.all(g.id).map(a => ({id: a.id, user_id: a.user_id, username: usernameOf(a.user_id), created_at: a.created_at}))
        : [];
      out.managers = q.guildManagers.all(g.id).map(m => ({user_id: m.user_id, username: usernameOf(m.user_id), staff_key: m.staff_key, position: m.position}));
    }
    return out;
  }
  // ---- 建会馆（POST /api/game/guild/create；身份 ≥10 级 + 钻石 ×200）----
  function guildCreate(user, b = {}) {
    const idemKey = reqIdem(b);
    const name = reqStr(b, 'name', 8).trim();
    const motto = (typeof b.motto === 'string' ? b.motto : '').slice(0, GUILD.mottoMaxLen);
    const type = b.type === 'review' ? 'review' : 'public';
    if (name.length < GUILD.nameMinLen || name.length > GUILD.nameMaxLen) fail(400, 'BAD_PARAM', '会馆名需要 2–8 个字');
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      if (p.level < GUILD.createLevel) fail(400, 'LEVEL_LOW', '创建会馆需要 10 级');
      if (myGuildRow(user.id)) fail(400, 'ALREADY_IN_GUILD', '已加入会馆');
      if (q.guildByName.get(name)) fail(400, 'GUILD_NAME_TAKEN', '会馆名已被占用');
      if (p.diamond < GUILD.createCostDiamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足，创建会馆需要 200 钻石');
      const t = now();
      const np = applyDelta(p, {diamond: -GUILD.createCostDiamond}, 'guild_create', null, idemKey);
      const info = q.insGuild.run(name, motto, type, 1, 0, 0, weekStartKey(t), user.id, motto, t);
      const gid = Number(info.lastInsertRowid);
      q.insGuildMember.run(gid, user.id, 'leader', 0, 0, 0, t, t);
      const g = guildRow(gid);
      return {guild: guildView(g), diamond: np.diamond};
    }, () => {
      const my = myGuildRow(user.id);
      const p = q.profile.get(user.id);
      return {guild: my ? guildView(guildRow(my.guild_id)) : null, diamond: p ? p.diamond : 0};
    });
  }
  // ---- 加会馆（POST /api/game/guild/join；公开直接进，审核走申请）----
  function guildJoin(user, b = {}) {
    const idemKey = reqIdem(b);
    const guildId = Number(b.guild_id);
    if (!guildId) fail(400, 'BAD_PARAM', '缺少会馆 id');
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      if (p.level < GUILD.createLevel) fail(400, 'LEVEL_LOW', '加入会馆需要 10 级');
      if (myGuildRow(user.id)) fail(400, 'ALREADY_IN_GUILD', '已加入会馆');
      const cd = q.guildCooldown.get(user.id);
      if (cd && cd.cooldown_until > now()) fail(400, 'GUILD_COOLDOWN', '退出会馆后 24 小时内不能加新会馆');
      let g = guildRow(guildId);
      if (!g) fail(404, 'GUILD_NOT_FOUND', '会馆不存在');
      g = refreshGuildWeek(g);
      const n = q.guildMemberCount.get(guildId).n;
      if (n >= guildMaxMembers(g.level)) fail(400, 'GUILD_FULL', '会馆已满员');
      if (g.type === 'review') {
        if (q.guildAppPending.get(guildId, user.id)) fail(400, 'ALREADY_APPLIED', '已申请，等待会长审批');
        q.insGuildApp.run(guildId, user.id, 'pending', now());
        recordLedger(user.id, 'guild_apply', `guild:${guildId}`, idemKey);
        return {applied: true, guild_id: guildId, status: 'pending'};
      }
      const t = now();
      q.insGuildMember.run(guildId, user.id, 'member', 0, 0, 0, t, t);
      recordLedger(user.id, 'guild_join', `guild:${guildId}`, idemKey);
      return {guild: guildView(guildRow(guildId))};
    }, () => {
      const my = myGuildRow(user.id);
      return my ? {guild: guildView(guildRow(my.guild_id))} : {applied: true, guild_id: guildId, status: 'pending'};
    });
  }
  // ---- 批加入申请（POST /api/game/guild/apply；会长/副会长批；24h 不批自动过期）----
  function guildApply(user, b = {}) {
    const idemKey = reqIdem(b);
    const appId = Number(b.application_id);
    const approve = b.approve === true || b.approve === 'true';
    if (!appId) fail(400, 'BAD_PARAM', '缺少申请 id');
    return writeOp(user.id, idemKey, () => {
      const app = q.guildApp.get(appId);
      if (!app || app.status !== 'pending') fail(404, 'GUILD_APP_NOT_FOUND', '申请不存在或已处理');
      const my = myGuildRow(user.id);
      if (!my || my.guild_id !== app.guild_id || (my.role !== 'leader' && my.role !== 'vice')) fail(403, 'GUILD_NO_PERMISSION', '只有会长/副会长能审批');
      let g = refreshGuildWeek(guildRow(app.guild_id));
      if (app.created_at + GUILD.applyExpireHours * 3600 * 1000 < now()) {
        q.updGuildApp.run('expired', now(), user.id, appId);
        fail(400, 'GUILD_APP_EXPIRED', '申请已过期（24 小时内未批）');
      }
      if (!approve) {
        q.updGuildApp.run('rejected', now(), user.id, appId);
        recordLedger(user.id, 'guild_apply_reject', `guild:${app.guild_id}`, idemKey);
        return {ok: true, approved: false};
      }
      const n = q.guildMemberCount.get(app.guild_id).n;
      if (n >= guildMaxMembers(g.level)) fail(400, 'GUILD_FULL', '会馆已满员');
      if (myGuildRow(app.user_id)) fail(400, 'ALREADY_IN_GUILD', '该玩家已加入其他会馆');
      q.updGuildApp.run('approved', now(), user.id, appId);
      const t = now();
      q.insGuildMember.run(app.guild_id, app.user_id, 'member', 0, 0, 0, t, t);
      recordLedger(user.id, 'guild_apply_approve', `guild:${app.guild_id}`, idemKey);
      return {ok: true, approved: true, guild: guildView(guildRow(app.guild_id))};
    }, () => ({ok: true, approved: approve}));
  }
  // ---- 退出会馆（POST /api/game/guild/leave；贡献度留会馆，会馆币保留，任务进度清零，24h 冷却）----
  function guildLeave(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
      const g = guildRow(my.guild_id);
      if (my.role === 'leader') fail(400, 'GUILD_LEADER_CANNOT_LEAVE', '会长不能直接退出，请先转让会长或解散会馆');
      const t = now();
      q.delGuildMember.run(my.guild_id, user.id);
      q.delGuildManager.run(my.guild_id, user.id);
      q.upsertGuildCooldown.run(user.id, t + GUILD.rejoinCooldownHours * 3600 * 1000);
      recordLedger(user.id, 'guild_leave', `guild:${g.id}`, idemKey);
      return {ok: true};
    }, () => ({ok: true}));
  }
  // ---- 踢人（POST /api/game/guild/kick；会长/副会长踢；副会长不能踢会长与其他副会长）----
  function guildKick(user, b = {}) {
    const idemKey = reqIdem(b);
    const targetId = Number(b.user_id);
    if (!targetId) fail(400, 'BAD_PARAM', '缺少玩家 id');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
      if (my.role !== 'leader' && my.role !== 'vice') fail(403, 'GUILD_NO_PERMISSION', '只有会长/副会长能踢人');
      const target = q.guildMember.get(my.guild_id, targetId);
      if (!target) fail(404, 'GUILD_MEMBER_NOT_FOUND', '该玩家不是会馆成员');
      if (target.role === 'leader') fail(400, 'GUILD_CANNOT_KICK_LEADER', '不能踢会长');
      if (my.role === 'vice' && target.role === 'vice') fail(400, 'GUILD_CANNOT_KICK_VICE', '副会长不能踢其他副会长');
      if (targetId === user.id) fail(400, 'BAD_PARAM', '不能踢自己，请用退出会馆');
      const t = now();
      q.delGuildMember.run(my.guild_id, targetId);
      q.delGuildManager.run(my.guild_id, targetId);
      q.upsertGuildCooldown.run(targetId, t + GUILD.rejoinCooldownHours * 3600 * 1000);
      recordLedger(user.id, 'guild_kick', `guild:${my.guild_id}`, idemKey);
      return {ok: true};
    }, () => ({ok: true}));
  }
  // ---- 转让会长（POST /api/game/guild/transfer；会长转给任意成员，免费随时）----
  function guildTransfer(user, b = {}) {
    const idemKey = reqIdem(b);
    const targetId = Number(b.user_id);
    if (!targetId) fail(400, 'BAD_PARAM', '缺少玩家 id');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || my.role !== 'leader') fail(403, 'GUILD_NO_PERMISSION', '只有会长能转让');
      const target = q.guildMember.get(my.guild_id, targetId);
      if (!target) fail(404, 'GUILD_MEMBER_NOT_FOUND', '该玩家不是会馆成员');
      if (targetId === user.id) fail(400, 'BAD_PARAM', '不能转让给自己');
      const t = now();
      q.updGuildMemberRole.run('member', my.guild_id, user.id);
      q.updGuildMemberRole.run('leader', my.guild_id, targetId);
      q.updGuildLeader.run(targetId, my.guild_id);
      recordLedger(user.id, 'guild_transfer', `guild:${my.guild_id}`, idemKey);
      return {ok: true, guild: guildView(guildRow(my.guild_id))};
    }, () => {
      const my = myGuildRow(user.id);
      return {ok: true, guild: my ? guildView(guildRow(my.guild_id)) : null};
    });
  }
  // ---- 任免副会长（POST /api/game/guild/promote；会长任免，最多 2 名；role: 'vice' | 'member'）----
  function guildPromote(user, b = {}) {
    const idemKey = reqIdem(b);
    const targetId = Number(b.user_id);
    const role = b.role === 'vice' ? 'vice' : 'member';
    if (!targetId) fail(400, 'BAD_PARAM', '缺少玩家 id');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || my.role !== 'leader') fail(403, 'GUILD_NO_PERMISSION', '只有会长能任免副会长');
      const target = q.guildMember.get(my.guild_id, targetId);
      if (!target) fail(404, 'GUILD_MEMBER_NOT_FOUND', '该玩家不是会馆成员');
      if (target.role === 'leader') fail(400, 'BAD_PARAM', '不能改会长的角色');
      if (role === 'vice' && target.role !== 'vice') {
        const vices = q.guildMembers.all(my.guild_id).filter(m => m.role === 'vice');
        if (vices.length >= GUILD.maxViceLeaders) fail(400, 'GUILD_VICE_FULL', '副会长已满 2 名');
      }
      q.updGuildMemberRole.run(role, my.guild_id, targetId);
      recordLedger(user.id, 'guild_promote', `guild:${my.guild_id}`, idemKey);
      return {ok: true, guild: guildView(guildRow(my.guild_id))};
    }, () => {
      const my = myGuildRow(user.id);
      return {ok: true, guild: my ? guildView(guildRow(my.guild_id)) : null};
    });
  }
  // ---- 改会馆名/宣言/类型（POST /api/game/guild/update；会长改；改名每周 1 次）----
  function guildUpdate(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || my.role !== 'leader') fail(403, 'GUILD_NO_PERMISSION', '只有会长能改会馆信息');
      const g = guildRow(my.guild_id);
      let name = g.name, motto = g.motto, type = g.type, renameAt = g.last_rename_at;
      if (b.name != null) {
        name = String(b.name).trim();
        if (name.length < GUILD.nameMinLen || name.length > GUILD.nameMaxLen) fail(400, 'BAD_PARAM', '会馆名需要 2–8 个字');
        if (name !== g.name) {
          if (g.last_rename_at && g.last_rename_at + GUILD.renameCooldownDays * 86400 * 1000 > now()) fail(400, 'GUILD_RENAME_COOLDOWN', '会馆改名每周只能 1 次');
          if (q.guildByName.get(name)) fail(400, 'GUILD_NAME_TAKEN', '会馆名已被占用');
          renameAt = now();
        }
      }
      if (b.motto != null) motto = String(b.motto).slice(0, GUILD.mottoMaxLen);
      if (b.type != null) type = b.type === 'review' ? 'review' : 'public';
      q.updGuild.run(name, motto, type, g.announcement, renameAt, g.id);
      recordLedger(user.id, 'guild_update', `guild:${g.id}`, idemKey);
      return {ok: true, guild: guildView(guildRow(g.id))};
    }, () => {
      const my = myGuildRow(user.id);
      return {ok: true, guild: my ? guildView(guildRow(my.guild_id)) : null};
    });
  }
  // ---- 解散会馆（POST /api/game/guild/dissolve；会长解散；成员会馆币保留，任务进度清零，24h 冷却）----
  function guildDissolve(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || my.role !== 'leader') fail(403, 'GUILD_NO_PERMISSION', '只有会长能解散会馆');
      const gid = my.guild_id;
      const t = now();
      const members = q.guildMembersAll.all(gid);
      for (const m of members) {
        q.upsertGuildCooldown.run(m.user_id, t + GUILD.rejoinCooldownHours * 3600 * 1000);
      }
      q.delGuildMembersAll.run(gid);
      q.delGuildApps.run(gid);
      q.delGuildChat.run(gid);
      q.delGuildBuilds.run(gid);
      q.delGuildManagers.run(gid);
      q.delGuildTasks.run(gid);
      q.delGuild.run(gid);
      recordLedger(user.id, 'guild_dissolve', `guild:${gid}`, idemKey);
      return {ok: true};
    }, () => ({ok: true}));
  }

  // ---- 领会馆任务（POST /api/game/guild/task/claim；捐任务领取时扣费，收钱/拍戏靠动作推进）----
  function guildTaskClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const taskKey = reqStr(b, 'task_key', 64);
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
      const g = refreshGuildWeek(guildRow(my.guild_id));
      const today = dayKey(now());
      const t = q.guildTask.get(user.id, my.guild_id, today, taskKey);
      if (!t) fail(404, 'BAD_TASK', '任务不存在');
      if (t.status === 'claimed') fail(400, 'ALREADY_CLAIMED', '已领取');
      const def = GUILD.taskPool.find(x => x.key === taskKey);
      const isDonate = !!(def && def.cost && (def.cost.cash || def.cost.materials));
      // 捐任务：领取就是捐（扣 10,000 钞票 / 5 星光碎片），不用先做进度；收钱/拍戏要进度满才可领。
      if (!isDonate && t.status !== 'claimable') fail(400, 'NOT_READY', '任务未完成');
      let p = ensureProfile(user.id);
      if (isDonate && def.cost) {
        if (def.cost.cash) {
          if (p.cash < def.cost.cash) fail(400, 'CASH_SHORT', '钞票不足');
          p = applyDelta(p, {cash: -def.cost.cash}, 'guild_task_donate', taskKey, idemKey);
        }
        if (def.cost.materials) {
          for (const [k, c] of Object.entries(def.cost.materials)) addMaterial(user.id, k, -c);
          recordLedger(user.id, 'guild_task_donate', taskKey, idemKey);
        }
      }
      // 奖励：会馆币（任务奖，随会馆等级 +2%/级）+ 贡献度（经 grantContribution，1:1 再得等量会馆币）。
      const base = def ? def.reward.guild_coin : 0;
      const mult = 1 + GUILD.taskCoinBonusPerLevel * (g.level - 1);
      const coinReward = Math.round(base * mult);
      const contribReward = def ? def.reward.contribution : 10;
      if (coinReward > 0) addMaterial(user.id, 'club_coin', coinReward);
      const ng = grantContribution(my.guild_id, user.id, contribReward);
      q.updGuildTask.run(t.target, 'claimed', user.id, my.guild_id, today, taskKey);
      const m = q.guildMember.get(my.guild_id, user.id);
      q.updGuildMemberContrib.run(m.contribution, m.contribution_week, m.tasks_done_week + 1, m.last_seen_at, my.guild_id, user.id);
      const coinRow = q.material.get(user.id, 'club_coin');
      return {task_key: taskKey, reward: {guild_coin: coinReward + contribReward, contribution: contribReward},
        contribution: ng.contribution, guild_coin: coinRow ? coinRow.count : 0};
    }, () => {
      const coinRow = q.material.get(user.id, 'club_coin');
      return {task_key: taskKey, reward: {guild_coin: 0, contribution: 0}, guild_coin: coinRow ? coinRow.count : 0, idempotent: true};
    });
  }
  // ---- 贡献度建设 4 法（POST /api/game/guild/contribute；月卡/年卡免费的就是当日 1 次，不额外加次数）----
  function guildContribute(user, b = {}) {
    const idemKey = reqIdem(b);
    const kind = reqStr(b, 'kind', 32);
    const method = GUILD.buildMethods[kind];
    if (!method) fail(400, 'BAD_PARAM', '建设方式不存在');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
      refreshGuildWeek(guildRow(my.guild_id));
      const p = ensureProfile(user.id);
      const today = dayKey(now());
      const used = q.guildBuildGet.get(user.id, my.guild_id, today, kind);
      const usedCount = used ? used.count : 0;
      if (usedCount >= method.daily) fail(400, 'GUILD_LIMIT', '今日建设次数已用完');
      // 月卡/年卡免费：钻石建设月卡/年卡免费 1 次/天，工具箱建设年卡免费 1 次/天；
      // 免费的就是当日这 1 次（不额外加次数），不扣费，照样 +贡献度。
      const cards = activeCards(p);
      const isFree = (kind === 'diamond' && (cards.monthly || cards.yearly)) || (kind === 'toolbox' && cards.yearly);
      let np = p;
      if (!isFree && method.cost) {
        if (method.cost.cash) {
          if (p.cash < method.cost.cash) fail(400, 'CASH_SHORT', '钞票不足，钞票建设需要 10000 钞票');
          np = applyDelta(p, {cash: -method.cost.cash}, 'guild_contribute', kind, idemKey);
        }
        if (method.cost.diamond) {
          if (p.diamond < method.cost.diamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足，钻石建设需要 200 钻石');
          np = applyDelta(np, {diamond: -method.cost.diamond}, 'guild_contribute', kind, idemKey);
        }
        if (method.cost.materials) {
          for (const [k, c] of Object.entries(method.cost.materials)) addMaterial(user.id, k, -c);
          recordLedger(user.id, 'guild_contribute', kind, idemKey);
        }
      }
      q.guildBuildBump.run(user.id, my.guild_id, today, kind);
      const ng = grantContribution(my.guild_id, user.id, method.gain);
      const coinRow = q.material.get(user.id, 'club_coin');
      return {kind, contribution_gained: method.gain, contribution: ng.contribution,
        guild_coin: coinRow ? coinRow.count : 0, free: isFree, cash: np.cash, diamond: np.diamond};
    }, () => {
      const coinRow = q.material.get(user.id, 'club_coin');
      const my = myGuildRow(user.id);
      const g = my ? guildRow(my.guild_id) : null;
      return {kind, contribution_gained: 0, contribution: g ? g.contribution : 0,
        guild_coin: coinRow ? coinRow.count : 0, free: false, idempotent: true};
    });
  }
  // ---- 会馆商店购买（POST /api/game/guild/shop/buy；只卖会馆商城的 23 件，走 storeBuy 同一套限购/扣费）----
  function guildShopBuy(user, b = {}) {
    const sku = reqStr(b, 'sku');
    if (!CFG.guildShop.find(x => x.sku === sku)) fail(404, 'BAD_SKU', '商品不存在');
    return storeBuy(user, b);
  }
  // ---- 会馆聊天（POST /api/game/guild/chat；会馆成员发，会馆频道 20 字以内）----
  function guildChat(user, b = {}) {
    const idemKey = reqIdem(b);
    const text = (typeof b.text === 'string' ? b.text : '').trim().slice(0, 200);
    if (!text) fail(400, 'BAD_PARAM', '消息不能为空');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
      q.insGuildChat.run(my.guild_id, user.id, text, now());
      recordLedger(user.id, 'guild_chat', `guild:${my.guild_id}`, idemKey);
      return {ok: true};
    }, () => ({ok: true, idempotent: true}));
  }
  // ---- 会馆公告（POST /api/game/guild/announce；会长/副会长发，20 字以内，会馆页置顶）----
  function guildAnnounce(user, b = {}) {
    const idemKey = reqIdem(b);
    const text = (typeof b.text === 'string' ? b.text : '').slice(0, GUILD.announcementMaxLen);
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || (my.role !== 'leader' && my.role !== 'vice')) fail(403, 'GUILD_NO_PERMISSION', '只有会长/副会长能发公告');
      const g = guildRow(my.guild_id);
      q.updGuild.run(g.name, g.motto, g.type, text, g.last_rename_at, g.id);
      recordLedger(user.id, 'guild_announce', `guild:${g.id}`, idemKey);
      return {ok: true, announcement: text};
    }, () => {
      const my = myGuildRow(user.id);
      const g = my ? guildRow(my.guild_id) : null;
      return {ok: true, announcement: g ? g.announcement : '', idempotent: true};
    });
  }
  // ---- 会馆派遣人才（POST /api/game/guild/managers；会长指派，管理层人数上限 = 会馆等级）----
  // 单个人才收入加成 % = 能力值 / 40,000 %；管理层 % 总和进 +300% 加成区（见 loadEconomy 的 guildBonus）。
  function guildManagers(user, b = {}) {
    const idemKey = reqIdem(b);
    const targetId = Number(b.user_id);
    const staffKey = reqStr(b, 'staff_key', 64);
    const position = (typeof b.position === 'string' ? b.position : '').slice(0, 20);
    const remove = b.remove === true || b.remove === 'true';
    if (!targetId) fail(400, 'BAD_PARAM', '缺少玩家 id');
    return writeOp(user.id, idemKey, () => {
      const my = myGuildRow(user.id);
      if (!my || my.role !== 'leader') fail(403, 'GUILD_NO_PERMISSION', '只有会长能指派管理层');
      const g = guildRow(my.guild_id);
      const target = q.guildMember.get(my.guild_id, targetId);
      if (!target) fail(404, 'GUILD_MEMBER_NOT_FOUND', '该玩家不是会馆成员');
      if (remove) {
        q.delGuildManager.run(my.guild_id, targetId);
        recordLedger(user.id, 'guild_manager_remove', `guild:${g.id}`, idemKey);
        return {ok: true, removed: true};
      }
      if (!staffKey) fail(400, 'BAD_PARAM', '缺少人才 staff_key');
      const staff = q.staffOne.get(targetId, staffKey);
      if (!staff) fail(400, 'STAFF_NOT_OWNED', '该玩家尚未拥有该人才');
      const managers = q.guildManagers.all(my.guild_id);
      const existing = managers.find(m => m.user_id === targetId);
      if (!existing && managers.length >= g.level) fail(400, 'GUILD_MANAGERS_FULL', `管理层已满（会馆 ${g.level} 级，最多 ${g.level} 人）`);
      if (existing) q.updGuildManager.run(staffKey, position, my.guild_id, targetId);
      else q.insGuildManager.run(my.guild_id, targetId, staffKey, position, now());
      recordLedger(user.id, 'guild_manager_assign', `guild:${g.id}`, idemKey);
      return {ok: true, managers: q.guildManagers.all(my.guild_id).map(m => ({user_id: m.user_id, username: usernameOf(m.user_id), staff_key: m.staff_key, position: m.position}))};
    }, () => {
      const my = myGuildRow(user.id);
      return {ok: true, managers: my ? q.guildManagers.all(my.guild_id).map(m => ({user_id: m.user_id, username: usernameOf(m.user_id), staff_key: m.staff_key, position: m.position})) : [], idempotent: true};
    });
  }
  // 会馆派遣加成 %（管理层人才能力值 / 40,000 求和；进 +300% 加成区，见 loadEconomy）。
  function guildDispatchBonusPct(guildId) {
    if (!guildId) return 0;
    const managers = q.guildManagers.all(guildId);
    let total = 0;
    for (const m of managers) {
      const staff = q.staffOne.get(m.user_id, m.staff_key);
      if (!staff) continue;
      total += abilityOf(staff, bondBonusMap(m.user_id)).value / GUILD.dispatchAbilityDivisor;
    }
    return total;
  }
  // 会馆任务进度推进（收钱挂 collect()、拍戏挂 filmShoot()；捐任务不走这里，领取时扣费）。
  function advanceGuildTask(userId, taskKey, n = 1) {
    const my = myGuildRow(userId);
    if (!my) return;
    const today = dayKey(now());
    const t = q.guildTask.get(userId, my.guild_id, today, taskKey);
    if (!t || t.status === 'claimed') return;
    const progress = Math.min(t.target, t.progress + n);
    const status = progress >= t.target ? 'claimable' : 'todo';
    q.updGuildTask.run(progress, status, userId, my.guild_id, today, taskKey);
  }

  // ---- 宴会系统（Banquet V3 已批，item 4 宴会后；迁移 091）----
  // 前端只调 4 个口（api.js）：GET /api/game/banquet、POST /banquet/host、POST /banquet/gift、
  // POST /banquet/shop/buy。人才服装装备/合成（Banquet V3 §四/§七）前端无调用、无界面，
  // 本批不落——等前端 api.js + 装备界面先定形状再接（abilityOf 里的 outfitBonus 目前也是 0 占位）。
  // 结算：6 小时后懒结算（banquet() 读时 + host/gift 触到过期宴会时），按场结、状态翻 settled 后不再重结。
  const BANQUET = CFG.banquet;
  const banquetTier = key => BANQUET.tiers.find(t => t.tier === key) || null;
  const banquetDurationMs = BANQUET.durationHours * 3600 * 1000;
  // 宴会展示形（前端 banquet.js 读的字段：myBanquet/banquets 都是 {id, tier, tier_name, ends_at, guests, gifts}；
  // guests 是客人人数（不含主人），gifts 是随礼次数（每人每宴 1 次，所以 gifts == guests）。
  function banquetView(b) {
    const t = banquetTier(b.tier);
    const n = q.banquetGiftCount.get(b.id).n;
    return {id: b.id, tier: b.tier, tier_name: t ? t.name : b.tier, ends_at: b.ends_at, guests: n, gifts: n,
      host: usernameOf(b.host_id), is_auto: !!b.is_auto, status: b.status,
      popularity_gained: b.popularity_gained || 0};
  }
  // 单场结算（事务内调用）：档位奖（抽奖券 ×N、随机材料 ×N、豪华钻石 ×50）+ 保底 +100 宴会币直接发主人
  // （单主人，不走邮件，与会馆多成员结算走可领邮件不同口径）；人气按到场比例记 popularity_gained（仅展示，
  // 不进 popularityOf/榜单口径）。随礼收益已在随礼时实时进账，结算不再重复发随礼币。
  // 流水键 banquet:settle:<id> 全局唯一（game_ledger.idem_key UNIQUE）：钻石档 applyDelta 已写一行时
  // 不再补 recordLedger，否则唯一键冲突回滚整场结算。
  function settleBanquet(b) {
    if (b.status !== 'active') return b;
    const t = banquetTier(b.tier);
    if (!t) return b;
    const gifts = q.banquetGiftCount.get(b.id).n;
    const attended = Math.min(t.guests, gifts + 1); // 到场 = 主人 1 名 + 随礼客人
    const popularity = Math.round(t.popularity * attended / t.guests);
    let wroteLedger = false;
    const hp = q.profile.get(b.host_id);
    if (hp) {
      const mats = {lottery_ticket: t.lottery_ticket};
      if (t.random_material) mats.random_material = t.random_material;
      grantMaterials(b.host_id, mats);
      if (t.diamond) {
        applyDelta(q.profile.get(b.host_id), {diamond: t.diamond}, 'banquet_settle', `banquet:${b.id}`, `banquet:settle:${b.id}`, {admin: true});
        wroteLedger = true;
      }
      addMaterial(b.host_id, 'banquet_coin', BANQUET.settleBonusCoin);
      if (!wroteLedger) recordLedger(b.host_id, 'banquet_settle', `banquet:${b.id}`, `banquet:settle:${b.id}`,
        `宴会结算：${t.name}，到场 ${attended}/${t.guests} 人，人气 +${popularity}，保底宴会币 +${BANQUET.settleBonusCoin}`);
    }
    q.updBanquetSettled.run(now(), popularity, b.id);
    return {...b, status: 'settled', settled_at: now(), popularity_gained: popularity};
  }
  // 过期未结的先结一场（事务内；已结过的不重结）。
  function settleIfExpired(b) {
    if (b.status === 'active' && b.ends_at <= now()) {
      return withTx(() => settleBanquet(b));
    }
    return b;
  }
  // 读时懒结算全部过期宴会（与会馆 settleGuildWeek 同口径：读到才结，同一场只结一次）。
  function settleExpiredBanquets() {
    for (const b of q.banquetExpiredActive.all(now())) withTx(() => settleBanquet(b));
  }
  // 进行中宴会的收益加成（Banquet V3 §二：6 小时内全店收益 +5%/+8%/+15%/+20%，进 +300% 池）：
  // 只看自己的进行中宴会；结算后/过期后为 0。loadEconomy 里调，不触发结算（热路径不写库）。
  function banquetActiveBonusPct(userId) {
    const b = q.banquetActiveByHost.get(userId);
    if (!b || b.ends_at <= now()) return 0;
    const t = banquetTier(b.tier);
    return t ? t.income_bonus_pct : 0;
  }
  // ---- 宴会读（GET /api/game/banquet；前端 getBanquet() 的形状，与 mock.banquet() 同字段）----
  function banquet(user) {
    const p = ensureProfile(user.id);
    settleExpiredBanquets();
    const my = q.banquetActiveByHost.get(user.id);
    const hostedWeek = q.banquetHostedWeekCount.get(user.id, weekStartKey(now())).n;
    const coinRow = q.material.get(user.id, 'banquet_coin');
    const others = q.banquetActiveList.all(50)
      .filter(b => b.host_id !== user.id && b.ends_at > now())
      .map(b => banquetView(b));
    return {
      unlocked: p.level >= BANQUET.unlockLevel,
      level: p.level,
      tiers: BANQUET.tiers,
      myBanquet: my ? banquetView(my) : null,
      banquets: others,
      shop: CFG.banquetShop,
      coins: {banquet_coin: coinRow ? coinRow.count : 0},
      hosted_this_week: hostedWeek,
      host_limit_weekly: BANQUET.hostLimitWeekly,
    };
  }
  // ---- 办宴会（POST /api/game/banquet/host；校验顺序与 mock hostBanquet 同序：档位 → 等级 → 周限 → 道具）----
  // 一人同时只能有 1 场进行中的宴会（两场叠加会双算收入加成；mock 没拦，live 补 BANQUET_ACTIVE）。
  function banquetHost(user, b = {}) {
    const idemKey = reqIdem(b);
    const tierKey = typeof b.tier === 'string' ? b.tier.trim() : '';
    const t = banquetTier(tierKey);
    if (!t) fail(400, 'BAD_PARAM', '宴会档位不存在');
    settleExpiredBanquets();
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      if (p.level < t.level) fail(400, 'LEVEL_LOW', `该档宴会需要 ${t.level} 级`);
      const wk = weekStartKey(now());
      const hosted = q.banquetHostedWeekCount.get(user.id, wk).n;
      if (hosted >= BANQUET.hostLimitWeekly) fail(400, 'BANQUET_LIMIT', '本周办宴次数已用完');
      if (q.banquetActiveByHost.get(user.id)) fail(400, 'BANQUET_ACTIVE', '已有进行中的宴会，结算后再办');
      const fish = q.material.get(user.id, t.fish_key);
      const wine = q.material.get(user.id, t.wine_key);
      if (!fish || fish.count < 1 || !wine || wine.count < 1) fail(400, 'INSUFFICIENT_MATERIAL', `缺少宴会道具，需要 1 个${t.fish} + 1 个${t.wine}`);
      const start = now();
      addMaterial(user.id, t.fish_key, -1);
      addMaterial(user.id, t.wine_key, -1);
      const info = q.insBanquet.run(user.id, t.tier, 'active', 0, wk, start, start + banquetDurationMs, start);
      recordLedger(user.id, 'banquet_host', `banquet:${info.lastInsertRowid}`, idemKey);
      const row = q.banquetById.get(Number(info.lastInsertRowid));
      return {banquet: banquetView(row), hosted_this_week: hosted + 1};
    }, () => {
      const my = q.banquetActiveByHost.get(user.id);
      return {banquet: my ? banquetView(my) : null, hosted_this_week: q.banquetHostedWeekCount.get(user.id, weekStartKey(now())).n};
    });
  }
  // ---- 随礼（POST /api/game/banquet/gift；前端 kind：diamond / gift_small / gift_medium / gift_high / gift_luxury）----
  // 主客同得宴会币（100/50/100/200/1000），实时进账；主人另得 +50 阅历（grantExp，固定不随档位变）；
  // 每人每宴只能随礼 1 次（UNIQUE(banquet_id, guest_id) + BANQUET_ALREADY_GIFTED），防重复随礼刷币；
  // 到场上限 = 档位总人数 − 1（主人占 1 名）。主人流水键用 banquet:gift:host:<宴会>:<客人>，
  // 与客人流水键（请求 idem_key）不同——game_ledger.idem_key 全局唯一，同键两行会冲突。
  function banquetGift(user, b = {}) {
    const idemKey = reqIdem(b);
    const banquetId = Number(b.banquet_id);
    if (!banquetId) fail(400, 'BAD_PARAM', '缺少宴会 id');
    const kind = typeof b.kind === 'string' ? b.kind.trim() : '';
    const gain = BANQUET.giftGains[kind];
    if (gain == null) fail(400, 'BAD_PARAM', '随礼方式不存在');
    return writeOp(user.id, idemKey, () => {
      let bq = q.banquetById.get(banquetId);
      if (!bq) fail(404, 'BANQUET_NOT_FOUND', '宴会不存在');
      bq = settleIfExpired(bq);
      if (bq.status !== 'active') fail(400, 'BANQUET_ENDED', '宴会已结算');
      if (bq.host_id === user.id) fail(400, 'BANQUET_OWN', '不能给自己的宴会随礼');
      const t = banquetTier(bq.tier);
      const guests = q.banquetGiftCount.get(banquetId).n;
      if (guests >= (t ? t.guests : 6) - 1) fail(400, 'BANQUET_FULL', '宴会已满员');
      if (q.banquetGiftOne.get(banquetId, user.id)) fail(400, 'BANQUET_ALREADY_GIFTED', '已随过礼');
      const p = ensureProfile(user.id);
      if (kind === 'diamond') {
        if (p.diamond < 100) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足，随礼需要 100 钻石');
      } else {
        const packKey = BANQUET.giftPackKeys[kind];
        const have = q.material.get(user.id, packKey);
        if (!have || have.count < 1) fail(400, 'INSUFFICIENT_MATERIAL', '随礼礼包不足');
      }
      if (kind === 'diamond') {
        applyDelta(p, {diamond: -100}, 'banquet_gift', `banquet:${banquetId}`, idemKey);
      } else {
        addMaterial(user.id, BANQUET.giftPackKeys[kind], -1);
        recordLedger(user.id, 'banquet_gift', `banquet:${banquetId}`, idemKey);
      }
      addMaterial(user.id, 'banquet_coin', gain);
      addMaterial(bq.host_id, 'banquet_coin', gain);
      const hp = q.profile.get(bq.host_id);
      if (hp) grantExp(hp, BANQUET.hostExpPerGift);
      q.insBanquetGift.run(banquetId, user.id, kind, gain, now());
      recordLedger(bq.host_id, 'banquet_gift_host', `banquet:${banquetId}`, `banquet:gift:host:${banquetId}:${user.id}`);
      const coinRow = q.material.get(user.id, 'banquet_coin');
      return {banquet_id: banquetId, kind, host_gained: gain, host_exp_gained: BANQUET.hostExpPerGift,
        guest_gained: gain, banquet_coin: coinRow ? coinRow.count : 0};
    }, () => {
      const g = q.banquetGiftOne.get(banquetId, user.id);
      const coinRow = q.material.get(user.id, 'banquet_coin');
      return {banquet_id: banquetId, kind, host_gained: g ? g.gain : gain, host_exp_gained: BANQUET.hostExpPerGift,
        guest_gained: g ? g.gain : gain, banquet_coin: coinRow ? coinRow.count : 0};
    });
  }
  // ---- 宴会商店购买（POST /api/game/banquet/shop/buy；只卖宴会商城的 20 件，走 storeBuy 同一套限购/扣费）----
  function banquetShopBuy(user, b = {}) {
    const sku = reqStr(b, 'sku');
    if (!CFG.banquetShop.find(x => x.sku === sku)) fail(404, 'BAD_SKU', '商品不存在');
    return storeBuy(user, b);
  }
  // ---- 宴会合成 #90（Banquet V3 §四 + 用户 2026-12-01 18:31 原话，写死）：10 低级→1 中级、30 中级→1 高级，
  // 同类内合成、免费（不花钱、不花宴会币）。鱼/酒沿用同一比率：10 小→1 中、30 中→1 大；特级鱼/酒（luxury）
  // 只能活动/排行榜拿，不可合成。衣服/裤子/鞋不在本口——它们走 #88 背包合成 20:1（已上线），不在此重复开 10:1/30:1。
  const BANQUET_SYNTHESIZE = {
    fish_small: {to: 'fish_medium', ratio: 10}, fish_medium: {to: 'fish_large', ratio: 30},
    wine_small: {to: 'wine_medium', ratio: 10}, wine_medium: {to: 'wine_large', ratio: 30},
  };
  function banquetSynthesize(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const from = reqStr(b, 'from');
      const rule = BANQUET_SYNTHESIZE[from];
      if (!rule) fail(400, 'BAD_ITEM', '该材料不可合成');
      const count = b.count == null ? 1 : b.count;
      if (!Number.isInteger(count) || count < 1) fail(400, 'BAD_COUNT', '合成数量须为正整数');
      const need = rule.ratio * count;
      const have = q.material.get(user.id, from);
      if (!have || have.count < need) fail(400, 'INSUFFICIENT_MATERIAL', '材料不足');
      addMaterial(user.id, from, -need);
      addMaterial(user.id, rule.to, count);
      recordLedger(user.id, 'banquet_synthesize', rule.to, idemKey, `宴会合成 ${from}×${need}→${rule.to}×${count}`);
      const left = q.material.get(user.id, from);
      const got = q.material.get(user.id, rule.to);
      return {from, to: rule.to, ratio: rule.ratio, consumed: need, gained: count,
        from_left: left ? left.count : 0, to_count: got ? got.count : 0};
    }, () => {
      const rule = BANQUET_SYNTHESIZE[b.from];
      const fromRow = q.material.get(user.id, b.from);
      const toRow = rule ? q.material.get(user.id, rule.to) : null;
      return {from: b.from, to: rule ? rule.to : null, ratio: rule ? rule.ratio : null,
        consumed: 0, gained: 0, from_left: fromRow ? fromRow.count : 0, to_count: toRow ? toRow.count : 0};
    });
  }
  // ---- 宴会触发（Banquet V3 §五）：得新艺人或拍出 ≥8 星作品时，自动开 1 场小型宴会 ----
  // 不耗道具、不占每周 2 次名额；只在身份 ≥30 级且没有进行中宴会时触发（已有进行中宴会时跳过，
  // 不排队、不叠加收入加成）。在调用方的事务内跑（withTx 可重入），不单独开幂等——
  // 触发是附带动作，重放由调用方 writeOp 兜底（重放不重跑触发体）。
  function triggerBanquet(userId) {
    const p = q.profile.get(userId);
    if (!p || p.level < BANQUET.unlockLevel) return null;
    if (q.banquetActiveByHost.get(userId)) return null;
    const start = now();
    const info = q.insBanquet.run(userId, 'small', 'active', 1, weekStartKey(start), start, start + banquetDurationMs, start);
    recordLedger(userId, 'banquet_trigger', `banquet:${info.lastInsertRowid}`, `banquet:trigger:${info.lastInsertRowid}`);
    return q.banquetById.get(Number(info.lastInsertRowid));
  }

  // ---- 档案 ----
  // 新档种子（建档时一次写全）：档案 + 快餐店 + 开快餐店解锁的伙伴 + 40 个主线任务
  function seedNewProfile(userId, t) {
    // 自动入账（用户 2026-12-03 定：不许手动收钱）——开局 10 钞票直接进现金，不再放气泡池里等收。
    // 建档容错（2026-12-03：预插行不再砖号）：建档前若已有店行/人才行/艺人行/档案行（如脚本预插 20 家店），普通 INSERT 会 UNIQUE 冲突 → 整个 seed 事务回滚 → 该号全部游戏口永久 500；改用 OR IGNORE 变体，已存在的行跳过、缺的行补上。
    q.insProfile.run(userId, 1, 0, CFG.initialCash + CFG.initialAccruedCash, 0, 0, 0, 0, 'default', null, null, 1, 1, t, t);
    q.insShopSeed.run(userId, 'fastfood', 1, t, 0, t);
    for (const def of CFG.staff.filter(s => s.unlock === 'shop' && s.shop === 'fastfood')) {
      q.insStaffSeed.run(userId, def.key, 1, null, t, 'shop_unlock');
      // 开局即派驻：派驻主场店、派驻 1 级（主聊 2026-12-02 03:2x 裁，表 V1 胜；开局能力值 2,110 = 2000 + 资质 10 + 安琪羁绊固定 100）
      // assigned_at 记种子当天，结算同日跳过 +1，首日派驻保持 1 级
      q.updStaffAssign.run(1, def.shop, t, userId, def.key);
      q.updStaffDispatch.run(1, userId, def.key);
    }
    // 开局送安琪（艺人名 V2：1 档新人，魅力 0；2026-12-02 后端补口——之前 seed 没插，live 上
    // getFilm() 返回 artists:[]、shoot 报 ARTIST_NOT_OWNED；已有空艺人档案由迁移 086 补发）
    q.insArtistSeed.run(userId, 'anqi', 1, CFG.artistCharmAtTier[1], 'opening_gift', t);
    for (const task of CFG.mainTasks) q.insTask.run(userId, task.key, 0, 'active', 'main');
  }
  // 双卡并行：两张卡各自独立的过期时刻（null = 从未购买）；是否生效只看过期时刻是否在未来。
  const activeCards = (p, t = now()) => ({
    monthly: !!(p.monthly_expires_at && p.monthly_expires_at > t),
    yearly: !!(p.yearly_expires_at && p.yearly_expires_at > t),
  });
  const cardsOf = p => ({monthly_expires_at: p.monthly_expires_at, yearly_expires_at: p.yearly_expires_at});
  function ensureDailyTasks(userId) {
    const today = dayKey(now());
    for (const t of CFG.dailyTasks) q.insTask.run(userId, t.key, 0, 'active', today);
    // 福利任务（福利表 V1.2）：每天生成 13 条（在线 5 + 签到 7 + 补签 1），day_key 当天；INSERT OR IGNORE，
    // 每天只生成一次；领取走 task/claim（福利任务不进 dailyTasks，不影响每日宝箱的“5 个每日任务全完成”条件）
    for (const t of CFG.welfareTasks) q.insTask.run(userId, t.key, 0, 'active', today);
    // 持卡每日领取：任一卡生效中时当天生成一条可直接领取的任务（task_key = card_daily，复用 task/claim）
    const p = q.profile.get(userId);
    const active = p ? activeCards(p) : {};
    if (active.monthly || active.yearly) {
      q.insTask.run(userId, 'card_daily', 1, 'done', today);
    }
    maybeGenerateChest(userId);
  }
  // 每日宝箱：当天 5 个每日任务全部完成（done 或 claimed 都算完成）后生成一条可领取的宝箱任务
  // （task_key = daily_chest，复用 task/claim；当天只生成一次；奖励在 taskDef 里按领取时卡状态算）
  function maybeGenerateChest(userId) {
    const today = dayKey(now());
    const done = CFG.dailyTasks.every(t => {
      const row = q.task.get(userId, t.key, today);
      return row && (row.status === 'done' || row.status === 'claimed');
    });
    if (done) q.insTask.run(userId, 'daily_chest', 1, 'done', today);
  }
  // 任务定义查询（含卡每日领取：双卡两份都领，各按卡方案 §2 对照表发，不翻倍；
  // 含每日宝箱：随机材料 chestBaseMaterials 件，年卡有效期内 ×2）
  function taskDef(key, userId) {
    const base = [...CFG.mainTasks, ...CFG.dailyTasks, ...CFG.welfareTasks].find(t => t.key === key);
    if (base) return base;
    if (key === 'daily_chest' && userId) {
      const p = q.profile.get(userId);
      if (!p) return {};
      const count = CFG.chestBaseMaterials * (activeCards(p).yearly ? 2 : 1);
      // 阅历卡（V3 §15）：每日宝箱另给小阅历卡 ×1——5 个每日任务全完成才有宝箱，正好每天 1 张。
      return {key: 'daily_chest', title: '每日宝箱', reward: {materials: {random_material: count, exp_card_small: 1, skill_book_low: 1}}}; // 技能本 V1.2 §二：每日宝箱加低级 ×1（原奖励不动）
    }
    if (key === 'card_daily' && userId) {
      const p = q.profile.get(userId);
      if (!p) return {};
      const active = activeCards(p);
      if (!active.monthly && !active.yearly) return {};
      const reward = {cash: 0, materials: {}};
      const addReward = (r, times = 1) => {
        if (r.cash) reward.cash += r.cash * times;
        if (r.reputation) reward.reputation = (reward.reputation || 0) + r.reputation * times;
        for (const [k, c] of Object.entries(r.materials || {})) reward.materials[k] = (reward.materials[k] || 0) + c * times;
      };
      const monthly = CFG.cards.find(c => c.sku === 'card_monthly');
      const yearly = CFG.cards.find(c => c.sku === 'card_yearly');
      if (active.monthly && monthly.perks.dailyReward) addReward(monthly.perks.dailyReward, 1);
      if (active.yearly && yearly.perks.dailyReward) addReward(yearly.perks.dailyReward, 1);
      if (!Object.keys(reward.materials).length) delete reward.materials;
      if (!reward.reputation) delete reward.reputation;
      return {key: 'card_daily', title: '卡每日领取', reward};
    }
    return {};
  }
  function ensureProfile(userId) {
    let p = q.profile.get(userId);
    if (!p) {
      const t = now();
      withTx(() => seedNewProfile(userId, t));
      p = q.profile.get(userId);
    }
    // 每天的补算（每日结算 + 年卡自动进货）在事务内做一次；已结算的天直接跳过
    // (C) 2026-12-03 主聊定：两条自动升全拿掉——读档不再按双门槛升（refreshIdentity 已删），
    // 升级只走 POST /api/game/identity/level-up（玩家自己点才升，与 mock 一致）。
    withTx(() => { ensureDailyTasks(userId); runDailySettlement(userId); maybeAutoRestock(userId); });
    return q.profile.get(userId);
  }
  // ---- V1.4 帮手：货架 / 加速卡 / 商场 / 进货次数 / 每日结算 ----
  // 管理端配置 store（game_admin_config；读时 store 优先、配置默认值兜底；#42–#43 档位表、#45–#46 G1）
  const cfgCache = new Map();
  const cfgStoreGet = key => {
    if (cfgCache.has(key)) return cfgCache.get(key);
    const r = q.cfgGet.get(key);
    const v = r ? JSON.parse(r.value_json || '{}') : null;
    cfgCache.set(key, v);
    return v;
  };
  const cfgStoreSet = (key, value, adminId) => {
    q.cfgSet.run(key, JSON.stringify(value), adminId == null ? null : adminId, now());
    cfgCache.set(key, value);
  };
  // 冲榜奖励分开 V1（2026-12-02 23:3x 用户定：各榜各一套，不再共用一个）：
  // 新形状 {mall, popularity, income, ability, charm, beyond: {mall, popularity, income, ability, charm}}；
  // 默认值五榜各复制一份 V6 公共表 9 档（录用通知只在能力榜前 3 档），beyond 五榜各 10,000。
  const DEFAULT_REWARDS = () => ({mall: CFG.leaderboardRewards.mall, popularity: CFG.leaderboardRewards.popularity, income: CFG.leaderboardRewards.income, ability: CFG.leaderboardRewards.ability, charm: CFG.leaderboardRewards.charm, beyond: {mall: CFG.leaderboardRewards.mallBeyond, popularity: CFG.leaderboardRewards.popularityBeyond, income: CFG.leaderboardRewards.incomeBeyond, ability: CFG.leaderboardRewards.abilityBeyond, charm: CFG.leaderboardRewards.charmBeyond}});
  // 归一化：新形状（5 榜）原样返回；旧形状（{public, friends, beyond: {public, friends}}，含第 1 轮快照）
  // 把 public 展开成三榜 + 保留 friends（只供第 1 轮结算用，新轮次不开好友榜）；形状不对返回默认值。读口/快照都走这里，旧管理端和旧轮次不断。
  function normalizeRewards(s) {
    if (s && typeof s === 'object' && !Array.isArray(s)) {
      if (Array.isArray(s.mall) && Array.isArray(s.popularity) && Array.isArray(s.income) && Array.isArray(s.ability) && Array.isArray(s.charm) && s.beyond && typeof s.beyond === 'object') return s;
      if (Array.isArray(s.public) && Array.isArray(s.friends)) {
        const pub = s.public, fr = s.friends;
        const b = (s.beyond && typeof s.beyond === 'object') ? s.beyond : {};
        const pubBeyond = (b.public && typeof b.public === 'object') ? b.public : {cash: 10000};
        const frBeyond = (b.friends && typeof b.friends === 'object') ? b.friends : {cash: 1000};
        return {mall: pub, popularity: pub, income: pub, friends: fr,
          beyond: {mall: pubBeyond, popularity: pubBeyond, income: pubBeyond, friends: frBeyond}};
      }
    }
    return DEFAULT_REWARDS();
  }
  function effectiveRewards() {
    return normalizeRewards(cfgStoreGet('leaderboard_rewards'));
  }
  // 功能开关（G1 switches 段，默认全开；关 → 对应玩家端接口 403 FEATURE_DISABLED）
  const FEATURE_KEYS = ['film', 'banquet', 'travel', 'business_war', 'guild', 'rounds', 'series_events'];
  function features() {
    const s = cfgStoreGet('config:switches') || {};
    const out = {};
    for (const k of FEATURE_KEYS) out[k] = s[k] == null ? true : !!s[k];
    return out;
  }
  const requireFeature = k => { if (!features()[k]) fail(403, 'FEATURE_DISABLED', '该功能已关闭'); };
  // 人才定义：G1 staff 段的 domain/shop 覆盖即时生效（32 名系列人才的领域与主场店）
  const staffDef = key => {
    const def = CFG.staff.find(x => x.key === key);
    if (!def) return def;
    const over = (cfgStoreGet('config:staff') || {})[key];
    return over ? {...def, domain: over.domain || def.domain, shop: over.shop || def.shop} : def;
  };
  const tierDef = tier => CFG.talentTiers[tier];
  const isStockShop = shopKey => CFG.stockFrameworkShops.includes(shopKey);
  function getStock(userId, shopKey) {
    let row = q.stockOne.get(userId, shopKey);
    if (!row) {
      q.upsertStock.run(userId, shopKey, CFG.shelfFullHours, now());
      row = q.stockOne.get(userId, shopKey);
    }
    return row;
  }
  function setStock(userId, shopKey, hours, t) {
    q.upsertStock.run(userId, shopKey, Math.max(0, Math.min(CFG.shelfFullHours, hours)), t);
  }
  function activeBoost(userId, boostKey, t = now()) {
    return q.boostActive.get(userId, boostKey, t) || null;
  }
  function activeBoosts(userId, t = now()) {
    return q.boostsAll.all(userId, t).map(r => ({boost_key: r.boost_key, expires_at: r.expires_at, data: JSON.parse(r.data_json || '{}')}));
  }
  // 收益 ×2 倍率（加速卡生效时 2，否则 1；只乘收入，不进 eps、不影响进货/升级定价）
  function getMall(userId) {
    let row = q.mallOne.get(userId);
    if (!row) {
      q.insMall.run(userId);
      row = q.mallOne.get(userId);
    }
    return row;
  }
  function mallLevelOf(userId) {
    return getMall(userId).mall_level || 1;
  }
  function taxRate(mallLevel) {
    const s = CFG.settlement;
    return Math.min(s.taxCap, s.taxBase + Math.floor(mallLevel / s.taxPerMallLevels) * s.taxPerStep);
  }
  // 免税卡：按购买当天 day_key 认（结算在次日补算，过期不过滤）
  function hasTaxFree(userId, day) {
    for (const r of q.boostsByKey.all(userId, 'tax_free')) {
      try { if (JSON.parse(r.data_json || '{}').day_key === day) return true; } catch {}
    }
    return false;
  }
  // 进货免费次数状态（每天 00:00 回满；不满 10 时每 30 分钟恢复 1 次）
  function restockState(userId) {
    const p = q.profile.get(userId);
    const today = dayKey(now());
    let left = p.restock_left, recoverAt = p.restock_recover_at;
    if (p.restock_day !== today) {
      left = CFG.restockFreePerDay;
      recoverAt = null;
    } else if (left < CFG.restockFreePerDay && recoverAt && now() >= recoverAt) {
      const step = CFG.restockRecoverMin * 60 * 1000;
      const add = Math.floor((now() - recoverAt) / step) + 1;
      left = Math.min(CFG.restockFreePerDay, left + add);
      recoverAt = left >= CFG.restockFreePerDay ? null : recoverAt + add * step;
    }
    return {left, recoverAt, day: today};
  }
  function saveRestockState(userId, left, recoverAt, day) {
    q.updRestock.run(left, recoverAt, day, userId);
  }
  function consumeRestock(userId) {
    const st = restockState(userId);
    if (st.left <= 0) fail(400, 'RESTOCK_NONE_LEFT', '今日免费进货次数已用完');
    let recoverAt = st.recoverAt;
    if (st.left - 1 < CFG.restockFreePerDay && !recoverAt) recoverAt = now() + CFG.restockRecoverMin * 60 * 1000;
    saveRestockState(userId, st.left - 1, recoverAt, st.day);
    return st.left - 1;
  }
  // day_key 的下一天（YYYY-MM-DD）；dayStartMs(day_key) = 当天 00:00 上海时间戳
  function nextDayKey(day) {
    const [y, m, d] = day.split('-').map(Number);
    return dayKey(Date.UTC(y, m - 1, d) + 86400 * 1000);
  }
  function dayStartMs(day) {
    const [y, m, d] = day.split('-').map(Number);
    return Date.UTC(y, m - 1, d) - 8 * 3600 * 1000;
  }
  // 本周周一的 day_key（上海时间；与客户端 welfare.js weekKey() 同口径：周一起算）。
  // 补签周 cap（每周最多 2 次）按它算。
  function weekStartKey(ts) {
    const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short'}).formatToParts(new Date(ts));
    const get = t => parts.find(p => p.type === t).value;
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    const d = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
    d.setUTCDate(d.getUTCDate() - ((wd + 6) % 7));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  // ---- V1.4 每日结算（契约 V1.4 §E1/E4）：每天 00:00 一结，登录时补算未结的天。
  // 口径：收入 = 当天流水里已实现的钞票（collect/offline/minigame/event/task_claim 正向合计）；
  // 工资按派工店当日收入算（collect ref_id 为具体店直接归属，'all'/offline 按当前 eps 占比分摊）；
  // 租金 = 总收入 ×5%；利润 = 收入 − 进货 − 已付工资 − 租金；税 = 利润>0 时利润 × 税率（免税卡当天为 0）。
  // 亏损按结算后钞票 < 0：连续 2 天黄预警、3 天红预警、第 4 天清算（新手保护：建档 7 天内或商场 ≤3 级只预警不清算）。
  // 清算：卖等级最低店（并列取累计升级投入最低）按 50% 变现、商场等级 −5；只剩 1 家仍不够 → 重置 Lv.1 + 50,000 扶持金。
  // 破产保护卡：免一次清算且亏损天数清零（钞票置 0）。每天只写一行 game_settlements（day_key 幂等）+ 一行 settlement 流水。
  function runDailySettlement(userId) {
    const p0 = q.profile.get(userId);
    if (!p0) return;
    const today = dayKey(now());
    const last = q.lastSettlement.get(userId).d;
    let startDay = dayKey(p0.created_at);
    if (last && nextDayKey(last) > startDay) startDay = nextDayKey(last);
    let prevLoss = 0;
    if (last) {
      const lr = q.settlementOne.get(userId, last);
      if (lr) prevLoss = lr.loss_days;
    }
    let day = startDay;
    while (day < today) {
      prevLoss = settleOneDay(userId, day, prevLoss);
      day = nextDayKey(day);
    }
  }
  function settleOneDay(userId, day, prevLoss) {
    const s = CFG.settlement;
    const p = q.profile.get(userId);
    const start = dayStartMs(day), end = dayStartMs(nextDayKey(day));
    const econ = loadEconomy(userId);
    const epsMap = Object.fromEntries(econ.epsByShop.map(e => [e.shop_key, e.eps]));
    const totalEps = econ.epsTotal;
    // 当天各店收入（collect/offline 流水；'all'/offline 按 eps 占比分摊到各店）
    const shopIncome = {};
    for (const r of q.incomeByShopDay.all(userId, start, end)) {
      const key = r.shop_key;
      if (key && epsMap[key] != null) {
        shopIncome[key] = (shopIncome[key] || 0) + r.n;
      } else if (key === 'all' || key == null) {
        if (totalEps > 0) {
          for (const [k, eps] of Object.entries(epsMap)) shopIncome[k] = (shopIncome[k] || 0) + r.n * eps / totalEps;
        }
      }
      // 已卖掉的店：只计总收入，不进工资基数
    }
    const totalIncome = q.incomeTotalDay.get(userId, start, end).n;
    const restockCost = q.restockCostDay.get(userId, start, end).n;
    const mallLevel = mallLevelOf(userId);
    // 工资：当日派工、非休假、当天新派的不扣；按获得顺序付，付不起的休假（不欠账）
    const wagesDue = [];
    for (const r of q.staff.all(userId).filter(x => x.assigned_shop_key)) {
      if (r.on_leave) continue;
      const def = staffDef(r.staff_key);
      const t = def && tierDef(def.tier);
      if (!t) continue;
      if (r.assigned_at && r.assigned_at >= start) continue;
      wagesDue.push({staff_key: r.staff_key, wage: (shopIncome[r.assigned_shop_key] || 0) * CFG.wageRate * r.star * t.wageCoef});
    }
    const rent = totalIncome * s.rentRate;
    let paidWages = 0;
    const onLeave = [];
    let avail = p.cash - rent;
    for (const w of wagesDue) {
      if (avail >= w.wage) { avail -= w.wage; paidWages += w.wage; }
      else {
        q.updStaffLeave.run(1, w.wage, userId, w.staff_key);
        onLeave.push({staff_key: w.staff_key, wage: w.wage});
      }
    }
    const profit = totalIncome - restockCost - paidWages - rent;
    let tax = profit > 0 ? profit * taxRate(mallLevel) : 0;
    if (hasTaxFree(userId, day)) tax = 0;
    let cashAfter = p.cash - rent - paidWages - tax;
    // 派驻等级：当日仍在岗的派工 +1（封顶 50），当天新派的不涨
    for (const r of q.staff.all(userId).filter(x => x.assigned_shop_key && !x.on_leave)) {
      if (r.assigned_at && r.assigned_at >= start) continue;
      q.updStaffDispatch.run(Math.min(CFG.dispatchLevelMax, (r.dispatch_level || 0) + 1), userId, r.staff_key);
    }
    let lossDays = cashAfter < 0 ? prevLoss + 1 : 0;
    let status = 'settled';
    if (lossDays === s.lossWarnYellowDays) status = 'warn_yellow';
    else if (lossDays >= s.lossWarnRedDays) status = 'warn_red';
    const detail = {
      income_by_shop: shopIncome, total_income: totalIncome, restock_cost: restockCost,
      wages_paid: paidWages, wages_due: wagesDue, on_leave: onLeave,
      rent, tax, profit, liquidated: [], protected: false, reset: false,
    };
    const newbie = (now() - p.created_at < s.newbieDays * 86400 * 1000) || mallLevel <= s.newbieMallLevel;
    if (lossDays >= s.lossLiquidateDays && !newbie) {
      let shops = q.shops.all(userId);
      while (cashAfter < 0 && shops.length > 1) {
        const prot = activeBoost(userId, 'protection');
        if (prot) {
          q.delBoost.run(prot.id);
          cashAfter = 0; lossDays = 0; status = 'protected'; detail.protected = true;
          break;
        }
        shops.sort((a, b) => (a.level - b.level) || ((a.total_upgrade_spent || 0) - (b.total_upgrade_spent || 0)));
        const victim = shops[0];
        const sale = (victim.total_upgrade_spent || 0) * s.liquidationRate;
        cashAfter += sale;
        q.delShop.run(userId, victim.shop_key);
        q.delShopItems.run(userId, victim.shop_key);
        q.delStock.run(userId, victim.shop_key);
        q.unassignShopStaff.run(userId, victim.shop_key);
        detail.liquidated.push({shop_key: victim.shop_key, level: victim.level, sale});
        q.updMallLevel.run(Math.max(1, mallLevelOf(userId) - s.liquidationMallPenalty), userId);
        shops = q.shops.all(userId);
      }
      if (cashAfter < 0 && shops.length <= 1) {
        const prot = activeBoost(userId, 'protection');
        if (prot) {
          // 只有最后一家店也要先耗保护卡：免这次清算、亏损天数清零，不重置
          q.delBoost.run(prot.id);
          cashAfter = 0; lossDays = 0; status = 'protected'; detail.protected = true;
        } else {
          for (const sh of shops) {
            q.delShop.run(userId, sh.shop_key);
            q.delShopItems.run(userId, sh.shop_key);
            q.delStock.run(userId, sh.shop_key);
            q.unassignShopStaff.run(userId, sh.shop_key);
          }
          q.insShop.run(userId, 'fastfood', 1, now(), 0, now());
          q.updMallLevel.run(1, userId);
          cashAfter = s.resetSupportCash;
          lossDays = 0; status = 'reset'; detail.reset = true;
        }
      } else if (detail.liquidated.length) {
        status = 'liquidated';
        if (cashAfter >= 0) lossDays = 0;
      }
    }
    const cashBefore = p.cash;
    q.updCash.run(cashAfter, userId);
    const delta = cashAfter - cashBefore;
    if (delta !== 0) q.insLedger.run(userId, delta, 0, 0, 0, 'settlement', day, `settlement:${userId}:${day}`, now());
    else recordLedger(userId, 'settlement', day, `settlement:${userId}:${day}`);
    q.insSettlement.run(userId, day, totalIncome, restockCost, paidWages, rent, tax, profit, cashAfter, lossDays, status, JSON.stringify(detail), now());
    return lossDays;
  }
  // ---- V1.4 年卡自动进货（NQ-08）：年卡生效 + 开关开着时，框架店货架不满就用免费次数补满 12h。
  // 按实际补的箱数收费（基础每分钟收益 ×720×60%×箱数/4）；免费次数用完或钞票不够就静默跳过；30 分钟内只补一次。
  function maybeAutoRestock(userId) {
    const p = q.profile.get(userId);
    if (!p || !p.auto_restock_on) return;
    if (!activeCards(p).yearly) return;
    if (p.auto_restock_at && now() - p.auto_restock_at < CFG.restockRecoverMin * 60 * 1000) return;
    const econ = loadEconomy(userId);
    const epsMap = Object.fromEntries(econ.epsByShop.map(e => [e.shop_key, e.eps]));
    let did = false;
    for (const shopKey of CFG.stockFrameworkShops) {
      const shop = q.shop.get(userId, shopKey);
      if (!shop) continue;
      const stock = getStock(userId, shopKey);
      if (stock.stock_hours >= CFG.shelfFullHours) continue;
      const boxes = Math.ceil((CFG.shelfFullHours - stock.stock_hours) / CFG.boxHours);
      // 按实际补进的小时数收费（已裁决：按小时，不按箱数；余 2h 补 10h 收 10/12 满价，不是 4 箱满价）
      const hoursAdded = Math.min(CFG.shelfFullHours - stock.stock_hours, boxes * CFG.boxHours);
      const perMin = (epsMap[shopKey] || 0) * 60;
      const cost = Math.ceil(perMin * CFG.restockCostMin * CFG.restockCostRate * (hoursAdded / CFG.shelfFullHours));
      const cur = q.profile.get(userId);
      if (cur.cash < cost) continue;
      try { consumeRestock(userId); } catch { continue; }
      const p2 = applyDelta(q.profile.get(userId), {cash: -cost}, 'restock', `auto:${shopKey}`, `auto-restock:${userId}:${shopKey}:${now()}`);
      setStock(userId, shopKey, CFG.shelfFullHours, now());
      void p2;
      did = true;
    }
    if (did) q.updAutoRestock.run(1, now(), userId);
  }
  const pubProfile = p => ({
    user_id: p.user_id, level: p.level, exp: p.exp, cash: p.cash, diamond: p.diamond, vb: p.vb,
    total_earned: p.total_earned || 0,
    gender: p.gender || null, display_name: p.display_name || null,
    reputation_total: p.reputation_total, reputation_avail: p.reputation_avail,
    outfit_id: p.outfit_id, avatar_id: p.avatar_id || 'protagonist', cards: cardsOf(p),
    music_on: !!p.music_on, sfx_on: !!p.sfx_on, auto_restock_on: !!p.auto_restock_on, last_seen_at: p.last_seen_at,
  });
  const balancesOf = p => ({cash: p.cash, diamond: p.diamond, vb: p.vb});
  // 商城三币余额（商城新增 V1，2026-12-02）：三种币都是材料（game_materials），不是 profile 列。
  // 前端读的键是 war_coin / guild_coin / banquet_coin（见 store.js）；会馆币的材料键是 club_coin，
  // 这里把 club_coin 映射成前端要的 guild_coin 键。0 余额也返回，前端余额栏直接读。
  function shopCoinBalances(userId) {
    const n = k => { const r = q.material.get(userId, k); return r ? r.count : 0; };
    return {war_coin: n('war_coin'), guild_coin: n('club_coin'), banquet_coin: n('banquet_coin'), train_coin: n('train_coin')}; // Q4：培训币进商城余额回显（特训券商城用）
  }
  // 商城限购周期键（商城新增 V1，迁移 089）：日限购 d:YYYY-MM-DD、周限购 w:本周周一 day_key、月限购 m:YYYY-MM（上海时间）。
  function shopPeriodKey(period, ts) {
    if (period === 'weekly') return 'w:' + weekStartKey(ts);
    if (period === 'monthly') return 'm:' + dayKey(ts).slice(0, 7);
    return 'd:' + dayKey(ts);
  }

  // ---- 收益 ----
  function shopCfg(key) {
    const c = CFG.shops[key];
    if (!c) fail(400, 'BAD_SHOP', '店铺不存在');
    return c;
  }
  // 分段成长倍率（契约 V1.4 §D / OQ-17）：从 k 级升到 k+1 级那一步的倍率由 k 决定——
  // k≤99 按 +10%，100≤k≤499 按 +5%，k≥500 按 +2%。即 mult(L) = 1.1^min(L−1,99) × 1.05^min(max(L−100,0),400) × 1.02^max(L−500,0)。
  function growthMultiplier(level) {
    let mult = 1;
    let step = 1; // 当前段的第一步台阶 k（从 k 级升到 k+1 级）
    for (const seg of CFG.shopGrowthSegments) {
      const lastStep = seg.until == null ? Infinity : seg.until;
      const steps = Math.min(Math.max(level - step, 0), lastStep - step + 1);
      if (steps > 0) mult *= Math.pow(1 + seg.rate, steps);
      step = lastStep + 1;
      if (level <= lastStep) break;
    }
    return mult;
  }
  // 收益 = 基础（分段等级成长）× (1 + 全部百分比加成)。加成相加、不连乘，总额封顶 +300%（CFG.bonusCap，建议值）：
  // 设备加成（每级 +20%/3）+ 派工两技能（伙伴 V2 §二；时光 V3 §7：委派改名“委任”，键名 delegate 不变）：委任 = 资质 × 星级 × 0.02% × 委任等级（已派驻的人才，全店都吃）；
  // 打理 = 资质 × 星级 × 0.01% × 打理等级（只加派驻的那家店）；休假伙伴两项都不加。旧“对口全额/不对口一半”口径随两技能作废。
  // 每日收益加成上限（资质 × 星级 × 店等级 × 1,000 钞票/天）按费率折算进 eps：上限 ÷ 86400 秒，逐人每店封顶（委任+打理合计封顶）。
  // 年卡离线 +20% 与收益 ×2 都不进这个池：离线结算时单独乘系数，见 settleIncome；进货成本按本函数的基础收益算（OQ-16）。
  // 时光 V3 §5：店铺收入 = (基础每级收入 × 店铺等级 + 人才总能力/1000) × (1 + 其他加成)；人才总能力 = 所有已获得人才的能力值之和
  // （abilityOf，含差旅 24h 临时加成——能力值以 abilityOf 为准，V3 引的公式是摘要，未列临时项）。
  // “基础每级收入 × 店铺等级”在我们实现里就是现行分段成长底数 baseCashPerMin × growthMultiplier(level)（§D 分段倍率，
  // 10%/5%/2% 三段——V3 公式是原文游戏的线性口径，本批只按 §2.1“epsOf 里加人才总能力加成”做加法，不把成长曲线改线性；
  // 改曲线会动全部收入与 770 天锚点，另批定）。
  // 人才项单位是每分钟（与 baseCashPerMin 同单位），进 (1+bonus) 乘数里：base = (底数 + totalAbility/1000) / 60（每秒）。
  // 拓展等级（时光 V3 §12/§2.2，2.5 批）：店铺等级上限 = 50 × (拓展等级 + 1)；拓展费用按升前等级查表（表内按表，表外每次 +30）。
  function shopExpandCost(expandLevel) {
    const t = CFG.shopExpand.costTable;
    return expandLevel < t.length ? t[expandLevel] : t[t.length - 1] + CFG.shopExpand.costStepAfterTable * (expandLevel - t.length + 1);
  }
  // 拓展门槛（用户 2026-12-04 定：店铺等级无上限）：店铺等级到 50 × (拓展等级 + 1) 才可拓展；
  // 这只是“什么时候能拓展”，不再卡店铺升级（shopUpgrade 已拆掉上限门）。
  function shopLevelCap(expandLevel) { return CFG.shopExpand.levelsPerExpand * (expandLevel + 1); }
  function shopOrderMultiplier(shopKey) { // 店序 = CFG.shops 键顺序 1–20：1–6 ×1、7–13 ×1.5、14–20 ×2
    const idx = Object.keys(CFG.shops).indexOf(shopKey) + 1;
    for (const [max, mult] of CFG.shopExpand.orderMultipliers) if (idx <= max) return mult;
    return 1;
  }
  function shopExpandBonusFrac(shopRow) { // 进 (1+B) 池：拓展等级 × 5% × 店序倍率
    return (shopRow.expand_level || 0) * CFG.shopExpand.bonusPerLevel * shopOrderMultiplier(shopRow.shop_key);
  }
  function epsOf(shopRow, itemsByShop, staffByShop, dispatchedStaff, completedSeries, artistShopBonusFrac = 0, guildBonusFrac = 0, banquetBonusFrac = 0, mallBonusFrac = 0, totalAbility = 0) {
    const cfg = CFG.shops[shopRow.shop_key];
    const base = (cfg.baseCashPerMin * growthMultiplier(shopRow.level) + totalAbility / 1000) / 60;
    const itemLv = (itemsByShop[shopRow.shop_key] || []).reduce((s, r) => s + r.level, 0);
    let bonus = itemLv * CFG.itemBonusPerLevel;
    const assignedKeys = new Set(((staffByShop[shopRow.shop_key] || []).filter(s => !s.on_leave)).map(s => s.staff_key));
    for (const s of (dispatchedStaff || []).filter(x => !x.on_leave)) {
      const def = CFG.staff.find(x => x.key === s.staff_key);
      if (!def) continue;
      const t = CFG.talentTiers[def.tier];
      if (!t) continue;
      const delegateFrac = t.aptitude * s.star * CFG.staffDelegateRate * (s.skill_delegate || 1);
      const manageFrac = assignedKeys.has(s.staff_key) ? t.aptitude * s.star * CFG.staffManageRate * (s.skill_manage || 1) : 0;
      const capRate = (t.aptitude * s.star * shopRow.level * 1000) / 86400;
      // 系列集齐加成（系列 V1.2 §五）：该系集齐后，该系每人专精加成 ×(1+seriesBonusRate)，进 +300% 池
      const seriesMult = def.series && completedSeries && completedSeries.has(def.series) ? 1 + CFG.seriesBonusRate : 1;
      bonus += Math.min(delegateFrac + manageFrac, capRate / base) * seriesMult;
    }
    // 艺人店铺加成（§C2/§J 影视城落地）：全部已拥有艺人的 shopBonusPct 相加进 +300% 池（与派工/设备加成相加、不连乘）
    // 会馆派遣加成（Guild V1.2 §九）：管理层人才能力值 / 40,000 % 求和，同样进 +300% 池（超了不溢出）。
    // 宴会加成（Banquet V3 §二）：自己进行中宴会的档位加成（+5%/+8%/+15%/+20%），同样进 +300% 池；6 小时窗口外为 0。
    // 商场加成（商场升级 V1 §2.4，主聊 2026-12-02 22:23 定进 eps）：商场等级 ×1%，同样进 +300% 池；Lv.1 +1%，Lv.100 +100%。
    // 拓展加成（时光 V3 §12/§2.2，2.5 批）：拓展等级 ×5% × 店序倍率，同样进 +300% 池（超了不溢出）。
    bonus += shopExpandBonusFrac(shopRow);
    bonus += artistShopBonusFrac + guildBonusFrac + banquetBonusFrac + mallBonusFrac;
    bonus = Math.min(bonus, CFG.bonusCap);
    // 第三技能①本店精通（设计 V1.1 §三）：派驻本店的①类人才，每级 +2% 本店收入，单独乘项、不进 +300% 池；同店多人加算（等级之和 ×2%）。
    let special1Levels = 0;
    for (const x of (dispatchedStaff || []).filter(y => !y.on_leave && y.assigned_shop_key === shopRow.shop_key)) {
      const d = CFG.staff.find(z => z.key === x.staff_key);
      if (d && d.special && d.special.type === 1) special1Levels += x.skill_special || 1;
    }
    return base * (1 + bonus) * (1 + CFG.specialSkill.shopMasteryPerLevel * special1Levels);
  }
  // 能力值（人才升级 V1 §五 + 伙伴 V2 §六）：(派驻等级 + 星级) × 1,000 + 人才等级 × 10 + 晋升次数 × 500 + 服装 + 缘分；
  // 服装/缘分系统未落地（伙伴 V2 §三/§四），两项暂 0，系统落地后接真值。人才等级/晋升的升级口随人才升级 V1 另批，本批只落公式。
  function abilityOf(r, bonds) {
    const base = ((r.dispatch_level || 0) + (r.star || 1)) * 1000;
    const talentBonus = (r.talent_level || 1) * 10;
    const promoBonus = (r.promotions || 0) * 500;
    const outfitBonus = 0;
    const bonusAbility = r.bonus_ability || 0; // 第三批 Q4：特训室潜能课永久 +500/次（迁移 113）
    // 羁绊加成（时光第二批 2.3）：bonds 是 staff_key → {level, type}（bondBonusMap 每口预取一次）；
    // 固定 +100×级，百分比 +1%×级×基础能力（向下取整）；未传 bonds 或该人才无羁绊艺人时为 0。
    const _b = bonds && bonds.get(r.staff_key);
    const affinityBonus = _b ? bondBonusValue(base, _b.level, _b.type) : 0;
    // 差旅人才能力城临时加成（V3 §3.2）：24 小时内有效，过期即 0（不进永久能力值；考试组队用纯公式，不走这里）。
    const tempBonus = (r.temp_ability && r.temp_ability_expires_at && r.temp_ability_expires_at > now()) ? r.temp_ability : 0;
    return {value: base + talentBonus + promoBonus + outfitBonus + affinityBonus + tempBonus + bonusAbility,
      breakdown: {base, talent_level: talentBonus, promotions: promoBonus, outfit: outfitBonus, affinity: affinityBonus, temp: tempBonus, bonus_ability: bonusAbility}};
  }
  // 羁绊加成值：固定 +100×级；百分比 +1%×级×基础能力（向下取整）。
  function bondBonusValue(base, level, type) {
    return type === 'percent' ? Math.floor(base * level / 100) : CFG.bond.fixedBonusPerLevel * level;
  }
  // 羁绊加成表：一次查出该玩家全部艺人的 bond_level，算成 staff_key → {artist_key, level, type}。
  function bondBonusMap(userId) {
    const m = new Map();
    for (const r of q.artistBondLevels.all(userId)) {
      const b = CFG.bonds[r.artist_key]; if (!b) continue;
      m.set(b.staff_key, {artist_key: r.artist_key, level: r.bond_level || 1, type: b.skill_type});
    }
    return m;
  }
  function loadEconomy(userId) {
    const shops = q.shops.all(userId);
    const itemsByShop = {};
    for (const r of q.items.all(userId)) (itemsByShop[r.shop_key] = itemsByShop[r.shop_key] || []).push(r);
    const staffByShop = {};
    const dispatchedStaff = [];
    // 人才总能力（时光 V3 §5）= 所有已获得人才的能力值之和——含未派驻与休假中的（“已获得”只看拥有，不看派驻/休假状态）；
    // 每家店的基础里都加 totalAbility/1000（每分钟），见 epsOf。
    const allStaff = q.staff.all(userId);
    const bonds = bondBonusMap(userId);
    const totalAbility = allStaff.reduce((s, r) => s + abilityOf(r, bonds).value, 0);
    for (const r of allStaff) {
      if (r.assigned_shop_key) { (staffByShop[r.assigned_shop_key] = staffByShop[r.assigned_shop_key] || []).push(r); dispatchedStaff.push(r); }
    }
    const completedSeries = new Set(q.seriesCompleted.all(userId).map(r => r.series_id));
    const artistBonus = artistShopBonusFrac(userId);
    // 会馆派遣加成（Guild V1.2 §九）：管理层 % 总和（能力值 / 40,000 %），进 +300% 池；未加会馆为 0。
    const myGuild = myGuildRow(userId);
    const guildBonusFrac = myGuild ? guildDispatchBonusPct(myGuild.guild_id) / 100 : 0;
    // 宴会加成（Banquet V3 §二）：自己进行中宴会的档位加成（+5%/+8%/+15%/+20%），进 +300% 池；无进行中宴会为 0。
    const banquetBonusFrac = banquetActiveBonusPct(userId) / 100;
    // 商场加成（商场升级 V1 §2.4，主聊 2026-12-02 22:23 定进 eps）：商场等级 ×1%（Lv.1 +1%），进 +300% 池，与宴会/会馆加成相加、不连乘。
    // 注意：这里只读不建行（q.mallOne.get，缺行当 1 级）——loadEconomy 是热路径读口，建行会改写 game_mall 的存在性：
    // settleOneDay 的新人保护看 mallLevel（≤3 级免清算），测试用 INSERT OR IGNORE 置 5 级的前提就是行还不存在；用 mallLevelOf/getMall 在此建行会把新人保护误触发（2026-12-02 清算测试实测：行被提前建出 → mall 1 级 → 免清算 → warn_red）。
    const mallRow = q.mallOne.get(userId);
    const mallBonusFrac = ((mallRow && mallRow.mall_level) || 1) / 100;
    const epsByShop = shops.map(s => ({shop_key: s.shop_key, eps: epsOf(s, itemsByShop, staffByShop, dispatchedStaff, completedSeries, artistBonus, guildBonusFrac, banquetBonusFrac, mallBonusFrac, totalAbility)}));
    const epsTotal = epsByShop.reduce((a, b) => a + b.eps, 0);
    // 工厂收入进总收入（2026-12-02 用户定）：工厂产量 2/秒 × 级别加进玩家每秒总收入，
    // 和店铺收入一起算总 eps，只走主界面一个一键收取。epsTotal 仍是纯店铺口径——
    // 身份赚速门（identityInfo/手动升级口）、离线结算、商场升级费、榜单都吃它，
    // 工厂收入进这些口径会冲垮校准（0.17/秒 → 2.17/秒直接越过多级赚速门），所以不动；
    // 只有玩家实际总收入（totalEps）与主界面收取含工厂。工厂行不存在时建一行（1 级起产）。
    const factoryEps = factoryIncomePerSec(ensureFactory(userId).level);
    return {shops, epsByShop, epsTotal, factoryEps, totalEps: epsTotal + factoryEps, totalAbility, talentBonusPerMin: totalAbility / 1000};
  }
  // 卡特权读取：双卡并行，各取生效卡里最大的（离线上限 / 双倍次数 / 气泡上限均取两卡中高的）。
  // 未配置或无卡时回落到基础值。离线 +20% 不走这里（它是离线结算时单独乘的系数，见 settleIncome）。
  function cardPerk(userId, key, fallback) {
    const p = q.profile.get(userId);
    if (!p) return fallback;
    const active = activeCards(p);
    let v = fallback;
    for (const [type, on] of [['monthly', active.monthly], ['yearly', active.yearly]]) {
      if (!on) continue;
      const card = CFG.cards.find(c => (c.sku === 'card_monthly' ? 'monthly' : 'yearly') === type);
      if (card && card.perks && card.perks[key] != null) v = Math.max(v, card.perks[key]);
    }
    return v;
  }
  // 在线累积：按流逝时间补气泡，上限为该店若干小时产出（基础 2h，持卡特权可改）。
  // 自动入账（用户 2026-12-03 定：游戏里不许有手动收钱——收入每秒自动进钞票，不再经过“攒起来等收”的池子）。
  // 统一懒结算：每次游戏接口调用（gameAuth）按 [last_seen_at, now] 把总收入/秒（店铺 + 工厂）结进钞票；
  // 在线/离线同一口径，只是窗口长短不同、离线按卡封顶（无卡 6h / 月卡 12h / 年卡 24h；双卡分段算，见下）。
  // 年卡离线 +20% 不进店铺每秒收益：每段收益 = 段内时长 × eps × 离线系数，
  // 离线系数 = 1 + 月卡加成 + 年卡加成（卡方案 V1.1 §3；当前月卡 0、年卡 +20%，双卡同开仍 +20%）。
  // 旧气泡迁移：首次结算把各店残留 accrued_cash + 工厂待收（按 last_collect_at 现算，2h 封顶）一次性并入钞票、
  // 池子清零；此后 accrued_cash 恒为 0（state() 仍返 0 字段供过渡期前端读）。
  // 流水：一户一天一行 'auto_credit'（按上海 day_key upsert，ref 为空，日结按 eps 占比分摊到各店）；
  // 小于 1 秒的窗口不结算（毫秒抖动不产生流水）；到账即 bump 收钱任务（collect_3 / guild_collect 各 +1，
  // 任务本身保留，触发从“点收钱”改成“收入到账”，否则每日宝箱会因 collect_3 永远完不成而断掉；
  // bump 节流（主聊 2026-12-03 定，10 分钟桶 takeCollectBump）：两次 bump 之间至少隔 bumpBucketMs，
  // 防每次读路径结算连点刷任务）。
  // 无档案时不建档、不结算（返回空明细），由调用方照常建档。
  // 收钱任务节流（主聊 2026-12-03 定，10 分钟桶）：每次读路径都结算，bump 不能跟结算走；
  // 同一玩家两次 bump 之间至少隔 CFG.autoCredit.bumpBucketMs，目标 3/5 不变。
  // settleIncome（到账）和 collect()（空收的 guild 补记）共用这个桶，防连点刷任务。
  // 首次 bump 不限（bump_at 默认为 0）。返回 true 表示本次占到了桶、已把 bump_at 抬到 t。
  function takeCollectBump(userId, t) {
    const row = q.profile.get(userId);
    if (!row) return false;
    if (t - (row.auto_credit_bump_at || 0) < CFG.autoCredit.bumpBucketMs) return false;
    q.updBumpAt.run(t, userId);
    return true;
  }

  function settleIncome(userId) {
    const p = q.profile.get(userId);
    const empty = {hours_settled: 0, cash: 0, segments: [], per_shop: [], migrated_cash: 0};
    if (!p) return empty;
    const t0 = p.last_seen_at, t1 = now();
    if (t1 - t0 < 1000) return empty;
    const offlineBonus = type => (CFG.cards.find(c => c.sku === (type === 'monthly' ? 'card_monthly' : 'card_yearly')) || {}).perks?.offlineBonus || 0;
    const econ = loadEconomy(p.user_id);
    if (econ.epsTotal <= 0) {
      q.updProfile.run(p.level, p.exp, p.cash, p.diamond, p.vb, p.reputation_total, p.reputation_avail, p.monthly_expires_at, p.yearly_expires_at, t1, p.user_id);
      return empty;
    }
    const capSec = type => (CFG.offlineCaps[type] || CFG.offlineCaps.none) * 3600;
    // 切段（单位统一为秒）：过期时刻落在窗口内的才切；段内无过期点，故整段卡状态一致
    const bounds = [p.monthly_expires_at, p.yearly_expires_at].filter(t => t && t > t0 && t < t1).sort((a, b) => a - b);
    const cuts = [t0, ...bounds, t1];
    const segments = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      if (b <= a) continue;
      const yearlyActive = !!(p.yearly_expires_at && a < p.yearly_expires_at);
      const monthlyActive = !!(p.monthly_expires_at && a < p.monthly_expires_at);
      const segment = yearlyActive ? 'yearly' : monthlyActive ? 'monthly' : 'none';
      const mult = 1 + (yearlyActive ? offlineBonus('yearly') : 0) + (monthlyActive ? offlineBonus('monthly') : 0);
      segments.push({segment, seconds: (b - a) / 1000, capSec: capSec(segment), mult, startMs: a});
    }
    const epsFor = shopKey => shopKey === CFG.factory.key ? econ.factoryEps : (econ.epsByShop.find(e => e.shop_key === shopKey)?.eps || 0);
    // 收益 ×2 加速卡：只对与卡有效期重叠的时段双倍（OQ-16：与年卡 +20% 叠乘 ×2.4）。
    // 进货框架店：可卖秒数不超货架余量（stock_hours × 3600），卖掉的部分从货架扣。
    const x2Rows = q.boostsByKey.all(p.user_id, 'income_x2');
    const x2OverlapSec = (aMs, bMs) => {
      let s = 0;
      for (const r of x2Rows) {
        const bs = r.created_at, be = r.expires_at || Infinity;
        s += Math.max(0, Math.min(bMs, be) - Math.max(aMs, bs)) / 1000;
      }
      return s;
    };
    const segCash = segments.map(() => 0);
    const settledByShop = {};
    const entries = [...econ.epsByShop.map(e => e.shop_key), CFG.factory.key];
    const perShop = entries.map((shop_key) => {
      // 每家店先把各段精确收益加总再取整（一段一取整会在毫秒边界丢 1 钞票）
      let exact = 0, settledSec = 0;
      const stockCapSec = isStockShop(shop_key) ? getStock(p.user_id, shop_key).stock_hours * 3600 : Infinity;
      segments.forEach((s, i) => {
        const segSec = Math.min(s.seconds, s.capSec);
        const take = Math.min(segSec, Math.max(0, stockCapSec - settledSec));
        if (take <= 0) return;
        const overlap = x2OverlapSec(s.startMs, s.startMs + take * 1000);
        // 收益×2 只翻店铺收入（旧口径：accrueShops/settleOffline 都只对店铺用 incomeMult，工厂从来不翻倍）；
        // 年卡 +20% 的段 mult 对工厂照常（总 eps 口径）。
        const c = take * epsFor(shop_key) * s.mult + (shop_key === CFG.factory.key ? 0 : overlap * epsFor(shop_key) * s.mult);
        exact += c; segCash[i] += c; settledSec += take;
      });
      settledByShop[shop_key] = settledSec;
      return {shop_key, cash: Math.floor(exact)};
    });
    for (const [k, sec] of Object.entries(settledByShop)) {
      if (sec > 0 && isStockShop(k)) {
        const st = getStock(p.user_id, k);
        setStock(p.user_id, k, st.stock_hours - sec / 3600, t1);
      }
    }
    // 旧气泡迁移（只在残留 > 0 时写店行；此后恒为 0，不再碰店行）
    let migratedCash = 0;
    for (const s of q.shops.all(p.user_id)) {
      if (s.accrued_cash > 0) {
        migratedCash += s.accrued_cash;
        q.updShop.run(s.level, 0, t1, p.user_id, s.shop_key);
      }
    }
    // 工厂待收只迁窗口起点 t0 之前的部分（[last_collect_at, t0]，2h 封顶）：[t0, t1] 的工厂收入已在上面
    // 按总 eps 结过，再迁就重复发了。迁完把 last_collect_at 抬到 t1，此后恒为 0。
    const f = ensureFactory(p.user_id);
    if (f.last_collect_at < t0) {
      const fSecs = Math.min(Math.max(0, (t0 - f.last_collect_at) / 1000), CFG.factory.bubbleCapSec);
      const fCash = Math.floor(factoryIncomePerSec(f.level) * fSecs);
      if (fCash > 0) migratedCash += fCash;
    }
    // 标记必须每结一次就抬到 t1：只在迁移触发时才抬，下一次结算会把 [last_collect_at, t0]
    //（上次窗口已结过的工厂收入）再迁一遍、双算。实测：1s + 4s 两次结算多出 2 钞（第二次迁移 2）。
    q.updFactoryCollect.run(t1, t1, p.user_id, f.factory_key);
    const totalCash = perShop.reduce((a, b) => a + b.cash, 0) + migratedCash;
    const detail = {
      hours_settled: Math.round(segments.reduce((a, s) => a + Math.min(s.seconds, s.capSec), 0) / 3600 * 100) / 100,
      cash: totalCash,
      segments: segments.map((s, i) => ({segment: s.segment, hours_settled: Math.round(Math.min(s.seconds, s.capSec) / 3600 * 100) / 100, cash: Math.floor(segCash[i])})),
      per_shop: perShop,
      migrated_cash: migratedCash,
    };
    // 入账 + 更新 last_seen_at
    const np = {...p, cash: p.cash + totalCash, last_seen_at: t1};
    q.updProfile.run(np.level, np.exp, np.cash, np.diamond, np.vb, np.reputation_total, np.reputation_avail, np.monthly_expires_at, np.yearly_expires_at, t1, p.user_id);
    if (totalCash > 0) {
      q.upsertAutoCreditLedger.run(p.user_id, totalCash, 0, 0, 0, 'auto_credit', null, `auto_credit:${p.user_id}:${dayKey(t1)}`, t1, null);
      addEarned(p.user_id, totalCash);
      // 收钱任务节流（10 分钟桶）：桶没到不 bump，防读路径连点刷任务。
      if (takeCollectBump(p.user_id, t1)) {
        bumpDaily(p.user_id, 'collect_3');
        advanceGuildTask(p.user_id, 'guild_collect', 1);
      }
    }
    return detail;
  }

  // ---- 货币 / 材料 / 经验 ----
  // 任何增减都在调用方事务内完成并写流水。铁律：非管理端调用时 vb / diamond 增量必须 <= 0。
  function applyDelta(p, d, reason, refId, idemKey, {admin = false, note = null} = {}) {
    const dg = d.cash || 0, dd = d.diamond || 0, dv = d.vb || 0, dr = d.reputation || 0;
    if (!admin && (dv > 0 || dd > 0)) fail(403, 'GAME_CURRENCY_FORBIDDEN', '玩家端接口不能增加 VB 或钻石');
    const ng = p.cash + dg, nd = p.diamond + dd, nv = p.vb + dv;
    const nt = p.reputation_total + dr, na = p.reputation_avail + dr;
    if (ng < 0) fail(400, 'INSUFFICIENT_CASH', '钞票不足');
    if (nd < 0) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
    if (nv < 0) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
    if (na < 0) fail(400, 'INSUFFICIENT_REPUTATION', '口碑不足');
    q.updProfile.run(p.level, p.exp, ng, nd, nv, nt, na, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, p.user_id);
    q.insLedger.run(p.user_id, dg, dd, dv, dr, reason, refId || null, idemKey, now(), note == null ? null : String(note).slice(0, 200));
    return {...p, cash: ng, diamond: nd, vb: nv, reputation_total: nt, reputation_avail: na};
  }
  // 无货币变动的写操作也记一行零流水，作用是持久化幂等键（writeOp 靠它识别重放）。
  function recordLedger(userId, reason, refId, idemKey, note = null) {
    q.insLedger.run(userId, 0, 0, 0, 0, reason, refId || null, idemKey, now(), note == null ? null : String(note).slice(0, 200));
  }
  function addMaterial(userId, key, count) {
    const row = q.material.get(userId, key);
    const n = (row ? row.count : 0) + count;
    if (n < 0) fail(400, 'INSUFFICIENT_MATERIAL', '材料不足');
    q.upsertMaterial.run(userId, key, n);
    return n;
  }
  // 发放一批材料；random_material 按 RANDOM_MATERIAL_POOL 随机落点（每单位独立抽）
  function grantMaterials(userId, materials) {
    for (const [k, c] of Object.entries(materials || {})) {
      if (k === 'random_material') {
        for (let i = 0; i < c; i++) {
          addMaterial(userId, CFG.randomMaterialPool[randomInt(CFG.randomMaterialPool.length)], 1);
        }
      } else {
        addMaterial(userId, k, c);
      }
    }
  }
  // 称号以材料标记存放（material_key = `title:<称号>`，count 1）；展示位置由前端定
  function grantTitle(userId, title) {
    if (title) addMaterial(userId, `title:${title}`, 1);
  }
  // ---- §E8 身份 100 级（契约 V1.4 §E8，已批；用户 2026-12-01 23:24 定扣费规则与赚速门）----
  // 升级费用：升到 level 级那一级的单级费用（expSegments 段价，旧表 ×0.75，用户 2026-12-03 定，就留 ×0.75；
  // 第一种 ×0.8 曾上服、用户 18:1x 定作废回滚）。level 是目标等级：L2 90、L11 180、L31 900、L100 8100。
  function levelCost(level) {
    if (level <= 1) return 0;
    for (const seg of CFG.identityThresholds.expSegments) {
      if (level <= seg.until) return seg.cost;
    }
    return CFG.identityThresholds.expSegments[CFG.identityThresholds.expSegments.length - 1].cost;
  }
  // 下一级解锁（按梯子取最近的解锁行；例：Lv.3→Lv.4 的下一级解锁是 5 级行“生鲜超市 + 自动经营”）
  function nextUnlock(level) {
    const rows = Object.keys(CFG.identityThresholds.unlocks).map(Number).sort((a, b) => a - b);
    for (const r of rows) if (r >= level) return {level: r, text: CFG.identityThresholds.unlocks[r]};
    return null;
  }
  // 赚速门（表②，用户 2026-12-02 认，100% 口径）：升到 L 级的门槛 = (30/60) × 1.1^(L−2) × shops(L−1)。
  // shops(L) = 身份 L 级时已解锁店数（identityShopUnlockLevels 梯子）。门按公式精确值算；
  // income_threshold_next 给前端的是 2 位小数显示值（与表②全表一致，测试逐行核对过）。
  function rateThreshold(level) {
    if (level < 2 || level > CFG.maxLevel) return null;
    // 梯子口径（主聊 2026-12-03 定，契约 §E8）：9 行稀疏梯子 + 行间继承 + 30 级以上恒 43.26，
    // 与前端 EPS_ROWS 对上；L35+ 绝不按公式（公式门 L60 1,384.01 是错的，43.26 是对的）。
    let v = CFG.identityThresholds.rateThresholds[0][1];
    for (const [l, t] of CFG.identityThresholds.rateThresholds) if (l <= level) v = t;
    return v;
  }
  function identityInfo(p) {
    const level = p.level, earned = p.total_earned || 0;
    const eps = loadEconomy(p.user_id).epsTotal; // 当前全店合计每秒收入（含加成后的实际值）
    const eps4 = Math.round(eps * 10000) / 10000;
    if (level >= CFG.maxLevel) {
      return {level, exp: p.exp, total_earned: earned, next_level: null,
        exp_threshold_next: null, exp_gap: 0, income_threshold_next: null, income_gap: 0, income_per_sec: eps4,
        next_unlock: null, unlock_at_level: CFG.identityThresholds.unlocks[level] || null};
    }
    // exp_threshold_next = 下一级的单级费用（扣费制：当前阅历池够费用就升，余数留到下一级）。
    // 双达标：阅历够费用且赚速够门槛才能升；income_gap 是还差的赚速（4 位小数），income_per_sec 是当前赚速。
    const nl = level + 1, cost = levelCost(nl), rate = rateThreshold(nl);
    return {level, exp: p.exp, total_earned: earned, next_level: nl,
      exp_threshold_next: cost, exp_gap: Math.max(0, cost - p.exp),
      income_threshold_next: Math.round(rate * 100) / 100, income_gap: Math.round(Math.max(0, rate - eps) * 10000) / 10000, income_per_sec: eps4,
      next_unlock: nextUnlock(nl), unlock_at_level: CFG.identityThresholds.unlocks[level] || null};
  }
  // 升级双达标（用户 2026-12-01 23:24 定 + 表①② 2026-12-02 认）：阅历够下一级费用且赚速够下一级门槛才能升，
  // 扣掉该级费用，多余留到下一级；一次可连升多级。只满足一项时停在当前级，阅历不扣（等赚速上来再升）。
  // 等级只升不降（直接写库的高等级不受影响）。跨过的等级逐个发解锁奖励：
  // 称号（30 级「百货传奇」/ 100 级「百货传奇·满级」，走 title: 材料）与换装（30 级第 6 套，记 outfit:6 材料）。
  // 累计收入（只记数：收钱 + 离线 + 小游戏 + 事件 + 任务的正向钞票；卖店/结算不计）。
  // 收入门是赚速门（用户 2026-12-01 23:24 定）——入账不触发升级，只累计 total_earned。
  function addEarned(userId, amount) {
    if (!amount || amount <= 0) return;
    q.addEarned.run(amount, userId);
  }
  // 阅历入账（C）2026-12-03 主聊定：两条自动升全拿掉——grantExp 只加阅历，不升；
  // 升级只走 POST /api/game/identity/level-up（玩家自己点才升，与 mock 一致）。
  // 旧 computeLevelUp（双达标连升）与 refreshIdentity（读档自动升）已随 (C) 删除；
  // 手动口的单级双门槛/扣费/称号换装逻辑在 identityLevelUp 里（与旧 computeLevelUp 同规则）。
  function grantExp(p, amount) {
    const exp = p.exp + amount;
    q.updProfile.run(p.level, exp, p.cash, p.diamond, p.vb, p.reputation_total, p.reputation_avail, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, p.user_id);
    return {...p, exp};
  }
  function refreshMainTasks(userId) {
    const p = q.profile.get(userId);
    const shops = Object.fromEntries(q.shops.all(userId).map(s => [s.shop_key, s]));
    const staffN = q.staffCount.get(userId).n;
    const cashTotal = q.cashEarnedTotal.get(userId).n;
    const draws = q.staff.all(userId).filter(s => s.obtained_via === 'draw').length;
    for (const t of CFG.mainTasks) {
      const row = q.task.get(userId, t.key, 'main');
      if (!row || row.status === 'claimed') continue;
      let progress = 0;
      const tg = t.target;
      if (tg.type === 'shop_unlock') progress = shops[tg.shop_key] ? 1 : 0;
      else if (tg.type === 'shop_level') progress = shops[tg.shop_key] ? shops[tg.shop_key].level : 0;
      else if (tg.type === 'level') progress = p.level;
      else if (tg.type === 'staff_count') progress = staffN;
      else if (tg.type === 'minigame_stars') progress = (q.bestStarsByGame.get(userId, tg.game_key) || {}).stars || 0; // 主线三星按款算，任意店都算
      else if (tg.type === 'cash_total') progress = cashTotal;
      else if (tg.type === 'draw_count') progress = draws;
      const target = tg.level || tg.count || tg.stars || tg.amount || 1;
      q.updTask.run(progress, progress >= target ? 'done' : 'active', userId, t.key, 'main');
    }
  }
  function bumpDaily(userId, key, amount = 1) {
    ensureDailyTasks(userId);
    const today = dayKey(now());
    const row = q.task.get(userId, key, today);
    if (!row || row.status === 'claimed') return;
    const def = CFG.dailyTasks.find(t => t.key === key);
    const progress = row.progress + amount;
    q.updTask.run(progress, progress >= def.target ? 'done' : 'active', userId, key, today);
    if (progress >= def.target) maybeGenerateChest(userId);
  }
  // ---- 随机事件 ----
  const pubEvent = r => r ? {id: r.id, event_key: r.event_key, status: r.status, created_at: r.created_at, resolved_at: r.resolved_at, reward: JSON.parse(r.reward_json || '{}')} : null;
  function maybeGenerateEvent(userId) {
    if (q.pendingEvent.get(userId)) return;
    const last = q.lastEvent.get(userId);
    if (last && now() - last.created_at < 30 * 60 * 1000) return; // 冷却 30 分钟
    const p = q.profile.get(userId);
    const todayStart = shanghaiDayStart(now());
    const countsToday = Object.fromEntries(q.eventsToday.all(userId, todayStart).map(r => [r.event_key, r.n]));
    const countsWeek = Object.fromEntries(q.eventsWeek.all(userId, now() - 7 * 86400 * 1000).map(r => [r.event_key, r.n]));
    const totalToday = Object.values(countsToday).reduce((a, b) => a + b, 0);
    const eligible = CFG.eventOrder.filter(key => {
      const e = CFG.events[key];
      if (e.dailyMax != null && (countsToday[key] || 0) >= e.dailyMax) return false;
      if (e.weeklyMax != null && (countsWeek[key] || 0) >= e.weeklyMax) return false;
      if (e.noNewbieDays != null && now() - p.created_at < e.noNewbieDays * 86400 * 1000) return false;
      return true;
    });
    if (!eligible.length) return;
    const key = eligible[totalToday % eligible.length]; // 按当日已触发数轮换，确定性可测
    q.insEvent.run(userId, key, now());
  }

  // ---- 1. 档案 ----
  // 当前佩戴称号：最新获得且未过期的一个（与 mock currentTitle() 同规则：
  // S.titles 按获得顺序，最后一个未过期的 wins；无则 null，前端显示默认「新晋店长」）。
  // 先跑 visibleMaterials 惰性清掉过期称号；顺序用 game_materials rowid（首次获得顺序）。
  function currentTitle(userId) {
    visibleMaterials(userId);
    let best = null;
    for (const r of q.titleKeys.all(userId)) {
      const name = r.material_key.slice(6);
      const row = q.titleOne.get(userId, name);
      if (row && row.expires_at <= now()) continue;
      best = name;
    }
    return best;
  }

  function profile(user, preSettled) {
    return withTx(() => {
      const p = ensureProfile(user.id);
      // gameAuth 已结算过时直接用它的明细（再结一次窗口只剩毫秒，offline.cash 会是 0，欢迎回来弹窗收不到数）。
      const offline = preSettled || settleIncome(user.id);
      maybeGenerateEvent(user.id);
      const st = restockState(user.id);
      const lastSet = q.settlementsAll.all(user.id)[0];
      const fresh = q.profile.get(user.id);
      return {
        ...pubProfile(fresh), title: currentTitle(user.id), offline,
        identity: identityInfo(fresh),
        restock: {left: st.left, recover_at: st.recoverAt, free_per_day: CFG.restockFreePerDay},
        boosts: activeBoosts(user.id),
        settlement_status: lastSet
          ? {day_key: lastSet.day_key, status: lastSet.status, loss_days: lastSet.loss_days}
          : {status: 'settled', loss_days: 0},
      };
    });
  }

  // ---- 2. 全量状态 ----
  // 盲盒奖品定义查询（系列奖品 + 神秘奖品）；series 为奖品所属系列，神秘奖品跨系列所以为 null。
  function blindboxPrizeDef(itemKey) {
    for (const s of CFG.blindbox.series) {
      const p = s.prizes.find(x => x.key === itemKey);
      if (p) return {...p, series: s.key, series_name: s.name};
    }
    const m = CFG.blindbox.mythic.find(x => x.key === itemKey);
    if (m) return {...m, series: null, series_name: null};
    return null;
  }

  // ---- 福利在线时长服务端记（2026-12-02 主聊派单，迁移 088）----
  // 之前在线时长只靠客户端本地计时，换设备/清缓存就归零，当天该档点不了，直到重新攒够。
  // 改成服务端记：每次游戏接口调用（gameAuth 里调 touchOnline）累积一次——与上次调用间隔
  // <= 5 分钟的计入在线秒数；间隔太长说明人走了，不计，只更新 last_seen_at。
  // 注意：不用 game_profiles.last_seen_at，那是离线结算的窗口起点，动了会坏离线收入，这里单独记一份。
  // state() 返回 online_seconds_today / online_minutes_today，前端用服务端值当准数，本地计时只当后备。
  // 领奖口验时长（主聊 2026-12-03 07:16 定，修 online 白嫖口）：taskClaim 对 kind='online'
  // 要求 online_minutes_today >= target，不够 TASK_NOT_DONE；签到档不动（连续天数服务端没记）。
  // 之前“不验时长”是前端 B 组 2026-12-02 的决定（当时服务端无在线时长数据）；迁移 088 后服务端有了准数，门禁随之加上。
  const ONLINE_GAP_MAX_MS = 5 * 60 * 1000;
  function touchOnline(userId, t) {
    // best-effort（2026-12-04 01:19 故障修）：在线时长是纯统计写，丢一次累积只少记几秒，
    // 下次调用继续累；但它挂在 gameAuth 里、每条游戏请求必走，写失败抛错会把整条请求 500
    // （01:19 故障里 touchOnline 就是最热的崩点：/api/game/levels 等 14 条全栽在这）。锁冲突
    // （含读也被独占锁挡住的情况）时静默跳过，请求照常走 settleIncome/业务口；30 秒
    // busy_timeout 兜底之后仍撞锁，说明占锁方超过 30 秒，另查源头，别在这里重试。
    try {
      t = t || now();
      const today = dayKey(t);
      const row = q.onlineGet.get(userId, today);
      if (!row) { q.onlineIns.run(userId, today, t); return; }
      const gap = t - row.last_seen_at;
      if (gap > 0 && gap <= ONLINE_GAP_MAX_MS) {
        q.onlineAdd.run(row.seconds + Math.floor(gap / 1000), t, userId, today);
      } else if (gap > 0) {
        q.onlineTouch.run(t, userId, today);
      }
      // gap <= 0（同毫秒/时钟回拨）：不动
    } catch (e) { /* 在线时长统计写失败不影响业务请求 */ }
  }
  function onlineToday(userId, t) {
    const row = q.onlineGet.get(userId, dayKey(t));
    return row ? row.seconds : 0;
  }

  function state(user) {
    return withTx(() => {
      ensureProfile(user.id);
      const tick = tickAutoRd(user.id, 'state');
      const {epsByShop, factoryEps, totalEps, totalAbility, talentBonusPerMin} = loadEconomy(user.id);
      const epsMap = Object.fromEntries(epsByShop.map(e => [e.shop_key, e.eps]));
      const shopRows = q.shops.all(user.id);
      // 自动入账（用户 2026-12-03 定：不许手动收钱）——收入已由 gameAuth 按秒结进钞票，无待收池；
      // total_eps_per_sec 是顶栏应显示的每秒总收入（店铺 + 工厂），就是每秒实际加的数。
      // 总资产（§E3 公式，角色信息页直用）：钞票余额 + Σ total_upgrade_spent；不计钻石/VB/材料/残值折扣
      const total_assets = (q.profile.get(user.id).cash || 0) + shopRows.reduce((a, s) => a + (s.total_upgrade_spent || 0), 0);
      const shops = shopRows.map(s => ({
        shop_key: s.shop_key, name: CFG.shops[s.shop_key].name, floor: CFG.shops[s.shop_key].floor,
        level: s.level, unlocked_at: s.unlocked_at, accrued_cash: 0, eps_per_sec: epsMap[s.shop_key],
        // 拓展等级（时光 V3 §12/§2.2，2.5 批）：拓展等级/拓展加成百分比（进 (1+B) 池）；
        // 店铺等级无上限（用户 2026-12-04 定），level_cap 恒 null。
        expand_level: s.expand_level || 0, level_cap: null,
        expand_bonus_pct: Math.round(shopExpandBonusFrac(s) * 10000) / 100,
        // 时光 V3 §5/§13：talent_bonus = 人才总能力/1000（每分钟，每家店都加）；upgrade_cost = 升下一级的线性费
        talent_bonus: talentBonusPerMin, upgrade_cost: shopUpgradeFee(s.shop_key, s.level),
        // 进货框架店才有货架：余量是还能卖几小时（0–12），其余店常满为 null
        stock_hours: isStockShop(s.shop_key) ? getStock(user.id, s.shop_key).stock_hours : null,
        stock_pct: isStockShop(s.shop_key) ? Math.round(getStock(user.id, s.shop_key).stock_hours / CFG.shelfFullHours * 100) : null,
      }));
      const shop_items = (() => {
        // 设备等级（2026-12-02 后端补口）：每家店 5 件设备（item_1..item_5，最高 Lv.3）全量返回，
        // 没升过的是 Lv.0——之前只返回已有行，没升级的店在 state 里完全没有设备项，
        // 客户端只能靠 localStorage 记等级，换设备/清缓存就丢。形状不变 {shop_key, item_key, level}，
        // 前端把 shop.js 的 equipLevel() 改成读这里即可（localStorage 可留作兜底）。
        const lvByKey = new Map(q.items.all(user.id).map(r => [`${r.shop_key}:${r.item_key}`, r.level]));
        const out = [];
        for (const s of shopRows) {
          const n = (CFG.shops[s.shop_key] && CFG.shops[s.shop_key].items ? CFG.shops[s.shop_key].items.length : 5);
          for (let i = 1; i <= n; i++) {
            const itemKey = CFG.itemKey(i - 1);
            out.push({shop_key: s.shop_key, item_key: itemKey, level: lvByKey.get(`${s.shop_key}:${itemKey}`) || 0});
          }
        }
        return out;
      })();
      const gacha = (() => {
        // 幸运扭蛋 V3（2026-12-02 后端补口）：免费次数（今天已用，game_gacha_free）、券数、
        // 卡片库存（星光卡/魅力卡/人资卡，存在 game_materials，不进背包）、奖池 12 种（含单项权重）、
        // 保底计数 pity_count（迁移 093，game_profiles.gacha_pity）+ 保底阈值 pity_threshold 500。
        const today = dayKey(now());
        const freeRow = q.gachaFreeGet.get(user.id, today);
        const matMap = new Map(visibleMaterials(user.id).map(r => [r.material_key, r.count]));
        const pityRow = q.gachaPityGet.get(user.id);
        return {
          free_left: Math.max(0, CFG.gacha.freePerDay - (freeRow ? freeRow.free_used : 0)),
          free_date: today,
          tickets: matMap.get('lottery_ticket') || 0,
          cards: {starlight_card: matMap.get('starlight_card') || 0, charm_card: matMap.get('charm_card') || 0, hr_card: matMap.get('hr_card') || 0},
          pool: CFG.gacha.pool.map(p => ({key: p.key, name: p.name, count: p.count, tier: p.tier, tier_name: CFG.gacha.tierNames[p.tier], weight: p.weight})),
          pity_count: (pityRow || {}).gacha_pity || 0,
          pity_threshold: CFG.gacha.pityThreshold,
        };
      })();
      const bonds = bondBonusMap(user.id);
      const staff = q.staff.all(user.id).map(r => {
        const def = staffDef(r.staff_key) || {};
        const t = def.tier ? CFG.talentTiers[def.tier] : null;
        const tn = talentNextInfo(r.talent_level || 1); // 下一级升级费用（人才 UI 读；1000 级满级时 next_cost 为 null）
        const starupKey = starupCardKey(def, r.obtained_via); // 升星卡种（与升星口同一口径；2026-12-04 一号要 state() 里直接读）
        return {
          staff_key: r.staff_key, name: def.name || r.staff_key, shop: def.shop || null, specialty: def.specialty || null,
          domain: def.domain || null, tier: def.tier || null, tier_name: t ? t.name : null,
          aptitude: t ? t.aptitude : null, wage_coef: t ? t.wageCoef : null,
          star: r.star, assigned_shop_key: r.assigned_shop_key, obtained_via: r.obtained_via,
          starup_card: {key: starupKey, name: starupCardName(def, r.obtained_via), balance: matCount(user.id, starupKey)}, // 升星卡种 + 余额（余额与升星口扣卡同一口径 matCount；系列卡 key 为 series_card:<系列>）
          dispatch_level: r.dispatch_level || 0,
          talent_level: r.talent_level || 1,
          next_cost: tn.next_cost, next_milestone: tn.next_milestone,
          promotions: r.promotions || 0,
          skill_delegate: r.skill_delegate || 1,
          skill_manage: r.skill_manage || 1,
          special_skill: def.special ? {name: def.special.name, type: def.special.type, icon: def.special.icon, level: r.skill_special || 1, max_level: null, next_book: 'skill_book_low', next_book_levels: 1} : null, // 技能升级改吃技能本（V1.2）：下一级默认用低级本 +1 级；next_cost（伙伴经验数）已删——前端改读 next_book + 背包里的书持有数
          sales_ability: abilityOf(r, bonds).value,
          ability_breakdown: abilityOf(r, bonds).breakdown,
          on_leave: !!r.on_leave, leave_wage: r.leave_wage || 0,
        };
      });
      const materials = visibleMaterials(user.id); // 过期限时称号在这里滤掉（LB-06）
      const tasks = q.tasks.all(user.id).map(r => {
        const def = taskDef(r.task_key, user.id);
        return {task_key: r.task_key, title: def.title || r.task_key, progress: r.progress, status: r.status, day_key: r.day_key, reward: def.reward || {}};
      });
      const blindbox_items = q.blindboxAll.all(user.id).map(r => {
        const def = blindboxPrizeDef(r.item_key) || {};
        return {item_key: r.item_key, series: def.series || null, series_name: def.series_name || null, name: def.name || r.item_key, rarity: def.rarity || null, obtained_at: r.obtained_at};
      });
      const onlineSeconds = onlineToday(user.id, now());
      const profRow = q.profile.get(user.id);
      return {total_assets, total_ability: totalAbility, gender: profRow.gender || null, display_name: profRow.display_name || null, shops, shop_items, staff, materials, tasks, blindbox_items, gacha, activity: activityView(user.id), online_seconds_today: onlineSeconds, online_minutes_today: Math.floor(onlineSeconds / 60), events_pending: pubEvent(q.pendingEvent.get(user.id)) ? [pubEvent(q.pendingEvent.get(user.id))] : [], restock: (() => { const st = restockState(user.id); return {left: st.left, recover_at: st.recoverAt, free_per_day: CFG.restockFreePerDay}; })(), boosts: activeBoosts(user.id), factory_eps_per_sec: factoryEps, factory_accrued_cash: 0, total_eps_per_sec: totalEps, auto_rd: autoRdStatus(user.id, tick)};
    });
  }

  // ---- 2b. 背包 / 关卡 / 商场（§J 背包 + 关卡，#19 商场读口）----
  // 背包（§J，§H① 已定独立端点，不并进 state()）：材料 21 项定表 + 盲盒奖品 + 称号一次拉全；
  // 只读聚合，不新增表。称号 material 里 title:<名> 单独拆成 titles 返；obtained_at 无库字段——
  // 限时称号 = expires_at − 7 天（leaderboardTitleDays，全服唯一发称号口就是排行榜结算），永久称号为 null。
  function backpack(user) {
    return withTx(() => {
      ensureProfile(user.id);
      const mats = visibleMaterials(user.id); // 过期称号在这里惰性清掉
      const counts = new Map(mats.map(r => [r.material_key, r.count]));
      const materials = CFG.materialDefs.map(d => ({
        key: d.key, name: d.name, kind: d.kind, count: counts.get(d.key) || 0,
        locked: !!d.locked, lock_text: d.lockText || null, icon: d.icon, desc: d.desc || '',
      }));
      const blindbox_items = q.blindboxAll.all(user.id).map(r => {
        const def = blindboxPrizeDef(r.item_key) || {};
        return {item_key: r.item_key, series: def.series || null, series_name: def.series_name || null,
          name: def.name || r.item_key, rarity: def.rarity || null, obtained_at: r.obtained_at};
      });
      // 反馈 #3 ②：背包加 cards（与 state().gacha.cards 同形）；3 卡不进 materialDefs（materials 定表保持 49 项）。
      const cards = {starlight_card: counts.get('starlight_card') || 0, charm_card: counts.get('charm_card') || 0, hr_card: counts.get('hr_card') || 0};
      const titles = [];
      for (const r of mats) {
        if (!r.material_key.startsWith('title:')) continue;
        const name = r.material_key.slice(6);
        const row = q.titleOne.get(user.id, name);
        titles.push({name, obtained_at: row ? row.expires_at - CFG.leaderboardTitleDays * 86400 * 1000 : null});
      }
      return {materials, blindbox_items, titles, cards};
    });
  }

  // 工厂按压成本（工厂 V5.1，契约 V1.4；与客户端 mock 同公式）：
  // 第 n 次按压（1 起）成本 = a(L) + 0.1 × (n−1)；a(1) = 1，a(L≥2) = 1000 × 1.1^(L−2)；
  // 升一级总成本 = 120 × a(L) + 714（L1 834 / L2 120,714 / L3 132,714）。
  function factoryBaseCost(level) { return level <= 1 ? 1 : 1000 * Math.pow(1.1, level - 2); }
  function factoryNextPressCost(level, presses) { return factoryBaseCost(level) + 0.1 * presses; }
  function factoryLevelTotal(level) { return 120 * factoryBaseCost(level) + 714; }
  function factoryIncomePerSec(level) { return CFG.factory.incomePerSec * level; }
  function ensureFactory(userId) {
    let f = q.factoryGet.get(userId, CFG.factory.key);
    if (!f) {
      const t = now();
      q.insFactory.run(userId, CFG.factory.key, 1, 0, t, t, t);
      f = q.factoryGet.get(userId, CFG.factory.key);
    }
    return f;
  }

  // 关卡读（§J）：工厂线 + 研发项目状态；研发系统未落地，research 恒为空。
  // accrued_cash 按 last_collect_at 现算（不存库），取整到钞票（mock 是浮点，服务端钞票是整数）。
  // 关卡地图页多关内景 live 验证（2026-12-03 后端一号）：GET /api/game/levels?lv=N 返回该关的工厂状态。
  // lv 不传 = 当前关（原行为）；lv=N（1–300 的整数，否则 400 BAD_PARAM）= 预览 N 关：
  // 关卡派生值（收入/按压费/升关总费/员工上限/Boss）按 N 关算，按压与培训进度按刚到 N 关算（0）；
  // 员工数与每日计数是玩家自己的（不随关变），照常返回；Boss 按 N 关满血新 Boss 算（只算不存，不建行、不结算、不动玩家真实 Boss 行）。
  // 预览不改玩家真实关卡（不写 game_levels，不清按压/进度）；回包顶层多一个 requested_level 标明这是预览。
  // 关卡地图页章口（2026-12-03 后端主聊）：GET /api/game/levels?chapter=N 返回该章 5 关
  // {level, name, presses} + 当前关号 current_level。状态前端只凭当前关号算（< 当前关已开张、= 当前关研发中、> 当前关未开启），不另给状态字段。
  // presses：已开张（< 当前关）按 120 满、当前关取实数、未开（> 当前关）按 0。名字只有 factory_1 有（生鲜食品厂），
  // 其余先返“第 N 关”（工厂名表策划正在补，到了再同步）。chapter 与 lv 都传时 chapter 优先。
  const LEVELS_PER_CHAPTER = 5;
  function levels(user, lv, chapter) {
    return withTx(() => {
      ensureProfile(user.id);
      ensureFactory(user.id);
      const tick = tickAutoRd(user.id, 'levels');
      const f = q.factoryGet.get(user.id, CFG.factory.key);
      // chapter 校验：不传/空 = 走 lv/当前关逻辑；否则须为 1–60 的整数（300 关 / 5 关一章 = 60 章）。
      if (chapter != null && chapter !== '') {
        const c = Number(chapter);
        if (!Number.isInteger(c) || c < 1 || c > 60) fail(400, 'BAD_PARAM', 'chapter 须为 1–60 的整数');
        const start = (c - 1) * LEVELS_PER_CHAPTER + 1;
        const list = [];
        for (let l = start; l < start + LEVELS_PER_CHAPTER; l++) {
          list.push({level: l, name: l === 1 ? CFG.factory.name : `第 ${l} 关`,
            presses: l < f.level ? CFG.factory.pressesPerLevel : (l === f.level ? f.presses : 0)});
        }
        return {chapter: c, current_level: f.level, levels: list};
      }
      // lv 校验：不传/空 = 当前关；否则须为 1–300 的整数（工厂关卡 1–300，见 boss.bands 末档 300）。
      let preview = null;
      if (lv != null && lv !== '') {
        const n = Number(lv);
        if (!Number.isInteger(n) || n < 1 || n > 300) fail(400, 'BAD_PARAM', 'lv 须为 1–300 的整数');
        preview = n;
      }
      const eff = preview == null ? f : {...f, level: preview, presses: 0, progress: 0};
      // 一次比口径：预览 N 关的 Boss 直接算（只算不存）；当前关门开了才带 boss 段，前端据此切 Boss 界面；未到门口为 null。
      const boss = preview != null ? bossView(user.id, eff) : (bossGateOpen(f) ? bossView(user.id, f) : null);
      // 特训今日计数（用户 23:44 决定⑦；levels.js 读 training_today/training_insight 画按钮）
      const trainUsed = trainingUsedToday(user.id);
      const trainInsight = q.material.get(user.id, 'training_insight');
      // 招工—培训—奸商对决（Batch 3-1）：员工/进度/培训/鼓舞（与现行特训 training_today 是不同计数器）
      const frt = CFG.factoryRecruitTrain;
      const frTrainUsed = factoryTrainUsedToday(user.id);
      const frInspireUsed = factoryInspireUsedToday(user.id);
      return {factories: [{factory_key: eff.factory_key, name: CFG.factory.name, level: eff.level, presses: eff.presses,
        presses_per_level: CFG.factory.pressesPerLevel, income_per_sec: factoryIncomePerSec(eff.level),
        next_press_cost: factoryNextPressCost(eff.level, eff.presses),
        level_total_cost: factoryLevelTotal(eff.level), state: 'open', boss,
        training_today: trainUsed, training_left: CFG.training.dailyLimit - trainUsed,
        training_max: CFG.training.dailyLimit, training_insight: trainInsight ? trainInsight.count : 0,
        workers: f.workers || 0, workers_cap: eff.level * frt.workersPerLevel,
        progress: eff.progress || 0, progress_per_level: frt.progressPerLevel,
        train_used_today: frTrainUsed, train_left: frt.trainDailyLimit - frTrainUsed, train_max: frt.trainDailyLimit,
        inspire_used_today: frInspireUsed, // 鼓舞每天次数限制已作废（重做）：inspire_left/inspire_max 已删，只留已用次数
        inspire_boost: f.inspire_boost || 0}], research: [],
        auto_rd: autoRdStatus(user.id, tick),
        ...(preview == null ? {} : {requested_level: preview})};
    });
  }

  // 工厂按压（POST /api/game/levels/press，2026-12-02 后端补口；与客户端 mock press() 同规则）：
  // 每级 120 次按压，收入 2/秒 × 级别，气泡上限 2 小时（工厂 V5.1 公式，见 levels()）；
  // 每次按压花下次按压费（next_press_cost），+伙伴经验（随关卡走，partner-exp-recalc-v1.md §二表）；
  // 每 20 次按压完成一条生产线，阅历 +10（走 grantExp，§E8 双门槛）；满 120 次升 1 级、按压清零。
  // 培训按钮调同一口（前端只改 toast 文案）。幂等：重放返回当前工厂状态，不重复扣费。
  // 自动研发 V1（auto-rd-v1.md）：按压次数无每日上限（用户 2026-12-02 23:44 定：
  // 120 次是每关的按压数，满 120 升关，不是每天的上限；PRESS_DAILY_CAP 已删，每按一次都给经验）。
  function pressesTodayCount(userId) {
    return q.pressesToday.get(userId, dayStartMs(dayKey(now()))).n;
  }
  // 单次按压（手动/自动共用，费用/奖励/升线/升关完全一致；调用方包在 writeOp 或 withTx 里）：
  // 成本 = a(L) + 0.1×已按压；伙伴经验按百分比（factory-partner-exp-percent-v2，用户 2026-12-01 23:24 定 Q1；
  // 审计 9 项⑨，2026-12-04 落地，取代随关卡表）：每次按压 max(1, min(2, floor(当次钞票 × 0.01%)))；
  // 特训（training=true）耗特训感悟 ×1，本次伙伴经验翻倍 max(2, min(4, floor(当次钞票 × 0.02%)))（自动按压不用特训）；
  // 每按一次都给，无每日上限（用户 2026-12-02 23:44 决定⑥）。
  // 每 20 次阅历 +10；满 120 次升 1 级、按压清零。钞票/特训感悟不足返回 {ok:false, code}（不扣费、不记数）。
  function factoryPartnerExp(cost, training) {
    const c = CFG.partnerExpPercent;
    if (training) return Math.max(c.trainingMin, Math.min(c.trainingMax, Math.floor(cost * c.trainingRate)));
    return Math.max(c.min, Math.min(c.max, Math.floor(cost * c.rate)));
  }
  // ---- Boss 战 = 奸商对决重做（总能力直比，用户 2026-12-04 定，设计 factory-boss-duel-rework-design-v1.md V1.1）----
  // 一次比：玩家总能力（全部已有人才能力之和，loadEconomy.totalAbility）对 Boss 总能力（表 A，CFG.boss.totalAnchors），
  // 当场分胜负；无血条、无还手、无门槛、无卡住。门还是要开的：120 次按压或培训进度 100 点满，任一到门即开。
  // game_boss_fights 表已退役（V2 的血/玩家血/状态行不再写，旧行留作历史，不再读）。
  function bossBandFor(level) {
    for (const b of CFG.boss.bands) if (level <= b.maxLevel) return b;
    return CFG.boss.bands[CFG.boss.bands.length - 1];
  }
  // Boss 总能力（表 A，用户选 A）：1–100 关锚点直线插值（取整），101 关起每级 +totalAfter100Step
  function bossTotalFor(level) {
    const a = CFG.boss.totalAnchors;
    if (level <= a[0][0]) return a[0][1];
    for (let i = 1; i < a.length; i++) {
      if (level <= a[i][0]) {
        const [l0, v0] = a[i - 1], [l1, v1] = a[i];
        return Math.round(v0 + (v1 - v0) * (level - l0) / (l1 - l0));
      }
    }
    return a[a.length - 1][1] + (level - a[a.length - 1][0]) * CFG.boss.totalAfter100Step;
  }
  // 赢公式因子 a：本关每按伙伴经验（旧按压表，见 CFG.boss.winPressExp；现行按压给的是百分比口径，这张表只供赢公式用）
  function bossPressExpFor(level) {
    for (const [maxLevel, v] of CFG.boss.winPressExp) if (level <= maxLevel) return v;
    return CFG.boss.winPressExp[CFG.boss.winPressExp.length - 1][1];
  }
  // 赢了给的伙伴经验（三因子公式）：每按 × 20 ×（1 + Boss 总能力/100000）×（1 + 超出加成，封顶 +100%）；
  // 超出按玩家总能力（未鼓舞）对 Boss 总能力的超出比例算，低于不扣（给标准值）。
  // 取整：先把标准值（不超出时）四舍五入取整，再乘超出因子向下取整——这样算出的数与设计 §二表全对得上
  //（L10 标准值 267、超出 50% 400、超出 100% 534；一步 floor 会把 L10 算成 266、534 算成 533）。
  function bossWinPartnerExp(level, bossTotal, playerTotal) {
    const perPress = bossPressExpFor(level);
    const bossFactor = 1 + bossTotal / CFG.boss.winExpRef;
    const standard = Math.round(perPress * CFG.boss.winExpBase * bossFactor);
    const excess = Math.min(CFG.boss.winExcessCap, Math.max(0, (playerTotal - bossTotal) / bossTotal));
    return Math.floor(standard * (1 + excess));
  }
  // 门开不开：120 次按压满 或 培训进度满 100 点
  function bossGateOpen(f) {
    return f.presses >= CFG.factory.pressesPerLevel || (f.progress || 0) >= CFG.factoryRecruitTrain.progressPerLevel;
  }
  // Boss 视图（一次比口径；门没开时调用方返回 null，不建行、不结算）。
  // player_total = 玩家总能力（未鼓舞）；effective_total = 鼓舞后有效总能力；gap = 有效总能力 − Boss 总能力（负数标红）。
  function bossView(userId, f) {
    const band = bossBandFor(f.level);
    const playerTotal = loadEconomy(userId).totalAbility;
    const bossTotal = bossTotalFor(f.level);
    const boost = (f && f.inspire_boost) || 0;
    const effective = playerTotal * (1 + boost / 100);
    return {
      factory_level: f.level, boss_key: band.key, boss_name: band.name, skill: band.skill,
      boss_image: band.image, boss_total: bossTotal, player_total: Math.round(playerTotal),
      effective_total: Math.round(effective), gap: Math.round(effective - bossTotal),
      inspire_boost: boost, presses: f.presses, presses_per_level: CFG.factory.pressesPerLevel,
    };
  }
  // 特训每日计数（迁移 095，用户 23:44 决定⑦：每人每天 5 次；按上海日记数；mock 同口径——
  // 计数在玩家身上，不按伙伴分）
  function trainingUsedToday(userId) {
    const row = q.trainingGet.get(userId, dayKey(now()));
    return row ? row.used : 0;
  }

  function applyOnePress(userId, idemKey, reason, training) {
    const f = ensureFactory(userId);
    // Boss 门开了（120 次按满）——按压拦住，不扣费；自动研发 tick 见到 !ok 即停，锚点照常推进。
    // 一次比：门开着就得先去打赢 Boss（赢了按压清零、门关上），输了门还开着、随时再比。
    if (f.presses >= CFG.factory.pressesPerLevel) return {ok: false, code: 'BOSS_GATE'};
    // 特训每日上限（mock 同顺序：门 → 上限 → 感悟 → 钞票；超了不扣费、不耗感悟）
    let trainingUsed = 0;
    if (training) {
      trainingUsed = trainingUsedToday(userId);
      if (trainingUsed >= CFG.training.dailyLimit) return {ok: false, code: 'TRAINING_DAILY_LIMIT'};
    }
    const cost = factoryNextPressCost(f.level, f.presses);
    let p = q.profile.get(userId);
    if (p.cash < cost) return {ok: false, code: 'CASH_SHORT', cost};
    let xp = factoryPartnerExp(cost, training);
    if (training) {
      const have = q.material.get(userId, 'training_insight');
      if (!have || have.count < 1) return {ok: false, code: 'TRAINING_INSIGHT_SHORT', cost};
      addMaterial(userId, 'training_insight', -1);
      q.trainingBump.run(userId, dayKey(now())); // 在 writeOp 事务内：成功按压才计数，重放不双计
      // 特训翻倍已含在 factoryPartnerExp 的 training 口径里（0.02%，封顶 4），此处不再 ×2。
    }
    p = applyDelta(p, {cash: -cost}, reason, f.factory_key, idemKey);
    addMaterial(userId, 'partner_exp', xp);
    const presses = f.presses + 1;
    let expGained = 0, leveledUp = false, level = f.level, bossGate = false;
    if (presses % 20 === 0) { p = grantExp(p, 10); expGained = 10; }
    if (presses >= CFG.factory.pressesPerLevel) {
      // 满 120 次：进 Boss 战，不直接升关；一次比，门开着等玩家去比（赢了升关、按压清零）。
      bossGate = true;
    }
    q.updFactoryPress.run(level, leveledUp ? 0 : presses, now(), userId, f.factory_key);
    const usedAfter = training ? trainingUsed + 1 : trainingUsedToday(userId);
    return {ok: true, factory_key: f.factory_key, level, presses: leveledUp ? 0 : presses,
      press_cost: cost, partner_exp_gained: xp, training_doubled: !!training,
      training_used_today: usedAfter, training_left: CFG.training.dailyLimit - usedAfter,
      exp_gained: expGained, leveled_up: leveledUp, boss_gate: bossGate,
      cash: p.cash, next_press_cost: factoryNextPressCost(level, leveledUp ? 0 : presses)};
  }
  function levelsPress(user, b = {}) {
    const idemKey = reqIdem(b);
    const training = b.training === true;
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const r = applyOnePress(user.id, idemKey, 'factory_press', training);
      if (!r.ok) fail(400, r.code, r.code === 'CASH_SHORT' ? '钞票不足' : r.code === 'BOSS_GATE' ? 'Boss 战未打完，先打 Boss' : r.code === 'TRAINING_DAILY_LIMIT' ? '今日特训次数已用完（每人每天 5 次）' : '特训感悟不足');
      const {ok, ...rest} = r;
      return {...rest, presses_per_level: CFG.factory.pressesPerLevel};
    }, () => {
      const f = ensureFactory(user.id);
      const p = q.profile.get(user.id);
      const used = trainingUsedToday(user.id);
      return {factory_key: f.factory_key, level: f.level, presses: f.presses,
        presses_per_level: CFG.factory.pressesPerLevel, press_cost: factoryNextPressCost(f.level, f.presses),
        partner_exp_gained: 0, exp_gained: 0, leveled_up: false, boss_gate: f.presses >= CFG.factory.pressesPerLevel, cash: p.cash,
        training_used_today: used, training_left: CFG.training.dailyLimit - used,
        next_press_cost: factoryNextPressCost(f.level, f.presses)};
    });
  }

  // Boss 战端口 V1（boss-battle-v1.md + numbers-v1.md + boss-hp-fix-v1.md (b)）：
  // GET /api/game/boss 取态；POST /api/game/boss/attack 攻击一次；POST /api/game/boss/enter 卡住后回来再打。
  // 手动身份升级（用户 2026-12-02 23:44 决定⑧，Q8：资料页「可升级」按钮的口；前端 profile.js 的
  // profile-levelup 在等这个口，mock levelUp() 已按同一规则实现）。
  // 单次只升 1 级：双门槛（阅历 ≥ 单级费用 且 纯店赚速 ≥ 门槛），扣该级费用、余数留到下一级；
  // 跨级奖励与旧 computeLevelUp 同规则（30 级称号「百货传奇」+ 换装第 6 套；100 级称号）。
  // (C) 2026-12-03 主聊定：两条自动升全拿掉——grantExp 入账只加阅历、读档不再升；
  // 升级只走本口（玩家自己点才升，与 mock 完全一致）。
  function identityLevelUp(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      // 直接读档（无档只建档）。自 (C) 裁决后 ensureProfile 也不再自动升，读档是安全的；
      // 本口沿用直接读档的既有写法（单次 1 级逻辑不变）。
      let p = q.profile.get(user.id);
      if (!p) {
        withTx(() => seedNewProfile(user.id, now()));
        p = q.profile.get(user.id);
      }
      const lvl = p.level;
      if (lvl >= CFG.maxLevel) fail(400, 'LEVEL_MAX', '已满级');
      const next = lvl + 1;
      const cost = levelCost(next);
      if (p.exp < cost) fail(400, 'EXP_SHORT', '阅历不足');
      const eps = loadEconomy(user.id).epsTotal;
      if (eps + 1e-9 < rateThreshold(next)) fail(400, 'EPS_SHORT', '赚速不足');
      const title = CFG.identityThresholds.titles[next];
      if (title) grantTitle(user.id, title);
      const outfit = CFG.identityThresholds.outfits[next];
      if (outfit) addMaterial(user.id, `outfit:${outfit}`, 1);
      const newExp = p.exp - cost;
      q.updProfile.run(next, newExp, p.cash, p.diamond, p.vb, p.reputation_total, p.reputation_avail, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, user.id);
      // 幂等锚：writeOp 靠 game_ledger.idem_key 认重放——不写这行，重放会重跑本口（已升到 2 级、
      // 阅历 0，再跑必返 EXP_SHORT；见 game-manual-levelup.test.mjs ⑦）。
      recordLedger(user.id, 'identity_level_up', `level:${next}`, idemKey);
      return {old_level: lvl, level: next, exp: newExp, cost,
        unlocked: CFG.identityThresholds.unlocks[next] || null, new_title: title || null};
    }, () => {
      const p = q.profile.get(user.id);
      return {old_level: p.level, level: p.level, exp: p.exp, cost: 0, unlocked: null, new_title: null};
    });
  }

  // ---- 考试 21 场（P1 ④，契约 §E9，任务指导 V1.6，已定，用户 2026-12-01 18:06）----
  // 入口口径：新端点 GET /api/game/exams + POST /api/game/exam/take（NQ-02 建议的 task/claim 复用待主聊审——
  // taskClaim 的体没有 5 人组队字段，复用要改任务系统；先按新端点做，主聊裁了再迁。考试通过记 game_exam_passes
  // 专用表，不进 game_tasks（不污染任务列表的 day_key 语义）。
  // 能力值按设计纯公式：（派驻等级 + 星级）× 1,000——不用 abilityOf（后者另 + 资质×10 + 晋升×500，
  // 现行人才 talent_level/promotions 几乎全是 1/0，差值极小；考试口径以设计为准，精确到设计公式）。
  function examAbility(r) { return ((r.dispatch_level || 0) + (r.star || 1)) * 1000; }
  function examTeam(userId, staffKeys) {
    const all = q.staffAll.all(userId);
    const byKey = new Map(all.map(r => [r.staff_key, r]));
    if (staffKeys && staffKeys.length) {
      const keys = [...new Set(staffKeys)];
      const team = keys.map(k => {
        const r = byKey.get(k);
        if (!r) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴：' + k);
        return {staff_key: k, ability: examAbility(r)};
      });
      return team;
    }
    return all.map(r => ({staff_key: r.staff_key, ability: examAbility(r)}))
      .sort((a, b) => b.ability - a.ability || (a.staff_key < b.staff_key ? -1 : 1)).slice(0, 5); // 能力降序，同能力按 key 升序（确定性）
  }
  function examProgress(user, exam, team) {
    const p = ensureProfile(user.id);
    const shops = Object.fromEntries(q.shops.all(user.id).map(s => [s.shop_key, s]));
    const identity = {have: p.level, need: exam.identity, met: p.level >= exam.identity};
    let shopHave;
    if (exam.shop.key) shopHave = shops[exam.shop.key] ? shops[exam.shop.key].level : 0;
    else shopHave = Math.max(0, ...Object.values(shops).map(s => s.level));
    const shop = {shop_key: exam.shop.key, have: shopHave, need: exam.shop.level, met: shopHave >= exam.shop.level};
    const abilityHave = team.reduce((a, t) => a + t.ability, 0);
    const ability = {have: abilityHave, need: exam.ability, team, met: abilityHave >= exam.ability};
    let restock = null;
    if (exam.restock) {
      const n = q.restockCount.get(user.id).n;
      restock = {have: n, need: exam.restock, met: n >= exam.restock};
    }
    let artistTier = null;
    if (exam.artistTier) {
      const n = q.maxArtistTier.get(user.id).n;
      artistTier = {have: n, need: exam.artistTier, met: n >= exam.artistTier};
    }
    const allMet = identity.met && shop.met && ability.met && (!restock || restock.met) && (!artistTier || artistTier.met);
    return {identity, shop, ability, restock, artistTier, all_met: allMet};
  }
  function examsList(user) {
    const p = ensureProfile(user.id);
    const passes = new Map(q.examPassAll.all(user.id).map(r => [r.exam_id, r]));
    const team = examTeam(user.id, null);
    const exams = CFG.exams.map(ex => {
      const pass = passes.get(ex.id);
      const progress = examProgress(user, ex, team);
      return {id: ex.id, name: ex.name, identity: ex.identity, shop: ex.shop, ability: ex.ability,
        restock: ex.restock || null, artist_tier: ex.artistTier || null, unlocks: ex.unlocks,
        title: ex.title || null, outfit: ex.outfit || null,
        passed: !!pass, passed_at: pass ? pass.passed_at : null, progress};
    });
    const smallUnlocks = CFG.examSmallUnlocks.map(u => ({level: u.level, name: u.name, reached: p.level >= u.level}));
    return {exams, small_unlocks: smallUnlocks};
  }
  function examTake(user, b = {}) {
    const idemKey = reqIdem(b);
    const examId = reqStr(b, 'exam_id');
    const exam = CFG.exams.find(x => x.id === examId);
    if (!exam) fail(404, 'EXAM_NOT_FOUND', '考试不存在');
    const staffKeys = b.staff_keys;
    if (staffKeys !== undefined) {
      if (!Array.isArray(staffKeys) || staffKeys.some(k => typeof k !== 'string')) fail(400, 'BAD_PARAM', 'staff_keys 须为字符串数组');
      if (staffKeys.length > 5) fail(400, 'BAD_PARAM', '组队最多 5 名人才');
    }
    return writeOp(user.id, idemKey, () => {
      if (q.examPassGet.get(user.id, examId)) fail(400, 'ALREADY_PASSED', '已通过该考试，不可重考');
      const team = examTeam(user.id, staffKeys);
      const progress = examProgress(user, exam, team);
      if (!progress.all_met) {
        const miss = [];
        if (!progress.identity.met) miss.push(`身份 ${progress.identity.have}/${progress.identity.need} 级`);
        if (!progress.shop.met) miss.push(`${exam.shop.key ? CFG.shops[exam.shop.key].name : '任意一家店'} ${progress.shop.have}/${progress.shop.need} 级`);
        if (!progress.ability.met) miss.push(`能力 ${progress.ability.have}/${progress.ability.need}`);
        if (progress.restock && !progress.restock.met) miss.push(`进货 ${progress.restock.have}/${progress.restock.need} 次`);
        if (progress.artistTier && !progress.artistTier.met) miss.push(`艺人档位 ${progress.artistTier.have}/${progress.artistTier.need} 档`);
        fail(400, 'EXAM_LOCK_NOT_MET', '未达标：' + miss.join('、'));
      }
      // 奖励（相对值）：钞票 = 1 小时全店总收入；阅历 = 下一级费用 ×10%（满级无下一级，阅历 0）；抽奖券 ×2；
      // 阅历卡：小卡 ×2、大卡 ×1（V3 §15，按场给件数，不用舍入）。
      const p0 = q.profile.get(user.id);
      const cash = Math.floor(loadEconomy(user.id).epsTotal * 3600);
      const nextLevel = p0.level >= CFG.maxLevel ? null : p0.level + 1;
      // 第三技能⑤阅历精进（设计 V1.1 §三）：考试阅历 ×(1+3%×已拥有⑤类人才最高级)，向下取整；只加考试与每日任务两路。
      const expLv5 = specialExpLevel(user.id);
      const expBonusPct = Math.round(CFG.specialSkill.expPerLevel * expLv5 * 100);
      const exp = nextLevel ? Math.floor(Math.round(levelCost(nextLevel) * 0.1) * (1 + CFG.specialSkill.expPerLevel * expLv5)) : 0; // 四舍五入（用户 2026-12-03 14:24 定）；×0.75 下费用全是 10 的倍数，×10% 恒为整数，round == floor
      let p = applyDelta(p0, {cash}, 'exam_pass', examId, idemKey);
      if (exp > 0) p = grantExp(p, exp);
      grantMaterials(user.id, {lottery_ticket: 2, exp_card_small: 2, exp_card_large: 1, skill_book_low: 1}); // 技能本 V1.2 §二：每场考试加低级 ×1（原奖励不动）
      const rewards = {cash, exp, exp_bonus_pct: expBonusPct, lottery_ticket: 2, exp_card_small: 2, exp_card_large: 1, skill_book_low: 1, team: team.map(t => t.staff_key)};
      if (exam.title) { grantTitle(user.id, exam.title); rewards.title = exam.title; }
      if (exam.outfit) { addMaterial(user.id, `outfit:${exam.outfit}`, 1); rewards.outfit = exam.outfit; }
      q.examPassIns.run(user.id, examId, now(), JSON.stringify(rewards));
      return {exam_id: examId, passed: true, rewards, progress};
    }, () => {
      const pass = q.examPassGet.get(user.id, examId);
      const rewards = pass ? JSON.parse(pass.rewards_json || '{}') : {cash: 0, exp: 0, lottery_ticket: 0, team: []};
      return {exam_id: examId, passed: true, rewards, progress: null};
    });
  }
  // ---- 差旅系统 V4（2026-12-03 主聊派单，迁移 099；V4/V4.1 + V3 §三）----
  // 单按钮随机：一次点按 = 从 40 城中按玩家当前权重加权抽一座（未结识艺人城 ×4，其余 ×1，见 travelCityWeight）。
  function travelCity(key) { return CFG.travel.cities.find(c => c.key === key) || null; }
  // 该城艺人已结识 = 拥有艺人 或 结识进度已满（与 travelCityView 的 obtained 同口径；经他路已得艺人的城也不加权）。
  function travelMeetObtained(userId, city) {
    const progress = q.travelProgressGet.get(userId, city.key)?.progress || 0;
    return !!q.artistOne.get(userId, city.artistKey) || progress >= city.visits;
  }
  function travelCityWeight(userId, city) {
    if (city.kind !== 'meet') return CFG.travel.weights[city.key] ?? 1;
    return travelCityWeightValue(city, travelMeetObtained(userId, city));
  }
  // 门：第 3 章考试（ch3）考后开（V2 §一；ch3 本身锁身份 ≥10）。次数是恢复池（满池不溢出，每天 00:00 不重置）。
  // 魅力/人才能力城两段式：go 抽城扣次数（行程进 game_travel_pending），confirm 指定艺人/人才后结算——
  // V4 明确不要“进页前选好默认艺人/人才”（多一步、选错给错），抽中时弹选择，玩家点 1 名点“确认”。
  // 次数在 go 抽城时扣（不是 confirm 时）：抽中指定城后不选就弃抽、免费重抽，等于绕过随机定城——
  // 前端的“可弃抽”只是把 pending 卡关掉（travelDiscard 只删行，不退次数），不是免费再抽一次。
  // 次数用完（池空且无券）必须拒绝 TRAVEL_NO_TURNS；券（travel_ticket 材料）池空自动用，不占上限。
  function travelCity(key) { return CFG.travel.cities.find(c => c.key === key) || null; }
  function travelPoolMax(p, cards) {
    if (cards.monthly && cards.yearly) return {max: CFG.travel.poolCaps.both, source: 'both'};
    if (cards.yearly) return {max: CFG.travel.poolCaps.yearly, source: 'yearly'};
    if (cards.monthly) return {max: CFG.travel.poolCaps.monthly, source: 'monthly'};
    if (p.level >= 20) return {max: CFG.travel.poolCaps.level20, source: 'level20'};
    return {max: CFG.travel.poolCaps.base, source: 'base'};
  }
  function travelRecoverMin(p, cards) {
    if (cards.yearly) return {min: CFG.travel.recoverMin.yearly, source: 'yearly'};
    if (cards.monthly) return {min: CFG.travel.recoverMin.monthly, source: 'monthly'};
    if (p.level >= 40) return {min: CFG.travel.recoverMin.level40, source: 'level40'};
    return {min: CFG.travel.recoverMin.base, source: 'base'};
  }
  // 次数池懒恢复（读/去时都调）：未满按恢复间隔补，满池不溢出且把计时归零（不攒 phantom）。
  function travelPoolView(userId, p) {
    const cards = activeCards(p);
    const {max, source: maxSource} = travelPoolMax(p, cards);
    const {min, source: recoverSource} = travelRecoverMin(p, cards);
    const intervalMs = min * 60 * 1000;
    const t = now();
    let row = q.travelStateGet.get(userId);
    if (!row) { q.travelStateIns.run(userId, max, t, t); return {remaining: max, max, next_recover_at: null, interval_ms: intervalMs, max_source: maxSource, recover_source: recoverSource, last_recover_at: t}; }
    let pool = row.pool_remaining, last = row.last_recover_at;
    if (pool < max && last > 0) {
      const add = Math.min(max - pool, Math.floor((t - last) / intervalMs));
      if (add > 0) { pool += add; last += add * intervalMs; }
    }
    if (pool >= max) last = t;
    if (pool !== row.pool_remaining || last !== row.last_recover_at) q.travelStateUpd.run(pool, last, t, userId);
    return {remaining: pool, max, next_recover_at: pool < max ? last + intervalMs : null, interval_ms: intervalMs, max_source: maxSource, recover_source: recoverSource, last_recover_at: last};
  }
  function travelActivityToday(userId) {
    const row = q.activityGet.get(userId, dayKey(now()));
    return row ? {points: row.points, travel_points: row.travel_points} : {points: 0, travel_points: 0};
  }
  // ---- 活动系统 V1.2：活跃度账本（game_activity_daily，迁移 111 加 6 列来源账）----
  // points 是 7 列之和；每处钩子同时写来源列与 points 列（只写来源列会让 points_today stale）。
  // 差旅沿用上面的 travelGo 现成写法（+5/日 cap 30，已实现不改）；其余 6 来源走 activityBump。
  const ACTIVITY_UPD_BY_COL = {
    daily_tasks_points: 'activityUpdDailyTasks', checkin_points: 'activityUpdCheckin',
    event_points: 'activityUpdEvent', film_points: 'activityUpdFilm',
    war_points: 'activityUpdWar', main_points: 'activityUpdMain',
  };
  function activityRowToday(userId) {
    const row = q.activityGet.get(userId, dayKey(now()));
    return row || {points: 0, travel_points: 0, daily_tasks_points: 0, checkin_points: 0, event_points: 0, film_points: 0, war_points: 0, main_points: 0};
  }
  // 活跃度钩子：先算剩余额度再加（min（给数，日上限 − 当日该列已有）），超上限的部分不加、不记；
  // cap 为 null = 无日上限（主线任务）。返回本次实际加的点数（0 = 已满或未建行时首笔）。
  function activityBump(userId, col, amount, cap) {
    const stmtKey = ACTIVITY_UPD_BY_COL[col];
    if (!stmtKey) return 0;
    const today = dayKey(now());
    const row = q.activityGet.get(userId, today);
    const have = row ? (row[col] || 0) : 0;
    const add = cap == null ? amount : Math.max(0, Math.min(amount, cap - have));
    if (add <= 0) return 0;
    if (!row) {
      const v = {points: add, travel_points: 0, daily_tasks_points: 0, checkin_points: 0, event_points: 0, film_points: 0, war_points: 0, main_points: 0};
      v[col] = add;
      q.activityIns7.run(userId, today, v.points, v.travel_points, v.daily_tasks_points, v.checkin_points, v.event_points, v.film_points, v.war_points, v.main_points);
    } else {
      q[stmtKey].run(add, add, userId, today);
    }
    return add;
  }
  // 钩子入口：按来源读 CFG.activity.sources 的给数/日上限/开关（关了不给）；返回本次实际加的点数。
  const ACTIVITY_COL_BY_SOURCE = {daily_tasks: 'daily_tasks_points', checkin: 'checkin_points', event: 'event_points', film: 'film_points', war: 'war_points', main: 'main_points'};
  function activityHook(userId, source) {
    const src = CFG.activity.sources[source];
    if (!src || src.enabled === false) return 0;
    const col = ACTIVITY_COL_BY_SOURCE[source];
    if (!col) return 0;
    return activityBump(userId, col, src.points, src.cap);
  }
  function activityTiersView(userId) {
    const row = activityRowToday(userId);
    const claimed = new Set(q.chestClaimsToday.all(userId, dayKey(now())).map(r => r.tier));
    return CFG.activity.chestTiers.map(t => ({tier: t.tier, threshold: t.threshold, claimed: claimed.has(t.tier), can_claim: !claimed.has(t.tier) && row.points >= t.threshold}));
  }
  function activityView(userId) {
    const row = activityRowToday(userId);
    return {points_today: row.points,
      breakdown: {daily_tasks: row.daily_tasks_points || 0, checkin: row.checkin_points || 0, travel: row.travel_points || 0, event: row.event_points || 0, film: row.film_points || 0, war: row.war_points || 0, main: row.main_points || 0},
      tiers: activityTiersView(userId)};
  }
  // 活跃宝箱领取口 #86（设计 V1.2 §九第 3 条）：POST /api/game/activity/chest/claim {tier 1/2/3, idem_key}；
  // 校验活跃度 ≥ 门槛、当天该档未领过；成功发奖励 + 记流水 reason activity_chest_tier1/2/3；重放返 idempotent: true。
  // 阅历卡不进宝箱（§四），年卡不翻宝箱（§五）；钻石走具名定额（admin: true，玩家端接口不能直接加钻石）。
  function activityChestClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const tier = b && Number.isInteger(b.tier) ? b.tier : 0;
    const def = CFG.activity.chestTiers.find(t => t.tier === tier);
    if (!def) fail(400, 'BAD_PARAM', 'tier 须为 1/2/3');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const today = dayKey(now());
      const row = activityRowToday(user.id);
      if (row.points < def.threshold) fail(400, 'ACTIVITY_POINTS_SHORT', `活跃度不足 ${def.threshold}`);
      if (q.chestClaimOne.get(user.id, today, tier)) fail(400, 'ALREADY_CLAIMED', '该档宝箱今日已领取');
      const r = def.rewards;
      let p = q.profile.get(user.id);
      // 第一笔钱用裸 idem_key 做幂等锚（writeOp 靠流水 idem_key 认重放），其余用后缀
      let first = true;
      if (r.cash) { p = applyDelta(p, {cash: r.cash}, `activity_chest_tier${tier}`, `tier:${tier}`, first ? idemKey : idemKey + ':cash'); first = false; }
      if (r.diamond) { p = applyDelta(p, {diamond: r.diamond}, `activity_chest_tier${tier}`, `tier:${tier}`, first ? idemKey : idemKey + ':diamond', {admin: true}); first = false; }
      if (!r.cash && !r.diamond) recordLedger(user.id, `activity_chest_tier${tier}`, `tier:${tier}`, idemKey);
      const mats = {};
      if (r.random_material) mats.random_material = r.random_material;
      if (r.lottery_ticket) mats.lottery_ticket = r.lottery_ticket;
      if (r.star_shard) mats.star_shard = r.star_shard;
      if (r.skill_book_low) mats.skill_book_low = r.skill_book_low; // 技能本 V1.2 §二：活跃宝箱 100 档加低级 ×2
      if (r.skill_book_mid) mats.skill_book_mid = r.skill_book_mid; // 技能本 V1.2 §二：活跃宝箱 150 档加中级 ×1
      if (r.skill_book_high) mats.skill_book_high = r.skill_book_high;
      if (r.training_ticket) mats.training_ticket = r.training_ticket; // 第三批 Q4：活跃宝箱 100 档加特训券 ×2
      if (Object.keys(mats).length) grantMaterials(user.id, mats);
      q.chestClaimIns.run(user.id, today, tier, now());
      return {tier, claimed: true, rewards: r, cash: p.cash, diamond: p.diamond, activity: activityView(user.id)};
    }, () => {
      const p = q.profile.get(user.id);
      return {tier, claimed: true, rewards: def.rewards, cash: p ? p.cash : 0, diamond: p ? p.diamond : 0, activity: activityView(user.id)};
    });
  }
  function travelDrawCity(userId) {
    const cities = CFG.travel.cities;
    let total = 0;
    for (const c of cities) total += travelCityWeight(userId, c);
    let r = Math.random() * total;
    for (const c of cities) { r -= travelCityWeight(userId, c); if (r < 0) return c; }
    return cities[cities.length - 1];
  }
  function travelCityView(userId, city) {
    const v = {key: city.key, name: city.name, kind: city.kind, weight: travelCityWeight(userId, city)};
    if (city.kind === 'meet') {
      const def = artistDef(city.artistKey);
      const progress = q.travelProgressGet.get(userId, city.key)?.progress || 0;
      v.artist_key = city.artistKey; v.artist_name = def ? def.name : city.artistKey; v.tier = city.tier;
      v.visits_required = city.visits; v.progress = Math.min(progress, city.visits); v.obtained = travelMeetObtained(userId, city);
      v.effect = {exp_after_obtain: CFG.travel.postObtainExpByTier[city.tier]};
    } else if (city.kind === 'exp') v.effect = {exp: city.exp};
    else if (city.kind === 'charm') v.effect = {}; // 魅力只有香水一个渠道（perfume-system-design-v1.md V1.1 §二，用户 2026-12-04 定）：魅力城不再给魅力
    else if (city.kind === 'cash') v.effect = {cash: city.cash};
    else if (city.kind === 'material') v.effect = {material: city.material, material_count: city.materialCount};
    else if (city.kind === 'talent') v.effect = {ability_min: city.abilityMin, ability_max: city.abilityMax};
    return v;
  }
  function travelGet(user) {
    return withTx(() => {
      const p = ensureProfile(user.id);
      const examPassed = !!q.examPassGet.get(user.id, CFG.travel.unlockExam);
      const pool = travelPoolView(user.id, p);
      const tickets = q.material.get(user.id, 'travel_ticket')?.count || 0;
      const act = travelActivityToday(user.id);
      return {
        locked: !examPassed, lock_reason: examPassed ? null : 'exam_ch3',
        required_level: CFG.travel.unlockLevel, exam_ch3_passed: examPassed, identity_level: p.level,
        pool, tickets,
        activity: {points_today: act.points, travel_today: act.travel_points, travel_cap: CFG.travel.activityDailyCap},
        cities: CFG.travel.cities.map(c => travelCityView(user.id, c)),
        pending: q.travelPendingByUser.all(user.id).map(r => ({trip_id: r.trip_id, city_key: r.city_key, city_name: (travelCity(r.city_key) || {}).name || r.city_key, kind: (travelCity(r.city_key) || {}).kind || null, created_at: r.created_at})),
      };
    });
  }
  function travelGo(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      if (!q.examPassGet.get(user.id, CFG.travel.unlockExam)) fail(400, 'TRAVEL_LOCKED', '需通过第 3 章考试后开启差旅');
      const pool = travelPoolView(user.id, p);
      let source;
      if (pool.remaining > 0) {
        q.travelStateUpd.run(pool.remaining - 1, pool.last_recover_at, now(), user.id);
        source = 'pool';
      } else {
        const tickets = q.material.get(user.id, 'travel_ticket')?.count || 0;
        if (tickets <= 0) fail(400, 'TRAVEL_NO_ATTEMPTS', '差旅次数已用完，可等恢复或购买差旅券礼包');
        addMaterial(user.id, 'travel_ticket', -1);
        source = 'ticket';
      }
      const city = travelDrawCity(user.id);
      // 活跃度：每次 +5，每天差旅贡献最多 +30（活动系统 V1.2 §八：差旅来源有关闭开关，默认开；关了不再给活跃度）。
      const today = dayKey(now());
      const act = travelActivityToday(user.id);
      const add = CFG.travel.activityEnabled === false ? 0 : Math.min(CFG.travel.activityPerTrip, CFG.travel.activityDailyCap - act.travel_points);
      if (add > 0) {
        if (act.travel_points === 0 && act.points === 0) q.activityIns.run(user.id, today, add, add);
        else q.activityUpd.run(act.points + add, act.travel_points + add, user.id, today);
      }
      advanceGuildTask(user.id, 'guild_travel', 1);
      let reward;
      if (city.kind === 'exp') {
        p = grantExp(p, city.exp);
        reward = {kind: 'exp', exp: city.exp};
      } else if (city.kind === 'cash') {
        p = applyDelta(p, {cash: city.cash}, 'travel', city.key, idemKey + ':cash');
        reward = {kind: 'cash', cash: city.cash};
      } else if (city.kind === 'material') {
        addMaterial(user.id, city.material, city.materialCount);
        reward = {kind: 'material', material: city.material, material_count: city.materialCount};
      } else if (city.kind === 'meet') {
        if (q.artistOne.get(user.id, city.artistKey)) {
          const exp = CFG.travel.postObtainExpByTier[city.tier];
          p = grantExp(p, exp);
          reward = {kind: 'exp', exp, from: 'meet_obtained'};
        } else {
          const progress = (q.travelProgressGet.get(user.id, city.key)?.progress || 0) + 1;
          q.travelProgressUpsert.run(user.id, city.key, progress);
          if (progress >= city.visits) {
            // 魅力只有香水一个渠道（perfume-system-design-v1.md V1.1 §二，用户 2026-12-04 定）：结识新艺人初始魅力 0。
            // obtainCharmByTier 配置本身留着（死配置，见交活 notes）。
            const charm = 0;
            q.insArtist.run(user.id, city.artistKey, city.tier, charm, 'travel', now());
            const def = artistDef(city.artistKey);
            reward = {kind: 'meet', progress, required: city.visits, obtained: true, artist: {artist_key: city.artistKey, name: def ? def.name : city.artistKey, tier: city.tier, charm}};
          } else {
            reward = {kind: 'meet', progress, required: city.visits, obtained: false};
          }
        }
      } else if (city.kind === 'charm' || city.kind === 'talent') {
        const tripId = `travel-${user.id}-${now()}-${randomInt(1e9)}`;
        q.travelPendingIns.run(tripId, user.id, city.key, now(), 'pending');
        reward = {kind: city.kind, needs_pick: true, trip_id: tripId};
      }
      recordLedger(user.id, 'travel', city.key, idemKey, JSON.stringify({c: city.key, r: reward, s: source, a: add}));
      const after = travelPoolView(user.id, q.profile.get(user.id));
      const actAfter = travelActivityToday(user.id);
      return {
        city: travelCityView(user.id, city), reward, source, activity_gained: add,
        pool: after, tickets: q.material.get(user.id, 'travel_ticket')?.count || 0,
        activity: {points_today: actAfter.points, travel_today: actAfter.travel_points, travel_cap: CFG.travel.activityDailyCap},
      };
    }, () => {
      // 跨进程重放：流水 note 里存了本次抽的城 + 奖励 + 次数来源 + 活跃度，按原样返回（note 超 200 字被截则只回城 + 现状）。
      const p = q.profile.get(user.id);
      let note = null;
      try { note = JSON.parse(q.ledgerByIdem.get(idemKey, user.id)?.note || 'null'); } catch { note = null; }
      const city = note && note.c ? travelCity(note.c) : null;
      return {city: city ? travelCityView(user.id, city) : null, reward: note ? note.r : null, source: note ? note.s : null, activity_gained: note ? note.a : 0,
        pool: travelPoolView(user.id, p), tickets: q.material.get(user.id, 'travel_ticket')?.count || 0,
        activity: {points_today: travelActivityToday(user.id).points, travel_today: travelActivityToday(user.id).travel_points, travel_cap: CFG.travel.activityDailyCap}};
    });
  }
  // 弃抽（前端 pending 卡的“放弃”）：只删待指定行程，不退次数——次数在 go 抽城时已扣（见 travelGo 注释）。
  function travelDiscard(user, b = {}) {
    const idemKey = reqIdem(b);
    const tripId = reqStr(b, 'trip_id');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const trip = q.travelPendingGet.get(tripId);
      if (!trip || trip.user_id !== user.id) fail(404, 'TRIP_NOT_FOUND', '行程不存在');
      if (trip.status !== 'pending') fail(400, 'TRIP_ALREADY_CONFIRMED', '该行程已结算');
      q.travelPendingDel.run(tripId);
      recordLedger(user.id, 'travel_discard', tripId, idemKey);
      return {trip_id: tripId, discarded: true};
    }, () => ({trip_id: tripId, discarded: true}));
  }
  function travelConfirm(user, b = {}) {
    const idemKey = reqIdem(b);
    const tripId = reqStr(b, 'trip_id');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const trip = q.travelPendingGet.get(tripId);
      if (!trip || trip.user_id !== user.id) fail(404, 'TRIP_NOT_FOUND', '行程不存在');
      if (trip.status !== 'pending') fail(400, 'TRIP_ALREADY_CONFIRMED', '该行程已结算');
      const city = travelCity(trip.city_key);
      if (!city || (city.kind !== 'charm' && city.kind !== 'talent')) fail(400, 'BAD_PARAM', '该行程无需指定');
      let reward;
      if (city.kind === 'charm') {
        const artistKey = reqStr(b, 'artist_key');
        const row = q.artistOne.get(user.id, artistKey);
        if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
        // 魅力只有香水一个渠道（perfume-system-design-v1.md V1.1 §二，用户 2026-12-04 定）：差旅确认不再给魅力；
        // 行程确认/流水/待指定流程不动，回包保形状，charm_gained 记 0，charm 返当前值。
        reward = {kind: 'charm', artist_key: artistKey, charm_gained: 0, charm: row.charm};
      } else {
        const staffKey = reqStr(b, 'staff_key');
        const staff = q.staffOne.get(user.id, staffKey);
        if (!staff) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该人才');
        const amount = city.abilityMin + Math.floor(Math.random() * (city.abilityMax - city.abilityMin + 1));
        const expiresAt = now() + 24 * 3600 * 1000;
        q.staffTempUpd.run(amount, expiresAt, user.id, staffKey);
        reward = {kind: 'talent', staff_key: staffKey, ability_gained: amount, ability_expires_at: expiresAt};
      }
      q.travelPendingConfirm.run(tripId);
      recordLedger(user.id, 'travel_confirm', tripId, idemKey, JSON.stringify({c: city.key, r: reward}));
      return {trip_id: tripId, city: travelCityView(user.id, city), reward};
    }, () => {
      // 跨进程重放：流水 note 里存了本次指定的城 + 奖励，按原样返回。
      let note = null;
      try { note = JSON.parse(q.ledgerByIdem.get(idemKey, user.id)?.note || 'null'); } catch { note = null; }
      const city = note && note.c ? travelCity(note.c) : (q.travelPendingGet.get(tripId) ? travelCity(q.travelPendingGet.get(tripId).city_key) : null);
      return {trip_id: tripId, city: city ? travelCityView(user.id, city) : null, reward: note ? note.r : null};
    });
  }
  // 奸商对决视图（一次比口径）：门开了（120 按或培训进度 100）才有 boss 段，否则 boss: null；不建行、不结算。
  function bossGet(user) {
    return withTx(() => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      return {boss: bossGateOpen(f) ? bossView(user.id, f) : null, factory_level: f.level, presses: f.presses, presses_per_level: CFG.factory.pressesPerLevel,
        progress: f.progress || 0, progress_per_level: CFG.factoryRecruitTrain.progressPerLevel};
    });
  }
  // 奸商对决：一次比（总能力直比，用户 2026-12-04 定）。门没开 → 404 BOSS_NONE；当场分胜负：
  // 赢了：伙伴经验（三因子公式）+ 20 阅历 + 1 小时全店总收入 + 升 1 关 + 按压/进度清零；输了：0，什么都不变，门还开着、随时再比。
  // 鼓舞对决完成即清零（赢了输了都清）。平局算赢（与商战同口径）。
  function bossAttack(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      let p = q.profile.get(user.id);
      if (!bossGateOpen(f)) fail(404, 'BOSS_NONE', '还没到 Boss 战');
      const bossTotal = bossTotalFor(f.level);
      const playerTotal = loadEconomy(user.id).totalAbility;
      const boost = f.inspire_boost || 0;
      const effective = playerTotal * (1 + boost / 100);
      const won = effective + 1e-9 >= bossTotal;
      const gap = effective - bossTotal;
      const t = now();
      if (boost) q.updFactoryBoost.run(0, t, user.id, f.factory_key);
      if (!won) {
        return {won: false, factory_level: f.level, boss_total: bossTotal, player_total: Math.round(playerTotal),
          effective_total: Math.round(effective), gap: Math.round(gap), inspire_boost: boost,
          leveled_up: false, level: f.level, presses: f.presses, progress: f.progress || 0,
          exp_gained: 0, partner_exp_gained: 0, cash_reward: 0};
      }
      const partnerExpGain = bossWinPartnerExp(f.level, bossTotal, playerTotal);
      addMaterial(user.id, 'partner_exp', partnerExpGain);
      p = grantExp(p, CFG.boss.expOnWin);
      const cashReward = Math.floor(loadEconomy(user.id).epsTotal * 3600);
      if (cashReward > 0) p = applyDelta(p, {cash: cashReward}, 'factory_duel_win', f.factory_key, idemKey);
      const level = f.level + 1;
      q.updFactoryLevelReset.run(level, 0, 0, t, user.id, f.factory_key);
      return {won: true, factory_level: f.level, boss_total: bossTotal, player_total: Math.round(playerTotal),
        effective_total: Math.round(effective), gap: Math.round(gap), inspire_boost: boost,
        leveled_up: true, level, presses: 0, progress: 0, exp_gained: CFG.boss.expOnWin,
        partner_exp_gained: partnerExpGain, cash_reward: cashReward};
    }, () => {
      const f = ensureFactory(user.id);
      const v = bossGateOpen(f) ? bossView(user.id, f) : null;
      return v ? {...v, won: null, leveled_up: false, level: f.level, exp_gained: 0, partner_exp_gained: 0, cash_reward: 0}
        : {won: null, factory_level: f.level, boss: null, leveled_up: false, level: f.level, presses: f.presses, progress: f.progress || 0, exp_gained: 0, partner_exp_gained: 0, cash_reward: 0};
    });
  }
  // enter 口（用户 2026-12-04 定 A）：只返回 Boss 视图（没有血条可回满，enter 只剩“看看 Boss”的作用）。
  function bossEnter(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      if (!bossGateOpen(f)) fail(404, 'BOSS_NONE', '还没到 Boss 战');
      return bossView(user.id, f);
    }, () => {
      const f = ensureFactory(user.id);
      return bossGateOpen(f) ? bossView(user.id, f) : {boss: null, factory_level: f.level, presses: f.presses};
    });
  }

  // 奸商对决新端点（V3 §3）：GET /api/game/factory/boss（查对决态）与 POST /api/game/factory/duel（出战一次）。
  // 与旧 Boss 端点同一套 handler（老端点保留，前端现行调用不断）；duel = attack 一次（含门槛检查）。
  function factoryBoss(user) { return bossGet(user); }
  function factoryDuel(user, b = {}) { return bossAttack(user, b); }

  // ---- 工厂招工—培训—奸商对决（Batch 3-1，设计 files/batch3-factory-recruit-train-duel-design-v1.md；
  // 总指挥 2026-12-03 17:40 定：按压先不动、新系统并行；招工扁平 N×100；对决每下给 Boss 血量上限/100；
  // 培训经验用现成 school_exp 键；新培训与现行特训各走各的 5 次/天计数器）----
  // 每日计数（上海日，与 game_training_daily 同口径，不同表、不同计数器）
  function factoryDailyRow(userId) {
    const row = q.factoryDailyGet.get(userId, dayKey(now()));
    return row || {train_used: 0, inspire_used: 0};
  }
  function factoryTrainUsedToday(userId) { return factoryDailyRow(userId).train_used; }
  function factoryInspireUsedToday(userId) { return factoryDailyRow(userId).inspire_used; }
  function factoryStateView(user) {
    const f = ensureFactory(user.id);
    const frt = CFG.factoryRecruitTrain;
    const trainUsed = factoryTrainUsedToday(user.id);
    const inspireUsed = factoryInspireUsedToday(user.id);
    return {
      factory_key: f.factory_key, name: CFG.factory.name, level: f.level,
      workers: f.workers || 0, workers_cap: f.level * frt.workersPerLevel,
      train_level: f.level, progress: f.progress || 0, progress_per_level: frt.progressPerLevel,
      inspire_boost: f.inspire_boost || 0,
      train_used_today: trainUsed, train_left: frt.trainDailyLimit - trainUsed, train_max: frt.trainDailyLimit,
      // 鼓舞每天次数限制已作废（重做，用户 2026-12-04 定）：inspire_left/inspire_max 字段已删，只留今日已用次数（展示用，不限流）。
      inspire_used_today: inspireUsed,
      boss: bossGateOpen(f) ? bossView(user.id, f) : null,
    };
  }
  function factoryState(user) {
    return withTx(() => { ensureProfile(user.id); return factoryStateView(user); });
  }
  // 招工：1 次招 count 人（默认 1），100 钞票/人（扁平）；员工数不超过 工厂等级 × 10
  function factoryRecruit(user, b = {}) {
    const idemKey = reqIdem(b);
    let count = 1;
    if (b && b.count !== undefined) {
      if (!Number.isInteger(b.count) || b.count <= 0) fail(400, 'BAD_PARAM', '参数 count 不正确');
      count = Math.min(b.count, 10000);
    }
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      const frt = CFG.factoryRecruitTrain;
      const cap = f.level * frt.workersPerLevel;
      const workers = f.workers || 0;
      if (workers + count > cap) fail(400, 'WORKERS_CAP', `员工已满（${workers}/${cap}），先升级工厂`);
      const cost = count * frt.recruitCostPerWorker;
      let p = q.profile.get(user.id);
      if (p.cash < cost) fail(400, 'CASH_SHORT', '钞票不足');
      const t = now();
      p = applyDelta(p, {cash: -cost}, 'factory_recruit', f.factory_key, idemKey);
      q.updFactoryWorkers.run(workers + count, t, user.id, f.factory_key);
      return {ok: true, factory_key: f.factory_key, workers: workers + count, workers_cap: cap, recruited: count, cost, cash: p.cash};
    }, () => {
      const f = ensureFactory(user.id);
      const p = q.profile.get(user.id);
      return {factory_key: f.factory_key, workers: f.workers || 0, workers_cap: f.level * CFG.factoryRecruitTrain.workersPerLevel, recruited: 0, cost: 0, cash: p.cash};
    });
  }
  // 培训：1 次推进 员工数 × 1 点进度（封顶 100 点），产出伙伴经验（培训等级 × 10）+ 培训经验 ×1
  // + 心得经验 ×1 + 培训币 ×1；每天最多 5 次（独立计数器，不占现行特训 5 次）。
  // 进度满 100 点即开 Boss 战（与按压满 120 次同门，Boss 赢了升关、进度清零）。
  function factoryTrain(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      const frt = CFG.factoryRecruitTrain;
      const used = factoryTrainUsedToday(user.id);
      if (used >= frt.trainDailyLimit) fail(400, 'DAILY_LIMIT', '今日培训次数已用完（每天 5 次）');
      const cost = f.level * frt.trainCostPerLevel;
      let p = q.profile.get(user.id);
      if (p.cash < cost) fail(400, 'CASH_SHORT', '钞票不足');
      // 第三技能④工厂增产（设计 V1.1 §三）：传 staff_key 指定培训对象，该人才是④类时培训产出 ×(1+3%×级)；不指定则无加成。
      let trainTarget = null, special4Pct = 0;
      if (b.staff_key) {
        const trow = q.staffOne.get(user.id, b.staff_key);
        if (!trow) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
        const tdef = staffDef(b.staff_key);
        trainTarget = b.staff_key;
        if (tdef && tdef.special && tdef.special.type === 4) special4Pct = CFG.specialSkill.factoryPerLevel * (trow.skill_special || 1);
      }
      const t = now();
      p = applyDelta(p, {cash: -cost}, 'factory_train', f.factory_key, idemKey);
      q.factoryDailyBump.run(user.id, dayKey(now()), 1, 0);
      const partnerExp = f.level * frt.trainPartnerExpPerLevel;
      addMaterial(user.id, 'partner_exp', partnerExp);
      // ④只加培训产出（心得经验/培训经验/培训币），不加培训给的伙伴经验（按压给的也不加）；产出为整数时向下取整。
      // 注：心得经验/培训币基数仍是 1，×1.03–1.30 向下取整恒为 1——加成按公式算但暂时看不见，见契约 §A20；
      // 培训经验基数已提为 100（B 方案，用户 2026-12-04 定：1 级房间 105、10 级 150，加成看得见）。
      const trainGain = (n) => Math.floor(n * (1 + special4Pct));
      addMaterial(user.id, 'school_exp', trainGain(100));
      addMaterial(user.id, 'insight_exp', trainGain(1));
      addMaterial(user.id, 'train_coin', trainGain(1));
      // 第三批 Q4 培训室放大：培训经验 ×(1 + 5%×级)——基数 100：1 级房间 105（+5 可见）、10 级 150
      const roomBonusPct = trainingRoomBonusPct(user.id);
      const schoolExpGain = Math.floor(trainGain(100) * (1 + roomBonusPct / 100));
      if (schoolExpGain > trainGain(100)) addMaterial(user.id, 'school_exp', schoolExpGain - trainGain(100));
      // 第三批 Q4 声誉指数：每次培训 +10（与培训经验/心得经验/培训币同口径）
      grantTrainingReputation(user.id);
      const progress = Math.min(frt.progressPerLevel, (f.progress || 0) + (f.workers || 0));
      q.updFactoryProgress.run(progress, t, user.id, f.factory_key);
      let bossGate = false;
      if (progress >= frt.progressPerLevel) {
        // 进度满 100 点：Boss 门开（一次比，门开着等玩家去比；不建行）。
        bossGate = true;
      }
      return {ok: true, factory_key: f.factory_key, level: f.level, progress, progress_per_level: frt.progressPerLevel,
        workers: f.workers || 0, partner_exp_gained: partnerExp, school_exp_gained: schoolExpGain, insight_exp_gained: trainGain(1), train_coin_gained: trainGain(1),
        train_target: trainTarget, special_bonus_pct: Math.round(special4Pct * 100),
        room_bonus_pct: roomBonusPct, reputation_gained: 10, // 第三批 Q4：培训室放大 % + 声誉 +10
        train_used_today: used + 1, train_left: frt.trainDailyLimit - used - 1, boss_gate: bossGate, cash: p.cash};
    }, () => {
      const f = ensureFactory(user.id);
      const p = q.profile.get(user.id);
      const used = factoryTrainUsedToday(user.id);
      return {factory_key: f.factory_key, level: f.level, progress: f.progress || 0, progress_per_level: CFG.factoryRecruitTrain.progressPerLevel,
        workers: f.workers || 0, partner_exp_gained: 0, school_exp_gained: 0, insight_exp_gained: 0, train_coin_gained: 0,
        train_target: null, special_bonus_pct: 0,
        room_bonus_pct: 0, reputation_gained: 0, // 第三批 Q4：重放只返 0（与 special_bonus_pct 同口径）
        train_used_today: used, train_left: CFG.factoryRecruitTrain.trainDailyLimit - used, boss_gate: (f.progress || 0) >= CFG.factoryRecruitTrain.progressPerLevel, cash: p.cash};
    });
  }
  // 鼓舞（奸商对决重做）：1,000 钞票/次，对决前先选，每次 +10% 总能力、最高叠到 +50%（5 下封顶），对决完成即清零（赢了输了都清）；
  // 每天次数限制已作废（用户 2026-12-04 定），只留今日已用次数（展示用，不限流）；钞票不足返 CASH_SHORT。
  function factoryInspire(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const f = ensureFactory(user.id);
      const frt = CFG.factoryRecruitTrain;
      const used = factoryInspireUsedToday(user.id);
      const cur = f.inspire_boost || 0;
      if (cur >= frt.inspireBoostMaxPct) fail(400, 'INSPIRE_MAXED', '鼓舞已到上限 +50%，先打一场对决再鼓舞');
      let p = q.profile.get(user.id);
      if (p.cash < frt.inspireCost) fail(400, 'CASH_SHORT', '钞票不足');
      const t = now();
      p = applyDelta(p, {cash: -frt.inspireCost}, 'factory_inspire', f.factory_key, idemKey);
      q.factoryDailyBump.run(user.id, dayKey(now()), 0, 1);
      const boosted = Math.min(cur + frt.inspireBoostPct, frt.inspireBoostMaxPct);
      q.updFactoryBoost.run(boosted, t, user.id, f.factory_key);
      return {ok: true, factory_key: f.factory_key, inspire_boost: boosted, attack_boost: boosted, expires_at: null,
        inspire_used_today: used + 1, cash: p.cash};
    }, () => {
      const f = ensureFactory(user.id);
      const p = q.profile.get(user.id);
      const used = factoryInspireUsedToday(user.id);
      return {factory_key: f.factory_key, inspire_boost: f.inspire_boost || 0, attack_boost: f.inspire_boost || 0, expires_at: null,
        inspire_used_today: used, cash: p.cash};
    });
  }

  // 商战六人阵容 + 绝活（时光 V3 §2.2，第二批 2.2；用户 2026-12-03 13:10 定）。
  // 对手 PvE 段位 ladder；出战 6 名人才比总能力 + 绝活；挑战机会上限 1 次，6 小时恢复 1 次，挑战卡可顶 1 次。
  function warSkillOf(staffKey) {
    const def = staffDef(staffKey) || {};
    const type = CFG.war.skillDomainMap[def.domain] || 'score';
    return CFG.war.skills[type];
  }
  function ensureWar(userId) {
    let row = q.warGet.get(userId);
    if (!row) { q.warIns.run(userId); row = q.warGet.get(userId); }
    return row;
  }
  function warSave(row) {
    q.warUpd.run(row.tier, row.stars, row.score, row.challenges, row.next_recover_at, row.last_daily_win, row.last_settle_week, row.user_id);
  }
  // 懒恢复 + 懒周结算（读战况/出战时跑；周结算一周一次，按段位发商战币，记流水 war_weekly）。
  function warLazy(userId, row) {
    const t = now();
    if (row.challenges < CFG.war.challengesMax && row.next_recover_at && t >= row.next_recover_at) {
      row.challenges = CFG.war.challengesMax; row.next_recover_at = null;
    }
    const week = weekStartKey(t);
    if (row.last_settle_week !== week) {
      const reward = CFG.war.weeklyRewardWarCoin[row.tier] || 0;
      const wkIdem = `war_weekly:${userId}:${week}`;
      // 幂等：本周已发过（流水里已有该周键）只补周标记，不重复发（防重放/标记被改回旧周）。
      if (reward > 0 && !q.ledgerByIdem.get(wkIdem, userId)) {
        addMaterial(userId, 'war_coin', reward);
        recordLedger(userId, 'war_weekly', wkIdem, wkIdem, `商战周结算 ${CFG.war.tiers[row.tier].name} +${reward}商战币`);
      }
      row.last_settle_week = week;
    }
    warSave(row);
    return row;
  }
  // 商战 V1.2：周一–周六全天开放，周日关闭（危机日；上海时间）。入口显示下次开放时间 + 上次排名
  //（warView 已带 tier/score = 上次排名；open/next_open_at 供入口展示）。
  function warWeekday(ts) {
    const parts = new Intl.DateTimeFormat('en-US', {timeZone: 'Asia/Shanghai', weekday: 'short'}).formatToParts(new Date(ts));
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find(p => p.type === 'weekday').value);
  }
  function warIsOpen(ts) { return warWeekday(ts) !== CFG.war.closedWeekday; }
  function warNextOpenAt(ts) { return dayStartMs(nextDayKey(dayKey(ts))); } // 周日→下周一 00:00 上海
  function warView(userId, row) {
    const skills = q.staff.all(userId).map(r => {
      const def = staffDef(r.staff_key) || {};
      const sk = warSkillOf(r.staff_key);
      const lvl = r.war_skill_level || 1;
      return {staff_key: r.staff_key, name: def.name || r.staff_key, skill_key: sk.key, skill_name: sk.name,
        skill_type: sk.type, skill_desc: sk.desc, skill_level: lvl,
        upgrade_cost_next: lvl >= CFG.war.skillMaxLevel ? null : CFG.war.skillUpgradeCostPerLevel * (lvl + 1)};
    });
    const mat = q.material.get(userId, 'war_coin');
    return {tier: row.tier, tier_key: CFG.war.tiers[row.tier].key, tier_name: CFG.war.tiers[row.tier].name,
      stars: row.stars, stars_max: CFG.war.starsMax, score: row.score,
      challenges: row.challenges, challenges_max: CFG.war.challengesMax, next_recover_at: row.next_recover_at,
      open: warIsOpen(now()), next_open_at: warIsOpen(now()) ? null : warNextOpenAt(now()),
      war_coin: mat ? mat.count : 0, skills,
      ladder: CFG.war.tiers.map((t, i) => ({key: t.key, name: t.name, weekly_reward: CFG.war.weeklyRewardWarCoin[i]}))};
  }
  function warRank(user) {
    return withTx(() => {
      ensureProfile(user.id);
      const row = warLazy(user.id, ensureWar(user.id));
      return warView(user.id, row);
    });
  }
  function warOpponent(tier) {
    // 6 名对手：名字从人才池里取（不重复），单人能力按段位定 ±10% 浮动。
    const pool = [...CFG.staff];
    const team = [];
    for (let i = 0; i < CFG.war.teamSize; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      const def = pool.splice(idx, 1)[0];
      const base = CFG.war.opponentAbilityPerStaff[tier];
      const ability = Math.round(base * (1 + (Math.random() * 2 - 1) * CFG.war.opponentAbilityJitter));
      team.push({staff_key: def.key, name: def.name, ability});
    }
    return team;
  }
  // round1：保留一位小数（cd92250 重做删旧 Boss 代码时误删，warChallenge 仍在用；补回）。
  function round1(x) { return Math.round(x * 10) / 10; }
  function warChallenge(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      // 商战 V1.2：周日关闭（危机日）——挑战不开放，不耗机会、不扣费。
      if (!warIsOpen(now())) fail(400, 'WAR_CLOSED_SUNDAY', '商战周日关闭，下周一开放');
      // 商战 V1.2 §2.4 鼓舞（审计 9 项⑤⑧，用户 2026-12-04 定“鼓舞按伤害”）：每场最多 5 次，每次 +10% 伤害（加法叠加，5 次 +50%），
      // 只对本场有效；第 n 次花费 5,000×n 钞票（满 5 次共 75,000）。鼓舞乘在己方战力（伤害）上，不加积分；与星级制并行。
      const inspireCount = b.inspire_count == null ? 0 : b.inspire_count;
      if (!Number.isInteger(inspireCount) || inspireCount < 0 || inspireCount > CFG.war.inspireMaxCount) {
        fail(400, 'WAR_INSPIRE_INVALID', `鼓舞次数须为 0–${CFG.war.inspireMaxCount} 的整数`);
      }
      const inspireCost = CFG.war.inspireCostPerCount * inspireCount * (inspireCount + 1) / 2;
      const keys = b.staff_keys;
      if (!Array.isArray(keys) || keys.length !== CFG.war.teamSize || new Set(keys).size !== keys.length) {
        fail(400, 'WAR_TEAM_INVALID', `出战需 ${CFG.war.teamSize} 名不同人才`);
      }
      const owned = new Map(q.staff.all(user.id).map(r => [r.staff_key, r]));
      for (const k of keys) if (!owned.has(k)) fail(400, 'WAR_STAFF_NOT_OWNED', '有未拥有的人才');
      let row = warLazy(user.id, ensureWar(user.id));
      const foughtTier = row.tier;
      // 挑战机会：有则耗 1 次；没有则可用挑战卡顶 1 次（挑战卡不动恢复计时）。
      if (row.challenges >= 1) {
        row.challenges -= 1;
        if (row.challenges <= 0) row.next_recover_at = now() + CFG.war.challengeRecoverHours * 3600 * 1000;
      } else if (b.use_card === true) {
        const card = q.material.get(user.id, 'challenge_card');
        if (!card || card.count < 1) fail(400, 'WAR_CARD_SHORT', '挑战卡不足');
        addMaterial(user.id, 'challenge_card', -1);
      } else {
        fail(400, 'WAR_NO_CHANCE', '暂无挑战机会，6 小时恢复 1 次或用挑战卡');
      }
      // 双方战力：己方 = 能力之和 × (1 + 10% × ③绝活总级数）；对手 = 能力之和 × max(0.5, 1 − 10% × ②绝活总级数）。
      const bonds = bondBonusMap(user.id);
      let mySum = 0, lvScore = 0, lvReduce = 0, lvPower = 0;
      const myTeam = keys.map(k => {
        const r = owned.get(k);
        const ability = abilityOf(r, bonds).value;
        const sk = warSkillOf(k);
        const lvl = r.war_skill_level || 1;
        if (sk.type === 'score') lvScore += lvl;
        else if (sk.type === 'reduce') lvReduce += lvl;
        else if (sk.type === 'power') lvPower += lvl;
        // 第三技能③商战战力（设计 V1.1 §三）：出战单人战力 ×(1+3%×级)，先算单人再求和，再乘绝活整队乘项；平时能力值、收入不变。
        const sp = staffDef(k) || {};
        const specialPower = sp.special && sp.special.type === 3 ? ability * (1 + CFG.specialSkill.warPerLevel * (r.skill_special || 1)) : ability;
        mySum += specialPower;
        return {staff_key: k, name: sp.name || k, ability, special_power: round1(specialPower), special_name: sp.special ? sp.special.name : null, special_level: sp.special ? (r.skill_special || 1) : null, skill_key: sk.key, skill_name: sk.name, skill_type: sk.type, skill_level: lvl};
      });
      const oppTeam = warOpponent(foughtTier);
      const oppSum = oppTeam.reduce((a, s) => a + s.ability, 0);
      if (inspireCount > 0) {
        const p0 = q.profile.get(user.id);
        if (p0.cash < inspireCost) fail(400, 'CASH_SHORT', '钞票不足');
        // 流水行是 writeOp 认重放的唯一凭据——挑战结尾另有一行同 idemKey 的 war_challenge 流水，
        // 鼓舞扣费须用衍生键（同键双写会撞唯一键、整个事务回滚；审计版原样写会 500）。
        applyDelta(p0, {cash: -inspireCost}, 'war_inspire', null, idemKey + ':inspire');
      }
      const myPower = mySum * (1 + 0.10 * lvPower) * (1 + CFG.war.inspireDamagePerCount * inspireCount);
      const oppPower = oppSum * Math.max(CFG.war.opponentReduceCap, 1 - 0.10 * lvReduce);
      const win = myPower + 1e-9 >= oppPower; // 平局算玩家赢
      const points = Math.round((win ? CFG.war.winPoints : CFG.war.losePoints) * (1 + 0.10 * lvScore));
      let warCoin = win ? CFG.war.winWarCoin : CFG.war.loseWarCoin;
      let dailyFirstWin = false;
      let trainingTicketGained = 0;
      if (win && row.last_daily_win !== dayKey(now())) {
        warCoin += CFG.war.dailyFirstWinWarCoin; dailyFirstWin = true; row.last_daily_win = dayKey(now());
        // 第三批 Q4：商战每日首胜 +1 张特训券
        addMaterial(user.id, 'training_ticket', 1); trainingTicketGained = 1;
      }
      // 段位升降：赢 +1 星（3 星满升档，星归零；王者封顶）；输青铜不掉星，其余 −1 星（0 星掉档，掉档后 2 星）。
      if (win) {
        row.stars += 1;
        if (row.stars >= CFG.war.starsMax) {
          if (row.tier < CFG.war.tiers.length - 1) { row.tier += 1; row.stars = 0; }
          else row.stars = CFG.war.starsMax;
        }
      } else if (row.tier > 0) {
        row.stars -= 1;
        if (row.stars < 0) { row.tier -= 1; row.stars = CFG.war.starsMax - 1; }
      }
      row.score += points;
      addMaterial(user.id, 'war_coin', warCoin);
      warSave(row);
      recordLedger(user.id, 'war_challenge', win ? 'win' : 'lose', idemKey, `商战${win ? '胜' : '负'} +${points}分 +${warCoin}商战币${inspireCount > 0 ? ` 鼓舞×${inspireCount} −${inspireCost}钞票` : ''}`);
      // 活跃度钩子（活动系统 V1.2 §九第 2 条）：商战挑战结算 +5（胜负都算，日 cap 10）。
      const actGained = activityHook(user.id, 'war');
      return {result: win ? 'win' : 'lose', my_power: round1(myPower), opp_power: round1(oppPower),
        inspire_count: inspireCount, inspire_cost: inspireCost, inspire_bonus_pct: inspireCount * CFG.war.inspireDamagePerCount * 100,
        my_team: myTeam, opponent: {tier: foughtTier, tier_key: CFG.war.tiers[foughtTier].key, tier_name: CFG.war.tiers[foughtTier].name, team: oppTeam},
        points_gained: points, war_coin_gained: warCoin, daily_first_win: dailyFirstWin, training_ticket_gained: trainingTicketGained,
        tier: row.tier, tier_key: CFG.war.tiers[row.tier].key, tier_name: CFG.war.tiers[row.tier].name,
        stars: row.stars, score: row.score, challenges: row.challenges, next_recover_at: row.next_recover_at, activity_gained: actGained};
    }, () => {
      const row = ensureWar(user.id);
      return {...warView(user.id, row), result: 'replayed', activity_gained: 0, training_ticket_gained: 0};
    });
  }
  // 背包直接用挑战卡（主聊 2026-12-03 派单；前端 backpack.js 早已接 POST /api/game/war/challenge-card，
  // 后端一直没有这个口，live 点“使用” 404）：耗 1 张挑战卡、机会空着时顶 1 次；
  // 机会已满（1/1）时 400 WAR_CHANCE_FULL、不扣卡；与 challenge 的 use_card 同语义
  //（卡不动 6 小时恢复计时）。回包顶层带 challenges（前端 toast 拼“当前 X 次”）。
  function warChallengeCard(user, b = {}) {
    const idemKey = reqIdem(b);
    ensureProfile(user.id);
    // 先跑懒恢复（在写事务外跑：恢复要落库；若放事务里、随后因“机会已满”抛错，
    // 事务回滚会把恢复也撤销掉，库里机会仍是 0——测试 ⑤ 抓到的真 bug）。
    // 机会其实已恢复到点、只是还没懒恢复时，须按“满”报，不应白扣一张卡。
    warLazy(user.id, ensureWar(user.id));
    return writeOp(user.id, idemKey, () => {
      const row = ensureWar(user.id);
      if (row.challenges >= CFG.war.challengesMax) {
        fail(400, 'WAR_CHANCE_FULL', '挑战机会已满，无需使用挑战卡');
      }
      const card = q.material.get(user.id, 'challenge_card');
      if (!card || card.count < 1) fail(400, 'WAR_CARD_SHORT', '挑战卡不足');
      addMaterial(user.id, 'challenge_card', -1);
      row.challenges += 1;
      // 卡不动恢复计时：next_recover_at 原样保留；下次出战耗掉机会时，challenge 会重设 6 小时计时。
      warSave(row);
      recordLedger(user.id, 'war_challenge_card', null, idemKey, '使用挑战卡 +1 挑战机会');
      const left = q.material.get(user.id, 'challenge_card');
      return {challenges: row.challenges, challenges_max: CFG.war.challengesMax,
        next_recover_at: row.next_recover_at, challenge_card: left ? left.count : 0};
    }, () => {
      const row = ensureWar(user.id);
      return {...warView(user.id, row), result: 'replayed'};
    });
  }
  function warSkillUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const key = b.staff_key;
      const row = q.staff.all(user.id).find(r => r.staff_key === key);
      if (!row) fail(400, 'WAR_STAFF_NOT_OWNED', '未拥有该人才');
      const lvl = row.war_skill_level || 1;
      if (lvl >= CFG.war.skillMaxLevel) fail(400, 'WAR_SKILL_MAX', '绝活已满级');
      const cost = CFG.war.skillUpgradeCostPerLevel * (lvl + 1);
      const have = q.material.get(user.id, 'war_coin');
      if (!have || have.count < cost) fail(400, 'WAR_COIN_SHORT', '商战币不足');
      addMaterial(user.id, 'war_coin', -cost);
      q.warSkillUpd.run(lvl + 1, user.id, key);
      recordLedger(user.id, 'war_skill_upgrade', key, idemKey, `绝活升级 ${key} Lv.${lvl}→Lv.${lvl + 1} −${cost}商战币`);
      const sk = warSkillOf(key);
      return {staff_key: key, name: (staffDef(key) || {}).name || key, skill_key: sk.key, skill_name: sk.name,
        skill_type: sk.type, skill_level: lvl + 1, war_coin: (q.material.get(user.id, 'war_coin') || {count: 0}).count};
    }, () => {
      const row = q.staff.all(user.id).find(r => r.staff_key === b.staff_key);
      const lvl = row ? (row.war_skill_level || 1) : 1;
      const sk = warSkillOf(b.staff_key);
      return {staff_key: b.staff_key, skill_key: sk.key, skill_name: sk.name, skill_type: sk.type, skill_level: lvl,
        war_coin: (q.material.get(user.id, 'war_coin') || {count: 0}).count};
    });
  }

  // ---- 2.3 艺人羁绊（时光机制第二批 2.3，V3 §2.2）：45 名艺人各配 1 名羁绊人才，配对表见 CFG.bonds；
  // 羁绊技能给羁绊人才加能力（abilityOf 的 affinity 项）：固定 +100×级，百分比 +1%×级×基础能力。
  // 等级 1–10（默认 1），升到 L 级花 100×L 宣传经验；promo_exp 来源：拍戏 +10/部、每天每名艺人首次点赞 +5、活动奖励。
  function bondView(userId) {
    const artists = q.artistsAll.all(userId);
    const ownedArtists = new Map(artists.map(a => [a.artist_key, a]));
    const ownedStaff = new Map(q.staffAll.all(userId).map(r => [r.staff_key, r]));
    const promoExp = (q.material.get(userId, 'promo_exp') || {count: 0}).count;
    const bonds = CFG.artistRoster.map(a => {
      const b = CFG.bonds[a.key];
      const def = staffDef(b.staff_key) || {};
      const row = ownedArtists.get(a.key);
      const level = row ? (row.bond_level || 1) : 1;
      const staffRow = ownedStaff.get(b.staff_key);
      const base = staffRow ? ((staffRow.dispatch_level || 0) + (staffRow.star || 1)) * 1000 : null;
      return {artist_key: a.key, name: a.name, tier: a.tier, obtained: !!row,
        staff_key: b.staff_key, staff_name: def.name || b.staff_key, staff_tier: def.tier || null,
        staff_obtained: !!staffRow,
        skill_type: b.skill_type, skill_name: CFG.bond.skillNames[b.skill_type],
        skill_level: level,
        bonus: base == null ? null : bondBonusValue(base, level, b.skill_type),
        upgrade_cost_next: level >= CFG.bond.maxLevel ? null : CFG.bond.upgradeCostPerLevel * (level + 1)};
    });
    return {bonds, promo_exp: promoExp};
  }
  function bondRead(user) {
    ensureProfile(user.id);
    return bondView(user.id);
  }
  function bondUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    const bond = CFG.bonds[artistKey];
    if (!bond) fail(400, 'BAD_ARTIST', '羁绊艺人不存在');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      const level = row.bond_level || 1;
      if (level >= CFG.bond.maxLevel) fail(400, 'BOND_SKILL_MAX', '羁绊技能已满级');
      const cost = CFG.bond.upgradeCostPerLevel * (level + 1);
      const have = (q.material.get(user.id, 'promo_exp') || {count: 0}).count;
      if (have < cost) fail(400, 'BOND_PROMO_SHORT', '宣传经验不足');
      addMaterial(user.id, 'promo_exp', -cost);
      q.updArtistBond.run(level + 1, user.id, artistKey);
      recordLedger(user.id, 'bond_upgrade', artistKey, idemKey);
      const staffRow = q.staffOne.get(user.id, bond.staff_key);
      const base = staffRow ? ((staffRow.dispatch_level || 0) + (staffRow.star || 1)) * 1000 : null;
      return {artist_key: artistKey, staff_key: bond.staff_key, skill_type: bond.skill_type,
        skill_name: CFG.bond.skillNames[bond.skill_type], skill_level: level + 1,
        bonus: base == null ? null : bondBonusValue(base, level + 1, bond.skill_type),
        promo_exp: have - cost};
    }, () => {
      const row = q.artistOne.get(user.id, artistKey);
      const level = row ? (row.bond_level || 1) : 1;
      const staffRow = q.staffOne.get(user.id, bond.staff_key);
      const base = staffRow ? ((staffRow.dispatch_level || 0) + (staffRow.star || 1)) * 1000 : null;
      return {artist_key: artistKey, staff_key: bond.staff_key, skill_type: bond.skill_type,
        skill_name: CFG.bond.skillNames[bond.skill_type], skill_level: level,
        bonus: base == null ? null : bondBonusValue(base, level, bond.skill_type),
        promo_exp: (q.material.get(user.id, 'promo_exp') || {count: 0}).count};
    });
  }


  // 自动研发 V1（用户 2026-12-02 23:18 原话为准，auto-rd-v1.md 重写版）：月卡/年卡都是一秒按一次；
  // 年卡只要在线就按（任意界面都按），月卡必须待在工厂界面才按（离开停）——懒结算：
  // levels()（工厂页读）两种卡都补算，state()（主界面读）只补算年卡；首次 tick 只锚定，不补算过往；
  // 开关关着期间不补算——重开时锚定到当前时间；钞票不够停在当次，不欠费；按压次数无每日上限。
  function autoRdScope(cards) {
    return cards.yearly ? 'anywhere' : (cards.monthly ? 'factory' : 'none');
  }
  function autoRdIntervalSec(cards, scope) {
    if (cards.yearly) return CFG.autoRd.intervalSec.yearly;
    if (cards.monthly && scope === 'levels') return CFG.autoRd.intervalSec.monthly;
    return 0;
  }
  function autoRdStatus(userId, tick) {
    const p = q.profile.get(userId);
    const cards = p ? activeCards(p) : {monthly: false, yearly: false};
    const interval = cards.yearly ? CFG.autoRd.intervalSec.yearly : (cards.monthly ? CFG.autoRd.intervalSec.monthly : 0);
    const row = q.autoRdGet.get(userId);
    const enabled = row ? !!row.enabled : true;
    // 年卡自动打 Boss（2026-12-03 用户定）：卡在 Boss 门时带 Boss 视图（与 levels() factories[0].boss 同值，一次比口径）；
    // auto_fighting_boss = 本次读口期间年卡自动打了 Boss 且门还开着（Boss 还在）；paused_reason = 自动研发当前停住的原因
    //（boss_gate 月卡/无年卡卡在门、boss_lost 年卡自动比输了、cash_short 钞票不够）。
    let boss = null;
    const f = q.factoryGet.get(userId, CFG.factory.key);
    const atBossGate = f && bossGateOpen(f);
    if (f && atBossGate) boss = bossView(userId, f);
    let pausedReason = null;
    if (interval > 0 && enabled && f) {
      if (atBossGate && boss) {
        if (!cards.yearly) pausedReason = 'boss_gate';
        else if (boss.effective_total + 1e-9 < boss.boss_total) pausedReason = 'boss_lost';
      } else if (p && p.cash < factoryNextPressCost(f.level, f.presses)) pausedReason = 'cash_short';
    }
    return {available: interval > 0, enabled, interval_sec: interval, scope: autoRdScope(cards),
      presses_today: pressesTodayCount(userId),
      next_press_at: (interval > 0 && enabled && row && row.last_press_at) ? row.last_press_at + interval * 1000 : null,
      last_press_at: row ? row.last_press_at : null,
      boss, auto_fighting_boss: !!(tick && tick.boss_fights > 0 && boss),
      paused_reason: pausedReason};
  }
  // 年卡自动打 Boss：复用 bossAttack（一次比口径）；输了/门没开 → 停住（不抛错，抛错会回滚整个 levels()/state() 读口）；
  // 赢了 → 继续自动按压。fought = 打过一把（赢/输都算，供 tick 计 boss_fights）。
  function autoBossFight(userId, t, i) {
    try {
      const r = bossAttack({id: userId}, {idem_key: `auto_boss:${userId}:${t}:${i}`});
      return {ok: r.won, won: r.won, fought: true};
    } catch (e) {
      if (e instanceof ApiError && e.code === 'BOSS_NONE') return {ok: false, won: false, fought: false};
      throw e;
    }
  }
  function tickAutoRd(userId, scope) {
    const p = q.profile.get(userId);
    if (!p) return null;
    const cards = activeCards(p);
    if (!cards.monthly && !cards.yearly) {
      // 卡没了（过期/未开卡）：清锚点，下次开卡从当前时间起算，不补算断卡期间。
      const row0 = q.autoRdGet.get(userId);
      if (row0 && row0.last_press_at != null) q.autoRdClear.run(userId);
      return null;
    }
    const interval = autoRdIntervalSec(cards, scope);
    if (!interval) return null; // 月卡在非工厂页：不补算，也不清锚点
    const row = q.autoRdGet.get(userId);
    if (row && !row.enabled) return null;
    const t = now();
    if (!row || row.last_press_at == null) {
      q.autoRdUpsert.run(userId, row ? row.enabled : 1, t);
      return {applied: 0, anchored: true, boss_fights: 0, boss_won: 0};
    }
    const due = Math.floor((t - row.last_press_at) / (interval * 1000));
    if (due <= 0) return null;
    const n = due; // 无每日上限：应到的全按，钞票不够才停
    let applied = 0, bossFights = 0, bossWon = 0;
    for (let i = 0; i < n; i++) {
      const r = applyOnePress(userId, `auto_rd:${userId}:${t}:${i}`, 'factory_press_auto');
      if (r.ok) { applied++; continue; }
      if (r.code !== 'BOSS_GATE') break; // 钞票不够等：照旧停住
      // Boss 门：月卡照旧停住；年卡自动打一次 Boss（1 秒 1 次，复用 bossAttack 奸商对决 V2 口径）。
      if (!cards.yearly) break;
      const b = autoBossFight(userId, t, i);
      if (b.fought) bossFights++; // 打过一把（赢/输都算）
      if (!b.ok) break; // 输了/门没开：停住，等玩家手动练人才再比（不死循环——输了门还开着，再撞门会一直输）
      if (b.won) bossWon++;
      applied++;
    }
    // 锚点按整个应到窗口推进（没按上的——钞票不够——不排队，下次不补）。
    q.autoRdUpsert.run(userId, row.enabled, row.last_press_at + due * interval * 1000);
    return {applied, boss_fights: bossFights, boss_won: bossWon};
  }
  function autoRdSwitch(user, b = {}) {
    const on = b.on == null ? true : !!b.on;
    return withTx(() => {
      ensureProfile(user.id);
      const row = q.autoRdGet.get(user.id);
      // 重开时锚定到当前时间（关着期间不补算）；关时保留锚点（下次开会重锚）。
      const lastAt = on ? now() : (row ? row.last_press_at : null);
      q.autoRdUpsert.run(user.id, on ? 1 : 0, lastAt);
      return {auto_rd: autoRdStatus(user.id)};
    });
  }

  // 商场读（#19，§A1/§E2）：人气实时算（与榜单同口径，超上限部分照常显示）；
  // 人气上限 = 10 万 × 等级；店铺上限 = min(6 + (等级−1)/5 取整, 已定义店数）；升级费 = 全部店铺当前每分钟总收益 × (60 + 2×(等级−1)) 分钟；
  // 人气条件用人气 = min(算出的人气, 人气上限）（OQ-02）。income_bonus_pct = 商场等级 ×1%（商场升级 V1 §2.4，主聊 2026-12-02 22:23 定进 eps，
  // 与宴会/会馆加成同进 +300% 池相加）；升级费里的每分钟总收益含商场加成（设计 §2.2 明文）。
  function mall(user) {
    return withTx(() => {
      const p = ensureProfile(user.id);
      const lvl = getMall(user.id).mall_level;
      const pop = q.popularityOf.get(user.id, user.id, user.id, user.id).popularity;
      const cap = 100000 * lvl;
      const formulaLimit = 6 + Math.floor((lvl - 1) / 5);
      const defined = Object.keys(CFG.shops).length;
      const shop_limit = Math.min(formulaLimit, defined);
      const totalPerMin = loadEconomy(user.id).epsTotal * 60;
      const cashCost = Math.ceil(totalPerMin * (60 + 2 * (lvl - 1)));
      const diamondCost = lvl < 10 ? 0 : lvl < 30 ? 50 : lvl < 50 ? 100 : lvl < 70 ? 150 : lvl < 90 ? 200 : 300;
      const popRequired = 50000 * lvl;
      const popForCond = Math.min(pop, cap);
      return {mall_level: lvl, level_cap: null, popularity: pop, popularity_cap: cap, shop_limit, shop_limit_defined: defined,
        income_bonus_pct: lvl,
        upgrade: {cash_cost: cashCost, diamond_cost: diamondCost, popularity_required: popRequired,
          can_upgrade: popForCond >= popRequired && p.cash >= cashCost && p.diamond >= diamondCost}};
    });
  }

  // 商场升级（商场升级 V1 §四，主聊 2026-12-02 22:23 派单）：扣钞票 + 钻石，商场等级 +1。
  // 校验顺序：人气 → 钞票 → 钻石（与 mall() 的 can_upgrade 同序）；幂等走 writeOp（重复点不重复扣费）。
  // 商场等级不封顶（用户 2026-12-04 定“商城不封顶”，100 级满级门已拆，level_cap 恒 null，与店铺等级无上限同口径）。
  // 人气门用人气 = min(算出的人气, 人气上限）（OQ-02，与 mall() 同口径）；升级费与 mall() 同公式（含商场加成的每分钟总收益）。
  function mallUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      const lvl = getMall(user.id).mall_level;
      const pop = q.popularityOf.get(user.id, user.id, user.id, user.id).popularity;
      const cap = 100000 * lvl;
      const popRequired = 50000 * lvl;
      if (Math.min(pop, cap) < popRequired) fail(400, 'POPULARITY_LOW', '商场人气不够');
      const totalPerMin = loadEconomy(user.id).epsTotal * 60;
      const cashCost = Math.ceil(totalPerMin * (60 + 2 * (lvl - 1)));
      const diamondCost = lvl < 10 ? 0 : lvl < 30 ? 50 : lvl < 50 ? 100 : lvl < 70 ? 150 : lvl < 90 ? 200 : 300;
      if (p.cash < cashCost) fail(400, 'CASH_SHORT', '钞票不足');
      if (p.diamond < diamondCost) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
      const p2 = applyDelta(p, {cash: -cashCost, diamond: -diamondCost}, 'mall_upgrade', `mall:${lvl}`, idemKey);
      q.updMallLevel.run(lvl + 1, user.id);
      const newLvl = lvl + 1;
      return {mall_level: newLvl, level_cap: null, popularity: pop, popularity_cap: 100000 * newLvl,
        shop_limit: Math.min(6 + Math.floor((newLvl - 1) / 5), Object.keys(CFG.shops).length),
        cash: p2.cash, diamond: p2.diamond};
    }, () => {
      const lvl = getMall(user.id).mall_level;
      const p = q.profile.get(user.id);
      const pop = q.popularityOf.get(user.id, user.id, user.id, user.id).popularity;
      return {mall_level: lvl, level_cap: null, popularity: pop, popularity_cap: 100000 * lvl,
        shop_limit: Math.min(6 + Math.floor((lvl - 1) / 5), Object.keys(CFG.shops).length),
        cash: p.cash, diamond: p.diamond};
    });
  }

  // ---- 3. 收钱 ----
  // 主界面一键收取（唯一拿钞票的地方，2026-12-02 用户定）：店铺待收 + 工厂待收一次全收走。
  // 收钱口已退役（用户 2026-12-03 定：不许手动收钱）——收入由 gameAuth 每次调用自动结算进钞票，
  // 本口只剩过渡兼容：不碰任何池子（池子已没有），返回本次调用 gameAuth 刚结算的金额；
  // 收钱任务按旧 collect() 口径（主聊 2026-12-03 派单）：每日 collect_3 只在本次有收入到账时 +1
  //（gameAuth 的结算已 bump 时不再重复 bump）；结算没到账时点本口，会馆 guild_collect 仍 +1
  //（旧口径：每次收钱都算 1 次，与收多少无关），每日任务不动（旧口径：0 元不涨）。前端停用本口后删除。
  function collect(user, b = {}, settled) {
    const idemKey = reqIdem(b);
    const shopKey = b.shop_key ? String(b.shop_key) : 'all';
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const targets = shopKey === 'all' ? q.shops.all(user.id) : [q.shop.get(user.id, shopKey)].filter(Boolean);
      if (!targets.length) fail(400, 'BAD_SHOP', '店铺不存在或未解锁');
      const justSettled = (settled && settled.cash) || 0;
      // 0 元点按：每日任务不涨（旧口径：0 元不涨）；会馆任务 +1（旧口径：每次收钱都算 1 次，与收多少无关），
      // 但进同一个 10 分钟桶（主聊 2026-12-03 定）：桶没到不 bump，防弃用的 collect 口被连点刷满会馆任务。
      if (justSettled <= 0 && takeCollectBump(user.id, now())) {
        advanceGuildTask(user.id, 'guild_collect', 1);
      }
      maybeGenerateEvent(user.id);
      // 退役口仍须写一行零流水：writeOp 靠 ledgerByIdem 识别重放，而结算本身的 auto_credit 行用的是另一把 idem 键；
      // 不写这行，同一 idem_key 的重放会被当成新请求（集结算 0 元、任务多 bump 一次）。
      recordLedger(user.id, 'collect', null, idemKey, 'collect 已退役：自动入账的幂等标记');
      const p = q.profile.get(user.id);
      const factoryCash = (settled && settled.per_shop ? (settled.per_shop.find(x => x.shop_key === CFG.factory.key) || {}).cash : 0) || 0;
      return {collected_cash: justSettled, per_shop: (settled && settled.per_shop) || [], factory_cash: factoryCash, cash: p.cash, deprecated: true};
    }, () => ({collected_cash: 0, per_shop: [], factory_cash: 0, cash: q.profile.get(user.id).cash, deprecated: true}));
  }

  // ---- 4. 升级店铺 / 设备 ----
  // ---- 4. 店铺升级（时光 V3 §13，双轨制线性公式；用户 2026-12-03 13:10 定，指数 0.45）----
  // 升级费 = ceil(当前等级 × 10,000 × 系数)，系数 = (店铺 Lv.1 基础收入 / 30)^0.45；系数按店不同（快餐 1.00、
  // 游戏厅 67.27），20 家店 × Lv.1/50/100/500/1000 五档与 V3 全表逐值对过。旧式（加成后每分钟收入 × (10 + 0.1×等级)）
  // 作废：线性费与加成无关（回本时间不再是 10 + 0.1×级）。上限突破（每 50 级用致富经/拓展图纸）是第二批，
  // 本批店铺升级仍无上限——线性费生效后升级会比旧式便宜很多（快餐 Lv.100：100 万 vs 旧式约 850 万，视加成而定），
  // 直到第二批的拓展门落地（见契约 §A #9 注）。
  function shopUpgradeFee(shopKey, level) {
    const cfg = shopCfg(shopKey);
    return Math.ceil(level * 10000 * Math.pow(cfg.baseCashPerMin / 30, 0.45));
  }
  function shopUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    const target = b.target === 'item' ? 'item' : 'shop';
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      const cfg = shopCfg(shopKey);
      let p = p0;
      if (target === 'shop') {
        // 店铺等级无上限（用户 2026-12-04 定：升级与拓展脱钩）：升级只看钞票够不够，不再看拓展等级；
        // SHOP_EXPAND_REQUIRED 门已拆（祖父条款随之作废——旧店本来就能升）。拓展只做加收入。
        // 线性公式（时光 V3 §13）：费用 = ceil(当前等级 × 10,000 × (Lv.1 基础收入 / 30)^0.45)，与加成无关。
        const cost = shopUpgradeFee(shopKey, shop.level);
        p = applyDelta(p, {cash: -cost}, 'upgrade', shopKey, idemKey);
        q.updShop.run(shop.level + 1, shop.accrued_cash, shop.accrued_updated_at, user.id, shopKey);
        q.addShopSpent.run(cost, user.id, shopKey); // 累计升级投入（OQ-14 清算/卖店变现基数）
        bumpDaily(user.id, 'upgrade_1');
        refreshMainTasks(user.id);
        return {shop_key: shopKey, target: 'shop', level: shop.level + 1, cash: p.cash, cost,
          expand_level: shop.expand_level || 0, level_cap: null};
      }
      const itemKey = reqStr(b, 'item_key');
      const idx = cfg.items.findIndex((_, i) => CFG.itemKey(i) === itemKey);
      if (idx < 0) fail(400, 'BAD_ITEM', '设备不存在');
      const row = q.item.get(user.id, shopKey, itemKey);
      const lv = row ? row.level : 0;
      if (lv >= CFG.itemMaxLevel) fail(400, 'ITEM_MAX_LEVEL', '设备已满级');
      const cost = Math.ceil(cfg.baseCashPerMin * 20 * (lv + 1)); // 平衡 V1（2026-12-02 已批）：设备升级费系数 10 → 20，费用 ×6
      p = applyDelta(p, {cash: -cost}, 'upgrade', `${shopKey}:${itemKey}`, idemKey);
      q.upsertItem.run(user.id, shopKey, itemKey, lv + 1);
      q.addShopSpent.run(cost, user.id, shopKey); // 设备升级费也计入累计升级投入（OQ-14）
      bumpDaily(user.id, 'upgrade_1');
      return {shop_key: shopKey, target: 'item', item_key: itemKey, level: lv + 1, cash: p.cash};
    }, () => {
      const s = q.shop.get(user.id, shopKey);
      return {shop_key: shopKey, target, level: s ? s.level : 0, cash: q.profile.get(user.id).cash, cost: s && target === 'shop' ? shopUpgradeFee(shopKey, s.level - 1) : 0,
        expand_level: s ? (s.expand_level || 0) : 0, level_cap: null};
    });
  }

  // ---- 拓展等级（时光 V3 §12/§2.2，2.5 批）：每 50 级拓展 1 次，耗拓展图纸（blueprint 材料，致富经 = 拓展图纸，不新做道具）。
  // 拓展加成 = 拓展等级 × 5% × 店序倍率（1–6 店 ×1、7–13 店 ×1.5、14–20 店 ×2），进 (1+B) 池（见 epsOf）。
  // 拓展只做加收入（用户 2026-12-04 定：店铺等级无上限，升级与拓展脱钩）。
  // 拓展条件（留着）：店铺等级须已到 50 × (expand_level + 1) 才可拓展——这是“什么时候能拓展”，不是卡升级。
  // 拓展费用（用户 2026-12-03 13:24 定）：第 1 次 10、第 2 次 30、第 3 次 50、第 4 次 80、第 5 次 120、第 6 次 150、第 7 次 180，之后每次 +30；无满级上限。
  function shopExpandRead(user) {
    ensureProfile(user.id);
    const blueprint = (q.material.get(user.id, 'blueprint') || {count: 0}).count;
    const shops = q.shops.all(user.id).map(s => {
      const expandLevel = s.expand_level || 0;
      return {shop_key: s.shop_key, name: CFG.shops[s.shop_key].name, level: s.level,
        expand_level: expandLevel, level_cap: null,
        expand_bonus_pct: Math.round(shopExpandBonusFrac(s) * 10000) / 100,
        expand_cost_next: shopExpandCost(expandLevel)};
    });
    return {shops, blueprint};
  }
  function shopExpand(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      const expandLevel = shop.expand_level || 0;
      const cap = shopLevelCap(expandLevel);
      if (shop.level < cap) fail(400, 'SHOP_NOT_AT_CAP', '店铺未到当前拓展等级上限');
      const cost = shopExpandCost(expandLevel);
      const have = (q.material.get(user.id, 'blueprint') || {count: 0}).count;
      if (have < cost) fail(400, 'BLUEPRINT_SHORT', '拓展图纸不足');
      addMaterial(user.id, 'blueprint', -cost); // 数量已验够，不会抛 INSUFFICIENT_MATERIAL
      q.updShopExpand.run(expandLevel + 1, user.id, shopKey);
      recordLedger(user.id, 'shop_expand', shopKey, idemKey);
      const next = expandLevel + 1;
      return {shop_key: shopKey, expand_level: next, level: shop.level, level_cap: null,
        expand_bonus_pct: Math.round(next * CFG.shopExpand.bonusPerLevel * shopOrderMultiplier(shopKey) * 10000) / 100,
        expand_cost_next: shopExpandCost(next), blueprint: have - cost};
    }, () => {
      const shop = q.shop.get(user.id, shopKey);
      const expandLevel = shop ? (shop.expand_level || 0) : 0;
      const have = (q.material.get(user.id, 'blueprint') || {count: 0}).count;
      return {shop_key: shopKey, expand_level: expandLevel, level: shop ? shop.level : 0, level_cap: null,
        expand_bonus_pct: Math.round(expandLevel * CFG.shopExpand.bonusPerLevel * shopOrderMultiplier(shopKey) * 10000) / 100,
        expand_cost_next: shopExpandCost(expandLevel), blueprint: have};
    });
  }

  // ---- 5. 解锁新店 / 楼层 ----
  function shopUnlock(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      if (shopKey === 'floor_2') {
        // 2 层是视觉分区，解锁条件只有主角 15 级（第一家 2 层店玩具盲盒店解锁时，计划 §5.2 梯子）；
        // 状态由等级派生，不另存表
        if (p.level < 15) fail(400, 'LEVEL_TOO_LOW', '主角 15 级开放 2 层');
        recordLedger(user.id, 'unlock', 'floor_2', idemKey);
        return {unlocked: 'floor_2', cash: p.cash};
      }
      const cfg = shopCfg(shopKey);
      if (q.shop.get(user.id, shopKey)) fail(400, 'SHOP_ALREADY_UNLOCKED', '店铺已解锁');
      if (p.level < cfg.unlockLevel) fail(400, 'LEVEL_TOO_LOW', `主角 ${cfg.unlockLevel} 级才能解锁${cfg.name}`);
      if (p.cash < cfg.unlockCash) fail(400, 'INSUFFICIENT_CASH', '钞票不足');
      const t = now();
      p = applyDelta(p, {cash: -cfg.unlockCash}, 'unlock', shopKey, idemKey);
      q.insShop.run(user.id, shopKey, 1, t, 0, t);
      if (isStockShop(shopKey)) getStock(user.id, shopKey); // 框架店开店即满货架 12h
      const unlocked = [];
      for (const def of CFG.staff.filter(s => s.unlock === 'shop' && s.shop === shopKey)) {
        if (!q.staffOne.get(user.id, def.key)) {
          q.insStaff.run(user.id, def.key, 1, null, t, 'shop_unlock');
          unlocked.push(def.key);
        }
      }
      refreshMainTasks(user.id);
      return {unlocked: shopKey, staff_unlocked: unlocked, cash: p.cash};
    }, () => ({unlocked: shopKey, staff_unlocked: [], cash: q.profile.get(user.id).cash}));
  }

  // ---- 6. 派工（契约 V1.4 §C/§H④）：专精领域只能派同领域店；每店最多 3 人，
  // 第 2 个工位要身份 10 级、第 3 个要身份 20 级；换店派驻等级清零并重计 assigned_at，
  // 派回同一家店保留派驻等级与 assigned_at（迁移 102：取消派驻时记 last_shop_key/last_assigned_at，
  // 派驻时目标店 = last_shop_key 即按同店处理；改派他店仍清零并清掉 last_*）。休假中的伙伴须先复工。
  function staffAssign(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    const shopKey = b.shop_key == null ? null : String(b.shop_key);
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const def = staffDef(staffKey);
      if (!def) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      if (shopKey) {
        const shop = q.shop.get(user.id, shopKey);
        if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
        if (def.domain !== CFG.shops[shopKey].domain) fail(400, 'DOMAIN_MISMATCH', '专精领域与店铺不符，只能派到同领域店铺');
        if (row.on_leave) fail(400, 'STAFF_ON_LEAVE', '伙伴休假中，先复工再派驻');
        const others = q.staffInShop.all(user.id, shopKey).filter(s => s.staff_key !== staffKey);
        if (others.length >= CFG.staffSlots) fail(400, 'SHOP_SLOTS_FULL', '该店派驻位已满');
        const needLevel = CFG.slotUnlockLevels[others.length];
        if (p.level < needLevel) fail(400, 'SLOT_LOCKED', `第 ${others.length + 1} 个派驻位在身份 ${needLevel} 级开放`);
        // 同店 = 正在该店，或取消派驻前就在该店（last_shop_key）；派回恢复原 assigned_at（当日 +1 也不重计）。
        const sameShop = row.assigned_shop_key === shopKey || row.last_shop_key === shopKey;
        const keepAt = row.assigned_shop_key === shopKey ? row.assigned_at : (row.last_assigned_at || now());
        q.updStaffAssign.run(row.star, shopKey, sameShop ? keepAt : now(), user.id, staffKey);
        if (!sameShop && row.dispatch_level) q.updStaffDispatch.run(0, user.id, staffKey);
        if (row.last_shop_key) q.updStaffLastShop.run(null, null, user.id, staffKey); // 已回店/已换店，旧记录失效
      } else {
        if (row.assigned_shop_key) q.updStaffLastShop.run(row.assigned_shop_key, row.assigned_at, user.id, staffKey);
        q.updStaffAssign.run(row.star, null, null, user.id, staffKey);
      }
      recordLedger(user.id, 'staff_assign', `${staffKey}:${shopKey || ''}`, idemKey);
      if (shopKey) bumpDaily(user.id, 'assign_1'); // 只真派到店才涨：撤下（shop_key=null）不是派驻，不涨；撤下再派回同店是真派驻，照涨
      const after = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, assigned_shop_key: shopKey, dispatch_level: after.dispatch_level || 0};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, assigned_shop_key: row ? row.assigned_shop_key : null, dispatch_level: row ? (row.dispatch_level || 0) : 0};
    });
  }

  // ---- 7. 伙伴升星（用户 2026-12-04 定：升星改吃卡，不吃碎片）：只有人才升星，艺人不升星（艺人无星级，后端无艺人升星口）。
  // 升 1 星 = 1 张卡，flat，不按星级加价；卡种按人来源定（= 买这个人才时用的卡，用户 2026-12-04 Q3 定）：
  // 固定人（fixedCard，5 名）吃人资卡；obtained_via='series' 的系列人才吃该系系列卡 1 张；
  // 其余全部吃星光卡——星光卡买的（obtained_via='card'，含星光卡买的系列人）、开店送（shop_unlock）、抽奖（draw）、
  // 年卡赠礼（card_gift）、以前人才碎片换的（talent）。旧碎片升星（星光碎片 × 档 × 星、人才碎片 ×50/×100、升星碎片 ×15）全部作废。
  // 注：“人资卡买的”按身份认（fixedCard），因代码里不存在 obtained_via='hr' 的来源（人资卡目前只发不花）；固定人即使是抽奖/赠礼得来的也吃人资卡。
  function starupCardKey(def, obtainedVia) {
    if (def.fixedCard) return 'hr_card';
    if (obtainedVia === 'series' && def.series) return `series_card:${def.series}`;
    return 'starlight_card';
  }
  function starupCardName(def, obtainedVia) {
    if (def.fixedCard) return '人资卡';
    if (obtainedVia === 'series' && def.series) return '系列卡';
    return '星光卡';
  }
  function staffStarup(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    const def = staffDef(staffKey);
    if (!def) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
    const t = tierDef(def.tier);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      if (row.star >= CFG.starMax) fail(400, 'STAR_MAX', '伙伴已满星');
      const cardKey = starupCardKey(def, row.obtained_via);
      const cardName = starupCardName(def, row.obtained_via);
      if (matCount(user.id, cardKey) < 1) fail(400, 'CARD_SHORT', cardName + '不足');
      addMaterial(user.id, cardKey, -1);
      q.updStaff.run(row.star + 1, row.assigned_shop_key, user.id, staffKey);
      recordLedger(user.id, 'staff_starup', staffKey, idemKey);
      const after = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, star: row.star + 1, tier: def.tier, tier_name: t.name, material: cardKey, cost: 1, cards_left: matCount(user.id, cardKey), sales_ability: abilityOf(after, bondBonusMap(user.id)).value};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      const cardKey = row ? starupCardKey(def, row.obtained_via) : 'starlight_card';
      return {staff_key: staffKey, star: row ? row.star : 0, tier: def.tier, tier_name: t.name, material: cardKey, cost: 1, cards_left: matCount(user.id, cardKey), sales_ability: row ? abilityOf(row, bondBonusMap(user.id)).value : 0};
    });
  }

  // ---- 7b. 伙伴技能升级（伙伴 V2 §二，已批）：每条技能 1–10 级，初始 1 级；升级花资质经验，每升 1 级 = 10 × 当前技能等级；
  // 技能等级与派驻等级脱钩；效果 = 基础 × 技能等级（委任 0.02% / 打理 0.01%，见 epsOf）。资质经验来源（挑战/学校）随各自系统落地，
  // 未落地前管理端 #47 可发（任意材料键）；升星碎片/星光碎片不参与技能升级。
  // 第三技能⑤阅历精进（设计 V1.1 §三）：取已拥有⑤类人才的最高等级（单人头口径——设计例 5 按单人 Lv.10 算 ×1.30，总量按 +30% 封顶；见契约 §A20 注）。
  function specialExpLevel(userId) {
    let m = 0;
    for (const r of q.staffAll.all(userId)) {
      const def = CFG.staff.find(x => x.key === r.staff_key);
      if (def && def.special && def.special.type === 5) m = Math.max(m, r.skill_special || 1);
    }
    return m;
  }
  // 第三技能⑥才艺熏陶（设计 V1.1 §三）：主演艺人的羁绊人才是⑥类时，拍戏收入 ×(1+2%×级)；返回加成小数（无则 0）。人才须已拥有（羁绊只在双方都拥有时生效）。
  function specialFilmBonusFrac(userId, artistKey) {
    const b = CFG.bonds[artistKey];
    if (!b) return 0;
    const row = q.staffOne.get(userId, b.staff_key);
    if (!row) return 0;
    const def = CFG.staff.find(x => x.key === b.staff_key);
    if (!def || !def.special || def.special.type !== 6) return 0;
    return CFG.specialSkill.filmPerLevel * (row.skill_special || 1);
  }
  function staffSkillUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    const skill = reqStr(b, 'skill');
    if (skill !== 'delegate' && skill !== 'manage' && skill !== 'special') fail(400, 'BAD_PARAM', 'skill 须为 delegate（委任）/manage（打理）/special（第三技能）');
    // 技能升级改吃技能本（技能本 V1.2，用户 2026-12-04 定）：低级 +1 级、中级 +3 级、高级 +5 级，一次扣 1 本；三个技能都用书升，不设上限（SKILL_MAXED 已删）。
    const book = reqStr(b, 'book');
    const bookLevels = CFG.skillUpgrade.books[book];
    if (bookLevels == null) fail(400, 'BAD_PARAM', 'book 须为 skill_book_low（低级）/ skill_book_mid（中级）/ skill_book_high（高级）');
    const booksLeft = () => {
      const r = {};
      for (const k of Object.keys(CFG.skillUpgrade.books)) { const m = q.material.get(user.id, k); r[k] = m ? m.count : 0; }
      return r;
    };
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const cur = skill === 'delegate' ? (row.skill_delegate || 1) : skill === 'manage' ? (row.skill_manage || 1) : (row.skill_special || 1);
      // 先校验本子够不够（不够时回包带缺哪种本、缺几本，不扣任何东西；addMaterial 兜底仍会抛 INSUFFICIENT_MATERIAL）
      const have = q.material.get(user.id, book);
      if (!have || have.count < 1) fail(400, 'INSUFFICIENT_MATERIAL', `技能本不足（${book} 需要 1 本）`, {book, needed: 1, have: have ? have.count : 0});
      addMaterial(user.id, book, -1);
      const next = cur + bookLevels;
      if (skill === 'special') q.updSkillSpecial.run(next, user.id, staffKey);
      else q.updSkill.run(skill === 'delegate' ? next : (row.skill_delegate || 1), skill === 'manage' ? next : (row.skill_manage || 1), user.id, staffKey);
      recordLedger(user.id, 'staff_skill_upgrade', `${staffKey}:${skill}:${book}`, idemKey);
      const after = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, skill, level: next, book_used: book, books_left: booksLeft(), sales_ability: abilityOf(after, bondBonusMap(user.id)).value};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, skill, level: row ? (skill === 'delegate' ? (row.skill_delegate || 1) : skill === 'manage' ? (row.skill_manage || 1) : (row.skill_special || 1)) : 0, book_used: book, books_left: booksLeft(), sales_ability: row ? abilityOf(row, bondBonusMap(user.id)).value : 0};
    });
  }

  // ---- 人才升级（V1 稿 §二，用户 2026-12-03 定先建此系统再做晋升）：伙伴经验升人才等级 1–1000；
  // 每级费用 = 5 × 当前级（Lv.1→2 花 5、Lv.99→100 花 495；累计到 N 级 = 2.5×(N−1)×N）；每级 +10 能力（abilityOf 已含）。
  // 单次升 1 级（与身份升级同口径）。只对人才，不对艺人。
  // ---- 人才升级（V1 稿 §二 + 用户 2026-12-03 13:24 表，V3 §14；主聊纠正：晋升就是升级，一个系统——里程碑并进升级口，不另做晋升口）：
  // 伙伴经验升人才等级 1–1000，一级一级升；每级费用 = 5 × 当前级（Lv.1→2 花 5、Lv.99→100 花 495；累计到 N 级 = 2.5×(N−1)×N）；每级 +10 能力。
  // 里程碑是等级上限（主聊再纠正：不是升到里程碑那级要碎片，是升过里程碑那级要碎片）：1–100 级只花伙伴经验，100 级封顶；
  // 从 100 级升到 101 级才要低各 ×1；150→151 低各 ×3，200→201 低各 ×10；250→251 中各 ×1，300→301 中各 ×3，350→351 中各 ×10；
  // 400→401 高各 ×1 + 录用通知 ×1，450→451 高各 ×3 + 录用通知 ×1，500→501 高各 ×10 + 录用通知 ×1；
  // 550→551 特级各 ×1 + 录用通知 ×1，600→601 特级各 ×3 + 录用通知 ×1，650→651 特级各 ×10 + 录用通知 ×1；700→701 神级各 ×1 + 录用通知 ×1。
  // 每突破一个里程碑能力 +500（正常 +10 之外；promotions 列计数突破的里程碑数，abilityOf 已含 promotions×500）。只对人才，不对艺人。
  // 人才升级费用查 V3.1 表（costTable[n-1] = 从 n 级升到 n+1 级的伙伴经验；1000 级满级，无下一级费用，返 null）
  function talentCost(level) { return level >= CFG.talentLevelUp.maxLevel ? null : CFG.talentLevelUp.costTable[level - 1]; }
  // 下一级升级信息（供 state() 与 #87 回包读“下一级费用”；当前级是里程碑时，下一级还要碎片/录用通知）
  function talentNextInfo(level) {
    const m = CFG.talentMilestones.find(x => x.level === level) || null;
    return {next_cost: talentCost(level), next_milestone: m ? {level: m.level, tier: m.tier, count: m.count, fragments: CFG.fragmentSynthesize.pieces.map(p => `${p}_${m.tier}`), hire_notice: m.hireNotice || 0} : null};
  }
  function talentLevelUp(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const cur = row.talent_level || 1;
      if (cur >= CFG.talentLevelUp.maxLevel) fail(400, 'TALENT_MAXED', '人才等级已满级');
      const next = cur + 1;
      // 里程碑是等级上限：当前级是里程碑（100/150/……/700）时，升过它（到下一级）才要碎片/录用通知；升到它本身只要伙伴经验。
      const milestone = CFG.talentMilestones.find(m => m.level === cur) || null;
      const cost = talentCost(cur);
      const fragKeys = milestone ? CFG.fragmentSynthesize.pieces.map(p => `${p}_${milestone.tier}`) : [];
      // 先校验里程碑费用（碎片/录用通知不足时不扣伙伴经验；写事务失败也会整体回滚）
      if (milestone) {
        for (const k of fragKeys) {
          const m = q.material.get(user.id, k);
          if (!m || m.count < milestone.count) fail(400, 'INSUFFICIENT_MATERIAL', `碎片不足（${k} 需要 ${milestone.count}）`);
        }
        if (milestone.hireNotice) {
          const h = q.material.get(user.id, 'hire_notice');
          if (!h || h.count < milestone.hireNotice) fail(400, 'HIRE_NOTICE_SHORT', '录用通知不足');
        }
      }
      addMaterial(user.id, CFG.talentLevelUp.material, -cost); // 伙伴经验不足 → 400 INSUFFICIENT_MATERIAL
      if (milestone) {
        for (const k of fragKeys) addMaterial(user.id, k, -milestone.count);
        if (milestone.hireNotice) addMaterial(user.id, 'hire_notice', -milestone.hireNotice);
      }
      q.updStaffTalentLevel.run(next, user.id, staffKey);
      if (milestone) q.updStaffPromotions.run((row.promotions || 0) + 1, user.id, staffKey);
      recordLedger(user.id, 'talent_level_up', `${staffKey}:${next}`, idemKey);
      const after = q.staffOne.get(user.id, staffKey);
      const mat = q.material.get(user.id, CFG.talentLevelUp.material);
      const nxt = talentNextInfo(next);
      return {staff_key: staffKey, talent_level: next, promotions: after.promotions || 0, cost, milestone: milestone ? {level: milestone.level, tier: milestone.tier, count: milestone.count, fragments: fragKeys, hire_notice: milestone.hireNotice || 0} : null, partner_exp_left: mat ? mat.count : 0, sales_ability: abilityOf(after, bondBonusMap(user.id)).value, next_cost: nxt.next_cost, next_milestone: nxt.next_milestone};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      const mat = q.material.get(user.id, CFG.talentLevelUp.material);
      const lv = row ? (row.talent_level || 1) : 0;
      const nxt = lv ? talentNextInfo(lv) : {next_cost: null, next_milestone: null};
      return {staff_key: staffKey, talent_level: lv, promotions: row ? (row.promotions || 0) : 0, cost: 0, milestone: null, partner_exp_left: mat ? mat.count : 0, sales_ability: row ? abilityOf(row, bondBonusMap(user.id)).value : 0, next_cost: nxt.next_cost, next_milestone: nxt.next_milestone};
    });
  }

  // ---- 碎片兑换（20:1 只往上，拆解以后再出；按卡牌合成仿）：同件同档 20 个合 1 个上一档（低→中→高→特级→神级；神级无上档不可兑）。
  // 入参 {material_key（要兑掉的低档碎片）, count?（要合几个目标，默认 1，1–10）}；目标 = 同件上一档。
  function fragmentSynthesize(user, b = {}) {
    const idemKey = reqIdem(b);
    const srcKey = reqStr(b, 'material_key');
    const count = b.count == null ? 1 : Number(b.count);
    if (!Number.isInteger(count) || count < 1 || count > 10) fail(400, 'BAD_PARAM', 'count 须为 1-10 的整数');
    // 技能本合成（技能本 V1.2 §二，建议值 3:1 只往上）：3 低 → 1 中、3 中 → 1 高；高级已是顶档不可兑。走 #88 同口，同形回包。
    if (CFG.skillUpgrade.books[srcKey] != null) {
      const order = ['skill_book_low', 'skill_book_mid', 'skill_book_high'];
      const bi = order.indexOf(srcKey);
      if (bi >= order.length - 1) fail(400, 'BAD_MATERIAL', '高级技能本已是最高档，不可再兑');
      const targetKey = order[bi + 1];
      const cost = 3 * count;
      return writeOp(user.id, idemKey, () => {
        ensureProfile(user.id);
        if (matCount(user.id, srcKey) < cost) fail(400, 'INSUFFICIENT_MATERIAL', '技能本不足');
        addMaterial(user.id, srcKey, -cost);
        addMaterial(user.id, targetKey, count);
        recordLedger(user.id, 'skill_book_synthesize', `${srcKey}:${count}`, idemKey);
        return {material_key: srcKey, target_key: targetKey, count, material_cost: cost,
          material_left: matCount(user.id, srcKey), target_count: matCount(user.id, targetKey)};
      }, () => {
        return {material_key: srcKey, target_key: targetKey, count, material_cost: cost,
          material_left: matCount(user.id, srcKey), target_count: matCount(user.id, targetKey), idempotent: true};
      });
    }
    const m = /^([a-z]+)_(low|mid|high|elite|divine)$/.exec(srcKey);
    const tiers = CFG.fragmentSynthesize.tiers, pieces = CFG.fragmentSynthesize.pieces;
    if (!m || !pieces.includes(m[1])) fail(400, 'BAD_MATERIAL', '该材料不是可兑换的碎片');
    const ti = tiers.indexOf(m[2]);
    if (ti < 0 || ti >= tiers.length - 1) fail(400, 'BAD_MATERIAL', '神级碎片已是最高档，不可再兑');
    const targetKey = `${m[1]}_${tiers[ti + 1]}`;
    const cost = CFG.fragmentSynthesize.rate * count;
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      if (matCount(user.id, srcKey) < cost) fail(400, 'INSUFFICIENT_MATERIAL', '碎片不足');
      addMaterial(user.id, srcKey, -cost);
      addMaterial(user.id, targetKey, count);
      recordLedger(user.id, 'fragment_synthesize', `${srcKey}:${count}`, idemKey);
      return {material_key: srcKey, target_key: targetKey, count, material_cost: cost,
        material_left: matCount(user.id, srcKey), target_count: matCount(user.id, targetKey)};
    }, () => {
      return {material_key: srcKey, target_key: targetKey, count, material_cost: cost,
        material_left: matCount(user.id, srcKey), target_count: matCount(user.id, targetKey), idempotent: true};
    });
  }

  // ---- 8. 抽奖券抽伙伴（OQ-06 口径 A）：20 人全池，权重 = 8 − 档位，总权重 88
  function staffDraw(user, b = {}) {
    const idemKey = reqIdem(b);
    const count = b.count == null ? 1 : b.count;
    if (!isInt(count) || count < 1 || count > 10) fail(400, 'BAD_PARAM', '抽取次数须为 1-10');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const tickets = q.material.get(user.id, 'lottery_ticket');
      if (!tickets || tickets.count < count) fail(400, 'INSUFFICIENT_TICKET', '抽奖券不足');
      addMaterial(user.id, 'lottery_ticket', -count);
      const pool = CFG.staff.filter(s => !s.series); // #8 只抽原 20 人（OQ-06 总权重 88）；系列成员不进抽奖池
      const totalW = pool.reduce((a, s) => a + tierDef(s.tier).drawWeight, 0);
      const t = now();
      const results = [];
      for (let i = 0; i < count; i++) {
        let roll = randomInt(totalW);
        let picked = pool[pool.length - 1];
        for (const s of pool) { if (roll < tierDef(s.tier).drawWeight) { picked = s; break; } roll -= tierDef(s.tier).drawWeight; }
        const tier = tierDef(picked.tier);
        if (q.staffOne.get(user.id, picked.key)) {
          const comp = CFG.drawDuplicateCompensation;
          addMaterial(user.id, comp.material_key, comp.count);
          results.push({staff_key: picked.key, name: picked.name, tier: picked.tier, tier_name: tier.name, duplicate: true, compensation: comp});
        } else {
          q.insStaff.run(user.id, picked.key, 1, null, t, 'draw');
          results.push({staff_key: picked.key, name: picked.name, tier: picked.tier, tier_name: tier.name, duplicate: false});
        }
      }
      recordLedger(user.id, 'staff_draw', `x${count}`, idemKey);
      refreshMainTasks(user.id);
      const left = q.material.get(user.id, 'lottery_ticket');
      return {results, tickets_left: left ? left.count : 0};
    }, () => {
      const left = q.material.get(user.id, 'lottery_ticket');
      return {results: [], tickets_left: left ? left.count : 0};
    });
  }

  // ---- 9. 开一局 ----
  function purgeSessions() {
    const t = now();
    for (const [id, s] of sessions) if (s.expiresAt <= t) sessions.delete(id);
  }
  function minigameStart(user, b = {}) {
    const idemKey = reqIdem(b);
    const gameKey = reqStr(b, 'game_key');
    const shopKey = reqStr(b, 'shop_key');
    const cfg = CFG.minigames[gameKey];
    if (!cfg) fail(400, 'BAD_GAME', '小游戏不存在');
    if (!cfg.shops.includes(shopKey)) fail(400, 'BAD_SHOP', '该店没有这款小游戏');
    // 进货对局只从 #18 shop/restock 开（开局时扣免费次数、验满补钞票），不走这条
    if (b.purpose === 'restock') fail(400, 'BAD_PARAM', '进货请走 POST /api/game/shop/restock');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      purgeSessions();
      const sessionId = randomUUID();
      const seed = randomInt(1, 2147483647);
      const t = now();
      // cook 不限时：session 不设过期（expiresAt = Infinity；结算与清扫的比较对 Infinity 天然成立，用户 2026-12-04 定快餐 V1.2）
      sessions.set(sessionId, {userId: user.id, gameKey, shopKey, purpose: 'play', seed, createdAt: t, expiresAt: gameKey === 'cook' ? Infinity : t + CFG.sessionTtlMs});
      const playedToday = q.todayCountByShop.get(user.id, shopKey, shanghaiDayStart(t)).n;
      const doublePerDay = cardPerk(user.id, 'doublePerDay', CFG.doubleRewardPerDay);
      recordLedger(user.id, 'minigame_start', sessionId, idemKey);
      return {session_id: sessionId, seed, duration_sec: cfg.durationSec, double_reward_left: Math.max(0, doublePerDay - playedToday)};
    }, () => ({session_id: '', seed: 0, duration_sec: cfg.durationSec, double_reward_left: 0}));
  }

  // ---- 10. 交结算 ----
  // 小游戏结算 V1（minigame-settlement-design-v1.md，用户 2026-12-03 06:30 定⑦）：
  // 钞票 = 该店小时收入（eps/秒 ×3600，含委任/打理/商场等全部加成）× 星率（3★ 20% / 2★ 10% / 1★ 5% / 0★ 0），向上取整；
  // 双倍次数内的局钞票 ×2（只翻钞票：三星 = 小时收入 ×40% 的口径，取“基础奖励 ×2”字面算，例 1845.9/小时三星双倍 = 370×2 = 740）；
  // 阅历按星 10/15/20（0★ 0）；口碑 3★ +10 其余 0；随机材料 3★ ×1；新鲜度 3★ ×2 仅生鲜/美妆；失败（0★）0 钞票 0 阅历，不扣不罚。
  // 双倍次数按店算（无卡 5/月卡 7/年卡 10，双卡取高，cardPerk 取 max），每天 0 点（上海）刷新；进货对局不吃双倍、不发钞票
  // （箱数 + 成本 + 阅历 + 新鲜度按新口径：新鲜度仅生鲜/美妆三星 ×2，旧“每局 ×2、三星 ×4、全进货店”作废）。
  // 注意：结算仍走本口（session 验分防刷），设计稿写的 POST /api/game/minigame/settle {shop_id, game_key, score, stars}
  // 是同一结算步骤的简写——不另开无 session 的信任前端星级口（主聊 2026-12-03 07:01 定：不开 /settle）。
  // 中途退出（主聊 2026-12-03 07:01 定，做）：finish 体传 quit: true（须严格为 true）→ 给一半基础奖励，不吃双倍次数，
  // 也不翻倍（退出不算双倍局）；退出局不写 game_minigame_records（不占当日双倍次数、不刷新 best_score）。
  // “一半”口径：钞票 ceil(基础/2)（与设计“向上取整”一致）、阅历 floor(按星/2)（10/15/20→5/7/10）、口碑 3★ 10→5、
  // 随机材料 3★ 1→0（拆不开）、新鲜度 3★ 2→1、进货箱数 floor(箱/2)（4/3/2/1→2/1/1/0，成本仍按实际补进小时算）。
  function minigameFinish(user, b = {}) {
    const idemKey = reqIdem(b);
    const sessionId = reqStr(b, 'session_id', 128);
    const ops = b.ops_summary || {};
    const scoreClaim = b.score_claim;
    const quit = b.quit === true;
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      const s = sessions.get(sessionId);
      if (!s) fail(404, 'SESSION_NOT_FOUND', '对局不存在或已结算');
      sessions.delete(sessionId);
      if (s.userId !== user.id) fail(403, 'SESSION_NOT_OWNED', '对局不属于你');
      if (now() > s.expiresAt) fail(400, 'SESSION_EXPIRED', '对局已超时，按放弃处理');
      const cfg = CFG.minigames[s.gameKey];
      const done = ops.done, errors = ops.errors, maxCombo = ops.max_combo;
      if (!isInt(done) || !isInt(errors) || !isInt(maxCombo) || done < 0 || errors < 0 || maxCombo < 0 || done > cfg.maxActions) {
        fail(400, 'INVALID_SCORE', '操作摘要不正确');
      }
      // 验分：分数必须与操作摘要按配置公式算出的一致（v1 为操作一致性校验；种子确定性复算为二期）
      const computed = Math.max(0, done * cfg.scorePerDone + maxCombo * cfg.scorePerCombo + errors * cfg.scorePerError);
      if (!isInt(scoreClaim) || scoreClaim !== computed) fail(400, 'INVALID_SCORE', '分数与操作记录对不上');
      const t = now();
      let stars = computed >= cfg.starAt[3] ? 3 : computed >= cfg.starAt[2] ? 2 : computed >= cfg.starAt[1] ? 1 : 0;
      // 进货丰富化（2026-12-03，后端二号；用户已批方案）：tapCount 语义改成本局总份数（按钮点数 + 货物分值 + 连击奖励 + 道具加成），
      // stock 局以后端 tapCount 重算星级（3★ ≥40、2★ 25–39、1★ 10–24、0★ <10；上架正确率 <50% 直接 0★），tapCount >100 按 100 封顶；
      // ops.done = 正确上架次数（含按钮点数与货物点数），errors = 放错次数，max_combo = 最高连击；计分公式不变。
      // 不传 tapCount 的旧前端走原分数星级（平滑过渡）。tapCount 不参与分数校验（分数仍按 ops 公式验）。
      let tapCountUsed = null;
      if (s.gameKey === 'stock' && b.tapCount != null) {
        if (!isInt(b.tapCount) || b.tapCount < 0) fail(400, 'INVALID_SCORE', '点货次数不正确');
        tapCountUsed = Math.min(b.tapCount, 100);
        const accuracy = (done + errors) > 0 ? done / (done + errors) : 1;
        stars = accuracy < 0.5 ? 0 : tapCountUsed >= 40 ? 3 : tapCountUsed >= 25 ? 2 : tapCountUsed >= 10 ? 1 : 0;
      }
      const expGained = quit ? Math.floor((cfg.expByStars[stars] ?? 0) / 2) : (cfg.expByStars[stars] ?? 0); // #10 通用响应补 exp_gained（§A0/§E8：按星给阅历，0★ 0/1★ 10/2★ 15/3★ 20；退出局减半 floor）
      const doublePerDay = cardPerk(user.id, 'doublePerDay', CFG.doubleRewardPerDay);
      const playedToday = q.todayCountByShop.get(user.id, s.shopKey, shanghaiDayStart(t)).n;
      const doubleLeftAfter = quit ? Math.max(0, doublePerDay - playedToday) : Math.max(0, doublePerDay - playedToday - 1);
      // 进货对局（#18 开局，purpose=restock）：星级→箱数，不发钞票、不吃双倍；
      // 按实际补进的小时数收费（基础每分钟收益 ×720×60%×补进小时/12），货架顶满 12h。
      if (s.purpose === 'restock') {
        const boxes = quit ? Math.floor((CFG.restockBoxesByStars[stars] ?? 1) / 2) : (CFG.restockBoxesByStars[stars] ?? 1);
        const stock = getStock(user.id, s.shopKey);
        const hoursAdded = Math.min(CFG.shelfFullHours - stock.stock_hours, boxes * CFG.boxHours);
        const perMin = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === s.shopKey)?.eps || 0) * 60;
        const cost = Math.ceil(perMin * CFG.restockCostMin * CFG.restockCostRate * (hoursAdded / CFG.shelfFullHours));
        let p = applyDelta(p0, {cash: -cost}, 'restock', s.shopKey, idemKey);
        // 新鲜度（结算 V1）：仅生鲜超市/美妆精品店三星 ×2；退出局 ×1；其余星/其余店 0
        const freshnessGained = (stars >= 3 && CFG.minigameFreshness.shops.includes(s.shopKey)) ? (quit ? 1 : CFG.minigameFreshness.threeStar) : 0;
        if (freshnessGained) addMaterial(user.id, 'freshness', freshnessGained);
        setStock(user.id, s.shopKey, stock.stock_hours + hoursAdded, t);
        if (!quit) q.insRecord.run(user.id, s.gameKey, s.shopKey, computed, stars, 0, t);
        p = grantExp(p, expGained); // 阅历按星给（TEST-004：1★ 10 / 2★ 15 / 3★ 20 / 0★ 0；退出局减半）
        bumpDaily(user.id, 'minigame_2');
        refreshMainTasks(user.id);
        const after = getStock(user.id, s.shopKey);
        return {score: computed, stars, boxes_received: boxes, hours_added: hoursAdded, stock_hours: after.stock_hours, restock_cost: cost, freshness_gained: freshnessGained, exp_gained: expGained, cash: p.cash, exp: p.exp, level: p.level, double_reward_left: doubleLeftAfter, quit, ...(tapCountUsed != null ? {tap_count: tapCountUsed} : {})};
      }
      const doubleReward = quit ? false : playedToday < doublePerDay;
      const hourly = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === s.shopKey)?.eps || 0) * 3600;
      const baseCash = Math.ceil(hourly * (CFG.minigameCashPct[stars] ?? 0));
      const cashEarned = quit ? Math.ceil(baseCash / 2) : (doubleReward ? baseCash * 2 : baseCash);
      const repGain = stars >= 3 ? (quit ? 5 : 10) : 0;
      const randomMatGained = quit ? 0 : (stars >= 3 ? 1 : 0);
      const freshnessGained = (stars >= 3 && CFG.minigameFreshness.shops.includes(s.shopKey)) ? (quit ? 1 : CFG.minigameFreshness.threeStar) : 0;
      if (!quit) q.insRecord.run(user.id, s.gameKey, s.shopKey, computed, stars, cashEarned, t);
      let p = applyDelta(p0, {cash: cashEarned, reputation: repGain}, 'minigame', sessionId, idemKey);
      addEarned(user.id, cashEarned);
      if (randomMatGained) grantMaterials(user.id, {random_material: 1});
      if (freshnessGained) addMaterial(user.id, 'freshness', freshnessGained);
      p = grantExp(p, expGained); // 阅历按星给（TEST-004：1★ 10 / 2★ 15 / 3★ 20 / 0★ 0）
      bumpDaily(user.id, 'minigame_2');
      refreshMainTasks(user.id);
      const best = q.bestScore.get(user.id, s.shopKey, s.gameKey); // 最佳按本店本款
      return {score: computed, stars, cash_earned: cashEarned, reputation_gained: repGain, random_material_gained: randomMatGained, freshness_gained: freshnessGained, best_score: best ? best.score : computed, exp_gained: expGained, cash: p.cash, exp: p.exp, level: p.level, double_reward: doubleReward, double_reward_left: doubleLeftAfter, quit, ...(tapCountUsed != null ? {tap_count: tapCountUsed} : {})};
    }, () => {
      const p = q.profile.get(user.id);
      return {score: 0, stars: 0, cash_earned: 0, reputation_gained: 0, random_material_gained: 0, freshness_gained: 0, best_score: 0, exp_gained: 0, cash: p.cash, exp: p.exp, level: p.level, double_reward: false, double_reward_left: 0};
    });
  }

  // ---- 11. 问事件 ----
  function eventTrigger(user) {
    ensureProfile(user.id);
    return {event: pubEvent(q.pendingEvent.get(user.id))};
  }

  // ---- 12. 处理事件 ----
  function eventResolve(user, b = {}) {
    const idemKey = reqIdem(b);
    const eventId = b.event_id;
    if (!isInt(eventId)) fail(400, 'BAD_PARAM', '参数 event_id 不正确');
    const choice = reqStr(b, 'choice');
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      const ev = q.eventById.get(eventId, user.id);
      if (!ev) fail(404, 'EVENT_NOT_FOUND', '事件不存在');
      if (ev.status !== 'pending') fail(400, 'EVENT_NOT_PENDING', '事件已处理');
      const def = CFG.events[ev.event_key];
      const reward = def && def.choices[choice];
      if (!reward) fail(400, 'BAD_CHOICE', '处理选项不正确');
      let p = p0;
      if (reward.cash || reward.reputation) p = applyDelta(p, {cash: reward.cash, reputation: reward.reputation}, 'event', String(eventId), idemKey);
      if (reward.cash) addEarned(user.id, reward.cash);
      else recordLedger(user.id, 'event', String(eventId), idemKey);
      q.updEvent.run(now(), JSON.stringify(reward), eventId);
      bumpDaily(user.id, 'event_1');
      return {reward: {cash: reward.cash, reputation: reward.reputation}, cash: p.cash};
    }, () => ({reward: {cash: 0, reputation: 0}, cash: q.profile.get(user.id).cash}));
  }

  // ---- 13. 领任务奖励 ----
  function taskClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const taskKey = reqStr(b, 'task_key');
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      const wdef = CFG.welfareTasks.find(t => t.key === taskKey);
      const wkind = wdef ? wdef.kind : null;
      const isDaily = taskKey === 'card_daily' || taskKey === 'daily_chest' || CFG.dailyTasks.some(t => t.key === taskKey) || !!wdef;
      const day = isDaily ? dayKey(now()) : 'main';
      const row = q.task.get(user.id, taskKey, day);
      if (!row) fail(404, 'TASK_NOT_FOUND', '任务不存在');
      if (row.status === 'claimed') fail(400, 'ALREADY_CLAIMED', '奖励已领取');
      // 福利任务领取规则（主聊 2026-12-03 07:16 定，修 online_60min 白嫖口）：
      // online 档服务端验时长：game_online_daily（迁移 088）记的当日在线秒数是准数，
      // online_minutes_today >= target 才可领，不够 → TASK_NOT_DONE；checkin 档仍由客户端按
      // 连续签到断言（服务端没记连续天数，无法独立核验），服务端只控每天 1 个格子；其余任务仍须 status='done' 才可领。
      if (wkind === 'online') {
        const minutes = Math.floor(onlineToday(user.id, now()) / 60);
        if (minutes < wdef.target) fail(400, 'TASK_NOT_DONE', `在线时长未达到 ${wdef.target} 分钟`);
      }
      if (wkind === 'checkin') {
        // 每天只领 1 个签到格子：今天有没有别的 checkin_d* 已领
        const claimedToday = CFG.welfareTasks.some(t => {
          if (t.kind !== 'checkin' || t.key === taskKey) return false;
          const r = q.task.get(user.id, t.key, day);
          return r && r.status === 'claimed';
        });
        if (claimedToday) fail(400, 'ALREADY_CLAIMED', '今日已签到');
      }
      if (wkind === 'makeup') {
        // 补签（福利表 V1.2 §三 3.3）：20 钻石/次，每周最多 2 次（周一起算）；只补最近缺失的一天
        // 由客户端判定（只在断签昨天时才显示按钮），服务端只控费用 + 周 cap；补签本身不发物品奖励，
        // 连续天数由客户端在领取成功后恢复，玩家当天再正常签到领当日格子。
        const weekCount = q.makeupWeekCount.get(user.id, weekStartKey(now())).n;
        if (weekCount >= CFG.welfareMakeup.maxPerWeek) fail(400, 'MAKEUP_LIMIT', '本周补签次数已用完');
        let p = p0;
        if (p.diamond < CFG.welfareMakeup.diamondCost) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
        p = applyDelta(p, {diamond: -CFG.welfareMakeup.diamondCost}, 'welfare', taskKey, idemKey);
        q.updTask.run(row.progress, 'claimed', user.id, taskKey, day);
        return {reward: {}, cash: p.cash, diamond: p.diamond, activity_gained: 0}; // 补签只补领，不算新签到，不给活跃度
      }
      if (!wkind && row.status !== 'done') fail(400, 'TASK_NOT_DONE', '任务尚未完成');
      const def = taskDef(taskKey, user.id);
      const reward = def.reward || {};
      let p = p0;
      if (reward.cash || reward.reputation) p = applyDelta(p, {cash: reward.cash || 0, reputation: reward.reputation || 0}, 'task_claim', taskKey, idemKey);
      if (reward.cash) addEarned(user.id, reward.cash);
      else recordLedger(user.id, 'task_claim', taskKey, idemKey);
      // 任务钻石（§E10 具名清单，不新增）：主线任务每个 20 钻 reason growth_task；
      // 福利签到钻石 reason checkin（清单里已有）；福利在线钻石 reason welfare（本批新增的具名口）。
      if (reward.diamond) {
        const reason = wkind === 'checkin' ? 'checkin' : wkind === 'online' ? 'welfare' : 'growth_task';
        p = applyDelta(p, {diamond: reward.diamond}, reason, taskKey, idemKey + ':diamond', {admin: true});
      }
      if (reward.materials) grantMaterials(user.id, reward.materials);
      // 任务阅历：每日任务每个 10（主聊 2026-12-02 03:2x 定）；主线任务按 §E8 准表 20–50（03:4x 补；配置里没 exp 字段是同一个毛病）
      // 第三技能⑤阅历精进（设计 V1.1 §三）：每日任务阅历 ×(1+3%×已拥有⑤类人才最高级)，向下取整；主线任务不加。
      let expGranted = 0;
      if (reward.exp) {
        expGranted = isDaily ? Math.floor(reward.exp * (1 + CFG.specialSkill.expPerLevel * specialExpLevel(user.id))) : reward.exp;
        p = grantExp(p, expGranted);
      }
      q.updTask.run(row.progress, 'claimed', user.id, taskKey, day);
      // 第三批 Q2（宣传卡来源其一）：每日任务每完成 1 个给 publicity_card ×2（与活跃度钩子同口径；
      // 补签早退分支不给，card_daily/daily_chest 不给）。grantMaterials 不写 ledger——taskClaim 本口已有 ledger 行。
      let publicityCards = 0;
      if (CFG.dailyTasks.some(t => t.key === taskKey)) {
        publicityCards = 2;
        grantMaterials(user.id, {publicity_card: publicityCards});
      }
      // 活跃度钩子（活动系统 V1.2 §九第 2 条）：每日任务 +20（日 cap 100）、签到 +10（日 cap 10）、主线任务 +10（无日上限）；
      // 补签不给（早退分支已 return）、在线档不给（在线时长不是活跃度来源）、daily_chest/card_daily 不给。
      let actGained = 0;
      if (CFG.dailyTasks.some(t => t.key === taskKey)) actGained = activityHook(user.id, 'daily_tasks');
      else if (wkind === 'checkin') actGained = activityHook(user.id, 'checkin');
      else if (CFG.mainTasks.some(t => t.key === taskKey)) actGained = activityHook(user.id, 'main');
      const rewardOut = expGranted ? {...reward, exp: expGranted} : {...reward};
      if (publicityCards) rewardOut.materials = {...(rewardOut.materials || {}), publicity_card: (rewardOut.materials?.publicity_card || 0) + publicityCards};
      return {reward: rewardOut, cash: p.cash, diamond: p.diamond, activity_gained: actGained};
    }, () => {
      const p = q.profile.get(user.id);
      return {reward: {}, cash: p.cash, diamond: p.diamond, activity_gained: 0};
    });
  }

  // ---- 等级礼包 + 成长基金（设计 level-gift-growth-fund-v1.md；迁移 096）----
  // 等级礼包：设计只给了表和领取规则，没给口。任务系统是按天建行的（daily/welfare 当天行，
  // main 行是 40 个主线任务的），终身 1 次的等级礼包塞不进去——所以按成长基金同款模式
  // 单独立口：GET /api/game/welfare/level-gift（10 档 + reached/claimed）+
  // POST /api/game/welfare/level-gift/claim {level}（单档领）。钻石具名口 level_gift
  // （§E10 钻石清单新增：每档 20 级起 ×20、50 级 ×40；与主线任务 growth_task 同源口径）。
  function levelGiftGet(user) {
    const p = ensureProfile(user.id);
    const claimed = new Set(q.levelGiftClaims.all(user.id).map(r => r.level));
    const gifts = CFG.levelGifts.map(t => ({...t, reached: p.level >= t.level, claimed: claimed.has(t.level)}));
    return {gifts, level: p.level};
  }
  function levelGiftClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const level = b && Number.isInteger(b.level) ? b.level : 0;
    return writeOp(user.id, idemKey, () => {
      const tier = CFG.levelGifts.find(t => t.level === level);
      if (!tier) fail(400, 'BAD_LEVEL', '等级礼包不存在');
      const p0 = ensureProfile(user.id);
      if (p0.level < level) fail(400, 'LEVEL_LOW', '等级未达到');
      if (q.levelGiftClaims.all(user.id).some(r => r.level === level)) fail(400, 'ALREADY_CLAIMED', '该档礼包已领取');
      let p = p0;
      // 钞票 applyDelta 写裸 idem_key 做幂等锚（每档钞票都 >0，锚一定在）；钻石走 :diamond 后缀
      if (tier.cash) p = applyDelta(p, {cash: tier.cash}, 'level_gift', `level:${level}`, idemKey);
      if (tier.cash) addEarned(user.id, tier.cash);
      else recordLedger(user.id, 'level_gift', `level:${level}`, idemKey);
      if (tier.diamond) p = applyDelta(p, {diamond: tier.diamond}, 'level_gift', `level:${level}`, idemKey + ':diamond', {admin: true});
      grantMaterials(user.id, {lottery_ticket: tier.lottery_ticket, random_material: tier.random_material});
      q.levelGiftClaimIns.run(user.id, level, now());
      return {level, reward: {cash: tier.cash, lottery_ticket: tier.lottery_ticket, random_material: tier.random_material, diamond: tier.diamond}, cash: p.cash, diamond: p.diamond};
    }, () => {
      const p = q.profile.get(user.id);
      const t = CFG.levelGifts.find(x => x.level === level) || {};
      return {level, reward: {cash: t.cash || 0, lottery_ticket: t.lottery_ticket || 0, random_material: t.random_material || 0, diamond: t.diamond || 0}, cash: p ? p.cash : 0, diamond: p ? p.diamond : 0};
    });
  }
  // 成长基金：30 VB 终身买 1 次（priceVb 是配置，改价不改结构），9 档共返钻石 ×6,000。
  // claim {level?}：给 level 领单档；不给则一次领完当前已达且未领的全部档（设计“一次领完”）。
  // 钻石具名口 growth_fund（§E10 钻石清单新增）；买基金是 VB 消费口，reason growth_fund_buy。
  function growthFundGet(user) {
    const p = ensureProfile(user.id);
    const purchased = !!q.fundGet.get(user.id);
    const claimed = new Set(q.fundClaims.all(user.id).map(r => r.level));
    const tranches = CFG.growthFund.tranches.map(t => ({...t, reached: p.level >= t.level, claimed: claimed.has(t.level)}));
    const next = tranches.find(t => !t.claimed) || null;
    return {
      purchased, price_vb: CFG.growthFund.priceVb,
      total_diamond: CFG.growthFund.tranches.reduce((s, t) => s + t.diamond, 0),
      claimed_diamond: tranches.filter(t => t.claimed).reduce((s, t) => s + t.diamond, 0),
      level: p.level, tranches, next,
    };
  }
  function growthFundBuy(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      if (q.fundGet.get(user.id)) fail(400, 'FUND_ALREADY_BOUGHT', '成长基金已购买，终身限购 1 次');
      if (p0.vb < CFG.growthFund.priceVb) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
      const p = applyDelta(p0, {vb: -CFG.growthFund.priceVb}, 'growth_fund_buy', 'fund', idemKey);
      q.fundIns.run(user.id, now());
      return {purchased: true, price_vb: CFG.growthFund.priceVb, vb: p.vb};
    }, () => {
      const p = q.profile.get(user.id);
      return {purchased: true, price_vb: CFG.growthFund.priceVb, vb: p ? p.vb : 0};
    });
  }
  function growthFundClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const level = b && Number.isInteger(b.level) ? b.level : null;
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      if (!q.fundGet.get(user.id)) fail(400, 'FUND_NOT_BOUGHT', '未购买成长基金');
      const claimed = new Set(q.fundClaims.all(user.id).map(r => r.level));
      let targets;
      if (level !== null) {
        const t = CFG.growthFund.tranches.find(x => x.level === level);
        if (!t) fail(400, 'BAD_LEVEL', '成长基金没有这一档');
        if (p0.level < level) fail(400, 'LEVEL_LOW', '等级未达到');
        if (claimed.has(level)) fail(400, 'ALREADY_CLAIMED', '该档已领取');
        targets = [t];
      } else {
        targets = CFG.growthFund.tranches.filter(t => p0.level >= t.level && !claimed.has(t.level));
        if (!targets.length) fail(400, 'NOTHING_TO_CLAIM', '暂无可领取的奖励');
      }
      let p = p0;
      let first = true;
      for (const t of targets) {
        // 第一笔用裸 idem_key 做幂等锚（writeOp 靠流水 idem_key 认重放），其余用 :level 后缀
        p = applyDelta(p, {diamond: t.diamond}, 'growth_fund', `level:${t.level}`, first ? idemKey : idemKey + ':' + t.level, {admin: true});
        first = false;
        q.fundClaimIns.run(user.id, t.level, now());
      }
      const total = targets.reduce((s, t) => s + t.diamond, 0);
      return {claimed: targets.map(t => ({level: t.level, diamond: t.diamond})), total_diamond: total, diamond: p.diamond};
    }, () => {
      const p = q.profile.get(user.id);
      const claimed = new Set(q.fundClaims.all(user.id).map(r => r.level));
      const list = CFG.growthFund.tranches.filter(t => claimed.has(t.level)).map(t => ({level: t.level, diamond: t.diamond}));
      return {claimed: list, total_diamond: list.reduce((s, t) => s + t.diamond, 0), diamond: p ? p.diamond : 0};
    });
  }

  // ---- 14. 商店列表 ----
  // 反馈 #3 ①：store() 加 purchases（只含当前周期内有行的 sku；只含现行七店配置里的 sku——钻石礼包/商战/会馆/宴会/香水/影视城/主商城钻石胶卷；
  // 删档商品的旧行、过期周期的行不返；前端用 count >= item.limit.count 置灰）。
  const SHOP_ITEMS = [...CFG.diamondPacks, ...CFG.warShop, ...CFG.guildShop, ...CFG.banquetShop, ...CFG.perfumeShop, ...CFG.filmCityShop, ...CFG.filmDiamondShop, ...CFG.travelTicketPack, ...CFG.skillBookShop, ...CFG.publicityShop, ...CFG.trainTicketShop];
  function purchasesOf(userId) {
    const out = {};
    const cfgBySku = new Map(SHOP_ITEMS.map(it => [it.sku, it]));
    for (const row of q.storePurchasesAll.all(userId)) {
      const item = cfgBySku.get(row.sku);
      if (!item) continue;
      if (row.period_key !== shopPeriodKey(item.limit.period, now())) continue;
      out[row.sku] = {count: row.count, period_key: row.period_key};
    }
    return out;
  }
  // storeBuy 买完回显：只含本次买的 sku（买完后的数 + period_key）；无行（卡/VB/加速）返 {}。
  function purchaseEcho(userId, sku) {
    const item = SHOP_ITEMS.find(x => x.sku === sku);
    if (!item) return {};
    const key = shopPeriodKey(item.limit.period, now());
    const row = q.storePurchaseGet.get(userId, sku, key);
    if (!row) return {};
    return {[sku]: {count: row.count, period_key: row.period_key}};
  }
  function store(user) {
    const p = ensureProfile(user.id);
    return {
      balances: {...balancesOf(p), ...shopCoinBalances(user.id)},
      owned_cards: cardsOf(p),
      purchases: purchasesOf(user.id),
      vb_packs: CFG.vbPacks.map(x => ({sku: x.sku, price_vb: x.priceVb, contents: x.contents})),
      cards: CFG.cards.map(x => ({sku: x.sku, name: x.name, price_vb: x.priceVb, days: x.days, offline_cap_hours: x.offlineCapHours, perks: x.perks})),
      // VB 加速卡清单（契约 V1.4 §E1，走 store/buy；VB 只走官方发放）
      boosts: CFG.boosts.map(x => ({sku: x.sku, name: x.name, price_vb: x.priceVb, duration_ms: x.durationMs || null})),
      active_boosts: activeBoosts(user.id),
      offline_caps: CFG.offlineCaps,
      // 盲盒系列清单（确认框要盒子名 + 价格 + 奖品列表 + 概率，前端不写死，从这里下发）
      blindbox: {
        rates: CFG.blindbox.rates,
        duplicate_shards: CFG.blindbox.duplicateShards,
        series: CFG.blindbox.series.map(s => ({series_key: s.key, name: s.name, price_cash: s.priceCash, prizes: s.prizes})),
        mythic: CFG.blindbox.mythic,
      },
      // 商城新增 V1（2026-12-02，主聊派单）：钻石礼包 6 档 + 阅历卡 2 件 + 商战商城 14 件 + 会馆商城 23 件 + 宴会商城 20 件 + 香水商城 3 件 + 5 页签。
      // 影视城胶卷 1 件（500 钞票/张，日限 20）+ 主商城钻石胶卷 1 件（20 钻石/张，日限 20）是用户 2026-12-03 06:30 定⑥补的两路（日限 20 是用户 06:32 纠正）。
      // 与前端 mock.js 的 DIAMOND_PACKS / WAR_SHOP / GUILD_SHOP / BANQUET_SHOP 同源，后端是唯一真源。
      // 会馆/宴会两店本批只供展示（买口随 item 4 会馆/宴会系统落）；未落之前对应页签按 locked_text 显示锁定态。
      mall_tabs: CFG.mallTabs,
      diamond_packs: CFG.diamondPacks,
      war_shop: CFG.warShop,
      guild_shop: CFG.guildShop,
      banquet_shop: CFG.banquetShop,
      perfume_shop: CFG.perfumeShop,
      film_city_shop: CFG.filmCityShop,
      film_diamond_shop: CFG.filmDiamondShop,
      travel_ticket_pack: CFG.travelTicketPack,
      skill_book_shop: CFG.skillBookShop, // 技能本 V1.2 §二：主商城技能道具页（低 5000 钞票/日 20、中 20 钻/日 5、高 50 钻/日 2）
      publicity_shop: CFG.publicityShop, // 第三批 Q2：主商城宣传卡 10 钻/张、日限 100（另见 taskClaim 每日任务 +2）
      train_ticket_shop: CFG.trainTicketShop, // 第三批 Q4：特训券 2 培训币/张、日限 2（培训币第一个出口）
    };
  }

  // ---- 15. 购买 ----
  function storeBuy(user, b = {}) {
    const idemKey = reqIdem(b);
    const sku = reqStr(b, 'sku');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const pack = CFG.vbPacks.find(x => x.sku === sku);
      if (pack) {
        if (!pack.contents) fail(409, 'STORE_CONTENT_TBD', '礼包内容待定，暂未上架');
        if (p.vb < pack.priceVb) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
        const c = pack.contents;
        // VB 礼包化（§E10）：花 VB 买礼包、礼包里含钻石，不算“买钻石”（VB 是官方发的货币，不是真钱）。
        // 一次事务内同时完成扣 VB 与发奖（钻石 / 钞票 / 口碑进同一笔流水，reason 'store_buy'，ref = sku）；
        // admin: true——钻石数是服务端按礼包档定额的，不是玩家自选（与 mailClaim 的具名奖励同口径，见 applyDelta）。
        p = applyDelta(p, {vb: -pack.priceVb, diamond: c.diamond || 0, cash: c.cash || 0, reputation: c.reputation || 0}, 'store_buy', sku, idemKey, {admin: true});
        if (c.materials) grantMaterials(user.id, c.materials);
        if (c.title) grantTitle(user.id, c.title);
        return {sku, balances: balancesOf(p)};
      }
      const card = CFG.cards.find(x => x.sku === sku);
      if (card) {
      if (card.priceVb == null) fail(409, 'STORE_CONTENT_TBD', '卡价待定，暂未上架');
      if (p.vb < card.priceVb) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
      // 双卡并行（V1.3）：月卡年卡可同开，无 CARD_ACTIVE 拦截；每张卡各自独立续期——
      // 未到期在各自过期日上顺延（月卡 +30 天，年卡 +365 天），已到期从购买日起算。
      p = applyDelta(p, {vb: -card.priceVb}, 'store_buy', sku, idemKey);
      const type = sku === 'card_monthly' ? 'monthly' : 'yearly';
      const col = type === 'monthly' ? 'monthly_expires_at' : 'yearly_expires_at';
      const cur = p[col];
      const expires = (cur && cur > now())
        ? cur + card.days * 86400 * 1000
        : now() + card.days * 86400 * 1000;
      if (type === 'monthly') q.updCardMonthly.run(expires, user.id);
      else q.updCardYearly.run(expires, user.id);
      // 购买即得（卡权益方案 V1.1 §2）：当场发材料；年卡另发专属称号「时尚大亨」
      if (card.perks.instantReward && card.perks.instantReward.materials) {
        grantMaterials(user.id, card.perks.instantReward.materials);
      }
      if (card.perks.title) grantTitle(user.id, card.perks.title);
      // 年卡开卡赠：每次购买年卡赠随机未拥有伙伴 ×1（20 名原 roster 里抽，系列成员不进赠礼池；已全拥有则转星光碎片 ×30，卡方案 V1.1 §4）
      let giftStaff = null;
      let giftStarShards = 0;
      if (type === 'yearly') {
        const owned = new Set(q.staff.all(user.id).map(s => s.staff_key));
        const unowned = CFG.staff.filter(s => !s.series && !owned.has(s.key));
        if (unowned.length) {
          const picked = unowned[randomInt(unowned.length)];
          giftStaff = {staff_key: picked.key, name: picked.name, tier: picked.tier, tier_name: tierDef(picked.tier).name};
          q.insStaff.run(user.id, picked.key, 1, null, now(), 'card_gift');
        } else {
          giftStarShards = CFG.cardGiftAllOwnedShards;
          addMaterial(user.id, 'star_shard', giftStarShards);
        }
      }
      return {sku, balances: balancesOf(q.profile.get(user.id)), cards: cardsOf(q.profile.get(user.id)), gift_staff: giftStaff, gift_star_shards: giftStarShards};
      }
      // VB 加速卡（契约 V1.4 §E1）：收益 ×2（一次一张）、立即补货（全店补满，按补的小时折价，不占免费次数）、
      // 免税卡（当天税为 0）、破产保护卡（留待清算时消耗）。VB 与钞票同笔流水（ledger idem_key 唯一）。
      const boost = CFG.boosts.find(x => x.sku === sku);
      if (boost) {
        if (p.vb < boost.priceVb) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
        if (boost.sku === 'boost_income_x2') {
          if (activeBoost(user.id, 'income_x2')) fail(400, 'BOOST_ACTIVE', '收益加速卡已生效');
          p = applyDelta(p, {vb: -boost.priceVb}, 'store_buy', sku, idemKey);
          q.insBoost.run(user.id, 'income_x2', now() + boost.durationMs, '{}', now());
        } else if (boost.sku === 'boost_instant_restock') {
          const econ = loadEconomy(user.id);
          const epsMap = Object.fromEntries(econ.epsByShop.map(e => [e.shop_key, e.eps]));
          let totalCost = 0;
          const filled = [];
          for (const shopKey of CFG.stockFrameworkShops) {
            const shop = q.shop.get(user.id, shopKey);
            if (!shop) continue;
            const stock = getStock(user.id, shopKey);
            const hours = CFG.shelfFullHours - stock.stock_hours;
            if (hours <= 0) continue;
            totalCost += Math.ceil((epsMap[shopKey] || 0) * 60 * 60 * hours * CFG.restockCostRate);
            filled.push(shopKey);
          }
          p = applyDelta(p, {vb: -boost.priceVb, cash: -totalCost}, 'store_buy', sku, idemKey);
          for (const shopKey of filled) setStock(user.id, shopKey, CFG.shelfFullHours, now());
        } else if (boost.sku === 'boost_tax_free') {
          p = applyDelta(p, {vb: -boost.priceVb}, 'store_buy', sku, idemKey);
          const today = dayKey(now());
          q.insBoost.run(user.id, 'tax_free', dayStartMs(nextDayKey(today)), JSON.stringify({day_key: today}), now());
        } else if (boost.sku === 'boost_protection') {
          p = applyDelta(p, {vb: -boost.priceVb}, 'store_buy', sku, idemKey);
          q.insBoost.run(user.id, 'protection', null, '{}', now());
        }
        return {sku, balances: balancesOf(q.profile.get(user.id)), boosts: activeBoosts(user.id)};
      }
      // 商城新增 V1（2026-12-02，主聊派单）：钻石礼包 6 档 + 阅历卡 2 件 + 商战商城 14 件 + 会馆商城 23 件。
      // 钻石礼包：扣 profile.diamond（花钻石买钞票 + 材料，不返钻石）；商战商城：扣 war_coin 材料，
      // 商战解锁 V1（business-war-unlock-v1.md，用户 2026-12-02 23:18 定死）：拥有 3 名以上人才开（不是 60 级）；
      // 会馆商城：扣会馆币材料（club_coin），要加入会馆 + 会馆等级达到 unlock_level（item 4 会馆系统落）。
      // 限购：每件按 limit.period（日/周/月）+ count 计数，超了 → 400 LIMIT_REACHED；买完记一行 game_store_purchases。
      // 校验顺序：限购 → 等级门 → 余额（与前端 mock 同序）。
      // 称号：contents.title 有 days → 30 天限时称号（grantTitleWithExpiry），无 days → 永久称号（grantTitle）。
      // 钻石/钞票进同一笔流水（reason 'store_buy'，ref = sku）；钻石礼包的钞票、商战/会馆商城的钻石 ×50/×200 都是具名定额，
      // {admin: true}——钻石数是服务端按商品档定额的，不是玩家自选（与 VB 礼包、mailClaim 的具名奖励同口径）。
      // 纯材料交易（不走 applyDelta）也要 recordLedger 写一行零流水锚定 idem_key，否则重放会双扣双发。
      // 宴会商城：20 件随 item 4 宴会系统落（Banquet V3 §四）+ P1 ② 香水三档（perfume-three-tiers-v1.md）+ 阅历卡 2 件：宴会币商品扣 banquet_coin 材料，
      // 钻石区 3 件（小档鱼/酒/礼包）扣钻石；都要身份 ≥30 级（与 mock buyBanquetShop requireLevel 30 同口径）。
      // 胶卷两路（用户 2026-12-03 06:30 定⑥）：影视城商店 film_city_film_roll 扣钞票 500/张、日限 20；主商城 film_mall_film_roll 扣钻石 20/张、日限 20；
      // 两路都无身份门、无人才门（钞票路走新增的 price_cash 分支，钻石路走 price_diamond 分支）。
      const mallItem = CFG.diamondPacks.find(x => x.sku === sku) || CFG.warShop.find(x => x.sku === sku) || CFG.guildShop.find(x => x.sku === sku) || CFG.banquetShop.find(x => x.sku === sku) || CFG.perfumeShop.find(x => x.sku === sku) || CFG.filmCityShop.find(x => x.sku === sku) || CFG.filmDiamondShop.find(x => x.sku === sku) || CFG.travelTicketPack.find(x => x.sku === sku) || CFG.skillBookShop.find(x => x.sku === sku) || CFG.publicityShop.find(x => x.sku === sku) || CFG.trainTicketShop.find(x => x.sku === sku);
      if (mallItem) {
        // 批量购买（2026-12-03，后端二号；前端滑块等这口）：count 默认 1，必须是正整数；
        // 已买 + count 超当日剩余限购 → LIMIT_REACHED，不扣费；扣 count×单价、到账 count 件。
        const count = b && b.count != null ? Number(b.count) : 1;
        if (!Number.isInteger(count) || count < 1) fail(400, 'BAD_COUNT', '购买数量不合法');
        const isDiamond = mallItem.price_diamond != null;
        const isCash = mallItem.price_cash != null;
        const isGuild = mallItem.price_guild_coin != null;
        const isTrainCoin = mallItem.price_train_coin != null; // 第三批 Q4：特训券商城（培训币）
        const isBanquetItem = CFG.banquetShop.some(x => x.sku === sku);
        const key = shopPeriodKey(mallItem.limit.period, now());
        const bought = q.storePurchaseGet.get(user.id, sku, key);
        if ((bought ? bought.count : 0) + count > mallItem.limit.count) {
          const msg = mallItem.limit.period === 'weekly' ? '本周已达限购' : mallItem.limit.period === 'monthly' ? '本月已达限购' : '今日已达限购';
          fail(400, 'LIMIT_REACHED', msg);
        }
        if (isGuild) {
          const my = myGuildRow(user.id);
          if (!my) fail(400, 'NOT_IN_GUILD', '未加入会馆');
          const g = refreshGuildWeek(guildRow(my.guild_id));
          if (g.level < (mallItem.unlock_level || 1)) fail(400, 'LEVEL_LOW', `该商品需要会馆 ${mallItem.unlock_level} 级`);
        } else if (isBanquetItem) {
          if (p.level < BANQUET.unlockLevel) fail(400, 'LEVEL_LOW', '宴会商城需要 30 级');
        } else if (!isDiamond && !isCash && !isTrainCoin && q.staffCount.get(user.id).n < 3) fail(400, 'WAR_LOCKED', '拥有 3 名以上人才可解锁商战');
        // 第三批 Q4：特训券无 WAR_LOCKED 门（新人 <3 人才也要能买票，主聊 2026-12-04 定）
        let wroteLedger = false;
        if (isDiamond) {
          if (p.diamond < mallItem.price_diamond * count) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
          p = applyDelta(p, {diamond: -mallItem.price_diamond * count, cash: (mallItem.contents.cash || 0) * count}, 'store_buy', sku, idemKey, {admin: true});
          wroteLedger = true;
        } else if (isCash) {
          p = applyDelta(p, {cash: -mallItem.price_cash * count}, 'store_buy', sku, idemKey); // 钞票不足 → INSUFFICIENT_CASH
          wroteLedger = true;
        } else if (isGuild) {
          const have = q.material.get(user.id, 'club_coin');
          if (!have || have.count < mallItem.price_guild_coin * count) fail(400, 'INSUFFICIENT_GUILD_COIN', '会馆币不足');
          addMaterial(user.id, 'club_coin', -mallItem.price_guild_coin * count);
          if (mallItem.contents.diamond) {
            p = applyDelta(p, {diamond: mallItem.contents.diamond * count}, 'store_buy', sku, idemKey, {admin: true});
            wroteLedger = true;
          }
        } else if (isBanquetItem) {
          const have = q.material.get(user.id, 'banquet_coin');
          if (!have || have.count < mallItem.price_banquet_coin * count) fail(400, 'INSUFFICIENT_BANQUET_COIN', '宴会币不足');
          addMaterial(user.id, 'banquet_coin', -mallItem.price_banquet_coin * count);
        } else if (isTrainCoin) {
          // 第三批 Q4：特训券商城，扣培训币（train_coin 全树第一个出口；不足 → 400 INSUFFICIENT_TRAIN_COIN）
          const have = q.material.get(user.id, 'train_coin');
          if (!have || have.count < mallItem.price_train_coin * count) fail(400, 'INSUFFICIENT_TRAIN_COIN', '培训币不足');
          addMaterial(user.id, 'train_coin', -mallItem.price_train_coin * count);
        } else {
          const have = q.material.get(user.id, 'war_coin');
          if (!have || have.count < mallItem.price_war_coin * count) fail(400, 'INSUFFICIENT_WAR_COIN', '商战币不足');
          addMaterial(user.id, 'war_coin', -mallItem.price_war_coin * count);
          if (mallItem.contents.diamond) {
            p = applyDelta(p, {diamond: mallItem.contents.diamond * count}, 'store_buy', sku, idemKey, {admin: true});
            wroteLedger = true;
          }
        }
        if (mallItem.contents.materials) {
          const mats = {};
          for (const [k, c] of Object.entries(mallItem.contents.materials)) mats[k] = c * count;
          grantMaterials(user.id, mats);
        }
        if (mallItem.contents.title) {
          const t = mallItem.contents.title;
          if (t.days) grantTitleWithExpiry(user.id, t.name, now() + t.days * 86400 * 1000);
          else grantTitle(user.id, t.name);
        }
        if (!wroteLedger) recordLedger(user.id, 'store_buy', sku, idemKey);
        q.storePurchaseBump.run(user.id, sku, key, count, now());
        return {sku, count, balances: {...balancesOf(q.profile.get(user.id)), ...shopCoinBalances(user.id)}, purchases: purchaseEcho(user.id, sku)};
      }
      fail(404, 'BAD_SKU', '商品不存在');
    }, () => {
      const p = q.profile.get(user.id);
      return {sku, balances: {...balancesOf(p), ...shopCoinBalances(user.id)}, cards: cardsOf(p), gift_staff: null, gift_star_shards: 0, purchases: purchaseEcho(user.id, sku), boosts: activeBoosts(user.id)};
    });
  }

  // ---- 16. 盲盒开盒（契约 V1.3 §3.7）----
  // 玩具店已解锁才能开（主聊 2026-12-01 04:00 裁决）；扣盒子价（钞票）；服务端先算结果再返回，前端按结果播动画。
  // 普通 90%（系列内 2 件各 45%）、稀有 8%、神秘 2%（4 件各 0.5%）；新奖品进 game_blindbox_items，
  // 重复转星光碎片 ×5（CFG.blindbox.duplicateShards，建议值）。不走小游戏结算，是商店购买流程：
  // 同一事务扣费 + 发奖 + 写流水，idem_key 幂等。
  function openBlindbox(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    const seriesKey = reqStr(b, 'series');
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      if (shopKey !== 'toy') fail(400, 'BAD_SHOP', '只有玩具盲盒店能开盲盒');
      if (!q.shop.get(user.id, 'toy')) fail(400, 'SHOP_LOCKED', '玩具盲盒店未解锁');
      const series = CFG.blindbox.series.find(s => s.key === seriesKey);
      if (!series) fail(400, 'BAD_SERIES', '盲盒系列不存在');
      // 抽奖（万分制）：普通 <9000（系列内 2 件各 50%）、稀有 <9800、神秘其余（4 件各 25%）
      const roll = randomInt(10000);
      let prize;
      if (roll < CFG.blindbox.rates.common * 10000) {
        const commons = series.prizes.filter(x => x.rarity === 'common');
        prize = commons[randomInt(commons.length)];
      } else if (roll < (CFG.blindbox.rates.common + CFG.blindbox.rates.rare) * 10000) {
        prize = series.prizes.find(x => x.rarity === 'rare');
      } else {
        prize = CFG.blindbox.mythic[randomInt(CFG.blindbox.mythic.length)];
      }
      const def = blindboxPrizeDef(prize.key);
      const p = applyDelta(p0, {cash: -series.priceCash}, 'blindbox', seriesKey, idemKey);
      const owned = !!q.blindboxOne.get(user.id, prize.key);
      let shardsGained = 0;
      if (owned) {
        shardsGained = CFG.blindbox.duplicateShards;
        addMaterial(user.id, 'star_shard', shardsGained);
      } else {
        q.insBlindbox.run(user.id, prize.key, now());
      }
      // item 与 item_key 同值（保留设计稿字段名；item_key 为规范标识）；series 为奖品所属系列，神秘奖品跨系列所以为 null。
      return {item: prize.key, item_key: prize.key, series: def.series, series_name: def.series_name, name: prize.name, rarity: prize.rarity, is_duplicate: owned, shards_gained: shardsGained, cash: p.cash};
    }, () => {
      const p = q.profile.get(user.id);
      return {item: '', item_key: '', series: seriesKey, series_name: '', name: '', rarity: '', is_duplicate: false, shards_gained: 0, cash: p ? p.cash : 0};
    });
  }

  // ---- 16b. 幸运扭蛋 V3（POST /api/game/gacha/draw，2026-12-02 后端补口）----
  // 与 #8 staff/draw（直接抽人）不同：扭蛋只出道具和卡（方案 A，F8 提案）。奖池 12 种（CFG.gacha.pool，
  // 与客户端 mock GACHA_POOL 同源）：单项权重（分母 100,000，V3 表，随机材料 12,245 归一化）一次加权抽；
  // 单抽免费（每日 10 次）或 1 券，10 连 9 券且必出稀有及以上（前 9 发全普通时第 10 发强制人才碎片 ×2）。
  // 500 抽保底：gacha_pity 每抽 +1（免费抽也算；随机抽中人资卡不重置），满 500 减 500 并额外送人资卡 ×1。
  // 卡片（星光卡/魅力卡/人资卡）不是背包材料，存在 game_materials、只在 state().gacha.cards 读；
  // random_material 按 randomMaterialPool 落点；其余奖品直接进背包材料。
  const GACHA_CARD_KEYS = new Set(['starlight_card', 'charm_card', 'hr_card']);
  // 幸运扭蛋 V3 单抽（gacha-probability-pity-v1.md）：单项权重（分母 100,000）一次加权抽，
  // 不再先抽档再档内等权。权重合计 100,000（随机材料 12,245 是归一化后的值，见 game-config）。
  function rollGachaOne() {
    const roll = randomInt(100000);
    let acc = 0;
    let pick = CFG.gacha.pool[CFG.gacha.pool.length - 1];
    for (const item of CFG.gacha.pool) {
      acc += item.weight;
      if (roll < acc) { pick = item; break; }
    }
    let key = pick.key, name = pick.name;
    if (key === 'random_material') {
      key = CFG.randomMaterialPool[randomInt(CFG.randomMaterialPool.length)];
      name = (CFG.materialDefs.find(m => m.key === key) || {}).name || '随机材料';
    }
    return {key, name, count: pick.count, tier: pick.tier};
  }
  function gachaDraw(user, b = {}) {
    const idemKey = reqIdem(b);
    const count = b.count == null ? 1 : Number(b.count);
    if (count !== 1 && count !== 10) fail(400, 'BAD_PARAM', '抽奖次数只能是 1 或 10');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const today = dayKey(now());
      const freeRow = q.gachaFreeGet.get(user.id, today);
      const freeLeft = Math.max(0, CFG.gacha.freePerDay - (freeRow ? freeRow.free_used : 0));
      let freeUsed = 0, ticketCost = 0;
      if (count === 1 && freeLeft > 0) freeUsed = 1;
      else ticketCost = count === 1 ? 1 : CFG.gacha.tenPullTickets;
      const matRow = q.material.get(user.id, 'lottery_ticket');
      const tickets = matRow ? matRow.count : 0;
      if (ticketCost > 0 && tickets < ticketCost) fail(400, 'TICKET_SHORT', '抽奖券不足');
      if (freeUsed) q.gachaFreeUse.run(user.id, today);
      if (ticketCost) {
        addMaterial(user.id, 'lottery_ticket', -ticketCost);
        recordLedger(user.id, 'gacha_draw', `tickets:${ticketCost}`, idemKey + ':tickets');
      } else {
        recordLedger(user.id, 'gacha_draw', 'free', idemKey);
      }
      const results = [];
      for (let i = 0; i < count; i++) results.push(rollGachaOne());
      // 10 连保底（V3）：前 9 发全普通时，第 10 发强制人才碎片 ×2（不再重抽稀有 80% / 史诗 20%）。
      if (count === 10 && !results.slice(0, 9).some(r => r.tier !== 'common')) {
        results[9] = {key: 'talent_fragment', name: '人才碎片', count: 2, tier: 'rare'};
      }
      // 500 抽保底（V3）：每抽 +1（含免费抽）；满 500 减 500，额外送人资卡 ×1（不占抽奖结果）。
      // 随机抽中人资卡不重置计数；计数只增不减（除触发 −500 外），跨天、单池子（只算 gachaDraw）。
      let pity = ((q.gachaPityGet.get(user.id) || {}).gacha_pity || 0) + count;
      let pityGranted = 0;
      while (pity >= CFG.gacha.pityThreshold) {
        addMaterial(user.id, 'hr_card', 1);
        pity -= CFG.gacha.pityThreshold;
        pityGranted++;
      }
      q.gachaPitySet.run(pity, user.id);
      if (pityGranted > 0) recordLedger(user.id, 'gacha_pity', `hr_card:${pityGranted}`, idemKey + ':pity');
      for (const r of results) addMaterial(user.id, r.key, r.count); // 卡片也走 game_materials（只在 gacha.cards 读，不进背包）
      const cards = {};
      for (const k of GACHA_CARD_KEYS) cards[k] = (q.material.get(user.id, k) || {}).count || 0;
      const left = q.material.get(user.id, 'lottery_ticket');
      return {results, free_used: freeUsed, ticket_cost: ticketCost,
        tickets_left: left ? left.count : 0,
        free_left: Math.max(0, CFG.gacha.freePerDay - (freeRow ? freeRow.free_used : 0) - freeUsed),
        cards, pity_count: pity, pity_threshold: CFG.gacha.pityThreshold, pity_granted: pityGranted};
    }, () => {
      const today = dayKey(now());
      const freeRow = q.gachaFreeGet.get(user.id, today);
      const cards = {};
      for (const k of GACHA_CARD_KEYS) cards[k] = (q.material.get(user.id, k) || {}).count || 0;
      const left = q.material.get(user.id, 'lottery_ticket');
      const pityRow = q.gachaPityGet.get(user.id);
      return {results: [], free_used: 0, ticket_cost: 0, tickets_left: left ? left.count : 0,
        free_left: Math.max(0, CFG.gacha.freePerDay - (freeRow ? freeRow.free_used : 0)), cards,
        pity_count: (pityRow || {}).gacha_pity || 0, pity_threshold: CFG.gacha.pityThreshold, pity_granted: 0};
    });
  }

  // ---- 17. 管理端发放 VB / 钻石（唯一增加入口） ----
  function vbGrant(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const userId = b.user_id;
    if (!isInt(userId)) fail(400, 'BAD_PARAM', '参数 user_id 不正确');
    const amount = b.amount;
    if (!isInt(amount) || amount < 1 || amount > CFG.grantMaxAmount) {
      fail(400, 'BAD_AMOUNT', `发放数量须为 1-${CFG.grantMaxAmount} 的整数`);
    }
    const currency = b.currency == null ? 'vb' : String(b.currency);
    if (currency !== 'vb' && currency !== 'diamond') fail(400, 'BAD_CURRENCY', 'currency 只能是 vb 或 diamond');
    return writeOp(userId, idemKey, () => {
      if (!q.userExists.get(userId)) fail(404, 'USER_NOT_FOUND', '用户不存在');
      let p = q.profile.get(userId);
      if (!p) {
        const t = now();
        withTx(() => seedNewProfile(userId, t));
        p = q.profile.get(userId);
      }
      const d = currency === 'vb' ? {vb: amount} : {diamond: amount};
      p = applyDelta(p, d, currency === 'vb' ? 'vb_grant_official' : 'diamond_grant_official', `admin:${admin.id}`, idemKey, {admin: true, note: typeof b.note === 'string' ? b.note : ''});
      if (audit) audit(admin.id, 'admin.game.grant', `user:${userId}`, ip, {currency, amount, note: typeof b.note === 'string' ? b.note.slice(0, 200) : ''});
      return {user_id: userId, granted: amount, currency, balances: balancesOf(p)};
    }, () => {
      const p = q.profile.get(userId);
      return {user_id: userId, granted: 0, currency, balances: p ? balancesOf(p) : {cash: 0, diamond: 0, vb: 0}};
    });
  }

  // ---- 18. 进货（契约 V1.4 #18）：只对进货框架店（超市/美妆）；扣 1 次免费进货次数，
  // 开一局进货上架小游戏（purpose=restock），结算时按星级给箱（3★=4、2★=3、1★=2、0★=1）。
  function shopRestock(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      if (!isStockShop(shopKey)) fail(400, 'BAD_SHOP', '只有生鲜超市可以进货（补货只限生鲜超市，真实经营 V2）');
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      const stock = getStock(user.id, shopKey);
      if (stock.stock_hours >= CFG.shelfFullHours) fail(400, 'STOCK_FULL', '货架已满，无需进货');
      const perMin = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === shopKey)?.eps || 0) * 60;
      // 入口只验“实际要补的小时价”：货架只缺 2 小时时，玩家只需付得起这 2 小时的价就能开局
      // （结算仍按实际补进的小时数收费，见 minigameFinish）。按满补价卡人会把高等级店挡死：
      // Lv.100 超市满补 6.6 亿，而只缺 2 小时实际只要约 1.2 亿。
      const needHours = CFG.shelfFullHours - stock.stock_hours;
      const needCost = Math.ceil(perMin * CFG.restockCostMin * CFG.restockCostRate * (needHours / CFG.shelfFullHours));
      if (p.cash < needCost) fail(400, 'INSUFFICIENT_CASH', '钞票不足，付不起本次进货价', {required: needCost, cash: p.cash}); // 2026-12-04 主聊派单：报错带数，前端直接显示“还差 required−cash 钞票”
      const left = consumeRestock(user.id);
      purgeSessions();
      const sessionId = randomUUID();
      const seed = randomInt(1, 2147483647);
      const t = now();
      sessions.set(sessionId, {userId: user.id, gameKey: 'stock', shopKey, purpose: 'restock', seed, createdAt: t, expiresAt: t + CFG.sessionTtlMs});
      recordLedger(user.id, 'shop_restock', sessionId, idemKey);
      return {shop_key: shopKey, session_id: sessionId, seed, duration_sec: CFG.minigames.stock.durationSec, boxes_max: CFG.boxesPerSession, stock_hours: stock.stock_hours, cash: p.cash, restock_left: left};
    }, () => ({shop_key: shopKey, session_id: '', seed: 0, duration_sec: CFG.minigames.stock.durationSec, boxes_max: CFG.boxesPerSession, stock_hours: getStock(user.id, shopKey).stock_hours, cash: q.profile.get(user.id).cash, restock_left: restockState(user.id).left}));
  }

  // ---- 19. 每日结算单（契约 V1.4 §E1）：读最近 30 天结算 + 当前亏损状态
  function settlementRead(user) {
    ensureProfile(user.id);
    const rows = q.settlementsAll.all(user.id).map(r => ({
      day_key: r.day_key, income: r.income, restock_cost: r.restock_cost, wages: r.wages,
      rent: r.rent, tax: r.tax, net_profit: r.net_profit, cash_after: r.cash_after,
      loss_days: r.loss_days, status: r.status, detail: JSON.parse(r.detail_json || '{}'), created_at: r.created_at,
    }));
    const cur = rows[0] || null;
    return {settlements: rows, current: cur ? {day_key: cur.day_key, status: cur.status, loss_days: cur.loss_days} : {status: 'settled', loss_days: 0}};
  }

  // ---- 20. 主动卖店（OQ-15）：按累计升级投入 50% 变现，不扣商场等级；最后一家店不能卖
  function shopSell(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = reqStr(b, 'shop_key');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      shopCfg(shopKey);
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      if (q.shops.all(user.id).length <= 1) fail(400, 'LAST_SHOP', '只剩最后一家店，不能出售');
      const sale = (shop.total_upgrade_spent || 0) * CFG.settlement.liquidationRate;
      p = applyDelta(p, {cash: sale}, 'shop_sell', shopKey, idemKey);
      q.delShop.run(user.id, shopKey);
      q.delShopItems.run(user.id, shopKey);
      q.delStock.run(user.id, shopKey);
      q.unassignShopStaff.run(user.id, shopKey);
      return {shop_key: shopKey, sale_cash: sale, cash: p.cash};
    }, () => {
      const p = q.profile.get(user.id);
      return {shop_key: shopKey, sale_cash: 0, cash: p.cash};
    });
  }

  // ---- 21. 伙伴复工（§E4）：休假伙伴补交一天工资（欠的那笔）后恢复派工
  function staffResume(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      if (!row.on_leave) fail(400, 'NOT_ON_LEAVE', '伙伴不在休假');
      const wage = row.leave_wage || 0;
      p = applyDelta(p, {cash: -wage}, 'staff_resume', staffKey, idemKey);
      q.updStaffLeave.run(0, 0, user.id, staffKey);
      return {staff_key: staffKey, wage_paid: wage, cash: p.cash};
    }, () => {
      const p = q.profile.get(user.id);
      return {staff_key: staffKey, wage_paid: 0, cash: p.cash};
    });
  }

  // ---- §E3 排行榜 + 邮件（契约 V1.4 §A2/§A3；用户 2026-12-01 23:19 定 4 天一轮 + 官方排期）----
  // 榜单口径：商场（商场等级，同级按总资产）、人气（商场人气值）、收益（全部店铺每秒总收入）、好友（只排好友，按人气值）。
  // 总资产 = 钞票 + 各店累计升级投入（策划未定义，后端定，见 game-config.mjs）。
  // 排名 1224 排法（OQ-07）：同值共享名次 + 共享奖励；AI 账号同等规则上榜，榜单行不带任何 AI 标识（OQ-01）。
  // 结算：轮次到期后在 #20/#21/开轮入口处惰性结算一次（同一轮只结一次）；奖励发进游戏内邮件，领奖时才进余额。
  const round4 = v => Math.round(v * 10000) / 10000;
  function nicknames() {
    const m = new Map();
    for (const r of q.nicknameAll.all()) m.set(r.user_id, r.nickname || ('用户' + r.user_id));
    return m;
  }
  // 1224 排法：按排序字段分组，同组共享名次（名次 = 该组第一人在全序中的位置）
  function assignRanks(rows, equalKey) {
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      const k = equalKey(r);
      if (prev === null || k !== prev) { rank = i + 1; prev = k; }
      r.rank = rank;
    });
    return rows;
  }
  function computeBoard(board, userId, names) {
    names = names || nicknames();
    const nick = id => names.get(id) || ('用户' + id);
    // 增量口径（时光 V3 §2）：有快照 → 榜单积分 = 当前值 − 快照值；无快照 → 绝对值老口径（基线全 0，与现行值一字不差）。
    const snap = roundSnapshotMap();
    const base = uid => (snap && snap[uid]) || {mall_level: 0, assets: 0, popularity: 0, eps: 0, ability: 0, charm: 0};
    if (board === 'income') {
      const rows = [];
      for (const {user_id, level} of q.profileIds.all()) {
        rows.push({user_id, nickname: nick(user_id), value: round4(loadEconomy(user_id).epsTotal - base(user_id).eps), level});
      }
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    if (board === 'ability') {
      // 能力榜（2026-12-03 用户定，从第 2 轮起）：人才总能力涨幅 = 当前总能力 − 开轮时总能力；
      // 无快照（第 1 轮）→ 绝对值老口径。人才总能力 = 所有已获得人才的能力值之和（loadEconomy，含未派驻/休假中）。
      const rows = [];
      for (const {user_id, level} of q.profileIds.all()) {
        rows.push({user_id, nickname: nick(user_id), value: loadEconomy(user_id).totalAbility - (base(user_id).ability || 0), level});
      }
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    if (board === 'charm') {
      // 魅力榜（2026-12-03 用户定，从第 2 轮起）：艺人魅力涨幅 = 当前艺人魅力总值 − 开轮时总值；无快照 → 绝对值老口径。
      const rows = [];
      for (const {user_id, level} of q.profileIds.all()) {
        rows.push({user_id, nickname: nick(user_id), value: q.artistCharmTotal.get(user_id).n - (base(user_id).charm || 0), level});
      }
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    if (board === 'friends') {
      // 好友榜遗留：只供第 1 轮结算用（第 1 轮 boards 含 friends）；新轮次不开好友榜。
      // 好友榜是每人自己的朋友圈：自己 + 已接受的 VEXO 双向好友（拉黑的排除），只排玩过游戏的（有档案才有人气值）
      // value 口径 = 人气值（契约 §A17：好友排行只排好友、按人气值；与人气榜同一数，取自 boardMallAll 的实时人气公式）
      // 增量口径：每人的分数 = 自己当前人气 − 自己开轮时人气（快照按人记，不按圈记）。
      const blocked = new Set(q.blockIds.all(userId, userId, userId).map(r => r.bid));
      const ids = new Set([userId]);
      for (const r of q.friendIds.all(userId, userId, userId)) if (!blocked.has(r.fid)) ids.add(r.fid);
      const pop = new Map(q.boardMallAll.all().map(r => [r.user_id, r.popularity]));
      const rows = [...ids]
        .map(id => q.profile.get(id))
        .filter(Boolean)
        .map(p => ({user_id: p.user_id, nickname: nick(p.user_id), value: (pop.get(p.user_id) || 0) - base(p.user_id).popularity, level: p.level}));
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    const rows = q.boardMallAll.all().map(r => ({
      user_id: r.user_id, nickname: nick(r.user_id), level: r.level,
      mall_level: r.mall_level, popularity: r.popularity, assets: r.assets,
      value: board === 'mall' ? r.mall_level - base(r.user_id).mall_level : r.popularity - base(r.user_id).popularity,
    }));
    if (board === 'mall') {
      // 商场榜：主值 = 商场等级增量，并列时比总资产增量（与绝对值口径的“等级主值 + 资产并列”同结构）。
      rows.sort((a, b) => b.value - a.value || (b.assets - base(b.user_id).assets) - (a.assets - base(a.user_id).assets) || a.user_id - b.user_id);
      return assignRanks(rows, r => `${r.value}:${r.assets - base(r.user_id).assets}`);
    }
    rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
    return assignRanks(rows, r => r.value);
  }
  // 按名次取奖励档（档 = 第一个 maxRank >= 名次的档）；每榜读自己的表（分开 V1），
  // 100 名外读该榜 beyond（五榜各钞票 10,000）；未知榜名兜底读商场榜。
  // 档位表：默认读当前生效档位（store #42–#43 优先、CFG V6 默认值兜底）；结算传轮次快照（#32 开轮时写进 rewards_json）。
  function rewardForRank(rank, board, rewards) {
    const r = rewards || effectiveRewards();
    const tiers = r[board] || r.mall;
    for (const t of tiers) {
      if (rank <= t.maxRank) {
        const reward = {};
        if (t.cash) reward.cash = t.cash;
        if (t.diamond) reward.diamond = t.diamond;
        if (t.vb) reward.vb = t.vb;
        const materials = {};
        if (t.lottery_ticket) materials.lottery_ticket = t.lottery_ticket;
        if (t.star_shard) materials.star_shard = t.star_shard;
        if (t.war_coin) materials.war_coin = t.war_coin;
        if (t.hire_notice) materials.hire_notice = t.hire_notice;
        if (t.exp_card_large) materials.exp_card_large = t.exp_card_large; // 阅历卡（V3 §15）
        if (t.exp_card_small) materials.exp_card_small = t.exp_card_small;
        if (t.skill_book_high) materials.skill_book_high = t.skill_book_high; // 技能本（技能本 V1.2 §二）
        if (t.skill_book_mid) materials.skill_book_mid = t.skill_book_mid;
        if (Object.keys(materials).length) reward.materials = materials;
        if (t.title) reward.title = t.title;
        return reward;
      }
    }
    return {...((r.beyond && r.beyond[board]) || r.beyond.mall)};
  }
  // 轮次快照：开轮时写进 rewards_json；旧轮次无快照时读当前生效档位；旧快照（public 形状）展开成三榜。
  const roundRewards = round => {
    if (round.rewards_json) { try { return normalizeRewards(JSON.parse(round.rewards_json)); } catch {} }
    return effectiveRewards();
  };
  const REWARD_LABELS = {cash: '钞票', diamond: '钻石', vb: 'VB', lottery_ticket: '抽奖券', star_shard: '星光碎片', war_coin: '商战币', hire_notice: '录用通知', exp_card_small: '小阅历卡', exp_card_large: '大阅历卡', skill_book_low: '低级技能本', skill_book_mid: '中级技能本', skill_book_high: '高级技能本'};
  function rewardText(reward) {
    const parts = [];
    if (reward.cash) parts.push(`${REWARD_LABELS.cash} ${reward.cash}`);
    if (reward.diamond) parts.push(`${REWARD_LABELS.diamond} ${reward.diamond}`);
    if (reward.vb) parts.push(`${REWARD_LABELS.vb} ${reward.vb}`);
    for (const [k, c] of Object.entries(reward.materials || {})) parts.push(`${REWARD_LABELS[k] || k} ${c}`);
    if (reward.title) parts.push(`限时称号「${reward.title}」（${CFG.leaderboardTitleDays} 天）`);
    return parts.join('、');
  }
  // 开轮快照（时光 V3 §2，迁移 101）：记开轮时每人各榜指标的当前值，供纯增量计分用。
  // 形状 {user_id: {mall_level, assets, popularity, eps, ability, charm}}（eps 存原始精度，读榜时再 round4；
  // ability = 人才总能力（loadEconomy.totalAbility），charm = 艺人魅力总值（game_artists.charm 之和）；2026-12-03 能力榜/魅力榜加）。
  // 只在开轮时算一次（管理端动作，低频）；epsTotal/ability 经 loadEconomy 现算。
  function buildRoundSnapshot() {
    const snap = {};
    const mall = new Map(q.boardMallAll.all().map(r => [r.user_id, r]));
    for (const {user_id} of q.profileIds.all()) {
      const m = mall.get(user_id) || {mall_level: 1, assets: 0, popularity: 0};
      const eco = loadEconomy(user_id);
      snap[user_id] = {mall_level: m.mall_level, assets: m.assets, popularity: m.popularity, eps: eco.epsTotal, ability: eco.totalAbility, charm: q.artistCharmTotal.get(user_id).n};
    }
    return snap;
  }
  // 读榜/结算用的快照口径：进行中轮次有 start_snapshot → 增量；无轮次或快照为 NULL（第 1 轮，开轮时无此列）
  // → 绝对值老口径（第 1 轮全程不动）。已开的轮次不回填快照。
  function roundSnapshotMap() {
    const round = q.roundActive.get();
    if (!round || !round.start_snapshot) return null;
    try { const m = JSON.parse(round.start_snapshot); return m && typeof m === 'object' ? m : null; } catch { return null; }
  }
  function settleRound(round) {
    const boards = JSON.parse(round.boards || '[]');
    const t = now();
    // 结算邮件领奖窗口 1 天（§E3，01:48 裁决）：expires_at = 结算时间 + 1 天；过期领奖返回 MAIL_EXPIRED，邮件保留不删
    const mailExpiresAt = t + 86400 * 1000;
    const names = nicknames();
    const snap = roundRewards(round); // 结算按开轮快照发奖，不中途改
    const perBoard = [];
    for (const board of boards) {
      let ranked = 0, mailed = 0, vbIssued = 0, top = null;
      if (board === 'friends') {
        // 遗留：第 1 轮结算用（第 1 轮 boards 含 friends）；新轮次不开好友榜。
        // 好友榜按每人自己的朋友圈结算：逐人算排名发奖
        // 好友榜没有全服统一的前 N 名——top 记 null（各人上轮名次见自己的结算邮件）
        for (const {user_id} of q.profileIds.all()) {
          const rows = computeBoard('friends', user_id, names);
          if (rows.length < 2) continue; // 只有自己、无竞争不发奖（防刷：零好友白拿第 1 名奖励）
          ranked++;
          const me = rows.find(r => r.user_id === user_id);
          if (!me) continue;
          const reward = rewardForRank(me.rank, 'friends', snap);
          if (!reward) continue;
          q.insMail.run(user_id, '排行榜结算奖励', `你在好友榜获得第 ${me.rank} 名，奖励：${rewardText(reward)}。请在邮件中领取。`, JSON.stringify(reward), t, mailExpiresAt, round.id);
          mailed++; vbIssued += reward.vb || 0;
        }
      } else {
        const rows = computeBoard(board, null, names);
        ranked = rows.length;
        // 上轮排行快照（冲榜活动页“上轮排行”用）：前 N 名的用户/昵称/分数/名次/等级，结算时固化，事后榜值再变也不改
        top = rows.slice(0, CFG.leaderboardTopN).map(r => ({user_id: r.user_id, nickname: r.nickname, value: r.value, rank: r.rank, level: r.level}));
        for (const r of rows) {
          const reward = rewardForRank(r.rank, board, snap);
          if (!reward) continue;
          q.insMail.run(r.user_id, '排行榜结算奖励', `你在${CFG.leaderboardBoardNames[board]}获得第 ${r.rank} 名，奖励：${rewardText(reward)}。请在邮件中领取。`, JSON.stringify(reward), t, mailExpiresAt, round.id);
          mailed++; vbIssued += reward.vb || 0;
        }
      }
      perBoard.push({board, ranked_users: ranked, mails_issued: mailed, vb_issued: vbIssued, top});
    }
    q.updRoundSettled.run(t, round.id);
    q.updRoundSettlement.run(JSON.stringify(perBoard), round.id);
    // 会馆排行跟冲榜轮次走（Guild V1.2 §七 + VB V3）：本轮结算时，会馆按本周贡献度排并发奖；无轮次不发。
    settleGuildRanking();
  }
  // 惰性结算：轮次到期未结时，在读口/管理端入口处结算一次（同一轮只结一次；结算在事务内做，状态翻转后不再重复）。
  function maybeSettleRounds() {
    withTx(() => {
      const round = q.roundActive.get();
      if (!round || round.ends_at > now()) return;
      settleRound(round);
    });
  }
  // 限时称号（LB-06）：称号以材料标记存放（title:<称号>，count 恒为 1），有效期另记 game_titles；
  // 过期后称号从材料列表里消失（state() 经 visibleMaterials 过滤并惰性清掉过期行）；重得重算 7 天，不叠加天数。
  // 永久称号（如「百货传奇」）没有 game_titles 行，照常展示。
  function grantTitleWithExpiry(userId, title, expiresAt) {
    if (!title) return;
    q.upsertMaterial.run(userId, `title:${title}`, 1);
    q.upsertTitle.run(userId, title, expiresAt);
  }
  function visibleMaterials(userId) {
    const t = now();
    const out = [];
    for (const r of q.materials.all(userId)) {
      if (!r.material_key.startsWith('title:')) { out.push({material_key: r.material_key, count: r.count}); continue; }
      const title = r.material_key.slice(6);
      const row = q.titleOne.get(userId, title);
      if (row && row.expires_at <= t) {
        q.delTitle.run(userId, title);
        q.delMaterial.run(userId, r.material_key);
        continue;
      }
      out.push({material_key: r.material_key, count: r.count});
    }
    return out;
  }
  // ---- 20. 排行榜查询（契约 V1.4 #20）----
  function leaderboard(user, query = {}) {
    const board = String(query.board || 'mall');
    if (!CFG.leaderboardBoards.includes(board)) fail(400, 'BAD_BOARD', 'board 只能是 mall|popularity|income|ability|charm');
    maybeSettleRounds();
    ensureProfile(user.id);
    const rows = computeBoard(board, user.id);
    const top = rows.slice(0, CFG.leaderboardTopN).map(r => ({user_id: r.user_id, nickname: r.nickname, value: r.value, level: r.level}));
    const idx = rows.findIndex(r => r.user_id === user.id);
    let myRank = null, gap = 0;
    if (idx >= 0) {
      myRank = rows[idx].rank;
      if (idx > 0) gap = round4(rows[idx - 1].value - rows[idx].value);
    }
    return {board, my_rank: myRank, gap_to_prev: gap, top};
  }
  // ---- 20b. 轮次状态（排行榜页倒计时 + 冲榜活动页用）：当前轮次起止时间 + 各榜是否在本轮。
  // 先惰性结算（到期轮次在此结掉，再返回最新状态）；无进行中轮次时 round 为 null、各榜 idle。
  // rewards：进行中轮次读开轮快照（结算口径），无轮次读当前生效表（下轮默认口径）。
  // last_round：最近一轮已结算轮次（快照 + 每榜前 N 名 + VB 发放量）；从未结算过为 null。
  // “下次开启时间”后端没有排期来源（轮次由管理端手动开），不编造——页面无轮次时显示 last_round + 待官方排期。
  function leaderboardRound(user) {
    maybeSettleRounds();
    ensureProfile(user.id);
    const round = q.roundActive.get();
    const boards = round ? JSON.parse(round.boards || '[]') : [];
    const last = q.roundLastSettled.get();
    return {
      now: now(),
      round: round ? {id: round.id, boards, starts_at: round.starts_at, ends_at: round.ends_at, status: 'active'} : null,
      boards: CFG.leaderboardBoards.map(b => ({
        board: b, name: CFG.leaderboardBoardNames[b],
        in_round: boards.includes(b),
        status: boards.includes(b) ? 'active' : 'idle',
      })),
      rewards: round ? roundRewards(round) : effectiveRewards(),
      last_round: last ? {id: last.id, boards: JSON.parse(last.boards || '[]'), starts_at: last.starts_at, ends_at: last.ends_at,
        settled_at: last.settled_at, rewards_snapshot: roundRewards(last),
        per_board: last.settlement_json ? JSON.parse(last.settlement_json) : []} : null,
    };
  }
  // ---- 21. 游戏内邮件读 / 领奖（契约 V1.4 #21）----
  function mailRead(user) {
    maybeSettleRounds();
    ensureProfile(user.id);
    return {mail: q.mailAll.all(user.id).map(r => ({
      mail_id: r.id, title: r.title, body: r.body,
      reward_json: JSON.parse(r.reward_json || '{}'),
      read_at: r.read_at, claimed_at: r.claimed_at, created_at: r.created_at,
      expires_at: r.expires_at == null ? null : r.expires_at,
    }))};
  }
  function mailClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const mailId = b.mail_id;
    if (!isInt(mailId)) fail(400, 'BAD_PARAM', '参数 mail_id 不正确');
    return writeOp(user.id, idemKey, () => {
      const mail = q.mailOne.get(mailId, user.id);
      if (!mail) fail(404, 'MAIL_NOT_FOUND', '邮件不存在');
      if (mail.claimed_at) {
        // 已领过：返回首次结果，不重复发奖（§A3：重复领返回首次结果 + idempotent: true）
        const p = q.profile.get(user.id);
        return {reward: JSON.parse(mail.reward_json || '{}'), balances: balancesOf(p), idempotent: true};
      }
      // 结算邮件领奖窗口 1 天（§E3，01:48 裁决）：过期返回 MAIL_EXPIRED，邮件保留不删
      if (mail.expires_at != null && now() > mail.expires_at) fail(400, 'MAIL_EXPIRED', '邮件已过期，奖励无法领取');
      const reward = JSON.parse(mail.reward_json || '{}');
      let p = ensureProfile(user.id);
      // 货币一次进同一笔流水：reason 用 leaderboard_round（主聊 2026-12-02 03:2x 审定改名，leaderboard_weekly 作废）。
      // admin: true——金额是服务端按奖励档定额的，不是玩家自选；玩家端铁律只拦玩家自选增量（见 applyDelta）。
      // 流水原因：结算邮件记 leaderboard_round，管理端发的邮件（#48，round_id 为空）记 admin_mail_reward
      const claimReason = mail.round_id != null ? 'leaderboard_round' : 'admin_mail_reward';
      const d = {cash: reward.cash || 0, diamond: reward.diamond || 0, vb: reward.vb || 0};
      if (d.cash || d.diamond || d.vb) p = applyDelta(p, d, claimReason, `mail:${mail.id}`, idemKey, {admin: true});
      else recordLedger(user.id, claimReason, `mail:${mail.id}`, idemKey);
      if (reward.materials) grantMaterials(user.id, reward.materials);
      if (reward.title) grantTitleWithExpiry(user.id, reward.title, now() + CFG.leaderboardTitleDays * 86400 * 1000);
      q.updMailClaim.run(now(), mail.id);
      return {reward, balances: balancesOf(p)};
    }, () => {
      // 重启后重放：按邮件行汇总首次结果（奖励内容以邮件为准，不重复发）
      const mail = q.mailOne.get(mailId, user.id);
      const p = q.profile.get(user.id);
      return {reward: mail ? JSON.parse(mail.reward_json || '{}') : {}, balances: p ? balancesOf(p) : {cash: 0, diamond: 0, vb: 0}};
    });
  }
  // ---- 管理端：排行榜开轮（本批新设计，契约 V1.5 待策划正式写入口径）----
  // 入参 boards（可选，默认 5 榜全上）+ 轮次时间（starts_at / ends_at / duration_days，可选，默认现在起 3 天，时光 V3 §1）。
  // 同一时间只能有一轮进行中；开新轮前先把到期的旧轮结掉（同一轮只结一次）。
  // 开轮时写 start_snapshot（时光 V3 §2，迁移 101）：记每人各榜指标当前值，供纯增量计分；第 1 轮开轮时无此列，不回填。
  function leaderboardStartRound(admin, b = {}, ip = '') {
    requireFeature('rounds'); // 开关关 → 开轮拒绝（G1 switches）
    let boards;
    if (b.boards == null) boards = [...CFG.leaderboardBoards];
    else if (Array.isArray(b.boards)) boards = [...new Set(b.boards.map(String))];
    else fail(400, 'BAD_BOARD', 'boards 须为数组');
    if (!boards.length || boards.some(x => !CFG.leaderboardBoards.includes(x))) fail(400, 'BAD_BOARD', 'boards 只能是 mall|popularity|income|ability|charm 的子集');
    const durationDays = b.duration_days == null ? CFG.leaderboardRoundDays : Number(b.duration_days);
    if (!Number.isFinite(durationDays) || durationDays <= 0) fail(400, 'BAD_PARAM', 'duration_days 须为正数');
    const startsAt = b.starts_at == null ? now() : Number(b.starts_at);
    const endsAt = b.ends_at == null ? startsAt + durationDays * 86400 * 1000 : Number(b.ends_at);
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) fail(400, 'BAD_PARAM', '轮次时间不正确（ends_at 须晚于 starts_at）');
    if (endsAt <= now()) fail(400, 'BAD_PARAM', '轮次结束时间须在未来');
    return withTx(() => {
      maybeSettleRounds();
      if (q.roundActive.get()) fail(409, 'ROUND_ACTIVE', '已有进行中的轮次，先等它结算');
      const id = q.insRound.run(JSON.stringify(boards), startsAt, endsAt, admin.id, now(), JSON.stringify(effectiveRewards())).lastInsertRowid;
      const snap = buildRoundSnapshot();
      q.updRoundSnapshot.run(JSON.stringify(snap), id);
      if (audit) audit(admin.id, 'admin.game.leaderboard.start_round', `round:${id}`, ip, {boards, starts_at: startsAt, ends_at: endsAt, snapshot_users: Object.keys(snap).length});
      return {round: {id, boards, starts_at: startsAt, ends_at: endsAt, status: 'active', snapshot_users: Object.keys(snap).length}};
    });
  }

  // ---- 系列系统 V1.5（#28–#31，系列 V1.2 + 契约 V1.5 §A10–§A13）----
  // 材料键：星光碎片 star_shard（TEST-006 统一：#29 补偿、#31 换卡、晋升、升星、全部奖励发放同键；旧键 starlight_fragment 作废）、魅力碎片 charm_fragment、
  // 系列碎片 series_fragment:<series_id>（ID 101033–101046 见 seriesConfig.fragmentId）、系列卡 series_card:<series_id>。
  // 碎片数以 game_materials 为准（背包同一份数据）；game_series 只记卡/集齐/加成旗标。
  const seriesFragKey = s => `series_fragment:${s}`;
  const seriesCardKey = s => `series_card:${s}`;
  const seriesDef = id => CFG.seriesConfig.find(s => s.id === id);
  const artistDef = key => CFG.artistRoster.find(a => a.key === key);
  const matCount = (userId, key) => { const r = q.material.get(userId, key); return r ? r.count : 0; };

  // 集齐刷新：某系 4 人全拥有 → completed=1、bonus_active=1（集齐与卡无关，卡是另收的收藏品）。
  // 人才集齐加成当场进 eps（见 epsOf）；艺人集齐加成是魅力 ×1.1，艺人系统读数时算（本批无艺人读口）。
  function refreshSeriesCompletion(userId) {
    const t = now();
    for (const s of CFG.seriesConfig) {
      const owned = s.members.every(m => m.kind === 'staff' ? q.staffOne.get(userId, m.key) : q.artistOne.get(userId, m.key));
      if (owned) q.markSeriesComplete.run(userId, s.id, t);
    }
  }

  // #28 系列一览 + 进度（纯读，不建档）。exchange 块是附加字段：#31 可换目录（价格 + 是否已拥有），前端渲染兑换列表用。
  function seriesList(user) {
    const series = CFG.seriesConfig.map(s => {
      const members = s.members.map(m => {
        const owned = m.kind === 'staff' ? !!q.staffOne.get(user.id, m.key) : !!q.artistOne.get(user.id, m.key);
        return m.kind === 'staff'
          ? {staff_key: m.key, name: m.name, tier: m.tier, obtained: owned}
          : {artist_key: m.key, name: m.name, tier: m.tier, obtained: owned};
      });
      const completed = members.every(m => m.obtained);
      // 集齐加成读口（契约 §A10）：人才系 ability（能力 ×1.1，已生效）、艺人系 charm（魅力 ×1.1，未生效 effective: false，等艺人系统落地）。
      const bonusKind = s.members[0].kind === 'staff' ? 'ability' : 'charm';
      return {series_id: s.id, name: s.name, fragment_id: s.fragmentId, members,
        fragments: matCount(user.id, seriesFragKey(s.id)), fragments_needed: CFG.seriesFragmentsPerCard,
        completed, bonus_active: completed,
        bonus: {type: bonusKind, multiplier: 1.1, active: completed, effective: bonusKind === 'ability' ? completed : false}};
    });
    const starlight = CFG.staff.map(d => ({target_key: d.key, kind: 'staff', name: d.name, tier: d.tier,
      price: CFG.cardExchange.starlightCard[d.tier], owned: !!q.staffOne.get(user.id, d.key)}));
    const charm = CFG.artistRoster.filter(a => !a.fixedCard).map(a => ({target_key: a.key, kind: 'artist', name: a.name, tier: a.tier,
      price: CFG.cardExchange.charmCard[a.tier], owned: !!q.artistOne.get(user.id, a.key)}));
    // 系列活动一览（入口 V1 §1.2：系列活动页显示当前正在开的系列活动——活动名即系列名，活动时间 + 每日上限 + 今日领取进度；
    // 任务目录未定（活动提案出），不编造任务字段；每系最多 1 行（game_series_events 以 series_id 为主键）。
    const today = dayKey(now());
    const events = q.eventAll.all().map(ev => {
      const open = ev.status === 'active' && (ev.starts_at == null || now() >= ev.starts_at) && (ev.ends_at == null || now() <= ev.ends_at);
      const cap = ev.daily_cap || CFG.seriesEventDefaultDailyCap;
      const claimed = q.claimsToday.get(user.id, ev.series_id, today).n;
      return {series_id: ev.series_id, status: ev.status, starts_at: ev.starts_at, ends_at: ev.ends_at,
        daily_cap: cap, open, claimed_today: claimed, remaining_today: Math.max(0, cap - claimed),
        tasks: seriesTasksView(user.id, ev.series_id)};
    });
    return {series, events, exchange: {starlight, charm}};
  }

  // #29 系列卡兑换：20 张本系碎片 → 1 张系列卡 + 该系 4 人（已有的人按扭蛋 V3 §八等价补偿：人才→星光碎片按档价、艺人→魅力碎片按档价）。
  // 每系终身 1 张：重复换（不同 idem_key）返回首次结果 + idempotent: true，不扣碎片、不重复发人。
  function seriesExchange(user, b = {}) {
    const idemKey = reqIdem(b);
    const seriesId = reqStr(b, 'series_id');
    const def = seriesDef(seriesId);
    if (!def) fail(400, 'BAD_SERIES', '未知系列');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.seriesOne.get(user.id, seriesId);
      if (row && row.card_obtained) {
        return {series_id: seriesId, card_obtained: true, members_obtained: def.members.map(m => m.key),
          fragments_left: matCount(user.id, seriesFragKey(seriesId)), bonus_active: true, idempotent: true};
      }
      if (matCount(user.id, seriesFragKey(seriesId)) < CFG.seriesFragmentsPerCard) fail(400, 'SERIES_FRAGMENTS_SHORT', '本系碎片不足 20 张');
      addMaterial(user.id, seriesFragKey(seriesId), -CFG.seriesFragmentsPerCard);
      const t = now();
      const membersNew = [];
      let compStar = 0, compCharm = 0;
      for (const m of def.members) {
        if (m.kind === 'staff') {
          if (q.staffOne.get(user.id, m.key)) compStar += CFG.cardExchange.starlight[m.tier];
          else { q.insStaff.run(user.id, m.key, 1, null, t, 'series'); membersNew.push(m.key); }
        } else {
          if (q.artistOne.get(user.id, m.key)) compCharm += CFG.cardExchange.charm[m.tier];
          else { q.insArtist.run(user.id, m.key, m.tier, CFG.artistCharmAtTier[m.tier], 'series', t); membersNew.push(m.key); }
        }
      }
      if (compStar) addMaterial(user.id, 'star_shard', compStar);
      if (compCharm) addMaterial(user.id, 'charm_fragment', compCharm);
      addMaterial(user.id, seriesCardKey(seriesId), 1);
      // 宴会触发（Banquet V3 §五）：本系兑换得新艺人时自动开 1 场小型宴会。
      if (membersNew.some(k => def.members.some(m => m.key === k && m.kind === 'artist'))) triggerBanquet(user.id);
      q.markSeriesCard.run(user.id, seriesId, t);
      recordLedger(user.id, 'series_exchange', seriesId, idemKey);
      const compensation = {};
      if (compStar) compensation.star_shard = compStar;
      if (compCharm) compensation.charm_fragment = compCharm;
      return {series_id: seriesId, card_obtained: true, members_obtained: def.members.map(m => m.key),
        members_new: membersNew, compensation, fragments_left: matCount(user.id, seriesFragKey(seriesId)), bonus_active: true};
    }, () => {
      const row = q.seriesOne.get(user.id, seriesId);
      return {series_id: seriesId, card_obtained: !!(row && row.card_obtained), members_obtained: def.members.map(m => m.key),
        fragments_left: matCount(user.id, seriesFragKey(seriesId)), bonus_active: !!(row && row.bonus_active)};
    });
  }

  // ---- 系列活动任务目录 V1.3（设计 files/series-event-task-catalog-design-v1.md）----
  // 10 项每日系列任务 + 8 项系列任务；任务键全局唯一，14 个系列共用；检查源全是现成表/计数器，不用新表。
  // 管理端只能改每项的 target 数值与 enabled 开关（G1 新段 series_event_tasks，读时合并覆盖）。
  function seriesEventTaskOverride(key) {
    const def = CFG.seriesEventTasks.find(t => t.key === key);
    if (!def) return null;
    const over = (cfgStoreGet('config:series_event_tasks') || {})[key] || {};
    return {target: over.target != null ? over.target : def.target, enabled: over.enabled !== false};
  }
  // 任务完成进度：每日任务 = 当日计数，系列任务 = 终身累计数（不限活动期内新做，老玩家开活动首日即可领其中几项，有意的）。
  function seriesTaskProgress(userId, key) {
    const today = dayKey(now());
    const dayStart = dayStartMs(today);
    switch (key) {
      case 'se_daily_tasks_3': return q.tasksClaimedDaily.get(userId, today).n;
      case 'se_daily_minigame_2': return q.minigameDayCount.get(userId, dayStart).n;
      case 'se_daily_restock_1': return q.ledgerReasonDayCount.get(userId, 'shop_restock', dayStart).n;
      case 'se_daily_film_1': return q.worksDayCount.get(userId, dayStart).n;
      case 'se_daily_press_30': return pressesTodayCount(userId);
      case 'se_daily_train_1': {
        // 依赖 Batch 3-1 的 game_factory_daily 表（迁移 107）：3-1 上服前无表可查，进度按 0（领不到），不崩
        if (!q.tableExists.get('game_factory_daily')) return 0;
        const r = q.factoryDailyGet.get(userId, today);
        return r ? r.train_used : 0;
      }
      case 'se_daily_gacha_1': {
        const free = q.gachaFreeGet.get(userId, today);
        return (free ? free.free_used : 0) + q.ledgerReasonDayCount.get(userId, 'gacha_draw', dayStart).n;
      }
      case 'se_daily_travel_1': return q.ledgerReasonDayCount.get(userId, 'travel', dayStart).n;
      case 'se_daily_war_1': return q.ledgerReasonDayCount.get(userId, 'war_challenge', dayStart).n;
      case 'se_daily_online_30': return Math.floor(onlineToday(userId, now()) / 60);
      case 'se_series_shops_3': return q.shops.all(userId).length;
      case 'se_series_income_100w': return q.cashEarnedTotal.get(userId).n;
      case 'se_series_film_10': return q.worksCount.get(userId).n;
      case 'se_series_levels_10': { const f = q.factoryGet.get(userId, CFG.factory.key); return f ? f.level : 1; }
      case 'se_series_exam_ch3': return q.examPassGet.get(userId, 'ch3') ? 1 : 0;
      case 'se_series_staff_6': return q.staff.all(userId).length;
      case 'se_series_minigame_3star_5': return q.minigameStarsCount.get(userId, 3).n;
      case 'se_series_gacha_10': return q.gachaFreeTotal.get(userId).n + q.ledgerReasonCount.get(userId, 'gacha_draw').n;
      default: return 0;
    }
  }
  // 补位规则（任务指导 V1.6 §二）：没解锁的系统对应任务不出现、不灰显。
  // 差旅任务要第 3 章考试后才出现，商战任务要拥有 6 名人才才出现。
  function seriesTaskGateVisible(userId, key) {
    if (key === 'se_daily_travel_1') return !!q.examPassGet.get(userId, 'ch3');
    if (key === 'se_daily_war_1') return q.staff.all(userId).length >= 6;
    return true;
  }
  // #28 events 项里的 tasks 数组（目录 V1.3 §七第 5 条）：只含 enabled 是 true 的项；
  // se_daily_train_1 在 Batch 3-1 上服前不出现（enabled 视同 false）；每项给 task_key、title、kind、target、progress、done、claimed。
  function seriesTasksView(userId, seriesId) {
    const today = dayKey(now());
    const hasFactoryDaily = !!q.tableExists.get('game_factory_daily');
    return CFG.seriesEventTasks
      .map(def => ({def, over: seriesEventTaskOverride(def.key)}))
      .filter(({over}) => over.enabled !== false)
      .filter(({def}) => !(def.key === 'se_daily_train_1' && !hasFactoryDaily))
      .filter(({def}) => seriesTaskGateVisible(userId, def.key))
      .map(({def, over}) => {
        const progress = seriesTaskProgress(userId, def.key);
        const claimed = def.kind === 'daily'
          ? !!q.claimTaskToday.get(userId, seriesId, today, def.key)
          : !!q.claimTaskAny.get(userId, seriesId, def.key);
        return {task_key: def.key, title: def.title, kind: def.kind, target: over.target, progress, done: progress >= over.target, claimed};
      });
  }

  // #30 系列专属活动领奖：活动须在开（game_series_events，管理端开），每次领 1 张本系碎片，每天上限 daily_cap（默认 3 张）。
  // 任务目录 V1.3 §七：task_key 改必填（不传/未知/已关 → BAD_TASK_KEY）；按 §三/§四逐项验完成（未完成 → TASK_NOT_DONE）；
  // 单任务重复领拦（每日任务每天 1 次、系列任务每系终身 1 次 → ALREADY_CLAIMED）；其余沿用现行（幂等、阅历卡首领、cap）。
  function seriesEventClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const seriesId = reqStr(b, 'series_id');
    const taskKey = b.task_key == null ? '' : String(b.task_key);
    const def = seriesDef(seriesId);
    if (!def) fail(400, 'BAD_SERIES', '未知系列');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      // task_key 校验放写事务内（不在 writeOp 之前）：重放只带 series_id + idem_key 时
      // writeOp 先短路返缓存结果，不应被“未传 task_key”拦成 BAD_TASK_KEY（exp-cards ⑩ 抓到）。
      // 顺序：task_key 校验在活动未开检查之前——不传/错 key 时 BAD_TASK_KEY 优先（game.test #30）。
      const cat = CFG.seriesEventTasks.find(t => t.key === taskKey);
      if (!taskKey || !cat) fail(400, 'BAD_TASK_KEY', '任务不存在');
      const over = seriesEventTaskOverride(taskKey);
      if (over.enabled === false) fail(400, 'BAD_TASK_KEY', '该任务已关闭');
      if (!features().series_events) fail(400, 'SERIES_EVENT_CLOSED', '系列活动功能已关闭');
      const ev = q.eventOne.get(seriesId);
      const t = now();
      const open = ev && ev.status === 'active' && (ev.starts_at == null || t >= ev.starts_at) && (ev.ends_at == null || t <= ev.ends_at);
      if (!open) fail(400, 'SERIES_EVENT_CLOSED', '该系列活动未开启');
      const cap = ev.daily_cap || CFG.seriesEventDefaultDailyCap;
      const today = dayKey(t);
      const progress = seriesTaskProgress(user.id, taskKey);
      if (progress < over.target) fail(400, 'TASK_NOT_DONE', '任务尚未完成');
      // 单任务重复领：每日任务查当天行，系列任务跨天查 task_key（day_key 一律记当天，计入当日上限）
      const dup = cat.kind === 'daily'
        ? q.claimTaskToday.get(user.id, seriesId, today, taskKey)
        : q.claimTaskAny.get(user.id, seriesId, taskKey);
      if (dup) fail(400, 'ALREADY_CLAIMED', '该任务奖励已领取');
      const used = q.claimsToday.get(user.id, seriesId, today).n;
      if (used >= cap) fail(400, 'SERIES_EVENT_DAILY_CAP', '今日该系列碎片已领满');
      q.claimUpsert.run(user.id, seriesId, today, taskKey);
      addMaterial(user.id, seriesFragKey(seriesId), 1);
      // 阅历卡（V3 §15）：活动期内每天首次领取另给小卡 ×5、大卡 ×1（当日已领过只给碎片——
      // 按次给会乘以 daily_cap（10 次 = 1500 阅历/天），冲垮每日 280 校准；“每期”按天首次领折算，
      // 主聊如定按次给/按期一次给再改）。发卡记进流水 note，供重放回显。
      let expSmall = 0, expLarge = 0, note = null;
      if (used === 0) {
        grantMaterials(user.id, {exp_card_small: 5, exp_card_large: 1, skill_book_low: 1}); // 技能本 V1.2 §二：每日首次领另给低级 ×1（与小卡 ×5 + 大卡 ×1 并行）
        expSmall = 5; expLarge = 1;
        note = JSON.stringify({exp_card_small: 5, exp_card_large: 1, skill_book_low: 1});
      }
      recordLedger(user.id, 'series_event_claim', `${seriesId}:${taskKey}`, idemKey, note);
      // 活跃度 + 时尚度（活动系统 V1.2 §九第 2 条）：系列任务完成 +5 活跃度（events 桶日 cap 30）+ 时尚度 ×5（不占活跃度桶）
      const actGained = activityHook(user.id, 'event');
      const fashionGained = CFG.activity.fashionPerEvent;
      addMaterial(user.id, 'fashion', fashionGained);
      return {series_id: seriesId, fragments_gained: 1, fragments: matCount(user.id, seriesFragKey(seriesId)), task_done: true, exp_card_small_gained: expSmall, exp_card_large_gained: expLarge, activity_gained: actGained, fashion_gained: fashionGained};
    }, () => {
      let expSmall = 0, expLarge = 0;
      try { const n = JSON.parse(q.ledgerByIdem.get(idemKey, user.id)?.note || 'null'); if (n) { expSmall = n.exp_card_small || 0; expLarge = n.exp_card_large || 0; } } catch {}
      return {series_id: seriesId, fragments_gained: 1, fragments: matCount(user.id, seriesFragKey(seriesId)), task_done: true, exp_card_small_gained: expSmall, exp_card_large_gained: expLarge, activity_gained: 0, fashion_gained: 0, idempotent: true};
    });
  }

  // #31 星光卡/魅力卡个人兑换：卡 → 1 名人才/艺人（每人限换 1 次）。用户 2026-12-04 定：兑换改吃卡，不吃碎片。
  // 人才吃星光卡（黑铁 1/青铜 2/白银 3/黄金 4/铂金 5/钻石 8/皇冠 10 张），艺人吃魅力卡（1 档 1/2 档 2/3 档 3/4 档 5/5 档 10 张）；
  // 碎片只用来合成卡（50 星光碎片合 1 星光卡、20 魅力碎片合 1 魅力卡，见 cardSynthesize）。
  // 覆盖：56 新角色 + 补充渠道（Q6 已确认）：全部 52 名人才（20 现有 + 32 新）走星光卡；
  // 艺人走魅力卡，但人资卡固定人表 4 人（慕星澜/宋清漪/薛宴礼/谢星玥）除外 → 41 名（24 新 + 17 现有）。
  // 9 名固定人（5 人才 + 4 艺人）仍只走人资卡：艺人固定人一直在这里拦，人才固定人以前只在 talent 口拦——
  // talent 口已删（碎片兑换口一并去掉），固定人拦法补到这里，否则 5 名固定人才会从星光卡口漏出去。
  // 已拥有的人重复换：不扣卡，返回 idempotent: true + already_owned: true。
  function cardsExchange(user, b = {}) {
    const idemKey = reqIdem(b);
    const card = reqStr(b, 'card');
    const targetKey = reqStr(b, 'target_key');
    if (card !== 'starlight' && card !== 'charm') fail(400, 'BAD_PARAM', 'card 须为 starlight 或 charm');
    const staffD = staffDef(targetKey);
    const artistD = artistDef(targetKey);
    if (card === 'starlight') {
      if (!staffD) fail(400, 'BAD_TARGET', '没有该人才');
      if (staffD.fixedCard) fail(400, 'NOT_EXCHANGEABLE', '该人才走人资卡固定人表，不走星光卡兑换');
    } else {
      if (!artistD) fail(400, 'BAD_TARGET', '没有该艺人');
      if (artistD.fixedCard) fail(400, 'NOT_EXCHANGEABLE', '该艺人走人资卡固定人表，不走魅力卡兑换');
    }
    const kind = card === 'starlight' ? 'staff' : 'artist';
    const tier = card === 'starlight' ? staffD.tier : artistD.tier;
    const price = card === 'starlight' ? CFG.cardExchange.starlightCard[tier] : CFG.cardExchange.charmCard[tier];
    const cardKey = card === 'starlight' ? 'starlight_card' : 'charm_card';
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const owned = kind === 'staff' ? q.staffOne.get(user.id, targetKey) : q.artistOne.get(user.id, targetKey);
      if (owned) return {target_key: targetKey, kind, tier, cards_left: matCount(user.id, cardKey), idempotent: true, already_owned: true};
      if (matCount(user.id, cardKey) < price) fail(400, 'CARD_SHORT', card === 'starlight' ? '星光卡不足' : '魅力卡不足');
      addMaterial(user.id, cardKey, -price);
      const t = now();
      if (kind === 'staff') q.insStaff.run(user.id, targetKey, 1, null, t, 'card');
      else q.insArtist.run(user.id, targetKey, tier, CFG.artistCharmAtTier[tier], 'card', t);
      // 宴会触发（Banquet V3 §五）：兑换得新艺人时自动开 1 场小型宴会。
      if (kind === 'artist') triggerBanquet(user.id);
      refreshSeriesCompletion(user.id);
      recordLedger(user.id, 'cards_exchange', `${card}:${targetKey}`, idemKey);
      return {target_key: targetKey, kind, tier, cards_left: matCount(user.id, cardKey)};
    }, () => {
      const owned = kind === 'staff' ? q.staffOne.get(user.id, targetKey) : q.artistOne.get(user.id, targetKey);
      return {target_key: targetKey, kind, tier, cards_left: matCount(user.id, cardKey), idempotent: !!owned};
    });
  }

  // 星光卡/魅力卡合成与分解（设计 §五）：50 星光碎片合 1 张星光卡、20 魅力碎片合 1 张魅力卡；分解同价返还。人资卡无合成/分解口。
  function cardSynthesize(user, b = {}) {
    const idemKey = reqIdem(b);
    const card = reqStr(b, 'card');
    if (card !== 'starlight' && card !== 'charm') fail(400, 'BAD_PARAM', 'card 须为 starlight 或 charm');
    const count = b.count == null ? 1 : Number(b.count);
    if (!Number.isInteger(count) || count < 1 || count > 10) fail(400, 'BAD_PARAM', 'count 须为 1-10 的整数');
    const rate = CFG.cardSynthesize[card];
    const cost = rate.cost * count;
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      if (matCount(user.id, rate.material) < cost) fail(400, 'INSUFFICIENT_MATERIAL', '碎片不足');
      addMaterial(user.id, rate.material, -cost);
      addMaterial(user.id, rate.cardKey, count);
      recordLedger(user.id, 'card_synthesize', `${card}:${count}`, idemKey);
      return {card, count, material: rate.material, material_cost: cost,
        material_left: matCount(user.id, rate.material), cards: matCount(user.id, rate.cardKey)};
    }, () => {
      return {card, count, material: rate.material, material_cost: cost,
        material_left: matCount(user.id, rate.material), cards: matCount(user.id, rate.cardKey), idempotent: true};
    });
  }

  function cardBreakdown(user, b = {}) {
    const idemKey = reqIdem(b);
    const card = reqStr(b, 'card');
    if (card !== 'starlight' && card !== 'charm') fail(400, 'BAD_PARAM', 'card 须为 starlight 或 charm');
    const count = b.count == null ? 1 : Number(b.count);
    if (!Number.isInteger(count) || count < 1 || count > 10) fail(400, 'BAD_PARAM', 'count 须为 1-10 的整数');
    const rate = CFG.cardSynthesize[card];
    const gain = rate.cost * count;
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      if (matCount(user.id, rate.cardKey) < count) fail(400, 'CARD_SHORT', '卡不足');
      addMaterial(user.id, rate.cardKey, -count);
      addMaterial(user.id, rate.material, gain);
      recordLedger(user.id, 'card_breakdown', `${card}:${count}`, idemKey);
      return {card, count, material: rate.material, material_gained: gain,
        material_left: matCount(user.id, rate.material), cards: matCount(user.id, rate.cardKey)};
    }, () => {
      return {card, count, material: rate.material, material_gained: gain,
        material_left: matCount(user.id, rate.material), cards: matCount(user.id, rate.cardKey), idempotent: true};
    });
  }

  // 扭蛋机兑换页列表（人才区 + 艺人区 + 余额）：前端渲染兑换列表用。价目是卡价（星光卡/魅力卡张数，用户 2026-12-04 定）。
  function exchangeList(user) {
    const talent = CFG.staff.map(d => ({target_key: d.key, kind: 'staff', name: d.name, tier: d.tier,
      tier_name: tierDef(d.tier).name, price: CFG.cardExchange.starlightCard[d.tier],
      owned: !!q.staffOne.get(user.id, d.key), exchangeable: !d.fixedCard}));
    const artists = CFG.artistRoster.map(a => ({target_key: a.key, kind: 'artist', name: a.name, tier: a.tier,
      tier_name: tierDef(a.tier).name, price: CFG.cardExchange.charmCard[a.tier],
      owned: !!q.artistOne.get(user.id, a.key), exchangeable: !a.fixedCard}));
    return {talent, artists,
      balances: {talent_fragment: matCount(user.id, 'talent_fragment'), star_shard: matCount(user.id, 'star_shard'),
        charm_fragment: matCount(user.id, 'charm_fragment'), starlight_card: matCount(user.id, 'starlight_card'),
        charm_card: matCount(user.id, 'charm_card'), hr_card: matCount(user.id, 'hr_card')}};
  }

  // 管理端：系列专属活动开关（契约未定管理端点，#30 要能开活动才跑得起来，先按开轮先例补一个）。
  function seriesEventAdmin(admin, b = {}, ip = '') {
    const seriesId = reqStr(b, 'series_id');
    if (!seriesDef(seriesId)) fail(400, 'BAD_SERIES', '未知系列');
    const status = b.status == null ? 'upcoming' : String(b.status);
    if (!['upcoming', 'active', 'ended'].includes(status)) fail(400, 'BAD_PARAM', 'status 须为 upcoming/active/ended');
    // 契约 §A14：不传 starts_at 从调用时起算，不传 ends_at 按活动默认 7 天算。
    const startsAt = b.starts_at == null ? now() : Number(b.starts_at);
    const endsAt = b.ends_at == null ? startsAt + 7 * 86400 * 1000 : Number(b.ends_at);
    const cap = b.daily_cap == null ? CFG.seriesEventDefaultDailyCap : Number(b.daily_cap);
    if (!Number.isInteger(cap) || cap < 1 || cap > 10) fail(400, 'BAD_PARAM', 'daily_cap 须为 1-10 的整数');
    if (startsAt != null && endsAt != null && endsAt <= startsAt) fail(400, 'BAD_PARAM', 'ends_at 须晚于 starts_at');
    const t = now();
    q.eventUpsert.run(seriesId, status, startsAt, endsAt, cap, t, t);
    if (audit) audit(admin.id, 'admin.game.series.event', `series:${seriesId}`, ip, {status, starts_at: startsAt, ends_at: endsAt, daily_cap: cap});
    return {series_id: seriesId, status, starts_at: startsAt, ends_at: endsAt, daily_cap: cap};
  }

  // ---- 21a3. 系列活动列表（管理端，主聊 2026-12-03 15:11 派单：管理端没有系列活动列表页，补 GET 口）----
  // 只返回已配置的活动行（未配置的系列无行）；按 created_at 倒序。字段与派单一致，不多加。
  function seriesEventsList(admin) {
    const rows = q.eventAllByCreated.all();
    return {events: rows.map(r => ({series_id: r.series_id, status: r.status, starts_at: r.starts_at, ends_at: r.ends_at, daily_cap: r.daily_cap, created_at: r.created_at, updated_at: r.updated_at})), total: rows.length};
  }

  // ---- 21b. 影视城拍戏（契约 §J 骨架 + 拍戏 V1.2 + 艺人 V3，2026-12-02，主聊派单）----
  // 星级只看魅力自动升（§C2 V3 §一）：阈值表 artistStars，魅力 < 100 → 0 星。
  function starsOf(charm) {
    let s = 0;
    for (const t of CFG.artistStars) { if (charm >= t) s++; else break; }
    return s;
  }
  // 拍戏收入（V1.2 §一公式，档位效果只用序号）：魅力 × 档位序号 × 星级 × 剧本倍率
  //   × (1+10%×配角数) × (1+5%×才艺等级) × 票房 ×10。
  // 主聊 2026-12-02 04:40 定：去掉 (1+filmBonus%)——V1.2 公式里档位效果已是档位序号（殿堂 ×8），
  // 再乘 +150%（×2.5）就是档位效果算两遍（殿堂合计 ×20）；V1.2 算例 5（10,000 魅力/殿堂/8 星/大制作/2 配角/才艺 10）
  // = 23,040,000 是批过的准数，不动。artistTiers.filmBonusPct 字段保留在配置里、不乘进拍戏收入。
  function filmIncome(artist, scriptMult, supportingCount, talentLevel = 0, deptBonusPct = 0) {
    const stars = starsOf(artist.charm);
    const income = Math.round(artist.charm * artist.tier * stars * scriptMult
      * (1 + CFG.film.supportingRate * supportingCount)
      * (1 + CFG.film.talentRate * talentLevel)
      * (1 + deptBonusPct / 100)
      * CFG.film.boxOfficeMult);
    return {income, stars};
  }
  // 影视推广部门 2.4（V3 §9/§2.2）：部门等级默认 1 级（未建行也按 1 级算）；某剧本的加成 = 对应部门 5%×级 + 剪辑 2%×级。
  function filmDeptLevels(userId) {
    const m = new Map();
    for (const r of q.deptAll.all(userId)) m.set(r.dept_key, r.level);
    return m;
  }
  function filmDeptBonusPct(levels, scriptKey) {
    let pct = 0;
    for (const [key, def] of Object.entries(CFG.filmDepartments.departments)) {
      const lv = levels.get(key) || 1;
      if (def.script === scriptKey || def.script === null) pct += Math.round(def.rate * 100) * lv;
    }
    return pct;
  }
  // 艺人店铺加成（§C2/§J）：全部已拥有艺人的 shopBonusPct 相加，进 epsOf 的 +300% 池（与派工/设备加成相加、不连乘）。
  function artistShopBonusFrac(userId) {
    let sum = 0;
    for (const a of q.artistsAll.all(userId)) {
      const t = CFG.artistTiers[a.tier];
      if (t) sum += (t.shopBonusPct || 0) / 100;
    }
    return sum;
  }
  function film(user) {
    ensureProfile(user.id);
    const artists = q.artistsAll.all(user.id).map(a => {
      const def = CFG.artistRoster.find(x => x.key === a.artist_key);
      const t = CFG.artistTiers[a.tier] || CFG.artistTiers[1];
      return {artist_key: a.artist_key, name: def ? def.name : a.artist_key, tier: a.tier, tier_name: t.name,
        charm: a.charm, stars: starsOf(a.charm), starup_card: null, works_count: q.worksCountByArtist.get(user.id, a.artist_key).n}; // 艺人无升星：starup_card 恒 null（与 state() 人才行统一字段名，前端可直读）
    });
    const works = q.worksByUser.all(user.id).map(w => ({work_id: w.id, artist_key: w.artist_key, script_key: w.script_key,
      stars: w.stars, income: w.income, supporting: JSON.parse(w.supporting_json || '[]'), slot: w.slot}));
    return {artists, works};
  }
  function filmShoot(user, b = {}) {
    requireFeature('film');
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    const scriptKey = b && typeof b.script_key === 'string' ? b.script_key.trim() : 'small';
    const script = CFG.film.scripts[scriptKey];
    if (!script) fail(400, 'BAD_SCRIPT', '剧本不存在');
    // 槽位（拍戏 V1.2 §5.3）：不传默认 1 号；槽位号须为 1–12 的整数。
    const slot = b && b.slot != null ? Number(b.slot) : 1;
    if (!Number.isInteger(slot) || slot < 1 || slot > 12) fail(400, 'BAD_SLOT', '槽位不存在');
    return writeOp(user.id, idemKey, () => {
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      // 未解锁的槽位不能拍（先于胶卷校验，失败不耗胶卷）。
      const slotState = filmSlotsState(user.id).slots.find(s => s.slot === slot);
      if (!slotState.unlocked) fail(400, 'SLOT_LOCKED', '该摄影棚尚未解锁');
      // 胶卷（P1 ③，item-usage-v1.md §一 + 拍戏机制 V1.2）：拍 1 部戏耗胶卷 ×1，无则 FILM_ROLL_SHORT。
      // 行为变更：此前 shoot 不耗胶卷；用户现 0 胶卷，拍戏会开始失败（来源：会馆店 ×5/100 会馆币、宴会店 ×1/5 宴会币；
      // 设计说的影视城商店 500 钞票那路代码里没有，缺口已报回主聊）。
      const film = q.material.get(user.id, 'film_roll');
      if (!film || film.count < 1) fail(400, 'FILM_ROLL_SHORT', '胶卷不足');
      addMaterial(user.id, 'film_roll', -1);
      // 配角（V1.2 §五 + 配角接口）：优先用定下来的配角（game_film_cast，显示的 = 拍的；主演若在配角里则去掉，不补抽）；
      // 没有定角时才随机抽（与旧行为一致：从其他已拥有艺人里均匀随机抽最多 2 名，不足 3 名有几名配几名；配角魅力不进公式）。
      const storedCast = q.filmCastOne.get(user.id);
      let supporting;
      if (storedCast && storedCast.script_key === scriptKey) {
        supporting = JSON.parse(storedCast.supporting_json || '[]').filter(k => k !== artistKey);
      } else {
        const others = q.artistsAll.all(user.id).filter(a => a.artist_key !== artistKey);
        supporting = [];
        while (supporting.length < 2 && others.length) {
          supporting.push(others.splice(randomInt(others.length), 1)[0].artist_key);
        }
      }
      const deptPct = filmDeptBonusPct(filmDeptLevels(user.id), scriptKey);
      // 第三技能⑥才艺熏陶（设计 V1.1 §三）：主演艺人的羁绊人才是⑥类时，拍戏收入 ×(1+2%×级)，在部门加成之后乘；配角不生效、无羁绊人才不分⑥。
      const special6Frac = specialFilmBonusFrac(user.id, artistKey);
      const special6Pct = Math.round(special6Frac * 100);
      const {income: incomeBase, stars} = filmIncome(row, script.mult, supporting.length, 0, deptPct);
      let income = Math.round(incomeBase * (1 + special6Frac));
      // 第三批 Q2（⑨）：魅力直接加成——拍戏收入 × (1 + 魅力×0.05%)，与档位序号效果并存（档位效果仍只用序号）。
      income = Math.round(income * (1 + row.charm * CFG.popularity.charmFilmRate));
      // 香水唯一渠道（perfume-system-design-v1.md V1.1 §二，用户 2026-12-04 定）：拍戏不再给魅力，
      // 改按星给 1 瓶香水（0★/1★ 普通、2★ 稀有、3★ 典藏）；配角/主演不影响档位，只看星数。
      const perfumeKey = stars >= 3 ? 'perfume_supreme' : stars === 2 ? 'perfume_collection' : 'perfume_common';
      const t = now();
      const workId = q.insWork.run(user.id, artistKey, scriptKey, stars, income, 0, JSON.stringify(supporting), idemKey, t, slot).lastInsertRowid;
      grantMaterials(user.id, {[perfumeKey]: 1});
      // 第三批 Q2（⑦）：拍 1 部戏按剧本品质给人气（small→D +50、medium→C +100、big→B +175；A/S 无对应剧本）。
      const popGain = CFG.popularity.filmGainByScript[scriptKey] || 0;
      const popAfter = addPopularity(user.id, artistKey, popGain);
      // 配角接口（总指挥 2026-12-03 定旗标①）：拍完清空定角——一次 setup 只定一次拍，拍完 setup 结束；
      // 下次再开同一剧本是新的一次打开，重新随机（定下来固定是指一次 setup 里不换、拍的时候不重随）。
      // 放在成功路径（写事务内）：拍失败回滚时定角不动，下次打开还是同一套。
      q.filmCastDel.run(user.id);
      grantMaterials(user.id, {promo_exp: CFG.bond.promoExpPerFilm}); // 羁绊 2.3：每拍 1 部戏 +10 宣传经验
      // 拍戏收入进钞票、计入 total_earned（与店铺收钱同口径）；成本/冷却/胶卷按 V1.2 压点系统另批，本骨架 shoot 暂无成本。
      let p = ensureProfile(user.id);
      p = applyDelta(p, {cash: income}, 'film_shoot', artistKey, idemKey);
      addEarned(user.id, income);
      // 会馆任务：拍戏 1 部（Guild V1.2 §四）。
      advanceGuildTask(user.id, 'guild_film', 1);
      // 活跃度钩子（活动系统 V1.2 §九第 2 条）：拍戏结算成功 +5（日 cap 15）。
      const actGained = activityHook(user.id, 'film');
      // 宴会触发（Banquet V3 §五）：拍出 ≥8 星作品自动开 1 场小型宴会（不耗道具、不占每周 2 次）。
      if (stars >= BANQUET.triggerStarThreshold) triggerBanquet(user.id);
      // perfume_gained 放 work 内（前端 film.js:1502 读 res.work.perfume_gained，live 脚本断言同处）与顶层各一份（与 mock.js 同形）。
      return {work: {work_id: workId, artist_key: artistKey, script_key: scriptKey, stars, income,
        perfume_gained: {key: perfumeKey, count: 1}, supporting, slot},
        cash: p.cash, promo_exp_gained: CFG.bond.promoExpPerFilm, dept_bonus_pct: deptPct, special_bonus_pct: special6Pct, activity_gained: actGained,
        perfume_gained: {key: perfumeKey, count: 1}, popularity_gained: popGain, popularity: popAfter.value};
    }, () => {
      const p = q.profile.get(user.id);
      const w = q.workByIdem.get(user.id, idemKey);
      const deptPct = filmDeptBonusPct(filmDeptLevels(user.id), w.script_key);
      const special6Pct = Math.round(specialFilmBonusFrac(user.id, w.artist_key) * 100);
      // 重放不重新发奖：香水档位按存档星数推导（与主路同映射），人气按现行值回读。
      const perfumeKey = w.stars >= 3 ? 'perfume_supreme' : w.stars === 2 ? 'perfume_collection' : 'perfume_common';
      const popRow = q.popGet.get(user.id, w.artist_key);
      return {work: {work_id: w.id, artist_key: w.artist_key, script_key: w.script_key, stars: w.stars, income: w.income,
        perfume_gained: {key: perfumeKey, count: 1}, supporting: JSON.parse(w.supporting_json || '[]'), slot: w.slot},
        cash: p.cash, promo_exp_gained: CFG.bond.promoExpPerFilm, dept_bonus_pct: deptPct, special_bonus_pct: special6Pct, activity_gained: 0,
        perfume_gained: {key: perfumeKey, count: 1},
        popularity_gained: CFG.popularity.filmGainByScript[w.script_key] || 0, popularity: popRow ? popRow.value : 0};
    });
  }
  function filmPromote(user, b = {}) {
    requireFeature('film');
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    return writeOp(user.id, idemKey, () => {
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      if (row.tier >= 11) fail(400, 'TIER_MAXED', '已是最高档');
      const next = CFG.artistTiers[row.tier + 1];
      const missing = {};
      if (row.charm < next.charm) missing.charm = {need: next.charm, have: row.charm};
      // 第三批 Q1（H-3）：作品口径改合计——取星最高的 N 部作品，星级合计 ≥ 总星（minStars 现为总星数；
      // 旧口径“≥ minStars 星的作品部数”在单部最高 3 星下使 4 档以上永不可达）。
      let haveWorks = 0;
      if (next.works) {
        const topWorks = q.worksTopStars.all(user.id, artistKey, next.works.count);
        haveWorks = topWorks.reduce((a, r) => a + (r.stars || 0), 0);
        // 部数本身也是条件：作品不足 N 部时合计再高也不过（2 部 2 星合计 4，但升 3 档要 3 部；
        // 前端 film.js:170–171 也是部数与总星分开判的）。
        if (topWorks.length < next.works.count || haveWorks < next.works.minStars) missing.works = {need: next.works, have: haveWorks};
      }
      const starlightCard = (q.material.get(user.id, 'starlight_card') || {count: 0}).count;
      if (starlightCard < next.starlightCard) missing.starlight_card = {need: next.starlightCard, have: starlightCard};
      let p = ensureProfile(user.id);
      if (p.cash < next.cash) missing.cash = {need: next.cash, have: p.cash};
      if (Object.keys(missing).length) throw new ApiError(400, 'PROMOTE_NOT_ELIGIBLE', '晋升条件未满足', {missing, tier: row.tier + 1, tier_name: next.name});
      // 四条件同时满足才升，一步一级：扣星光卡 + 钞票，档位 +1（星级只看魅力自动升，不随档位动）。
      // 第三批 Q1：星光碎片改星光卡（artistTiers.starlightCard，50 碎片合 1 卡是现行合成口径）。
      addMaterial(user.id, 'starlight_card', -next.starlightCard);
      p = applyDelta(p, {cash: -next.cash}, 'film_promote', artistKey, idemKey);
      q.updArtistTier.run(row.tier + 1, user.id, artistKey);
      return {artist_key: artistKey, tier: row.tier + 1, tier_name: next.name};
    }, () => {
      const row = q.artistOne.get(user.id, artistKey);
      const t = CFG.artistTiers[row.tier] || CFG.artistTiers[1];
      return {artist_key: artistKey, tier: row.tier, tier_name: t.name};
    });
  }


  // ================= 第三批 Q1–Q3 最小集（artist-training-final-design-v1.md V1.1；契约 §A36）=================
  const fmtPct1 = n => (Math.round(n * 10) / 10) + '%';
  // ---- Q2 人气值：10 档表 + 7 来源 + 每天掉 2%（懒结算）+ 上限魅力×1.5 ----
  function popTierOf(value) {
    let t = 1;
    for (let i = 0; i < CFG.popularity.tiers.length; i++) if (value >= CFG.popularity.tiers[i]) t = i + 1;
    return t;
  }
  // 档位加成按答案二 Table 3 逐档值（D1 修：原 patch 的线性插值是错的，1 档人气 0 时就返 +32%）。
  // 宣传 +0/10/25/45/70/100/140/190/250/320、作品 +0/5/12/22/35/50/70/95/125/160、店铺 +0/1/2.5/4.5/7/10/14/19/25/32。
  // 注意：三项加成目前只在 popView 里展示，不接进拍戏/人气/eps（未接线，见契约 §A36）。
  const POP_TIER_BONUSES = [
    {promoPct: 0, worksPct: 0, shopPct: 0},
    {promoPct: 10, worksPct: 5, shopPct: 1},
    {promoPct: 25, worksPct: 12, shopPct: 2.5},
    {promoPct: 45, worksPct: 22, shopPct: 4.5},
    {promoPct: 70, worksPct: 35, shopPct: 7},
    {promoPct: 100, worksPct: 50, shopPct: 10},
    {promoPct: 140, worksPct: 70, shopPct: 14},
    {promoPct: 190, worksPct: 95, shopPct: 19},
    {promoPct: 250, worksPct: 125, shopPct: 25},
    {promoPct: 320, worksPct: 160, shopPct: 32},
  ];
  function popTierBonuses(tier) {
    return POP_TIER_BONUSES[Math.max(1, Math.min(10, tier)) - 1];
  }
  function popEnsureRow(userId, artistKey) {
    let row = q.popGet.get(userId, artistKey);
    if (!row) {
      const today = dayKey(now());
      q.popIns.run(userId, artistKey, 0, 0, 0, 0, 0, 0, 0, today, today);
      row = q.popGet.get(userId, artistKey);
    }
    return row;
  }
  function popSettle(row) {
    const today = dayKey(now());
    if (row.last_decay_date !== today) {
      row.value = Math.floor(row.value * (100 - CFG.popularity.decayPct) / 100);
      row.last_decay_date = today;
    }
    if (row.used_date !== today) {
      row.used_promo = 0; row.used_event = 0; row.used_gift = 0;
      row.used_travel = 0; row.used_meet = 0; row.used_like = 0;
      row.used_date = today;
    }
    return row;
  }
  function popSave(row) {
    q.popUpd.run(row.value, row.used_promo, row.used_event, row.used_gift, row.used_travel,
      row.used_meet, row.used_like, row.used_date, row.last_decay_date, row.user_id, row.artist_key);
  }
  function popView(userId, artistKey) {
    const artist = q.artistOne.get(userId, artistKey);
    if (!artist) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
    const row = popSettle(popEnsureRow(userId, artistKey));
    popSave(row);
    const charm = artist.charm;
    const cap = Math.floor(charm * CFG.popularity.capCharmMult);
    const tier = popTierOf(row.value);
    const cur = CFG.popularity.tiers[tier - 1];
    const next = tier < CFG.popularity.tiers.length ? CFG.popularity.tiers[tier] : null;
    const pct = next ? Math.min(100, Math.round((row.value - cur) / (next - cur) * 100)) : 100;
    const b = popTierBonuses(tier);
    const cards = (q.material.get(userId, 'publicity_card') || {count: 0}).count;
    const def = CFG.artistRoster.find(a => a.key === artistKey);
    return {
      artist_key: artistKey, name: def ? def.name : artistKey, value: row.value, cap, charm,
      baseCharm: charm, charmBonus: 0, tier, tierName: tier + ' 档', nextThreshold: next, progressPct: pct,
      bonusPromo: '+' + fmtPct1(b.promoPct), bonusWorks: '+' + fmtPct1(b.worksPct), bonusShop: '+' + fmtPct1(b.shopPct),
      filmBonus: '+' + fmtPct1(charm * 0.05),
      used: {promo: row.used_promo, event: row.used_event, gift: row.used_gift, travel: row.used_travel, meet: row.used_meet, like: row.used_like},
      limits: {promo: CFG.popularity.limits.promo, event: CFG.popularity.limits.event, gift: CFG.popularity.limits.gift,
        travel: CFG.popularity.limits.travel, meet: CFG.popularity.limits.meet, like: CFG.popularity.limits.like},
      cards,
    };
  }
  // 拍戏/各来源共用：加人气并钳制到上限（魅力×1.5）。gain 为 0 时只结算不加分。
  function addPopularity(userId, artistKey, gain) {
    const row = popSettle(popEnsureRow(userId, artistKey));
    if (gain) {
      const artist = q.artistOne.get(userId, artistKey);
      const cap = artist ? Math.floor(artist.charm * CFG.popularity.capCharmMult) : 0;
      row.value = Math.min(row.value + gain, cap);
    }
    popSave(row);
    return {value: row.value};
  }
  function popularityGet(user, b = {}) {
    ensureProfile(user.id);
    return popView(user.id, reqStr(b, 'artist_key'));
  }
  function popularityAction(user, b, kind, apply) {
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const artist = q.artistOne.get(user.id, artistKey);
      if (!artist) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      const row = popSettle(popEnsureRow(user.id, artistKey));
      const usedField = 'used_' + kind;
      const limit = CFG.popularity.limits[kind];
      const label = {promo: '宣传', event: '活动', gift: '送礼', travel: '旅游', meet: '见面会', like: '点赞'}[kind];
      if (row[usedField] >= limit) fail(400, 'LIMIT', label + '今日次数已用完');
      // apply 只做副作用（扣卡/加魅力）并返回 gain；加分与次数写在同一行对象上一次落库
      // （apply 里另调 addPopularity 会取到另一份行对象、随后被本行覆盖导致加分丢失——别那么写）。
      const extra = apply(row, artist) || {};
      const gain = extra.gain || 0;
      if (gain) {
        const artistNow = q.artistOne.get(user.id, artistKey);
        const cap = Math.floor(artistNow.charm * CFG.popularity.capCharmMult);
        row.value = Math.min(row.value + gain, cap);
      }
      row[usedField] += 1;
      popSave(row);
      // H-2：补幂等行——writeOp 靠 ledger 行识别重放；不写这行，重放会双扣宣传卡/双计次数。
      recordLedger(user.id, 'popularity_' + kind, artistKey, idemKey);
      return {...popView(user.id, artistKey), ...extra};
    }, () => popView(user.id, artistKey));
  }
  function popularityPromo(user, b = {}) {
    return popularityAction(user, b, 'promo', row => {
      const card = q.material.get(user.id, 'publicity_card');
      if (!card || card.count < CFG.popularity.promoCardCost) fail(400, 'NO_CARD', '宣传卡不足');
      addMaterial(user.id, 'publicity_card', -CFG.popularity.promoCardCost);
      return {gain: CFG.popularity.promoGain};
    });
  }
  function popularityEvent(user, b = {}) {
    return popularityAction(user, b, 'event', row => {
      const gain = CFG.popularity.eventMin + randomInt(CFG.popularity.eventMax - CFG.popularity.eventMin + 1);
      return {gain};
    });
  }
  function popularityGift(user, b = {}) {
    const kind = (b && typeof b.kind === 'string' && CFG.popularity.giftGain[b.kind]) ? b.kind : 'common';
    const names = {common: '普通礼物', fine: '精品礼物', luxury: '奢华礼物'};
    return popularityAction(user, b, 'gift', (row, artist) => {
      const gain = CFG.popularity.giftGain[kind];
      // 送礼魅力比（总监定）：人气÷10 向下取整（普通 +1 / 精品 +5 / 奢华 +15）；设计字面 ×10 会冲垮香水系统。
      const charmGain = Math.floor(gain / 10);
      q.updArtistCharm.run(artist.charm + charmGain, user.id, reqStr(b, 'artist_key'));
      return {gain, giftName: names[kind], charmGain};
    });
  }
  function popularityTravel(user, b = {}) {
    return popularityAction(user, b, 'travel', row => {
      const encounter = (row.used_travel % CFG.popularity.travelEncounterEvery) === (CFG.popularity.travelEncounterEvery - 1);
      const gain = encounter ? CFG.popularity.travelGain * 2 : CFG.popularity.travelGain;
      return {gain, encounter};
    });
  }
  function popularityMeet(user, b = {}) {
    return popularityAction(user, b, 'meet', () => ({gain: CFG.popularity.meetGain}));
  }
  function popularityLike(user, b = {}) {
    return popularityAction(user, b, 'like', () => ({gain: CFG.popularity.likeGain}));
  }
  // ---- Q3 换装：4 槽 + 套装 + 升星 0→5；owner_id 形如 'artist:<key>' / 'staff:<key>' ----
  function outfitDef(itemKey) {
    const m = /^outfit_([a-z]+)_(top|bottom|shoes|accessory)_([1-4])$/.exec(itemKey || '');
    if (!m) return null;
    const set = CFG.outfits.sets.find(s => s.key === m[1]);
    if (!set) return null;
    const tier = Number(m[3]);
    const quality = CFG.outfits.qualities.find(qt => qt.tier === tier);
    return {itemKey, setKey: set.key, set, slot: m[2], tier, quality, white: CFG.outfits.white[tier][m[2]]};
  }
  function outfitOwnerProfession(ownerType, ownerKey) {
    if (ownerType === 'artist') return 'entertainment'; // 艺人按文娱职业计（名导风范套匹配）
    // 人才 domain 是商贸/时尚/潮玩/餐饮，与职业套装的文娱/商业/制造无对应映射——v1 人才不吃职业 ×1.35，待策划定映射。
    return null;
  }
  function outfitItemView(r) {
    const def = outfitDef(r.item_key);
    const mult = 1 + CFG.outfits.starWhiteMultPerStar * (r.stars || 0);
    const white = {};
    if (def) for (const [k, v] of Object.entries(def.white)) white[k] = (k === 'charm' || k === 'popularity') ? Math.floor(v * mult) : Math.round(v * mult * 10) / 10;
    return {id: r.id, item_key: r.item_key, name: def ? `${def.set.name}·${CFG.outfits.slotNames[def.slot]}（${def.quality.name}）` : r.item_key,
      slot: r.slot, slot_name: CFG.outfits.slotNames[r.slot] || r.slot,
      quality: r.quality, quality_name: def ? def.quality.name : String(r.quality),
      set_key: r.set_key, set_name: def ? def.set.name : r.set_key, stars: r.stars || 0, white,
      owner: r.owner_type ? {owner_type: r.owner_type, owner_key: r.owner_key} : null};
  }
  function outfitBonuses(userId, ownerType, ownerKey) {
    const all = q.outfitAll.all(userId);
    const equipped = all.filter(r => r.owner_type === ownerType && r.owner_key === ownerKey);
    const profession = outfitOwnerProfession(ownerType, ownerKey);
    const total = {charm: 0, popularity: 0, worksPct: 0, promoEffPct: 0, bondPct: 0};
    for (const r of equipped) {
      const v = outfitItemView(r).white;
      total.charm += v.charm || 0; total.popularity += v.popularity || 0;
      total.worksPct += v.worksPct || 0; total.promoEffPct += v.promoEffPct || 0; total.bondPct += v.bondPct || 0;
    }
    // 套装：同套 2 件 / 4 件；职业套装对匹配职业的套装加成 ×1.35。
    const bySet = new Map();
    for (const r of equipped) bySet.set(r.set_key, (bySet.get(r.set_key) || 0) + 1);
    const sets = [];
    for (const [setKey, count] of bySet) {
      const def = outfitDef(`outfit_${setKey}_top_1`);
      const tier = equipped.find(r => r.set_key === setKey).quality;
      const sb = CFG.outfits.setBonus[tier];
      const mult = (def && def.set.profession && def.set.profession === profession) ? CFG.outfits.professionMult : 1;
      const bonus = {charm: 0, popularity: 0, worksPct: 0};
      if (count >= 2) { bonus.charm += Math.floor(sb.two.charm * mult); bonus.popularity += Math.floor(sb.two.popularity * mult); }
      if (count >= 4) bonus.worksPct += Math.round(sb.four.worksPct * mult * 10) / 10;
      total.charm += bonus.charm; total.popularity += bonus.popularity; total.worksPct += bonus.worksPct;
      sets.push({set_key: setKey, set_name: def ? def.set.name : setKey, pieces: count, quality: tier, bonus});
    }
    // 集齐 4 品质各 1 套（按拥有计：每品质各有 1 套完整 4 件）+3% 拍戏收入。
    let fourQualitySets = true;
    for (let tier = 1; tier <= 4; tier++) {
      const slotsBySet = new Map();
      for (const r of all.filter(x => x.quality === tier)) {
        const s = slotsBySet.get(r.set_key) || new Set();
        s.add(r.slot); slotsBySet.set(r.set_key, s);
      }
      if (![...slotsBySet.values()].some(s => s.size >= 4)) { fourQualitySets = false; break; }
    }
    if (fourQualitySets) total.worksPct += CFG.outfits.fourQualitySetsWorksPct;
    total.worksPct = Math.round(total.worksPct * 10) / 10;
    total.promoEffPct = Math.round(total.promoEffPct * 10) / 10;
    total.bondPct = Math.round(total.bondPct * 10) / 10;
    return {...total, sets, four_quality_sets: fourQualitySets};
  }
  function parseOwnerId(ownerId) {
    const m = /^(artist|staff):(.+)$/.exec(ownerId || '');
    if (!m) fail(400, 'BAD_PARAM', 'owner_id 须为 artist:<key> 或 staff:<key>');
    return {ownerType: m[1], ownerKey: m[2]};
  }
  function outfitView(userId, ownerId) {
    const {ownerType, ownerKey} = parseOwnerId(ownerId);
    if (ownerType === 'artist') {
      if (!q.artistOne.get(userId, ownerKey)) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
    } else if (!q.staffOne.get(userId, ownerKey)) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
    const all = q.outfitAll.all(userId);
    const equipped = {};
    for (const slot of CFG.outfits.slots) {
      const r = all.find(x => x.owner_type === ownerType && x.owner_key === ownerKey && x.slot === slot);
      equipped[slot] = r ? outfitItemView(r) : null;
    }
    const inventory = all.filter(r => !r.owner_type).map(outfitItemView);
    const def = ownerType === 'artist'
      ? CFG.artistRoster.find(a => a.key === ownerKey)
      : staffDef(ownerKey);
    return {owner_id: ownerId, owner_type: ownerType, owner_key: ownerKey,
      owner_name: def ? def.name : ownerKey, equipped, inventory,
      bonuses: outfitBonuses(userId, ownerType, ownerKey)};
  }
  function outfitGet(user, b = {}) {
    ensureProfile(user.id);
    return outfitView(user.id, reqStr(b, 'owner_id'));
  }
  function outfitBuy(user, b = {}) {
    const idemKey = reqIdem(b);
    const itemKey = reqStr(b, 'item_key');
    const def = outfitDef(itemKey);
    if (!def) fail(400, 'BAD_PARAM', '服装不存在');
    const cost = CFG.outfits.buyCost[def.tier];
    if (!cost) fail(400, 'OUTFIT_NOT_FOR_SALE', '该品质服装暂不通过商店购买（碎片合成/活动掉落，待做）');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      if (cost.cash) {
        if (p.cash < cost.cash) fail(400, 'CASH_SHORT', '钞票不足');
        p = applyDelta(p, {cash: -cost.cash}, 'outfit_buy', itemKey, idemKey);
      }
      if (cost.diamond) {
        if (p.diamond < cost.diamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
        p = applyDelta(p, {diamond: -cost.diamond}, 'outfit_buy', itemKey, idemKey);
      }
      const id = q.outfitIns.run(user.id, itemKey, def.slot, def.tier, def.setKey, 0, null, null, now()).lastInsertRowid;
      // H-1：不另写 recordLedger——applyDelta 已用同一 idemKey 写了一行 ledger，再写撞唯一索引致 500。
      return {outfit: outfitItemView(q.outfitOne.get(user.id, id)), cash: p.cash, diamond: p.diamond};
    }, () => {
      const p = q.profile.get(user.id);
      const row = q.outfitAll.all(user.id).find(r => r.item_key === itemKey && !r.owner_type);
      return {outfit: row ? outfitItemView(row) : null, cash: p.cash, diamond: p.diamond};
    });
  }
  function outfitEquip(user, b = {}) {
    const idemKey = reqIdem(b);
    const ownerId = reqStr(b, 'owner_id');
    const outfitId = Number(reqStr(b, 'outfit_id'));
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const {ownerType, ownerKey} = parseOwnerId(ownerId);
      if (ownerType === 'artist' && !q.artistOne.get(user.id, ownerKey)) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      if (ownerType === 'staff' && !q.staffOne.get(user.id, ownerKey)) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const item = q.outfitOne.get(user.id, outfitId);
      if (!item) fail(400, 'OUTFIT_NOT_FOUND', '服装不存在');
      // 同槽已有 → 旧件回衣橱；该件在别人身上 → 先脱下（自由穿脱，同一件同一时间只穿一人）。
      const all = q.outfitAll.all(user.id);
      const prev = all.find(x => x.owner_type === ownerType && x.owner_key === ownerKey && x.slot === item.slot && x.id !== item.id);
      if (prev) q.outfitUpd.run(prev.stars, null, null, prev.id, user.id);
      q.outfitUpd.run(item.stars, ownerType, ownerKey, item.id, user.id);
      recordLedger(user.id, 'outfit_equip', `${ownerId}:${item.item_key}`, idemKey);
      return outfitView(user.id, ownerId);
    }, () => outfitView(user.id, ownerId));
  }
  function outfitUnequip(user, b = {}) {
    const idemKey = reqIdem(b);
    const ownerId = reqStr(b, 'owner_id');
    const slot = reqStr(b, 'slot');
    if (!CFG.outfits.slots.includes(slot)) fail(400, 'BAD_PARAM', '槽位不存在');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const {ownerType, ownerKey} = parseOwnerId(ownerId);
      const item = q.outfitAll.all(user.id).find(x => x.owner_type === ownerType && x.owner_key === ownerKey && x.slot === slot);
      if (!item) fail(400, 'OUTFIT_SLOT_EMPTY', '该槽位未穿戴服装');
      q.outfitUpd.run(item.stars, null, null, item.id, user.id);
      recordLedger(user.id, 'outfit_unequip', `${ownerId}:${slot}`, idemKey);
      return outfitView(user.id, ownerId);
    }, () => outfitView(user.id, ownerId));
  }
  function outfitStarUp(user, b = {}) {
    const idemKey = reqIdem(b);
    const outfitId = Number(reqStr(b, 'outfit_id'));
    const material = (b && b.material === 'fragment') ? 'fragment' : 'thread';
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const item = q.outfitOne.get(user.id, outfitId);
      if (!item) fail(400, 'OUTFIT_NOT_FOUND', '服装不存在');
      if (item.stars >= 5) fail(400, 'OUTFIT_STAR_MAX', '服装已满 5 星');
      const cost = CFG.outfits.starCost[item.stars]; // 升到下一星的消耗（0→1 星 20、…、4→5 星 300）
      const matKey = material === 'fragment' ? `outfit_fragment:${item.item_key}` : 'thread_advanced';
      addMaterial(user.id, matKey, -cost); // 不足 → 400 INSUFFICIENT_MATERIAL
      q.outfitUpd.run(item.stars + 1, item.owner_type, item.owner_key, item.id, user.id);
      recordLedger(user.id, 'outfit_starup', `${item.item_key}:${item.stars + 1}`, idemKey, `服装升星 ${item.item_key} ${item.stars}→${item.stars + 1} −${cost}${matKey}`);
      return {outfit: outfitItemView(q.outfitOne.get(user.id, outfitId)), cost, material: matKey};
    }, () => {
      const item = q.outfitOne.get(user.id, outfitId);
      return {outfit: item ? outfitItemView(item) : null, cost: 0, material: material === 'fragment' ? `outfit_fragment:${item ? item.item_key : ''}` : 'thread_advanced'};
    });
  }

  // ---- 影视推广部门 2.4（V3 §9/§2.2）：4 部门各 1–10 级；宣传→小成本、公关→中成本、美工→大制作各 +5%/级，
  // 剪辑→全部类型 +2%/级。升 1 级费用 = 当前等级 × 10,000 钞票 + 当前等级 × 10 钻石（升满 9 次累计 450,000 + 450）。
  // 升级只升 1 级；费用按升前等级算（Lv.1→2：10,000 + 10）。拍戏收入 × (1 + 对应部门加成 + 剪辑加成)。
  function filmDeptRead(user) {
    requireFeature('film');
    ensureProfile(user.id);
    const levels = filmDeptLevels(user.id);
    const cfg = CFG.filmDepartments;
    const departments = Object.entries(cfg.departments).map(([key, def]) => {
      const level = levels.get(key) || 1;
      return {dept_key: key, name: def.name, script_key: def.script,
        script_name: def.script ? CFG.film.scripts[def.script].name : '全部类型',
        level, bonus_pct: Math.round(def.rate * 100) * level,
        upgrade_cost_next: level >= cfg.maxLevel ? null : {cash: level * cfg.costCashPerLevel, diamond: level * cfg.costDiamondPerLevel}};
    });
    const scriptBonus = {};
    for (const sk of Object.keys(CFG.film.scripts)) scriptBonus[sk] = filmDeptBonusPct(levels, sk);
    return {departments, script_bonus: scriptBonus};
  }
  function filmDeptPromote(user, b = {}) {
    requireFeature('film');
    const idemKey = reqIdem(b);
    const deptKey = reqStr(b, 'dept_key');
    const def = CFG.filmDepartments.departments[deptKey];
    if (!def) fail(400, 'BAD_DEPT', '推广部门不存在');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const cfg = CFG.filmDepartments;
      const row = q.deptOne.get(user.id, deptKey);
      const level = row ? row.level : 1;
      if (level >= cfg.maxLevel) fail(400, 'DEPT_MAX', '部门已满级');
      const costCash = level * cfg.costCashPerLevel, costDiamond = level * cfg.costDiamondPerLevel;
      if (p.cash < costCash) fail(400, 'CASH_SHORT', '钞票不足');
      if (p.diamond < costDiamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
      p = applyDelta(p, {cash: -costCash, diamond: -costDiamond}, 'film_dept_promote', deptKey, idemKey);
      q.deptIns.run(user.id, deptKey, level + 1);
      const next = level + 1;
      return {dept_key: deptKey, name: def.name, level: next, bonus_pct: Math.round(def.rate * 100) * next,
        cash: p.cash, diamond: p.diamond,
        upgrade_cost_next: next >= cfg.maxLevel ? null : {cash: next * cfg.costCashPerLevel, diamond: next * cfg.costDiamondPerLevel}};
    }, () => {
      const p = q.profile.get(user.id);
      const row = q.deptOne.get(user.id, deptKey);
      const level = row ? row.level : 1;
      const cfg = CFG.filmDepartments;
      return {dept_key: deptKey, name: def.name, level, bonus_pct: Math.round(def.rate * 100) * level,
        cash: p.cash, diamond: p.diamond,
        upgrade_cost_next: level >= cfg.maxLevel ? null : {cash: level * cfg.costCashPerLevel, diamond: level * cfg.costDiamondPerLevel}};
    });
  }

  // ---- 拍摄槽位（拍戏 V1.2 §5.3，12 个槽位；2026-12-03 后端一号）----
  // 注意：当前 shoot 是即时结算（按压系统未落地），槽位不占位——拍完即空闲；槽位只作解锁/选择校验。
  // 按压系统落地后，槽位占用需另加进行中作品态（以 game_works.slot 为准）。
  const filmSlotDef = n => CFG.filmSlots.slots.find(s => s.slot === n) || null;
  const filmingPaidFlags = row => [2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (row && row['slot_' + n + '_paid']) ? 1 : 0);
  function filmSlotsState(userId) {
    const p = ensureProfile(userId);
    const cards = activeCards(p);
    const row = q.filmingOne.get(userId);
    const paid = filmingPaidFlags(row);
    const slots = CFG.filmSlots.slots.map(def => {
      let unlocked;
      if (def.unlock === 'free') unlocked = true;
      else if (def.unlock === 'monthly') unlocked = !!cards.monthly;
      else if (def.unlock === 'yearly') unlocked = !!cards.yearly;
      else unlocked = p.level >= def.level && paid[def.slot - 2] === 1; // 身份到级 + 已付费才亮
      return {slot: def.slot, name: def.name, unlock: def.unlock,
        required_level: def.level || null,
        cost: def.unlock === 'level' ? {cash: def.costCash, diamond: def.costDiamond} : null,
        paid: def.unlock === 'level' ? paid[def.slot - 2] === 1 : null,
        unlocked};
    });
    return {slots, identity_level: p.level,
      unlocked_count: slots.filter(s => s.unlocked).length,
      cards: {monthly: !!cards.monthly, yearly: !!cards.yearly}};
  }
  // ---- 第三批 Q4 三个房间（§四，设计 V1.1 §一/§五/§六；契约 §A36 #103–#106）----
  // 特训课按计时做（主聊 2026-12-04 裁决，契约 #105 即时结算口径不采用）：开课写在学行，到时领取。
  // 休息室疲劳恢复 + 全局增幅只做展示数，不新开疲劳机制（主聊 2026-12-04 定）。
  // 升级费表见 CFG.rooms；每档 wood/cloth 各 N 张（主聊定，见 CFG.rooms 注释）。
  function lerpAnchors(anchors, level) {
    // 锚点线性插值（L1/L5/L10 三档，Math.round；JS 向 +∞ 舍入，.5 取上）
    const ks = Object.keys(anchors).map(Number).sort((a, b) => a - b);
    if (level <= ks[0]) return anchors[ks[0]];
    if (level >= ks[ks.length - 1]) return anchors[ks[ks.length - 1]];
    for (let i = 0; i < ks.length - 1; i++) {
      const a = ks[i], b = ks[i + 1];
      if (level >= a && level <= b) {
        return Math.round(anchors[a] + (anchors[b] - anchors[a]) * (level - a) / (b - a));
      }
    }
    return anchors[ks[0]];
  }
  function roomLevel(userId, roomKey) {
    const r = q.roomGet.get(userId, roomKey);
    return r ? r.level : 1;
  }
  function roomEffects(roomKey, level) {
    if (roomKey === 'training') return {exp_bonus_pct: CFG.rooms.training.expBonusPctPerLevel * level};
    if (roomKey === 'special') return {
      capacity: lerpAnchors({1: 1, 5: 3, 10: 5}, level),
      course_minutes: lerpAnchors({1: 120, 5: 96, 10: 60}, level),
      course_yield_pct: lerpAnchors({1: 0, 5: 30, 10: 80}, level)};
    if (roomKey === 'rest') return {
      workstations: lerpAnchors({1: 4, 5: 10, 10: 20}, level),
      fatigue_recovery: lerpAnchors({1: 15, 5: 30, 10: 60}, level),
      global_buff_pct: lerpAnchors({1: 5, 5: 15, 10: 30}, level),
      idle_cap_hours: lerpAnchors({1: 6, 5: 10, 10: 16}, level)};
    return {};
  }
  function roomsGet(user) {
    ensureProfile(user.id);
    for (const key of Object.keys(CFG.rooms).filter(k => k !== 'courses')) q.roomIns.run(user.id, key, 1, now());
    const t = now();
    const rooms = Object.keys(CFG.rooms).filter(k => k !== 'courses').map(key => {
      const r = q.roomGet.get(user.id, key);
      const def = CFG.rooms[key];
      const level = r ? r.level : 1;
      return {room_key: key, name: def.name, level, max_level: def.maxLevel,
        effects: roomEffects(key, level),
        upgrade_cost_next: level >= def.maxLevel ? null : def.cost[level - 1]};
    });
    // 在学状态（特训室）：每人的在学课 + 剩余分钟（到时可领）
    const training = q.roomTrainAll.all(user.id).map(row => {
      const c = CFG.rooms.courses[row.course] || {};
      return {staff_key: row.staff_key, course: row.course, course_name: c.name || row.course,
        started_at: row.started_at, ends_at: row.ends_at,
        minutes_left: Math.max(0, Math.ceil((row.ends_at - t) / 60000)), done: row.ends_at <= t};
    });
    return {rooms, training};
  }
  function roomsUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    const roomKey = reqStr(b, 'room_key');
    const def = CFG.rooms[roomKey];
    if (!def) fail(400, 'BAD_PARAM', '房间不存在');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      q.roomIns.run(user.id, roomKey, 1, now());
      const r = q.roomGet.get(user.id, roomKey);
      const level = r.level;
      if (level >= def.maxLevel) fail(400, 'MAX_LEVEL', '已满级');
      const cost = def.cost[level - 1];
      // 余额校验（材料不足 → addMaterial 抛 400 INSUFFICIENT_MATERIAL；钞票不足 → applyDelta 抛 INSUFFICIENT_CASH）
      for (const k of ['trainCoin', 'reputation', 'wood', 'cloth']) {
        if (!cost[k]) continue;
        const matKey = k === 'trainCoin' ? 'train_coin' : k === 'reputation' ? 'reputation_index' : k;
        const have = q.material.get(user.id, matKey);
        if (!have || have.count < cost[k]) fail(400, 'INSUFFICIENT_MATERIAL', '材料不足');
      }
      let p = q.profile.get(user.id);
      if (cost.cash) p = applyDelta(p, {cash: -cost.cash}, 'room_upgrade', roomKey, idemKey);
      if (cost.trainCoin) addMaterial(user.id, 'train_coin', -cost.trainCoin);
      if (cost.reputation) addMaterial(user.id, 'reputation_index', -cost.reputation);
      if (cost.wood) addMaterial(user.id, 'wood', -cost.wood);
      if (cost.cloth) addMaterial(user.id, 'cloth', -cost.cloth);
      // H-1：每 writeOp 恰好一行 ledger——钞票路靠 applyDelta 写 1 行；纯材料路这里补 1 行。
      // 钞票 + 材料同扣时只留 applyDelta 那行（不另补），否则两行 ledger。
      if (!cost.cash) recordLedger(user.id, 'room_upgrade', roomKey, idemKey, `房间升级 ${def.name} ${level}→${level + 1}`);
      q.roomUpd.run(level + 1, now(), user.id, roomKey);
      return {room_key: roomKey, name: def.name, level: level + 1, max_level: def.maxLevel,
        effects: roomEffects(roomKey, level + 1),
        upgrade_cost_next: level + 1 >= def.maxLevel ? null : def.cost[level],
        balances: balancesOf(q.profile.get(user.id))};
    }, () => {
      const r = q.roomGet.get(user.id, roomKey);
      const level = r ? r.level : 1;
      return {room_key: roomKey, name: def.name, level, max_level: def.maxLevel,
        effects: roomEffects(roomKey, level),
        upgrade_cost_next: level >= def.maxLevel ? null : def.cost[level - 1],
        balances: balancesOf(q.profile.get(user.id))};
    });
  }
  // 培训室放大（%）：培训经验 ×(1 + 5%×级)。注意：基数 ×1 向下取整会让 1–10 级增量全是 0——
  // 已按设计原样接线（主聊 2026-12-04 定，不改基数/算法）；放大已接线、基数 1 时取整后不可见。
  function trainingRoomBonusPct(userId) {
    return CFG.rooms.training.expBonusPctPerLevel * roomLevel(userId, 'training');
  }
  function grantTrainingReputation(userId) {
    // 每次培训声誉指数 +10（与培训经验/心得经验/培训币同口径）
    addMaterial(userId, 'reputation_index', 10);
    return 10;
  }
  function roomsSpecialTrain(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    const courseKey = reqStr(b, 'course');
    const course = CFG.rooms.courses[courseKey];
    if (!course) fail(400, 'BAD_PARAM', '课程不存在');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const staff = q.staffOne.get(user.id, staffKey);
      if (!staff) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const level = roomLevel(user.id, 'special');
      if (level < course.minRoomLevel) fail(400, 'ROOM_LEVEL_SHORT', `特训室需 ${course.minRoomLevel} 级才可上${course.name}`);
      const existing = q.roomTrainGet.get(user.id, staffKey);
      if (existing) fail(400, 'ALREADY_TRAINING', '该伙伴正在特训中');
      const inStudy = q.roomTrainAll.all(user.id);
      const eff = roomEffects('special', level);
      if (inStudy.length >= eff.capacity) fail(400, 'ROOM_CAPACITY_FULL', '特训室已满员');
      addMaterial(user.id, 'training_ticket', -course.tickets); // 票不足 → 400 INSUFFICIENT_MATERIAL
      const t = now();
      const endsAt = t + eff.course_minutes * 60 * 1000;
      q.roomTrainIns.run(user.id, staffKey, courseKey, t, endsAt);
      recordLedger(user.id, 'room_special_train', `${staffKey}:${courseKey}:start`, idemKey, `特训开课 ${course.name} −${course.tickets}特训券`);
      return {staff_key: staffKey, course: courseKey, course_name: course.name, tickets_used: course.tickets,
        room_level: level, course_yield_pct: eff.course_yield_pct,
        course_minutes: eff.course_minutes, started_at: t, ends_at: endsAt};
    }, () => {
      const row = q.roomTrainGet.get(user.id, staffKey);
      const level = roomLevel(user.id, 'special');
      const eff = roomEffects('special', level);
      return {staff_key: staffKey, course: courseKey, course_name: course.name, tickets_used: course.tickets,
        room_level: level, course_yield_pct: eff.course_yield_pct,
        course_minutes: eff.course_minutes,
        started_at: row ? row.started_at : null, ends_at: row ? row.ends_at : null};
    });
  }
  function roomsSpecialTrainClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.roomTrainGet.get(user.id, staffKey);
      if (!row) fail(400, 'NOT_TRAINING', '该伙伴不在特训中');
      const course = CFG.rooms.courses[row.course];
      if (!course) fail(400, 'BAD_PARAM', '课程不存在');
      const t = now();
      if (t < row.ends_at) fail(400, 'TRAINING_NOT_DONE', '课程尚未结束');
      const staff = q.staffOne.get(user.id, staffKey);
      if (!staff) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      // 收益加成按领取时特训室等级算（中途升级则按新等级；如按开课时等级锁死，需在 game_room_training 加 level 列）
      const level = roomLevel(user.id, 'special');
      const yieldPct = roomEffects('special', level).course_yield_pct;
      const mult = 1 + yieldPct / 100;
      let rewards = {};
      if (row.course === 'potential') {
        const abilityGain = Math.round(course.abilityGain * mult);
        const expGain = Math.round(course.partnerExp * mult);
        q.staffBonusAbilityUpd.run((staff.bonus_ability || 0) + abilityGain, user.id, staffKey);
        addMaterial(user.id, 'partner_exp', expGain);
        rewards = {ability_gained: abilityGain, partner_exp_gained: expGain};
      } else if (row.course === 'tactics') {
        // aptitude_exp +300：aptitude_exp 退役未定（主聊 2026-12-04 定不等它）；死货币问题见报告，退役时改一行
        const skillExp = Math.round(course.skillExp * mult);
        addMaterial(user.id, 'aptitude_exp', skillExp);
        rewards = {skill_exp_gained: skillExp};
      } else { // master：随机 1 点资质点或高级技能残页 ×1（不吃收益加成，数量固定；50/50）
        if (Math.random() < 0.5) { addMaterial(user.id, 'aptitude_exp', 1); rewards = {aptitude_exp_gained: 1}; }
        else { addMaterial(user.id, 'skill_page_advanced', 1); rewards = {skill_page_advanced_gained: 1}; }
      }
      q.roomTrainDel.run(user.id, staffKey);
      recordLedger(user.id, 'room_special_train', `${staffKey}:${row.course}:claim`, idemKey, `特训结课 ${course.name}`);
      return {staff_key: staffKey, course: row.course, course_name: course.name,
        room_level: level, course_yield_pct: yieldPct, claimed: true, ...rewards};
    }, () => {
      // 重放：行已删，从本次领取的流水 ref（staff:course:claim）找回课程
      const led = q.ledgerByIdem.get(idemKey, user.id);
      const courseKey = led && led.ref_id ? String(led.ref_id).split(':')[1] : null;
      const course = courseKey ? CFG.rooms.courses[courseKey] : null;
      const level = roomLevel(user.id, 'special');
      return {staff_key: staffKey, course: courseKey, course_name: course ? course.name : null,
        room_level: level, course_yield_pct: roomEffects('special', level).course_yield_pct, claimed: true};
    });
  }

  function filmSlotsRead(user) {
    requireFeature('film');
    return filmSlotsState(user.id);
  }
  function filmSlotsUnlock(user, b = {}) {
    requireFeature('film');
    const idemKey = reqIdem(b);
    const slot = Number(b && b.slot);
    const def = filmSlotDef(slot);
    if (!def || !Number.isInteger(slot)) fail(400, 'BAD_SLOT', '槽位不存在');
    if (def.unlock === 'free') fail(400, 'BAD_SLOT', '一号摄影棚初始免费，无需解锁');
    if (def.unlock === 'monthly' || def.unlock === 'yearly') fail(400, 'BAD_SLOT', '月卡/年卡槽位靠卡生效，无需解锁');
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      if (p0.level < def.level) fail(400, 'LEVEL_NOT_REACHED', `身份未到 ${def.level} 级`);
      const row = q.filmingOne.get(user.id);
      if (filmingPaidFlags(row)[slot - 2] === 1) fail(400, 'SLOT_ALREADY_UNLOCKED', '该槽位已解锁');
      const payWith = b.pay_with === 'diamond' ? 'diamond' : 'cash';
      let p = p0;
      if (payWith === 'diamond') {
        if (p.diamond < def.costDiamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
        p = applyDelta(p, {diamond: -def.costDiamond}, 'film_slot_unlock', 'slot_' + slot, idemKey);
      } else {
        if (p.cash < def.costCash) fail(400, 'CASH_SHORT', '钞票不足');
        p = applyDelta(p, {cash: -def.costCash}, 'film_slot_unlock', 'slot_' + slot, idemKey);
      }
      const flags = filmingPaidFlags(row);
      flags[slot - 2] = 1;
      q.filmingUpsert.run(user.id, ...flags, row ? row.lead_change_total : 0, now());
      return {slot, name: def.name, unlocked: true, cash: p.cash, diamond: p.diamond,
        slots: filmSlotsState(user.id).slots};
    }, () => {
      const p = q.profile.get(user.id);
      return {slot, name: def.name, unlocked: true, cash: p.cash, diamond: p.diamond,
        slots: filmSlotsState(user.id).slots};
    });
  }

  // ---- 配角接口（拍戏 V1.2 §5.1/§5.2，2026-12-03 后端一号）----
  // 规则：打开拍摄现场页/选定剧本时定配角——从除主演外已拥有艺人里均匀随机抽最多 2 名（只有 1 名艺人时 0 名）。
  // 主演更换不重随（只换主演，配角不动；新主演若在配角里，老主演换进该配角位）；换剧本重随（另抽一套）。
  // 定下来的配角存在 game_film_cast（单行/人，只记当前剧本）；filmShoot 优先用它（显示的 = 拍的），没有才随机抽。
  // 注意：拍完清空定角（总指挥 2026-12-03 定旗标①）：一次 setup 只定一次拍，filmShoot 成功后删 game_film_cast 行；
  // 下次再开同一剧本是新的一次打开，重新随机（定下来固定是指一次 setup 里不换、拍的时候不重随）。
  const filmCastArtistView = a => {
    const def = CFG.artistRoster.find(x => x.key === a.artist_key);
    const t = CFG.artistTiers[a.tier] || CFG.artistTiers[1];
    return {artist_key: a.artist_key, name: def ? def.name : a.artist_key, tier: a.tier, tier_name: t.name,
      charm: a.charm, stars: starsOf(a.charm)};
  };
  function filmDrawSupporting(userId, leadKey) {
    const others = q.artistsAll.all(userId).filter(a => a.artist_key !== leadKey);
    const supporting = [];
    while (supporting.length < 2 && others.length) {
      supporting.push(others.splice(randomInt(others.length), 1)[0].artist_key);
    }
    return supporting;
  }
  function filmCastRead(user, b = {}) {
    requireFeature('film');
    const scriptKey = b && typeof b.script_key === 'string' ? b.script_key.trim() : 'small';
    const script = CFG.film.scripts[scriptKey];
    if (!script) fail(400, 'BAD_SCRIPT', '剧本不存在');
    const artistKey = b && typeof b.artist_key === 'string' ? b.artist_key.trim() : '';
    return writeOp(user.id, reqIdem(b), () => {
      const owned = q.artistsAll.all(user.id);
      if (!owned.length) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有艺人');
      let leadKey = artistKey;
      if (leadKey && !owned.some(a => a.artist_key === leadKey)) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      const stored = q.filmCastOne.get(user.id);
      // 同剧本已有定角：直接返回（主演更换不重随）。
      if (stored && stored.script_key === scriptKey) {
        let supporting = JSON.parse(stored.supporting_json || '[]');
        let lead = stored.lead_key;
        if (leadKey && leadKey !== lead) {
          // 换主演：新主演若在配角里，老主演换进该配角位（不重随）；否则配角原样不动。
          const idx = supporting.indexOf(leadKey);
          if (idx >= 0) supporting = supporting.map((k, i) => (i === idx ? lead : k));
          lead = leadKey;
          q.filmCastUpsert.run(user.id, scriptKey, lead, JSON.stringify(supporting), now());
        }
        const leadRow = owned.find(a => a.artist_key === lead);
        return {script_key: scriptKey,
          lead: leadRow ? filmCastArtistView(leadRow) : null,
          supporting: supporting.map(k => owned.find(a => a.artist_key === k)).filter(Boolean).map(filmCastArtistView)};
      }
      // 无定角或换了剧本：重随一套（换剧本重随）。
      if (!leadKey) leadKey = owned[randomInt(owned.length)].artist_key;
      const supporting = filmDrawSupporting(user.id, leadKey);
      q.filmCastUpsert.run(user.id, scriptKey, leadKey, JSON.stringify(supporting), now());
      const leadRow = owned.find(a => a.artist_key === leadKey);
      return {script_key: scriptKey,
        lead: leadRow ? filmCastArtistView(leadRow) : null,
        supporting: supporting.map(k => owned.find(a => a.artist_key === k)).filter(Boolean).map(filmCastArtistView)};
    }, () => {
      const stored = q.filmCastOne.get(user.id);
      const owned = q.artistsAll.all(user.id);
      if (!stored || stored.script_key !== scriptKey) return {script_key: scriptKey, lead: null, supporting: []};
      const supporting = JSON.parse(stored.supporting_json || '[]');
      const leadRow = owned.find(a => a.artist_key === stored.lead_key);
      return {script_key: scriptKey,
        lead: leadRow ? filmCastArtistView(leadRow) : null,
        supporting: supporting.map(k => owned.find(a => a.artist_key === k)).filter(Boolean).map(filmCastArtistView)};
    });
  }

  // ---- Q6 研发科技树：4 线 × 20 节点 + 洗点 ----
  function techLevel(userId, nodeKey) {
    const r = q.techGet.get(userId, nodeKey);
    return r ? r.level : 0;
  }
  function techNodeCost(node, level) {
    // 升到下一级的成本：答案二只给 1 级与满级单级成本，其余 TEMPORARY 几何插值。
    const n = node.maxLevel;
    const geo = (a, b) => Math.round(a * Math.pow(b / a, level / (n - 1)));
    return {points: geo(node.costL1.points, node.costLmax.points), cash: geo(node.costL1.cash, node.costLmax.cash)};
  }
  function techStateEnsure(userId) {
    let s = q.techStateGet.get(userId);
    if (!s) { q.techStateIns.run(userId, dayKey(now())); s = q.techStateGet.get(userId); }
    return s;
  }
  function techGet(user) {
    ensureProfile(user.id);
    const state = techStateEnsure(user.id);
    const freeMs = CFG.techTree.resetFreeDays * 24 * 3600 * 1000;
    const freeAvailable = !state.last_free_reset_at || (now() - state.last_free_reset_at >= freeMs);
    const nodes = CFG.techTree.nodes.map(n => {
      const level = techLevel(user.id, n.key);
      const prereqMet = !n.prereq || techLevel(user.id, n.prereq.node) >= n.prereq.level;
      return {node_key: n.key, line: n.line, name: n.name, level, max_level: n.maxLevel,
        ultimate: !!n.ultimate, prereq: n.prereq, prereq_met: prereqMet, effect: n.effect,
        upgrade_cost_next: level >= n.maxLevel ? null : {...techNodeCost(n, level),
          blueprint: (n.ultimate && level === 0) ? CFG.techTree.ultimateBlueprintCost : 0}};
    });
    return {research_points: state.research_points,
      reset: {free_available: freeAvailable, diamond_cost: CFG.techTree.resetDiamondCost,
        next_free_at: freeAvailable ? null : state.last_free_reset_at + freeMs},
      nodes};
  }
  function techUpgrade(user, b = {}) {
    const idemKey = reqIdem(b);
    const nodeKey = reqStr(b, 'node_key');
    const node = CFG.techTree.nodes.find(n => n.key === nodeKey);
    if (!node) fail(400, 'BAD_PARAM', '科技节点不存在');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const level = techLevel(user.id, nodeKey);
      if (level >= node.maxLevel) fail(400, 'TECH_NODE_MAX', '节点已满级');
      if (node.prereq && techLevel(user.id, node.prereq.node) < node.prereq.level) {
        fail(400, 'TECH_PREREQ', `需先将 ${node.prereq.node} 升到 ${node.prereq.level} 级`);
      }
      const cost = techNodeCost(node, level);
      const state = techStateEnsure(user.id);
      if (state.research_points < cost.points) fail(400, 'RESEARCH_POINTS_SHORT', '研发点不足');
      if (p.cash < cost.cash) fail(400, 'CASH_SHORT', '钞票不足');
      const needBlueprint = node.ultimate && level === 0 ? CFG.techTree.ultimateBlueprintCost : 0;
      if (needBlueprint) addMaterial(user.id, 'blueprint_advanced', -needBlueprint);
      p = applyDelta(p, {cash: -cost.cash}, 'tech_upgrade', nodeKey, idemKey);
      q.techUpd.run(user.id, nodeKey, level + 1);
      q.techStateUpd.run(state.research_points - cost.points, state.spent_points + cost.points,
        state.spent_cash + cost.cash, state.last_free_reset_at, state.last_reset_at,
        state.last_duel_points_date, user.id);
      // H-1：applyDelta 已用同一 idemKey 写了一行流水，此处不再 recordLedger（同键两行会撞唯一索引 500）。
      return {node_key: nodeKey, name: node.name, level: level + 1, max_level: node.maxLevel,
        research_points: state.research_points - cost.points, cash: p.cash,
        upgrade_cost_next: level + 1 >= node.maxLevel ? null : techNodeCost(node, level + 1)};
    }, () => {
      const p = q.profile.get(user.id);
      const state = techStateEnsure(user.id);
      return {node_key: nodeKey, name: node.name, level: techLevel(user.id, nodeKey), max_level: node.maxLevel,
        research_points: state.research_points, cash: p.cash};
    });
  }
  function techReset(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const state = techStateEnsure(user.id);
      const invested = q.techAll.all(user.id).filter(r => r.level > 0);
      if (!invested.length && state.spent_points === 0) fail(400, 'TECH_NOTHING_TO_RESET', '科技树未投入，无需重置');
      const freeMs = CFG.techTree.resetFreeDays * 24 * 3600 * 1000;
      const free = !state.last_free_reset_at || (now() - state.last_free_reset_at >= freeMs);
      if (!free) {
        if (p.diamond < CFG.techTree.resetDiamondCost) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
        p = applyDelta(p, {diamond: -CFG.techTree.resetDiamondCost}, 'tech_reset', 'reset', idemKey);
      }
      const refundPoints = state.spent_points;
      const refundCash = Math.floor(state.spent_cash * CFG.techTree.resetCashRefund);
      q.techClear.run(user.id);
      q.techStateUpd.run(state.research_points + refundPoints, 0, 0,
        free ? now() : state.last_free_reset_at, now(), state.last_duel_points_date, user.id);
      // H-1：每 writeOp 恰好一行主幂等键流水。免费路返钞票就是唯一一行，用主 key；
      // 付费路钻石扣费已占主 key，返钞票改派生 key（同键两行会撞唯一索引 500，实测两路皆 500）。
      // 另：不补 recordLedger（同上）。
      p = applyDelta(p, {cash: refundCash}, 'tech_reset_refund', 'reset', free ? idemKey : idemKey + ':refund');
      return {free, research_points: state.research_points + refundPoints, cash: p.cash,
        refunded_points: refundPoints, refunded_cash: refundCash, diamond: p.diamond};
    }, () => {
      const p = q.profile.get(user.id);
      const state = techStateEnsure(user.id);
      // 摘要 free 不能写死 true：主幂等键那行是钻石扣费（tech_reset）就是付费洗，是返钞票（tech_reset_refund）就是免费洗。
      const row = q.ledgerByIdem.get(idemKey, user.id);
      const free = !row || row.reason === 'tech_reset_refund';
      return {free, research_points: state.research_points, cash: p.cash, refunded_points: 0, refunded_cash: 0, diamond: p.diamond};
    });
  }
  // ---- Q7 工厂研发伙伴经验（百分比公式；单次 15% 封顶已取消，每日 20 次上限保留）----
  function rdSegmentPct(factoryLevel) {
    for (const s of CFG.factoryRd.segments) if (factoryLevel <= s.maxLevel) return s.pct;
    return 7.5;
  }
  function rdExpBase(staffRow) {
    // 基数“当前级升级所需总经验”：取 V3.1 人才升级费用表 talentCost(talent_level)（评估 H-4；设计算例 200,000 是未批草表值）。
    // talent_level 满级 1000 时 talentCost 返 null，基数按 0 计（研发经验 0，研发点照给）。
    return talentCost(staffRow.talent_level || 1) ?? 0;
  }
  function rdCalc(userId, staffRow) {
    const f = ensureFactory(userId);
    const segmentPct = rdSegmentPct(f.level);
    const techPct = techLevel(userId, 'industry_academia') * 0.2; // 节点 9 产学研融合 +0.2%/级（Q6 未落地时 techLevel 返 0，加成按 0 计）
    const starMult = CFG.factoryRd.starMult[staffRow.star || 1] || 1;
    const base = rdExpBase(staffRow);
    const exp = Math.floor(base * (segmentPct + techPct) / 100 * starMult);
    return {factory_level: f.level, segment_pct: segmentPct, tech_pct: techPct, star_mult: starMult,
      exp_base: base, exp};
  }
  function factoryRdGet(user) {
    ensureProfile(user.id);
    const row = q.factoryRdGet.get(user.id);
    const today = dayKey(now());
    const used = row && row.rd_day_key === today ? row.rd_count : 0;
    const staff = row && row.staff_key ? q.staffOne.get(user.id, row.staff_key) : null;
    const state = techStateEnsure(user.id);
    const base = {staff_key: row ? row.staff_key : null,
      staff: staff ? {staff_key: staff.staff_key, name: (staffDef(staff.staff_key) || {}).name || staff.staff_key,
        star: staff.star, talent_level: staff.talent_level} : null,
      rd_used_today: used, rd_daily_limit: CFG.factoryRd.dailyLimit, research_points: state.research_points};
    return staff ? {...base, ...rdCalc(user.id, staff)} : base;
  }
  function factoryRdAssign(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const staff = q.staffOne.get(user.id, staffKey);
      if (!staff) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const row = q.factoryRdGet.get(user.id);
      if (!row) q.factoryRdIns.run(user.id, staffKey, dayKey(now()), 0, now());
      else q.factoryRdUpd.run(staffKey, row.rd_day_key, row.rd_count, now(), user.id);
      recordLedger(user.id, 'factory_rd_assign', staffKey, idemKey, `研发位委派 ${staffKey}`);
      return factoryRdGet(user);
    }, () => factoryRdGet(user));
  }
  function factoryRdResearch(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.factoryRdGet.get(user.id);
      if (!row || !row.staff_key) fail(400, 'FACTORY_RD_NO_STAFF', '未委派研发位伙伴');
      const staff = q.staffOne.get(user.id, row.staff_key);
      if (!staff) fail(400, 'STAFF_NOT_OWNED', '研发位伙伴不存在');
      const today = dayKey(now());
      const used = row.rd_day_key === today ? row.rd_count : 0;
      if (used >= CFG.factoryRd.dailyLimit) fail(400, 'FACTORY_RD_DAILY_LIMIT', '今日研发次数已用完（20 次）');
      const calc = rdCalc(user.id, staff);
      addMaterial(user.id, 'partner_exp', calc.exp);
      const points = CFG.factoryRd.pointsMin + randomInt(CFG.factoryRd.pointsMax - CFG.factoryRd.pointsMin + 1);
      const state = techStateEnsure(user.id);
      q.techStateUpd.run(state.research_points + points, state.spent_points, state.spent_cash,
        state.last_free_reset_at, state.last_reset_at, state.last_duel_points_date, user.id);
      q.factoryRdUpd.run(row.staff_key, today, used + 1, now(), user.id);
      recordLedger(user.id, 'factory_rd', row.staff_key, idemKey, `工厂研发 +${calc.exp}伙伴经验 +${points}研发点`);
      return {staff_key: row.staff_key, partner_exp_gained: calc.exp,
        research_points_gained: points, research_points: state.research_points + points,
        rd_used_today: used + 1, rd_daily_limit: CFG.factoryRd.dailyLimit, ...calc};
    }, () => factoryRdGet(user));
  }

  // ---- 香水使用（P1 ②，perfume-three-tiers-v1.md §三）：耗 1 瓶香水，艺人魅力 +1/+10/+20，不限每天使用次数 ----
  function artistPerfume(user, b = {}) {
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    const perfumeKey = reqStr(b, 'perfume_key');
    const charmGain = CFG.perfumeCharm[perfumeKey];
    if (charmGain == null) fail(400, 'BAD_PARAM', '香水不存在');
    return writeOp(user.id, idemKey, () => {
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      addMaterial(user.id, perfumeKey, -1); // 不足 → 400 INSUFFICIENT_MATERIAL
      q.updArtistCharm.run(row.charm + charmGain, user.id, artistKey);
      recordLedger(user.id, 'artist_perfume', `${artistKey}:${perfumeKey}`, idemKey);
      return {artist_key: artistKey, perfume_key: perfumeKey, charm_gained: charmGain, charm: row.charm + charmGain};
    }, () => {
      const row = q.artistOne.get(user.id, artistKey);
      return {artist_key: artistKey, perfume_key: perfumeKey, charm_gained: charmGain, charm: row ? row.charm : null};
    });
  }

  // ---- 魅力点使用（P1 ③，item-usage-v1.md §二）：耗 charm_point ×count（1..10），艺人魅力 += count ----
  function artistCharmPoint(user, b = {}) {
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    const count = b && b.count != null ? Number(b.count) : 1;
    if (!Number.isInteger(count) || count < 1 || count > 10) fail(400, 'BAD_PARAM', 'count 须为 1..10 的整数');
    return writeOp(user.id, idemKey, () => {
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      addMaterial(user.id, 'charm_point', -count); // 不足 → 400 INSUFFICIENT_MATERIAL
      q.updArtistCharm.run(row.charm + count, user.id, artistKey);
      recordLedger(user.id, 'artist_charm_point', artistKey, idemKey);
      return {artist_key: artistKey, count, charm_gained: count, charm: row.charm + count};
    }, () => {
      const row = q.artistOne.get(user.id, artistKey);
      return {artist_key: artistKey, count, charm_gained: count, charm: row ? row.charm : null};
    });
  }

  // ---- 应援荧光棒（P1 ③，item-usage-v1.md §一）：耗 1 根，艺人魅力 +20；好感 +5 已删（后端无 favor 字段，V1 不建好感系统）；每艺人每天上限 3 根（ledger reason 'artist_cheer' 计数） ----
  function artistCheer(user, b = {}) {
    const idemKey = reqIdem(b);
    const artistKey = reqStr(b, 'artist_key');
    return writeOp(user.id, idemKey, () => {
      const row = q.artistOne.get(user.id, artistKey);
      if (!row) fail(400, 'ARTIST_NOT_OWNED', '尚未拥有该艺人');
      const today = q.cheerTodayCount.get(user.id, artistKey, dayStartMs(dayKey(now()))).n;
      if (today >= 3) fail(400, 'CHEER_DAILY_LIMIT', '今日已送满 3 根');
      addMaterial(user.id, 'cheer_stick', -1); // 不足 → 400 INSUFFICIENT_MATERIAL
      q.updArtistCharm.run(row.charm + 20, user.id, artistKey);
      recordLedger(user.id, 'artist_cheer', artistKey, idemKey);
      // 羁绊 2.3：每天每名艺人首次点赞 +5 宣传经验（today 是本次之前的当日计数，0 即首次）。
      const promoGained = today === 0 ? CFG.bond.promoExpPerCheer : 0;
      if (promoGained) grantMaterials(user.id, {promo_exp: promoGained});
      return {artist_key: artistKey, charm_gained: 20, charm: row.charm + 20, cheered_today: today + 1, promo_exp_gained: promoGained};
    }, () => {
      const row = q.artistOne.get(user.id, artistKey);
      const today = q.cheerTodayCount.get(user.id, artistKey, dayStartMs(dayKey(now()))).n;
      const first = q.cheerFirstToday.get(user.id, artistKey, dayStartMs(dayKey(now())));
      return {artist_key: artistKey, charm_gained: 20, charm: row ? row.charm : null, cheered_today: today,
        promo_exp_gained: (first && first.idem_key === idemKey) ? CFG.bond.promoExpPerCheer : 0};
    });
  }

  // ---- 资质经验使用（P1 ③，item-usage-v1.md §二；主聊 2026-12-03 05:00 裁定 + 06:05 再裁：耗 1 得 10 货币）----
  // 再裁口径：用 1 个得 10 个 aptitude_exp 货币（技能升级 1 级要 10×当前等级，10 正好是一级技能的量，道具才有意义），净 +9。
  // 旧口径（耗 1 给 1 净 0）已废，不要再按它做。
  function staffAptitudeExp(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      addMaterial(user.id, 'aptitude_exp', -1); // 不足 → 400 INSUFFICIENT_MATERIAL
      addMaterial(user.id, 'aptitude_exp', 10);
      recordLedger(user.id, 'staff_aptitude_exp', staffKey, idemKey);
      const apt = q.material.get(user.id, 'aptitude_exp');
      return {staff_key: staffKey, granted: 10, consumed: 1, aptitude_exp: apt ? apt.count : 0};
    }, () => {
      const apt = q.material.get(user.id, 'aptitude_exp');
      return {staff_key: staffKey, granted: 10, consumed: 1, aptitude_exp: apt ? apt.count : 0};
    });
  }

  // ---- 阅历卡使用（V3 §15，2026-12-03 主聊派单）：背包“使用”直接加阅历 ----
  // POST /api/game/item/use {material_key, count?}：只认 CFG.expCardExp 里的两张卡，
  // 其他材料 → 400 MATERIAL_NOT_USABLE（以后有可使用材料再按这张表扩）。
  // 消耗 count 张（默认 1），加阅历 = 单张 × count；无等级限制、无每日使用上限；
  // 阅历卡的阅历走 grantExp 直加——grantExp 没有每日封顶（每日 280 是建议值不是硬封顶），不占每日额度。
  function itemUse(user, b = {}) {
    const idemKey = reqIdem(b);
    const materialKey = reqStr(b, 'material_key');
    const perCard = CFG.expCardExp[materialKey];
    if (perCard == null) fail(400, 'MATERIAL_NOT_USABLE', '该材料不可直接使用');
    const count = b.count == null ? 1 : Number(b.count);
    if (!Number.isInteger(count) || count < 1) fail(400, 'BAD_PARAM', 'count 须为 ≥1 的整数');
    return writeOp(user.id, idemKey, () => {
      const p0 = ensureProfile(user.id);
      addMaterial(user.id, materialKey, -count); // 不足 → 400 INSUFFICIENT_MATERIAL
      const gained = perCard * count;
      const p = grantExp(p0, gained);
      recordLedger(user.id, 'exp_card_use', materialKey, idemKey);
      const left = q.material.get(user.id, materialKey);
      return {material_key: materialKey, used: count, exp_gained: gained, exp: p.exp, remaining: left ? left.count : 0};
    }, () => {
      const p = q.profile.get(user.id);
      const left = q.material.get(user.id, materialKey);
      return {material_key: materialKey, used: count, exp_gained: perCard * count, exp: p ? p.exp : 0, remaining: left ? left.count : 0, idempotent: true};
    });
  }

  // ---- 22. 我的纪录（best 按店算：只列有过对局的 (店, 款)，各列各店的最佳；recent 是最新 10 局）----
  function records(user) {
    ensureProfile(user.id);
    const best = q.bestByShop.all(user.id).map(r => ({shop_key: r.shop_key, game_key: r.game_key, score: r.score, stars: r.stars}));
    // recent（主聊 2026-12-03 08:23 派单，纪录页缺的字段）：最新 10 行，按 played_at 倒序；只吐 6 个字段，不带 user_id。
    // 用现成的 q.records（played_at DESC LIMIT 100），退出局不写记录所以不在里面；best/totals 形状不动。
    const recent = q.records.all(user.id).slice(0, 10).map(r => ({shop_key: r.shop_key, game_key: r.game_key, score: r.score, stars: r.stars, cash_earned: r.cash_earned, played_at: r.played_at}));
    const t = q.totals.get(user.id);
    return {
      best,
      recent,
      totals: {
        cash_earned_total: t.cash,
        games_played: t.games,
        shops_maxed: q.shopsMaxed.get(user.id, CFG.shopTopTierLevel).n,
        staff_count: q.staffCount.get(user.id).n,
      },
    };
  }

  // ---- 收支明细 #71（IdleKit 二期，2026-12-03；契约 §A26）----
  // GET /api/game/ledger：读本人的 game_ledger 流水（只读，不写钱）。
  // 拆行：ledger 一行可同时含多个币种的增减，返回时按币种拆成多条，
  // 每条一个币种、一个有符号金额（收入正、支出负）；零币种不拆。
  // totals 是同一筛选条件下的全量合计（不限于本页），total 是拆行后
  // 的条目总数。reason 不校验取值（后端加新原因时前端不用改口）。
  function ledger(user, query = {}) {
    const {limit, offset} = pageParams(query);
    const currency = query.currency == null || query.currency === '' ? null : String(query.currency);
    if (currency && currency !== 'cash' && currency !== 'diamond' && currency !== 'vb') {
      fail(400, 'BAD_PARAM', 'currency 只能是 cash/diamond/vb');
    }
    const direction = query.direction == null || query.direction === '' ? null : String(query.direction);
    if (direction && direction !== 'in' && direction !== 'out') {
      fail(400, 'BAD_PARAM', 'direction 只能是 in/out');
    }
    const reason = query.reason == null || query.reason === '' ? null : String(query.reason);
    const cols = ['cash', 'diamond', 'vb'].filter(c => !currency || currency === c);
    // 三币种各一 SELECT 再 UNION ALL：每币种只取本币种非零的行；
    // direction 在币种内按正负筛；reason 全币种同筛。
    const parts = [], params = [];
    for (const c of cols) {
      let sel = `SELECT id, created_at, reason, ref_id, idem_key, note, '${c}' AS currency, delta_${c} AS amount FROM game_ledger WHERE user_id=? AND delta_${c}<>0`;
      params.push(user.id);
      if (direction === 'in') sel += ` AND delta_${c}>0`;
      else if (direction === 'out') sel += ` AND delta_${c}<0`;
      if (reason) { sel += ' AND reason=?'; params.push(reason); }
      parts.push(sel);
    }
    const union = parts.join(' UNION ALL ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM (${union})`).get(...params).n;
    const rows = db.prepare(`${union} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    // totals：同一筛选条件下、全部行（不限页）的正负合计，分币种。
    const tParts = [], tParams = [];
    for (const c of cols) {
      let sel = `SELECT '${c}' AS currency, COALESCE(SUM(CASE WHEN delta_${c}>0 THEN delta_${c} ELSE 0 END),0) AS inn, COALESCE(SUM(CASE WHEN delta_${c}<0 THEN -delta_${c} ELSE 0 END),0) AS outt FROM game_ledger WHERE user_id=? AND delta_${c}<>0`;
      tParams.push(user.id);
      if (direction === 'in') sel += ` AND delta_${c}>0`;
      else if (direction === 'out') sel += ` AND delta_${c}<0`;
      if (reason) { sel += ' AND reason=?'; tParams.push(reason); }
      tParts.push(sel);
    }
    const tRows = db.prepare(tParts.join(' UNION ALL ')).all(...tParams);
    const totals = {cash_in: 0, cash_out: 0, diamond_in: 0, diamond_out: 0, vb_in: 0, vb_out: 0};
    for (const r of tRows) {
      totals[r.currency + '_in'] = r.inn;
      totals[r.currency + '_out'] = r.outt;
    }
    return {
      entries: rows.map(r => ({
        id: r.id + ':' + r.currency, ledger_id: r.id, created_at: r.created_at,
        reason: r.reason, ref_id: r.ref_id, idem_key: r.idem_key, note: r.note,
        currency: r.currency, amount: r.amount,
      })),
      totals, total, limit, offset,
    };
  }

  // ---- 商业街 / 设置 / 兑换码 / 头像（§J 占位，2026-12-02 后端补口）----
  // GET /api/game/street：街区设置 + 已兑礼包码数 + 入口清单（与客户端 mock street() 同形状）。
  // 入口是静态清单（前端 #/street 本来就是按静态 zone 渲染），settings/gift_codes 是 live 数。
  function street(user) {
    const p = ensureProfile(user.id);
    return {
      settings: {music_on: !!p.music_on, sfx_on: !!p.sfx_on, auto_restock_on: !!p.auto_restock_on},
      gift_codes: {redeemed_count: q.giftRedeemedCount.get(user.id).n},
      entries: [
        {key: 'tasks', title: '主线任务'}, {key: 'mail', title: '邮件'},
        {key: 'ranking', title: '排行榜'}, {key: 'store', title: '商城'},
        {key: 'welfare', title: '福利'}, {key: 'gacha', title: '幸运扭蛋'},
      ],
    };
  }
  // POST /api/game/street/settings：设置页开关（声音/音效/自动进货）存 game_profiles；
  // 只认这 3 个字段，其余忽略；返回保存后的 settings。前端之前调这口是 404，失败被吞掉、只留本地状态。
  function streetSettings(user, b = {}) {
    const p = ensureProfile(user.id);
    const music = b.music_on == null ? !!p.music_on : !!b.music_on;
    const sfx = b.sfx_on == null ? !!p.sfx_on : !!b.sfx_on;
    const auto = b.auto_restock_on == null ? !!p.auto_restock_on : !!b.auto_restock_on;
    // 自动进货开关联动年卡（进货卡死 bug 修，2026-12-03）：无年卡开开关等于没开（maybeAutoRestock 静默跳过），
    // 以前服务端照收；现在只拦“关→开”的显式开启（已开着的旧状态重保存不拦，免得音乐开关被卡住）。
    if (b.auto_restock_on && !p.auto_restock_on && !activeCards(p).yearly) fail(400, 'AUTO_RESTOCK_NEEDS_YEARLY', '自动进货需要年卡');
    q.updProfileSettings.run(music ? 1 : 0, sfx ? 1 : 0, auto ? 1 : 0, user.id);
    return {settings: {music_on: music, sfx_on: sfx, auto_restock_on: auto}};
  }
  // POST /api/game/street/redeem {code}：玩家兑礼包码（管理端 #37–#40 建码，玩家端兑码）。
  // 校验：码存在、状态 active、未过期、总次数未满、本人未兑过；通过后发 rewards_json、
  // 记 game_gift_redemptions、used_count +1。rewards 里的钻石/VB 是管理端建码时定额的官方发放，
  // 走 reason 'gift_code' + admin:true（与 vbGrant/diamond_grant_official 同口径：VB 只走官方发放，
  // 礼包码是官方发放的载体）。per_user_limit>1 在此表结构下实际也是 1：
  // game_gift_redemptions 有 UNIQUE(code,user_id)，每人每码最多 1 行。
  function giftRedeem(user, b = {}) {
    const idemKey = reqIdem(b);
    const code = String(b.code || '').trim().toUpperCase();
    if (!code) fail(400, 'BAD_CODE', '请输入兑换码');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.giftCodeOne.get(code);
      if (!row) fail(404, 'CODE_NOT_FOUND', '兑换码不存在');
      if (row.status !== 'active') fail(400, 'CODE_INVALID', '兑换码已失效');
      if (row.expires_at != null && row.expires_at <= now()) fail(400, 'CODE_EXPIRED', '兑换码已过期');
      if (row.max_uses != null && row.used_count >= row.max_uses) fail(400, 'CODE_USED_UP', '兑换码已被兑完');
      if (q.giftRedemptionOne.get(code, user.id)) fail(400, 'CODE_USED', '兑换码已使用');
      const rewards = JSON.parse(row.rewards_json || '{}');
      let p = q.profile.get(user.id);
      const d = {cash: rewards.cash || 0, diamond: rewards.diamond || 0, vb: rewards.vb || 0};
      if (d.cash || d.diamond || d.vb) p = applyDelta(p, d, 'gift_code', code, idemKey, {admin: true});
      else recordLedger(user.id, 'gift_code', code, idemKey);
      if (d.cash) addEarned(user.id, d.cash);
      if (rewards.materials) grantMaterials(user.id, rewards.materials);
      q.insGiftRedemption.run(code, user.id, now(), 'redeem');
      q.updGiftCodeUsed.run(code);
      return {rewards, balances: balancesOf(q.profile.get(user.id))};
    }, () => {
      const p = q.profile.get(user.id);
      const row = q.giftCodeOne.get(code);
      return {rewards: row ? JSON.parse(row.rewards_json || '{}') : {}, balances: p ? balancesOf(p) : {cash: 0, diamond: 0, vb: 0}};
    });
  }
  // POST /api/game/profile/avatar {avatar_id}：设置页换头像（game_profiles.avatar_id，迁移 086 加列）。
  // 合法值：'protagonist'（主角）或 'staff:<伙伴 key>'（须已拥有）或 'artist:<艺人 key>'（须已拥有）；
  // 设置页的选项本来就是按已拥有生成（见 views/settings.js avatarOptions），服务端按同一口径校验。
  function setAvatar(user, b = {}) {
    const avatarId = String(b.avatar_id || '').trim();
    if (avatarId === 'protagonist') { /* ok */ }
    else if (avatarId.startsWith('staff:')) {
      const key = avatarId.slice(6);
      if (!staffDef(key)) fail(400, 'BAD_AVATAR', '头像不存在');
      if (!q.staffOne.get(user.id, key)) fail(400, 'AVATAR_NOT_OWNED', '尚未拥有该伙伴');
    } else if (avatarId.startsWith('artist:')) {
      const key = avatarId.slice(7);
      if (!CFG.artistRoster.some(a => a.key === key)) fail(400, 'BAD_AVATAR', '头像不存在');
      if (!q.artistOne.get(user.id, key)) fail(400, 'AVATAR_NOT_OWNED', '尚未拥有该艺人');
    } else fail(400, 'BAD_AVATAR', '头像不正确');
    ensureProfile(user.id);
    q.updProfileAvatar.run(avatarId, user.id);
    return {avatar_id: avatarId};
  }

  // ---- 创建角色 #89（两步流程，用户 2026-12-01 23:30 定 + 2026-12-04 定“加上创建页”）：先选性别
  //（男/女店长），再起名（不填默认“店长”）；性别一旦写上就锁死，创建后不可改。mock 同口径（mock.js createCharacter）：
  // 名字只去首尾空白、空按默认；2–6 个字是文案建议值，前端输入框控长度，后端不另拦。
  // 返回 {gender, name}（与 mock 同形）；state()/profile() 透 gender（null = 未创建，路由门按它拦）+ display_name。
  function createCharacter(user, b = {}) {
    const idemKey = reqIdem(b);
    return writeOp(user.id, idemKey, () => {
      const p = ensureProfile(user.id);
      if (p.gender === 'male' || p.gender === 'female') fail(400, 'CHARACTER_ALREADY_CREATED', '角色已创建，性别不可更改');
      const gender = b.gender;
      if (gender !== 'male' && gender !== 'female') fail(400, 'BAD_GENDER', '请选择性别');
      let n = String(b.name == null ? '' : b.name).trim();
      if (!n) n = '店长';
      q.updCharacter.run(gender, n, user.id);
      // 流水行是 writeOp 认重放的唯一凭据（无流水则重试会重跑 body、误报已创建）——创建本身不花钱，记 0 额标记行。
      recordLedger(user.id, 'character_create', gender, idemKey, `创建角色 ${gender} ${n}`);
      return {gender, name: n};
    }, () => {
      const p = q.profile.get(user.id);
      return {gender: p.gender || null, name: p.display_name || null};
    });
  }

  // ---- 管理端接口 #34–#59 + 礼包码 #37–#40（2026-12-02，主聊派单）----
  // 通用约定（§A14）：管理端 token（adminAuth；玩家 token 调管理端接口 → 403）；写接口必填 idem_key；
  // 全部写操作记 audit；列表 ?limit（默认 50，上限 200）+ ?offset（默认 0），响应 {items, total, limit, offset}。
  const pageParams = query => {
    let limit = Number(query.limit ?? 50);
    if (!Number.isFinite(limit) || limit < 1) limit = 50;
    limit = Math.min(Math.floor(limit), 200);
    let offset = Number(query.offset ?? 0);
    if (!Number.isFinite(offset) || offset < 0) offset = 0;
    return {limit, offset: Math.floor(offset)};
  };
  const safeJson = s => { if (s == null) return null; try { return JSON.parse(s); } catch { return s; } };
  const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const ITEM_LABELS = {cash: '钞票', diamond: '钻石', vb: 'VB'};
  const itemsSummary = items => Object.entries(items).map(([k, v]) => `${ITEM_LABELS[k] || k} ×${v}`).join('、');
  const likeEsc = s => String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  let _hasPersonas = null;
  const hasPersonasTable = () => {
    if (_hasPersonas == null) _hasPersonas = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ai_personas'").get();
    return _hasPersonas;
  };
  // 内部账号判定（SQL 版：users.badge='internal' 或 ai_personas 有行；表不存在时只看 badge）
  const internalCond = alias => `(SELECT IFNULL(badge,'') FROM users WHERE id=${alias})='internal'` + (hasPersonasTable() ? ` OR EXISTS (SELECT 1 FROM ai_personas WHERE user_id=${alias})` : '');
  // 封禁检查（G6）：有效封禁 = status='active' 且未到期（expires_at 为空 = 永久）
  function checkBan(userId) {
    const ban = q.banActive.get(userId, now());
    return ban ? {reason: ban.reason, banned_until: ban.expires_at} : null;
  }

  // ---- #34–#36 轮次管理 ----
  const roundView = r => ({id: r.id, boards: JSON.parse(r.boards || '[]'), starts_at: r.starts_at, ends_at: r.ends_at, status: r.status, created_by: r.created_by, created_at: r.created_at, settled_at: r.settled_at});
  function roundsList(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const status = query.status == null ? null : String(query.status);
    if (status != null && !['active', 'settled'].includes(status)) fail(400, 'BAD_PARAM', 'status 只能是 active 或 settled');
    const total = status ? q.roundsCountByStatus.get(status).n : q.roundsCount.get().n;
    const rows = status ? q.roundsAllByStatus.all(status, limit, offset) : q.roundsAll.all(limit, offset);
    return {rounds: rows.map(roundView), total, limit, offset};
  }
  function roundsDetail(admin, id) {
    const rid = Number(id);
    if (!Number.isInteger(rid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    const r = q.roundOne.get(rid);
    if (!r) fail(404, 'ROUND_NOT_FOUND', '轮次不存在');
    const settlement = r.status === 'settled'
      ? {settled_at: r.settled_at, mails_issued: q.mailCountByRound.get(r.id).n, per_board: r.settlement_json ? JSON.parse(r.settlement_json) : []}
      : null;
    return {round: {...roundView(r), rewards_snapshot: roundRewards(r)}, settlement};
  }
  function roundsSettle(admin, id, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const rid = Number(id);
    if (!Number.isInteger(rid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    return writeOp(admin.id, idemKey, () => {
      const r = q.roundOne.get(rid);
      if (!r) fail(404, 'ROUND_NOT_FOUND', '轮次不存在');
      if (r.status === 'settled') {
        return {round: {id: r.id, status: 'settled', settled_at: r.settled_at}, settled: true, mails_issued: q.mailCountByRound.get(r.id).n, idempotent: true};
      }
      settleRound(r);
      const settled = q.roundOne.get(rid);
      const mailed = q.mailCountByRound.get(rid).n;
      if (audit) audit(admin.id, 'admin.game.leaderboard.settle_round', `round:${rid}`, ip, {mails_issued: mailed});
      return {round: {id: settled.id, status: 'settled', settled_at: settled.settled_at}, settled: true, mails_issued: mailed};
    }, () => {
      const r = q.roundOne.get(rid);
      return {round: r ? {id: r.id, status: r.status, settled_at: r.settled_at} : {id: rid, status: 'settled', settled_at: null}, settled: true, mails_issued: r ? q.mailCountByRound.get(rid).n : 0, idempotent: true};
    });
  }

  // ---- #41 VB/钻石发放记录 ----
  function grantsList(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const where = ["reason IN ('vb_grant_official','diamond_grant_official','admin_grant_items','compensation','admin_mail_reward')", '(delta_cash<>0 OR delta_diamond<>0 OR delta_vb<>0)'];
    const params = [];
    if (query.user_id != null && query.user_id !== '') { where.push('user_id=?'); params.push(Number(query.user_id)); }
    if (query.currency) {
      const c = String(query.currency);
      if (c === 'vb') where.push('delta_vb<>0');
      else if (c === 'diamond') where.push('delta_diamond<>0');
      else if (c === 'cash') where.push('delta_cash<>0');
      else fail(400, 'BAD_PARAM', 'currency 只能是 vb/diamond/cash');
    }
    if (query.reason) { where.push('reason=?'); params.push(String(query.reason)); }
    if (query.from != null) { where.push('created_at>=?'); params.push(Number(query.from)); }
    if (query.to != null) { where.push('created_at<=?'); params.push(Number(query.to)); }
    if (query.ai != null && query.ai !== '') {
      const wantAi = query.ai === '1' || query.ai === 'true';
      const cond = internalCond('game_ledger.user_id');
      where.push(wantAi ? `(${cond})` : `NOT (${cond})`);
    }
    const w = 'WHERE ' + where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM game_ledger ${w}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM game_ledger ${w} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    const names = nicknames();
    return {grants: rows.map(r => {
      const currency = r.delta_vb ? 'vb' : r.delta_diamond ? 'diamond' : 'cash';
      const amount = r.delta_vb || r.delta_diamond || r.delta_cash;
      const grantedBy = /^admin:(\d+)$/.exec(r.ref_id || '');
      return {id: r.id, user_id: r.user_id, nickname: names.get(r.user_id) || ('用户' + r.user_id), currency, amount, reason: r.reason, note: r.note || null, granted_by: grantedBy ? Number(grantedBy[1]) : null, created_at: r.created_at};
    }), total, limit, offset};
  }

  // ---- #42–#43 排行榜奖励档位配置（§A17 统一模型）----
  function rewardsRead(admin) {
    const row = q.cfgGet.get('leaderboard_rewards');
    return {rewards: effectiveRewards(), defaults: DEFAULT_REWARDS(), updated_at: row ? row.updated_at : null, updated_by: row ? row.updated_by : null};
  }
  function validateTierList(tiers) {
    if (!Array.isArray(tiers) || !tiers.length) fail(400, 'BAD_TIER', '档位列表不能为空');
    let prev = 0;
    for (const t of tiers) {
      if (!t || typeof t !== 'object' || !Number.isInteger(t.maxRank) || t.maxRank <= prev) fail(400, 'BAD_TIER', '档位须按 maxRank 升序');
      for (const k of ['cash', 'diamond', 'lottery_ticket', 'star_shard', 'war_coin', 'vb', 'hire_notice']) {
        if (t[k] != null && (!Number.isInteger(t[k]) || t[k] < 0)) fail(400, 'BAD_TIER', `档位 ${k} 须为非负整数`);
      }
      if (t.title != null && typeof t.title !== 'string') fail(400, 'BAD_TIER', '档位 title 须为字符串');
      if (t.vb != null && t.vb > 0 && t.maxRank > 50) fail(400, 'BAD_TIER', '含 VB 的档 maxRank 不得超过 50');
      prev = t.maxRank;
    }
    if (prev !== 1000) fail(400, 'BAD_TIER', '末档 maxRank 须为 1000');
  }
  function validateBeyond(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'BAD_TIER', 'beyond 须为对象');
    for (const [k, v] of Object.entries(b)) {
      if (k !== 'cash') fail(400, 'BAD_TIER', 'beyond 只含 cash');
      if (!Number.isInteger(v) || v < 0) fail(400, 'BAD_TIER', 'beyond cash 须为非负整数');
    }
  }
  function checkVbSize(tiers, confirm) {
    for (const t of tiers) if (t.vb != null && t.vb > 100 && confirm !== true) fail(400, 'VB_TOO_LARGE', '单档单人 VB 超过 100，须二次确认');
  }
  function rewardsWrite(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const board = b.board == null ? 'all' : String(b.board);
    if (!['all', 'mall', 'popularity', 'income', 'ability', 'charm'].includes(board)) fail(400, 'BAD_BOARD', 'board 只能是 all/mall/popularity/income/ability/charm');
    const cur = effectiveRewards();
    // next 从当前生效表抄 5 榜（旧形状的 cur 缺 ability/charm 时用默认值补，防止旧管理端存表把新榜写丢）。
    const d = DEFAULT_REWARDS();
    const next = {mall: cur.mall || d.mall, popularity: cur.popularity || d.popularity, income: cur.income || d.income,
      ability: cur.ability || d.ability, charm: cur.charm || d.charm,
      beyond: {mall: (cur.beyond && cur.beyond.mall) || d.beyond.mall, popularity: (cur.beyond && cur.beyond.popularity) || d.beyond.popularity,
        income: (cur.beyond && cur.beyond.income) || d.beyond.income,
        ability: (cur.beyond && cur.beyond.ability) || d.beyond.ability, charm: (cur.beyond && cur.beyond.charm) || d.beyond.charm}};
    const BOARDS = ['mall', 'popularity', 'income', 'ability', 'charm'];
    if (board === 'all') {
      // 旧管理端兼容：public 一次写三榜（旧“改一个 = 三榜同步改”）；新管理端传各榜自己的键，优先于 public。
      if (b.public != null) { validateTierList(b.public); checkVbSize(b.public, b.confirm_over_limit); next.mall = next.popularity = next.income = b.public; }
      for (const k of BOARDS) if (b[k] != null) { validateTierList(b[k]); checkVbSize(b[k], b.confirm_over_limit); next[k] = b[k]; }
      if (b.beyond != null) {
        if (b.beyond.public != null) { validateBeyond(b.beyond.public); next.beyond.mall = next.beyond.popularity = next.beyond.income = b.beyond.public; }
        for (const k of BOARDS) if (b.beyond[k] != null) { validateBeyond(b.beyond[k]); next.beyond[k] = b.beyond[k]; }
      }
    } else {
      // 单榜只改该榜：新键 b[board] 优先；旧键 b.public 是别名（旧管理端单榜写 public 仍只改该榜，不再连带三榜）。
      const tiers = b[board] != null ? b[board] : b.public;
      if (tiers == null) fail(400, 'BAD_PARAM', `改 ${board} 榜须传 ${board} 档位`);
      validateTierList(tiers); checkVbSize(tiers, b.confirm_over_limit); next[board] = tiers;
      if (b.beyond != null) { validateBeyond(b.beyond); next.beyond[board] = b.beyond; }
    }
    return writeOp(admin.id, idemKey, () => {
      cfgStoreSet('leaderboard_rewards', next, admin.id);
      if (audit) audit(admin.id, 'admin.game.leaderboard.rewards_write', 'leaderboard_rewards', ip, {board, rewards: next});
      const row = q.cfgGet.get('leaderboard_rewards');
      return {rewards: next, updated_at: row.updated_at, updated_by: row.updated_by};
    }, () => {
      const row = q.cfgGet.get('leaderboard_rewards');
      return {rewards: effectiveRewards(), updated_at: row ? row.updated_at : null, updated_by: row ? row.updated_by : null, idempotent: true};
    });
  }

  // ---- #44 游戏数据看板 ----
  function dashboard(admin, query = {}) {
    const period = String(query.period || 'today');
    if (!['today', '7d', '30d'].includes(period)) fail(400, 'BAD_PARAM', 'period 只能是 today/7d/30d');
    const t = now();
    let start;
    if (period === 'today') { const d = new Date(t); d.setHours(0, 0, 0, 0); start = d.getTime(); }
    else if (period === '7d') start = t - 7 * 86400 * 1000;
    else start = t - 30 * 86400 * 1000;
    const total = db.prepare('SELECT COUNT(*) AS n FROM game_profiles').get().n;
    const newIn = db.prepare('SELECT COUNT(*) AS n FROM game_profiles WHERE created_at>=?').get(start).n;
    const online = db.prepare('SELECT COUNT(*) AS n FROM game_profiles WHERE last_seen_at>=?').get(t - 15 * 60 * 1000).n;
    const eco = db.prepare("SELECT COALESCE(SUM(CASE WHEN delta_cash>0 THEN delta_cash ELSE 0 END),0) AS ci, COALESCE(SUM(CASE WHEN delta_cash<0 THEN -delta_cash ELSE 0 END),0) AS co, COALESCE(SUM(CASE WHEN delta_diamond>0 THEN delta_diamond ELSE 0 END),0) AS di, COALESCE(SUM(CASE WHEN delta_diamond<0 THEN -delta_diamond ELSE 0 END),0) AS do, COALESCE(SUM(CASE WHEN delta_vb>0 THEN delta_vb ELSE 0 END),0) AS vi, COALESCE(SUM(CASE WHEN delta_vb<0 THEN -delta_vb ELSE 0 END),0) AS vo FROM game_ledger WHERE created_at>=?").get(start);
    const active = q.roundActive.get();
    const last = db.prepare("SELECT * FROM game_leaderboard_rounds WHERE status='settled' ORDER BY settled_at DESC, id DESC LIMIT 1").get();
    const names = nicknames();
    const top = board => computeBoard(board, null, names).slice(0, 5).map(r => ({user_id: r.user_id, nickname: r.nickname, value: r.value, level: r.level}));
    return {
      period,
      players: {total, new_in_period: newIn},
      online: {count: online, window_min: 15},
      economy: {cash_in: eco.ci, cash_out: eco.co, diamond_in: eco.di, diamond_out: eco.do, vb_in: eco.vi, vb_out: eco.vo},
      rounds: {
        active: active ? {id: active.id, boards: JSON.parse(active.boards || '[]'), ends_at: active.ends_at} : null,
        last_settled: last ? {id: last.id, settled_at: last.settled_at, mails_issued: q.mailCountByRound.get(last.id).n} : null,
      },
      leaderboard: {mall: top('mall'), popularity: top('popularity'), income: top('income'), ability: top('ability'), charm: top('charm')},
    };
  }

  // ---- #45–#46 G1 通用配置读写 ----
  // 段目录（契约 §A19：凡是 game-config.mjs 里的数都有对应的段与键；新系统落地时段目录随之补）。
  // 排行榜档位表不进 G1（走 #42–#43）；礼包码每码的奖励值不进 G1（建码时自定，#37）。
  const STAFF_DOMAINS = ['商贸', '时尚', '潮玩', '餐饮'];
  const SHOP_KEYS = Object.keys(CFG.shops);
  const numRange = (key, v, min, max) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(400, 'BAD_CONFIG', `${key} 须为 ${min}-${max} 的数`);
  };
  const intRange = (key, v, min, max) => {
    if (!Number.isInteger(v) || v < min || v > max) fail(400, 'BAD_CONFIG', `${key} 须为 ${min}-${max} 的整数`);
  };
  const CONFIG_SECTIONS = {
    ai: {
      defaults: () => ({target_count: 110}),
      validate: (key, value) => {
        if (key !== 'target_count') fail(400, 'BAD_CONFIG', `ai 段未知键 ${key}`);
        intRange(key, value, 0, 100000);
      },
      apply: () => {}, // AI 账号目标数由 AI 账号供给方读 store，不直接改运行态
    },
    staff: {
      defaults: () => Object.fromEntries(CFG.staff.filter(s => s.series).map(s => [s.key, {domain: s.domain || null, shop: s.shop || null}])),
      validate: (key, value) => {
        if (!CFG.staff.find(s => s.key === key)) fail(400, 'BAD_CONFIG', `未知伙伴 ${key}`);
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', 'staff 值须为对象');
        if (value.domain != null && !STAFF_DOMAINS.includes(value.domain)) fail(400, 'BAD_CONFIG', 'domain 只能是 商贸/时尚/潮玩/餐饮');
        if (value.shop != null && !SHOP_KEYS.includes(value.shop)) fail(400, 'BAD_CONFIG', 'shop 须为 6 家店之一');
      },
      apply: () => {}, // staffDef 读 store 即时生效
    },
    switches: {
      defaults: () => Object.fromEntries(FEATURE_KEYS.map(k => [k, true])),
      validate: (key, value) => {
        if (!FEATURE_KEYS.includes(key)) fail(400, 'BAD_CONFIG', `未知开关 ${key}`);
        if (typeof value !== 'boolean') fail(400, 'BAD_CONFIG', '开关值须为布尔');
      },
      apply: () => {}, // features() 读 store 即时生效
    },
    economy: {
      defaults: () => ({grantMaxAmount: CFG.grantMaxAmount, bonusCap: CFG.bonusCap, bubbleCapHours: CFG.bubbleCapHours, shopUpgradeCostBaseMin: CFG.shopUpgradeCostBaseMin, shopUpgradeCostPerLevelMin: CFG.shopUpgradeCostPerLevelMin, shopTopTierLevel: CFG.shopTopTierLevel, itemMaxLevel: CFG.itemMaxLevel, itemBonusPerLevel: CFG.itemBonusPerLevel, staffSlots: CFG.staffSlots, dispatchLevelMax: CFG.dispatchLevelMax, sessionTtlMs: CFG.sessionTtlMs, maxLevel: CFG.maxLevel}),
      validate: (key, value) => {
        if (key === 'grantMaxAmount') intRange(key, value, 1, 1000000);
        else if (key === 'bonusCap') numRange(key, value, 0, 10);
        else if (key === 'sessionTtlMs') intRange(key, value, 60000, 86400000);
        else if (key === 'maxLevel') intRange(key, value, 1, 200);
        else if (key === 'staffSlots') intRange(key, value, 1, 10);
        else if (key === 'dispatchLevelMax') intRange(key, value, 1, 200);
        else if (key === 'itemMaxLevel') intRange(key, value, 1, 10);
        else if (key === 'itemBonusPerLevel') numRange(key, value, 0, 1);
        else if (['bubbleCapHours', 'shopUpgradeCostBaseMin', 'shopUpgradeCostPerLevelMin', 'shopTopTierLevel'].includes(key)) numRange(key, value, 0, 100000);
        else fail(400, 'BAD_CONFIG', `economy 段未知键 ${key}`);
      },
      apply: (key, value) => { CFG[key] = value; },
    },
    identity: {
      defaults: () => ({expSegments: CFG.identityThresholds.expSegments, slotUnlockLevels: CFG.slotUnlockLevels, identityShopUnlockLevels: CFG.identityShopUnlockLevels}),
      validate: (key, value) => {
        if (key === 'expSegments') {
          if (!Array.isArray(value) || !value.length) fail(400, 'BAD_CONFIG', 'expSegments 须为非空数组');
          let prev = 0;
          for (const s of value) {
            if (!s || typeof s !== 'object' || !Number.isInteger(s.until) || s.until <= prev || !Number.isInteger(s.cost) || s.cost < 0) fail(400, 'BAD_CONFIG', 'expSegments 须为 {until, cost} 升序数组');
            prev = s.until;
          }
        } else if (key === 'slotUnlockLevels' || key === 'identityShopUnlockLevels') {
          if (!Array.isArray(value) || !value.every(x => Number.isInteger(x) && x >= 1)) fail(400, 'BAD_CONFIG', `${key} 须为正整数数组`);
        } else fail(400, 'BAD_CONFIG', `identity 段未知键 ${key}`);
      },
      apply: (key, value) => { if (key === 'expSegments') CFG.identityThresholds.expSegments = value; else CFG[key] = value; },
    },
    shops: {
      defaults: () => Object.fromEntries(Object.entries(CFG.shops).map(([k, s]) => [k, {unlockCash: s.unlockCash, baseCashPerMin: s.baseCashPerMin, unlockLevel: s.unlockLevel}])),
      validate: (key, value) => {
        if (!CFG.shops[key]) fail(400, 'BAD_CONFIG', `未知店铺 ${key}`);
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', 'shops 值须为对象');
        for (const [k, v] of Object.entries(value)) {
          if (!['unlockCash', 'baseCashPerMin', 'unlockLevel'].includes(k)) fail(400, 'BAD_CONFIG', `shops 未知键 ${k}`);
          if (!Number.isInteger(v) || v < 0) fail(400, 'BAD_CONFIG', `shops.${k} 须为非负整数`);
        }
      },
      apply: (key, value) => { Object.assign(CFG.shops[key], value); },
    },
    rewards: {
      defaults: () => ({seriesEventDefaultDailyCap: CFG.seriesEventDefaultDailyCap, seriesFragmentsPerCard: CFG.seriesFragmentsPerCard, seriesBonusRate: CFG.seriesBonusRate, doubleRewardPerDay: CFG.doubleRewardPerDay,
        leaderboardBoardNames: Object.fromEntries(CFG.leaderboardBoards.map(b => [b, CFG.leaderboardBoardNames[b]]))}),
      validate: (key, value) => {
        if (key === 'seriesEventDefaultDailyCap') intRange(key, value, 1, 10);
        else if (key === 'seriesFragmentsPerCard') intRange(key, value, 1, 100);
        else if (key === 'seriesBonusRate') numRange(key, value, 0, 1);
        else if (key === 'doubleRewardPerDay') intRange(key, value, 0, 100);
        else if (key === 'leaderboardBoardNames') {
          // 榜单名（2026-12-03 用户定，管理端自定义榜单名）：只认 leaderboardBoards 里的 5 个键（friends 遗留名不开放改，
          // 第 1 轮结算邮件仍用默认“好友榜”）；每个名非空、最多 10 个字；允许只改其中几榜（读口按浅合并出全表）。
          if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', 'leaderboardBoardNames 须为对象');
          const keys = Object.keys(value);
          if (!keys.length) fail(400, 'BAD_CONFIG', 'leaderboardBoardNames 至少改一个榜');
          for (const [k, v] of Object.entries(value)) {
            if (!CFG.leaderboardBoards.includes(k)) fail(400, 'BAD_CONFIG', `未知榜 ${k}`);
            if (typeof v !== 'string' || !v.trim()) fail(400, 'BAD_CONFIG', `榜单名 ${k} 不能为空`);
            if (v.trim().length > 10) fail(400, 'BAD_CONFIG', `榜单名 ${k} 最多 10 个字`);
          }
        }
        else fail(400, 'BAD_CONFIG', `rewards 段未知键 ${key}`);
      },
      apply: (key, value) => {
        if (key === 'leaderboardBoardNames') CFG.leaderboardBoardNames = {...CFG.leaderboardBoardNames, ...value};
        else CFG[key] = value;
      },
    },
    tiers: {
      defaults: () => ({talentTiers: CFG.talentTiers, artistTiers: CFG.artistTiers, artistStars: CFG.artistStars}),
      validate: (key, value) => {
        if (key === 'artistStars') { if (!Array.isArray(value) || !value.every(x => Number.isInteger(x) && x >= 0)) fail(400, 'BAD_CONFIG', 'artistStars 须为非负整数数组'); }
        else if (key === 'talentTiers' || key === 'artistTiers') { if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', `${key} 须为对象`); }
        else fail(400, 'BAD_CONFIG', `tiers 段未知键 ${key}`);
      },
      apply: (key, value) => { CFG[key] = value; },
    },
    // 系列活动任务目录（目录 V1.3 §六）：key 是 task_key，value 是 {title（只读显示，取 CFG 里的中文标题）, target?, enabled?}（只改其中几项也行）；
    // 覆盖存在 cfgStore，运行时按任务合并读（seriesEventTaskOverride），apply 不另存内存态；
    // task_key、任务名、检查源写死在代码里，管理端改不了（改了后端不会查）；title 只读显示，写口不认（validate 只认 target/enabled）。
    series_event_tasks: {
      defaults: () => Object.fromEntries(CFG.seriesEventTasks.map(t => [t.key, {title: t.title, target: t.target, enabled: true}])),
      validate: (key, value) => {
        if (!CFG.seriesEventTasks.some(t => t.key === key)) fail(400, 'BAD_CONFIG', `未知系列任务 ${key}`);
        if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', 'series_event_tasks 值须为对象');
        for (const [k, v] of Object.entries(value)) {
          if (k === 'target') { if (!Number.isInteger(v) || v < 1) fail(400, 'BAD_CONFIG', 'target 须为 ≥1 的整数'); }
          else if (k === 'enabled') { if (typeof v !== 'boolean') fail(400, 'BAD_CONFIG', 'enabled 须为布尔值'); }
          else fail(400, 'BAD_CONFIG', `series_event_tasks 未知键 ${k}`);
        }
      },
      apply: (key, value) => { /* 覆盖读时合并（见 seriesEventTaskOverride），无需写内存态 */ },
    },
    // 活动系统（活动系统 V1.2 §八）：宝箱三档门槛/奖励、7 来源给数/日上限/开关、时尚度给数。
    // sources.travel 是 CFG.travel 的镜像（差旅钩子已实现、读 CFG.travel）：写回时透传到 CFG.travel；
    // 其余 6 来源写回 CFG.activity.sources；chestTiers/fashionPerEvent 写回 CFG.activity。
    activity: {
      defaults: () => ({chestTiers: CFG.activity.chestTiers,
        sources: {daily_tasks: CFG.activity.sources.daily_tasks, checkin: CFG.activity.sources.checkin,
          travel: {points: CFG.travel.activityPerTrip, cap: CFG.travel.activityDailyCap, enabled: CFG.travel.activityEnabled},
          event: CFG.activity.sources.event, film: CFG.activity.sources.film, war: CFG.activity.sources.war, main: CFG.activity.sources.main},
        fashionPerEvent: CFG.activity.fashionPerEvent}),
      validate: (key, value) => {
        if (key === 'chestTiers') {
          if (!Array.isArray(value) || value.length !== 3) fail(400, 'BAD_CONFIG', 'chestTiers 须为 3 档数组');
          for (const t of value) {
            if (!t || typeof t !== 'object' || ![1, 2, 3].includes(t.tier)) fail(400, 'BAD_CONFIG', 'chestTiers 每档须有 tier 1/2/3');
            if (!Number.isInteger(t.threshold) || t.threshold < 0) fail(400, 'BAD_CONFIG', '宝箱门槛须为非负整数');
            if (!t.rewards || typeof t.rewards !== 'object' || Array.isArray(t.rewards)) fail(400, 'BAD_CONFIG', '宝箱奖励须为对象');
            for (const [rk, rv] of Object.entries(t.rewards)) {
              // 白名单须覆盖 chestTiers 现行各档实际在用的键：skill_book_*（技能本 V1.2 已在 T2/T3 用，旧名单漏了，
              // 管理端保存会误报 BAD_CONFIG）、training_ticket（第三批 Q4，T2 用）。
              if (!['cash', 'diamond', 'random_material', 'lottery_ticket', 'star_shard', 'skill_book_low', 'skill_book_mid', 'skill_book_high', 'training_ticket'].includes(rk)) fail(400, 'BAD_CONFIG', `宝箱奖励未知键 ${rk}`);
              if (!Number.isInteger(rv) || rv < 0) fail(400, 'BAD_CONFIG', '宝箱奖励数须为非负整数');
            }
          }
        } else if (key === 'sources') {
          if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'BAD_CONFIG', 'sources 须为对象');
          for (const [src, v] of Object.entries(value)) {
            if (!['daily_tasks', 'checkin', 'travel', 'event', 'film', 'war', 'main'].includes(src)) fail(400, 'BAD_CONFIG', `未知活跃度来源 ${src}`);
            if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'BAD_CONFIG', '来源值须为对象');
            for (const [k, x] of Object.entries(v)) {
              if (k === 'points') { if (!Number.isInteger(x) || x < 0) fail(400, 'BAD_CONFIG', 'points 须为非负整数'); }
              else if (k === 'cap') { if (x !== null && (!Number.isInteger(x) || x < 0)) fail(400, 'BAD_CONFIG', 'cap 须为非负整数或 null'); }
              else if (k === 'enabled') { if (typeof x !== 'boolean') fail(400, 'BAD_CONFIG', 'enabled 须为布尔值'); }
              else fail(400, 'BAD_CONFIG', `来源未知键 ${k}`);
            }
          }
        } else if (key === 'fashionPerEvent') {
          if (!Number.isInteger(value) || value < 0) fail(400, 'BAD_CONFIG', 'fashionPerEvent 须为非负整数');
        } else fail(400, 'BAD_CONFIG', `activity 段未知键 ${key}`);
      },
      apply: (key, value) => {
        if (key === 'chestTiers') CFG.activity.chestTiers = value;
        else if (key === 'fashionPerEvent') CFG.activity.fashionPerEvent = value;
        else if (key === 'sources') {
          for (const [src, v] of Object.entries(value)) {
            if (src === 'travel') {
              if (v.points != null) CFG.travel.activityPerTrip = v.points;
              if (v.cap != null) CFG.travel.activityDailyCap = v.cap;
              if (v.enabled != null) CFG.travel.activityEnabled = v.enabled;
            } else if (CFG.activity.sources[src]) Object.assign(CFG.activity.sources[src], v);
          }
        }
      },
    },
    // 第三技能费率（设计 V1.1 §九）：6 类每级数值走管理端配置；人气 ② 的 SQL 拼值取启动时配置，改费率后重启才进人气 SQL。
    special_skill: {
      defaults: () => ({...CFG.specialSkill}),
      validate: (key, value) => {
        const num = (k, v, lo, hi) => { if (typeof v !== 'number' || v < lo || v > hi) fail(400, 'BAD_CONFIG', `${k} 须为 ${lo}–${hi} 的数字`); };
        if (key === 'shopMasteryPerLevel') num(key, value, 0, 0.5);
        else if (key === 'popularityBase') { if (!Number.isInteger(value) || value < 0) fail(400, 'BAD_CONFIG', 'popularityBase 须为非负整数'); }
        else if (key === 'popularityPerLevel') { if (!Number.isInteger(value) || value < 0) fail(400, 'BAD_CONFIG', 'popularityPerLevel 须为非负整数'); }
        else if (key === 'warPerLevel' || key === 'factoryPerLevel' || key === 'expPerLevel' || key === 'filmPerLevel') num(key, value, 0, 0.5);
        else fail(400, 'BAD_CONFIG', `special_skill 段未知键 ${key}`);
      },
      apply: (key, value) => { CFG.specialSkill[key] = value; },
    },
  };
  function configSectionView(section) {
    const def = CONFIG_SECTIONS[section];
    const over = cfgStoreGet(`config:${section}`) || {};
    const base = def.defaults();
    const out = {...base};
    for (const [k, v] of Object.entries(over)) {
      out[k] = (base[k] && typeof base[k] === 'object' && v && typeof v === 'object' && !Array.isArray(v) && !Array.isArray(base[k])) ? {...base[k], ...v} : v;
    }
    return out;
  }
  function configRead(admin, query = {}) {
    const section = query.section == null ? null : String(query.section);
    if (section != null && !CONFIG_SECTIONS[section]) fail(400, 'BAD_SECTION', `未知配置段 ${section}`);
    const sections = section ? [section] : Object.keys(CONFIG_SECTIONS);
    const config = {};
    for (const s of sections) config[s] = configSectionView(s);
    return {config};
  }
  function configWrite(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const section = reqStr(b, 'section', 32);
    const def = CONFIG_SECTIONS[section];
    if (!def) fail(400, 'BAD_SECTION', `未知配置段 ${section}`);
    const key = typeof b.key === 'string' ? b.key.trim() : '';
    if (!key) fail(400, 'BAD_CONFIG', '参数 key 不正确');
    if (!('value' in b)) fail(400, 'BAD_CONFIG', '参数 value 不正确');
    def.validate(key, b.value);
    return writeOp(admin.id, idemKey, () => {
      const over = cfgStoreGet(`config:${section}`) || {};
      over[key] = b.value;
      cfgStoreSet(`config:${section}`, over, admin.id);
      def.apply(key, b.value);
      if (audit) audit(admin.id, 'admin.game.config.write', `config:${section}.${key}`, ip, {value: b.value});
      const row = q.cfgGet.get(`config:${section}`);
      return {section, key, value: b.value, updated_at: row.updated_at, updated_by: row.updated_by};
    }, () => {
      const over = cfgStoreGet(`config:${section}`) || {};
      return {section, key, value: over[key], updated_at: null, updated_by: null, idempotent: true};
    });
  }
  // 启动时把已存的覆盖应用到运行配置（写后即时生效；重启后同样生效）
  function applyStoredConfig() {
    for (const [section, def] of Object.entries(CONFIG_SECTIONS)) {
      const over = cfgStoreGet(`config:${section}`) || {};
      for (const [k, v] of Object.entries(over)) { try { def.apply(k, v); } catch {} }
    }
  }
  applyStoredConfig();

  // ---- #47 给道具 / 补偿（reason 以 compensation: 开头记 compensation，否则记 admin_grant_items）----
  function grantItems(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const items = b.items;
    if (!items || typeof items !== 'object' || Array.isArray(items) || !Object.keys(items).length) fail(400, 'BAD_PARAM', '参数 items 不正确');
    const clean = {};
    for (const [k, v] of Object.entries(items)) {
      if (!Number.isInteger(v) || v < 0) fail(400, 'BAD_PARAM', `物品 ${k} 数量不正确`);
      if (v > 0) clean[k] = v;
    }
    if (!Object.keys(clean).length) fail(400, 'BAD_PARAM', '参数 items 不正确');
    const reasonText = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (!reasonText) fail(400, 'BAD_PARAM', '参数 reason 必填');
    const note = typeof b.note === 'string' ? b.note.slice(0, 200) : '';
    const dia = clean.diamond || 0, vb = clean.vb || 0;
    if ((dia > 500 || vb > 50) && b.confirm_over_limit !== true) fail(400, 'ITEMS_TOO_LARGE', '单次单人钻石超过 500 或 VB 超过 50，须二次确认');
    const kind = reasonText.startsWith('compensation:') ? 'compensation' : 'grant';
    const ledgerReason = kind === 'compensation' ? 'compensation' : 'admin_grant_items';
    const targetId = b.user_id == null ? null : b.user_id;
    if (targetId != null && !isInt(targetId)) fail(400, 'BAD_PARAM', '参数 user_id 不正确');
    return withTx(() => {
      const prev = q.propGrantByIdem.get(idemKey);
      if (prev) return {granted: prev.granted_count, items: JSON.parse(prev.items_json || '{}'), idempotent: true};
      let targets;
      if (targetId != null) {
        if (!q.userExists.get(targetId)) fail(404, 'USER_NOT_FOUND', '用户不存在');
        targets = [targetId];
      } else {
        targets = q.profileIds.all().map(r => r.user_id);
      }
      const summary = itemsSummary(clean);
      const t = now();
      for (const uid of targets) {
        let p = q.profile.get(uid);
        if (!p) { seedNewProfile(uid, t); p = q.profile.get(uid); }
        const d = {cash: clean.cash || 0, diamond: dia, vb};
        const mats = {};
        for (const [k, v] of Object.entries(clean)) if (!['cash', 'diamond', 'vb'].includes(k)) mats[k] = v;
        if (d.cash || d.diamond || d.vb) p = applyDelta(p, d, ledgerReason, `admin:${admin.id}`, `${idemKey}:u${uid}`, {admin: true, note});
        else recordLedger(uid, ledgerReason, `admin:${admin.id}`, `${idemKey}:u${uid}`, note);
        if (Object.keys(mats).length) grantMaterials(uid, mats);
        q.insMailNotify.run(uid, `官方发放：${summary}，原因：${reasonText}`, `官方发放：${summary}。原因：${reasonText}。`, '{}', t, null, null, t);
      }
      q.insPropGrant.run(kind, targetId, JSON.stringify(clean), reasonText, note, admin.id, t, idemKey, targets.length);
      if (audit) audit(admin.id, 'admin.game.grant_items', targetId != null ? `user:${targetId}` : 'all', ip, {items: clean, reason: reasonText, granted: targets.length});
      return {granted: targets.length, items: clean};
    });
  }

  // ---- #48 游戏内邮件发放（领奖走 #21，流水原因记 admin_mail_reward）----
  function adminMailSend(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const title = reqStr(b, 'title', 100);
    const body = typeof b.body === 'string' ? b.body.trim() : '';
    if (!body || body.length > 2000) fail(400, 'BAD_PARAM', '参数 body 不正确');
    const rewards = b.rewards == null ? {} : b.rewards;
    if (typeof rewards !== 'object' || Array.isArray(rewards)) fail(400, 'BAD_PARAM', '参数 rewards 不正确');
    if (rewards.cash != null && (!Number.isInteger(rewards.cash) || rewards.cash < 0)) fail(400, 'BAD_PARAM', '奖励 cash 须为非负整数');
    if (rewards.diamond != null && (!Number.isInteger(rewards.diamond) || rewards.diamond < 0)) fail(400, 'BAD_PARAM', '奖励 diamond 须为非负整数');
    if (rewards.vb != null && (!Number.isInteger(rewards.vb) || rewards.vb < 0)) fail(400, 'BAD_PARAM', '奖励 vb 须为非负整数');
    if (rewards.materials != null) {
      if (typeof rewards.materials !== 'object' || Array.isArray(rewards.materials)) fail(400, 'BAD_PARAM', '参数 rewards.materials 不正确');
      for (const [k, v] of Object.entries(rewards.materials)) if (!Number.isInteger(v) || v < 0) fail(400, 'BAD_PARAM', `材料 ${k} 数量不正确`);
    }
    const dia = rewards.diamond || 0, vb = rewards.vb || 0;
    if ((dia > 500 || vb > 50) && b.confirm_over_limit !== true) fail(400, 'ITEMS_TOO_LARGE', '单次单人钻石超过 500 或 VB 超过 50，须二次确认');
    const targetId = b.user_id == null ? null : b.user_id;
    if (targetId != null && !isInt(targetId)) fail(400, 'BAD_PARAM', '参数 user_id 不正确');
    return withTx(() => {
      const prev = q.mailByIdemPrefix.all(`${likeEsc(idemKey)}:u%`);
      if (prev.length) return {count: prev.length, mail_ids: prev.map(r => r.id), idempotent: true};
      let targets;
      if (targetId != null) {
        if (!q.userExists.get(targetId)) fail(404, 'USER_NOT_FOUND', '用户不存在');
        targets = [targetId];
      } else {
        targets = q.profileIds.all().map(r => r.user_id);
      }
      const t = now();
      const ids = [];
      for (const uid of targets) {
        ids.push(q.insMailIdem.run(uid, title, body, JSON.stringify(rewards), t, null, null, `${idemKey}:u${uid}`).lastInsertRowid);
      }
      if (audit) audit(admin.id, 'admin.game.mail.send', targetId != null ? `user:${targetId}` : 'all', ip, {title, count: targets.length});
      return {count: targets.length, mail_ids: ids};
    });
  }

  // ---- #49–#53 公告 ----
  const announcementView = r => ({announcement_id: r.id, title: r.title, body: r.body, starts_at: r.starts_at, ends_at: r.ends_at, popup: !!r.popup, status: r.status, created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at});
  function announcementCreate(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const title = reqStr(b, 'title', 100);
    const body = typeof b.body === 'string' ? b.body.trim() : '';
    if (!body || body.length > 2000) fail(400, 'BAD_PARAM', '参数 body 不正确');
    const startsAt = b.starts_at == null ? now() : Number(b.starts_at);
    const endsAt = b.ends_at == null ? null : Number(b.ends_at);
    if (!Number.isFinite(startsAt) || (endsAt != null && (!Number.isFinite(endsAt) || endsAt <= startsAt))) fail(400, 'BAD_PARAM', '公告时间不正确');
    const popup = b.popup === true ? 1 : 0;
    const status = b.status == null ? 'published' : String(b.status);
    if (!['draft', 'published'].includes(status)) fail(400, 'BAD_PARAM', 'status 只能是 draft 或 published');
    return withTx(() => {
      const prev = q.announcementByIdem.get(idemKey);
      if (prev) return {announcement_id: prev.id, status: prev.status, idempotent: true};
      const t = now();
      const id = q.insAnnouncement.run(title, body, startsAt, endsAt, popup, status, admin.id, t, t, idemKey).lastInsertRowid;
      if (audit) audit(admin.id, 'admin.game.announcement.create', `announcement:${id}`, ip, {title, status});
      return {announcement_id: id, status};
    });
  }
  function announcementUpdate(admin, id, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const aid = Number(id);
    if (!Number.isInteger(aid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    return writeOp(admin.id, idemKey, () => {
      const row = q.announcementOne.get(aid);
      if (!row) fail(404, 'ANNOUNCEMENT_NOT_FOUND', '公告不存在');
      const title = b.title == null ? row.title : String(b.title).trim();
      const body = b.body == null ? row.body : String(b.body).trim();
      if (!title || title.length > 100) fail(400, 'BAD_PARAM', '参数 title 不正确');
      if (!body || body.length > 2000) fail(400, 'BAD_PARAM', '参数 body 不正确');
      const startsAt = b.starts_at == null ? row.starts_at : Number(b.starts_at);
      const endsAt = !('ends_at' in b) ? row.ends_at : (b.ends_at == null ? null : Number(b.ends_at));
      if (!Number.isFinite(startsAt) || (endsAt != null && (!Number.isFinite(endsAt) || endsAt <= startsAt))) fail(400, 'BAD_PARAM', '公告时间不正确');
      const popup = b.popup == null ? row.popup : (b.popup === true ? 1 : 0);
      const status = b.status == null ? row.status : String(b.status);
      if (!['draft', 'published'].includes(status)) fail(400, 'BAD_PARAM', 'status 只能是 draft 或 published');
      q.updAnnouncement.run(title, body, startsAt, endsAt, popup, status, now(), aid);
      if (audit) audit(admin.id, 'admin.game.announcement.update', `announcement:${aid}`, ip, {title, status});
      return {announcement_id: aid, status};
    }, () => {
      const row = q.announcementOne.get(aid);
      return {announcement_id: aid, status: row ? row.status : 'published', idempotent: true};
    });
  }
  function announcementRetract(admin, id, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const aid = Number(id);
    if (!Number.isInteger(aid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    return writeOp(admin.id, idemKey, () => {
      const row = q.announcementOne.get(aid);
      if (!row) fail(404, 'ANNOUNCEMENT_NOT_FOUND', '公告不存在');
      if (row.status === 'retracted') return {announcement_id: aid, status: 'retracted', idempotent: true};
      q.updAnnouncementRetract.run(now(), aid);
      if (audit) audit(admin.id, 'admin.game.announcement.retract', `announcement:${aid}`, ip, {});
      return {announcement_id: aid, status: 'retracted'};
    }, () => ({announcement_id: aid, status: 'retracted', idempotent: true}));
  }
  function announcementsList(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const status = query.status == null ? null : String(query.status);
    if (status != null && !['draft', 'published', 'retracted', 'expired'].includes(status)) fail(400, 'BAD_PARAM', 'status 只能是 draft/published/retracted/expired');
    let where = '', params = [];
    if (status === 'expired') { where = "WHERE status='published' AND ends_at IS NOT NULL AND ends_at<?"; params = [now()]; }
    else if (status) { where = 'WHERE status=?'; params = [status]; }
    const total = db.prepare(`SELECT COUNT(*) AS n FROM game_announcements ${where}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM game_announcements ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    return {announcements: rows.map(announcementView), total, limit, offset};
  }
  function announcementsPlayer(user) {
    const t = now();
    return {announcements: q.announcementsPlayer.all(t, t).map(announcementView)};
  }

  // ---- #54–#57 玩家管理 / 封禁 ----
  function playersList(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const q1 = typeof query.q === 'string' ? query.q.trim() : '';
    const status = query.status == null ? null : String(query.status);
    if (status != null && !['active', 'banned'].includes(status)) fail(400, 'BAD_PARAM', 'status 只能是 active 或 banned');
    const t = now();
    const where = [], params = [];
    if (q1) { where.push("(u.username LIKE ? OR COALESCE(p.display_name, '') LIKE ? OR CAST(u.id AS TEXT) = ?)"); params.push(`%${q1}%`, `%${q1}%`, q1); }
    if (status === 'banned') { where.push("EXISTS (SELECT 1 FROM game_account_bans b WHERE b.user_id=u.id AND b.status='active' AND (b.expires_at IS NULL OR b.expires_at>?))"); params.push(t); }
    if (status === 'active') { where.push("NOT EXISTS (SELECT 1 FROM game_account_bans b WHERE b.user_id=u.id AND b.status='active' AND (b.expires_at IS NULL OR b.expires_at>?))"); params.push(t); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN profiles p ON p.user_id=u.id ${w}`).get(...params).n;
    const rows = db.prepare(`SELECT u.id AS user_id, COALESCE(NULLIF(p.display_name, ''), u.username) AS nickname, COALESCE(g.level, 1) AS level, u.created_at AS created_at, g.last_seen_at AS last_seen_at, EXISTS (SELECT 1 FROM game_account_bans b WHERE b.user_id=u.id AND b.status='active' AND (b.expires_at IS NULL OR b.expires_at>?)) AS banned FROM users u LEFT JOIN profiles p ON p.user_id=u.id LEFT JOIN game_profiles g ON g.user_id=u.id ${w} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`).all(...params, t, limit, offset);
    return {players: rows.map(r => ({user_id: r.user_id, nickname: r.nickname, level: r.level, status: r.banned ? 'banned' : 'active', created_at: r.created_at, last_seen_at: r.last_seen_at})), total, limit, offset};
  }
  function playersDetail(admin, id) {
    const uid = Number(id);
    if (!Number.isInteger(uid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    const row = db.prepare("SELECT u.id AS user_id, COALESCE(NULLIF(p.display_name, ''), u.username) AS nickname, u.created_at AS created_at, g.level AS level, g.cash AS cash, g.diamond AS diamond, g.vb AS vb, g.total_earned AS total_earned, g.last_seen_at AS last_seen_at, COALESCE(m.mall_level, 1) AS mall_level FROM users u LEFT JOIN profiles p ON p.user_id=u.id LEFT JOIN game_profiles g ON g.user_id=u.id LEFT JOIN game_mall m ON m.user_id=u.id WHERE u.id=?").get(uid);
    if (!row) fail(404, 'USER_NOT_FOUND', '用户不存在');
    const shops = db.prepare('SELECT COUNT(*) AS n FROM game_shops WHERE user_id=?').get(uid).n;
    const staff = db.prepare('SELECT COUNT(*) AS n FROM game_staff WHERE user_id=?').get(uid).n;
    const artists = db.prepare('SELECT COUNT(*) AS n FROM game_artists WHERE user_id=?').get(uid).n;
    const ban = checkBan(uid);
    return {user_id: row.user_id, nickname: row.nickname, level: row.level ?? 1, mall_level: row.mall_level, cash: row.cash ?? 0, diamond: row.diamond ?? 0, vb: row.vb ?? 0, total_earned: row.total_earned ?? 0, last_seen_at: row.last_seen_at, created_at: row.created_at, shops_count: shops, staff_count: staff, artists_count: artists, banned: ban};
  }
  function playerBan(admin, id, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const uid = Number(id);
    if (!Number.isInteger(uid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (!reason) fail(400, 'BAD_PARAM', '参数 reason 必填');
    const days = b.duration_days == null ? null : b.duration_days;
    if (days != null && (!Number.isInteger(days) || days < 1 || days > 36500)) fail(400, 'BAD_PARAM', 'duration_days 须为 1-36500 的整数');
    return writeOp(admin.id, idemKey, () => {
      if (!q.userExists.get(uid)) fail(404, 'USER_NOT_FOUND', '用户不存在');
      const cur = checkBan(uid);
      if (cur) return {user_id: uid, status: 'banned', banned_until: cur.banned_until, idempotent: true};
      const t = now();
      const until = days == null ? null : t + days * 86400 * 1000;
      q.insBan.run(uid, reason, admin.id, t, until, 'active');
      if (audit) audit(admin.id, 'admin.game.player.ban', `user:${uid}`, ip, {reason, banned_until: until});
      return {user_id: uid, status: 'banned', banned_until: until};
    }, () => {
      const cur = checkBan(uid);
      return {user_id: uid, status: cur ? 'banned' : 'active', banned_until: cur ? cur.banned_until : null, idempotent: true};
    });
  }
  function playerUnban(admin, id, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const uid = Number(id);
    if (!Number.isInteger(uid)) fail(400, 'BAD_PARAM', '参数 id 不正确');
    return writeOp(admin.id, idemKey, () => {
      if (!q.userExists.get(uid)) fail(404, 'USER_NOT_FOUND', '用户不存在');
      const cur = q.banAny.get(uid);
      if (!cur) return {user_id: uid, status: 'active', idempotent: true};
      q.updBanLift.run(now(), admin.id, uid);
      if (audit) audit(admin.id, 'admin.game.player.unban', `user:${uid}`, ip, {});
      return {user_id: uid, status: 'active'};
    }, () => ({user_id: uid, status: 'active', idempotent: true}));
  }

  // ---- #58 AI 账号管理（只读口：与真实玩家分开看）----
  function aiAccounts(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const cond = `u.badge='internal'` + (hasPersonasTable() ? ` OR EXISTS (SELECT 1 FROM ai_personas WHERE user_id=u.id)` : '');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM users u WHERE ${cond}`).get().n;
    const rows = db.prepare(`SELECT u.id AS user_id, COALESCE(NULLIF(p.display_name, ''), u.username) AS nickname, u.created_at AS created_at, COALESCE(g.level, 1) AS level, COALESCE(m.mall_level, 1) AS mall_level, COALESCE(g.cash, 0) AS cash, COALESCE(g.diamond, 0) AS diamond, COALESCE(g.vb, 0) AS vb, g.last_seen_at AS last_seen_at FROM users u LEFT JOIN profiles p ON p.user_id=u.id LEFT JOIN game_profiles g ON g.user_id=u.id LEFT JOIN game_mall m ON m.user_id=u.id WHERE ${cond} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`).all(limit, offset);
    return {accounts: rows.map(r => ({user_id: r.user_id, nickname: r.nickname, level: r.level, mall_level: r.mall_level, cash: r.cash, diamond: r.diamond, vb: r.vb, last_seen_at: r.last_seen_at, created_at: r.created_at})), total, limit, offset};
  }

  // ---- #59 操作记录读口（数据源 audit_log，即 audit() 写的操作记录）----
  function adminLogs(admin, query = {}) {
    const {limit, offset} = pageParams(query);
    const where = [], params = [];
    if (query.admin_id != null && query.admin_id !== '') { where.push('actor_id=?'); params.push(Number(query.admin_id)); }
    if (query.action) { where.push('action=?'); params.push(String(query.action)); }
    if (query.from != null) { where.push('at>=?'); params.push(Number(query.from)); }
    if (query.to != null) { where.push('at<=?'); params.push(Number(query.to)); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_log ${w}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM audit_log ${w} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    return {logs: rows.map(r => ({id: r.id, admin_id: r.actor_id, action: r.action, target: r.target, detail: safeJson(r.detail), ip: r.ip, created_at: r.at})), total, limit, offset};
  }

  // ---- #37–#40 礼包码管理 ----
  const GIFT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 字母不含 O、I、L；数字不含 0、1
  function genGiftCode(len) {
    let s = '';
    for (let i = 0; i < len; i++) s += GIFT_ALPHABET[randomInt(GIFT_ALPHABET.length)];
    return s;
  }
  function validateGiftRewards(rewards) {
    if (!rewards || typeof rewards !== 'object' || Array.isArray(rewards)) fail(400, 'BAD_PARAM', '参数 rewards 不正确');
    for (const k of ['cash', 'diamond', 'vb']) if (rewards[k] != null && (!Number.isInteger(rewards[k]) || rewards[k] < 0)) fail(400, 'BAD_PARAM', `奖励 ${k} 须为非负整数`);
    if (rewards.materials != null) {
      if (typeof rewards.materials !== 'object' || Array.isArray(rewards.materials)) fail(400, 'BAD_PARAM', '参数 rewards.materials 不正确');
      for (const [k, v] of Object.entries(rewards.materials)) if (!Number.isInteger(v) || v < 0) fail(400, 'BAD_PARAM', `材料 ${k} 数量不正确`);
    }
    return {cash: rewards.cash || 0, diamond: rewards.diamond || 0, vb: rewards.vb || 0, materials: rewards.materials || {}};
  }
  const giftCodeStatus = r => {
    if (r.status === 'invalidated') return 'invalidated';
    if (r.expires_at != null && r.expires_at <= now()) return 'expired';
    return 'active';
  };
  const giftCodeView = r => ({code: r.code, rewards: JSON.parse(r.rewards_json || '{}'), max_uses: r.max_uses, used_count: r.used_count, per_user_limit: r.per_user_limit, expires_at: r.expires_at, status: giftCodeStatus(r), note: r.note, created_by: r.created_by, created_at: r.created_at});
  function giftCodeCreate(admin, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const rewards = validateGiftRewards(b.rewards);
    if ((rewards.diamond > 500 || rewards.vb > 50) && b.confirm_over_limit !== true) fail(400, 'CODE_REWARD_TOO_LARGE', '单码单人钻石超过 500 或 VB 超过 50，须二次确认');
    const maxUses = b.max_uses == null ? null : b.max_uses;
    if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1)) fail(400, 'BAD_PARAM', 'max_uses 须为正整数');
    const perUser = b.per_user_limit == null ? 1 : b.per_user_limit;
    if (!Number.isInteger(perUser) || perUser < 1) fail(400, 'BAD_PARAM', 'per_user_limit 须为正整数');
    const note = typeof b.note === 'string' ? b.note.slice(0, 200) : '';
    let code = b.code == null ? null : String(b.code).trim().toUpperCase();
    let expiresAt = b.expires_at == null ? null : Number(b.expires_at);
    if (expiresAt != null && !Number.isFinite(expiresAt)) fail(400, 'BAD_PARAM', 'expires_at 不正确');
    if (code != null) {
      if (!/^[A-HJ-KM-NP-Z2-9]{6}$/.test(code) && !/^[A-HJ-KM-NP-Z2-9]{8}$/.test(code)) fail(400, 'BAD_CODE', '礼包码须为 6 位或 8 位（字母不含 O、I、L）');
      if (code.length === 8 && expiresAt == null) expiresAt = now() + 30 * 86400 * 1000;
    }
    return withTx(() => {
      const prev = q.giftCodeByIdem.get(idemKey);
      if (prev) return {...giftCodeView(prev), idempotent: true};
      if (code == null) {
        const len = expiresAt == null ? 6 : 8;
        for (let i = 0; i < 10; i++) { const c = genGiftCode(len); if (!q.giftCodeOne.get(c)) { code = c; break; } }
        if (code == null) fail(500, 'INTERNAL', '生成礼包码失败');
      } else if (q.giftCodeOne.get(code)) fail(409, 'CODE_EXISTS', '礼包码已存在');
      const t = now();
      q.insGiftCode.run(code, JSON.stringify(rewards), maxUses, perUser, expiresAt, 'active', note, admin.id, t, idemKey);
      if (audit) audit(admin.id, 'admin.game.gift_codes.create', `code:${code}`, ip, {rewards, max_uses: maxUses, per_user_limit: perUser, expires_at: expiresAt});
      return giftCodeView(q.giftCodeOne.get(code));
    });
  }
  function giftCodesList(admin, query = {}, ip = '') {
    const {limit, offset} = pageParams(query);
    const where = [], params = [];
    const status = query.status == null ? null : String(query.status);
    if (status === 'invalidated') where.push("status='invalidated'");
    else if (status === 'expired') { where.push("status='active' AND expires_at IS NOT NULL AND expires_at<=?"); params.push(now()); }
    else if (status === 'active') { where.push("status='active' AND (expires_at IS NULL OR expires_at>?)"); params.push(now()); }
    else if (status != null) fail(400, 'BAD_PARAM', 'status 只能是 active/invalidated/expired');
    if (query.q) { where.push('code LIKE ?'); params.push(`%${String(query.q).trim()}%`); }
    if (query.redeemed_by != null && query.redeemed_by !== '') { where.push('EXISTS (SELECT 1 FROM game_gift_redemptions WHERE code=game_gift_codes.code AND user_id=?)'); params.push(Number(query.redeemed_by)); }
    if (query.created_by != null && query.created_by !== '') { where.push('created_by=?'); params.push(Number(query.created_by)); }
    if (query.from != null) { where.push('created_at>=?'); params.push(Number(query.from)); }
    if (query.to != null) { where.push('created_at<=?'); params.push(Number(query.to)); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    if (query.format === 'csv') {
      const all = db.prepare(`SELECT * FROM game_gift_codes ${w} ORDER BY created_at DESC, code DESC LIMIT 10000`).all(...params);
      const head = ['code', 'rewards', 'max_uses', 'used_count', 'per_user_limit', 'expires_at', 'status', 'note', 'created_by', 'created_at'];
      const lines = [head.join(',')];
      for (const r of all) lines.push([r.code, r.rewards_json, r.max_uses, r.used_count, r.per_user_limit, r.expires_at, giftCodeStatus(r), r.note, r.created_by, r.created_at].map(csvCell).join(','));
      if (audit) audit(admin.id, 'admin.game.gift_codes.export', 'gift_codes', ip, {count: all.length});
      return {format: 'csv', filename: `gift-codes-${dayKey(now())}.csv`, csv: lines.join('\n'), count: all.length};
    }
    const total = db.prepare(`SELECT COUNT(*) AS n FROM game_gift_codes ${w}`).get(...params).n;
    const rows = db.prepare(`SELECT * FROM game_gift_codes ${w} ORDER BY created_at DESC, code DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
    return {codes: rows.map(giftCodeView), total, limit, offset};
  }
  function giftCodeDetail(admin, code, query = {}) {
    const row = q.giftCodeOne.get(String(code).toUpperCase());
    if (!row) fail(404, 'CODE_NOT_FOUND', '礼包码不存在');
    const {limit, offset} = pageParams(query);
    const total = q.giftClaimsCount.get(row.code).n;
    const claims = q.giftClaims.all(row.code, limit, offset).map(r => ({user_id: r.user_id, nickname: r.nickname, claimed_at: r.claimed_at, channel: r.channel}));
    return {...giftCodeView(row), claims, claims_total: total};
  }
  function giftCodeInvalidate(admin, code, b = {}, ip = '') {
    const idemKey = reqIdem(b);
    const c = String(code).toUpperCase();
    return writeOp(admin.id, idemKey, () => {
      const row = q.giftCodeOne.get(c);
      if (!row) fail(404, 'CODE_NOT_FOUND', '礼包码不存在');
      if (row.status === 'invalidated') return {code: row.code, status: 'invalidated', invalidated_at: row.invalidated_at, idempotent: true};
      const t = now();
      q.updGiftCodeInvalidate.run(t, c);
      if (audit) audit(admin.id, 'admin.game.gift_codes.invalidate', `code:${c}`, ip, {});
      return {code: c, status: 'invalidated', invalidated_at: t};
    }, () => {
      const row = q.giftCodeOne.get(c);
      return {code: c, status: row ? row.status : 'invalidated', invalidated_at: row ? row.invalidated_at : null, idempotent: true};
    });
  }

  return {
    profile, state, backpack, levels, levelsPress, autoRdSwitch, bossGet, bossAttack, bossEnter, factoryBoss, factoryDuel, factoryState, factoryRecruit, factoryTrain, factoryInspire, warChallenge, warChallengeCard, warRank, warSkillUpgrade, bondRead, bondUpgrade, identityLevelUp, examsList, examTake, mall, mallUpgrade, collect, shopUpgrade, shopUnlock, staffAssign, staffStarup, staffSkillUpgrade, staffDraw, talentLevelUp, fragmentSynthesize,
    minigameStart, minigameFinish, eventTrigger, eventResolve, taskClaim, store, storeBuy,
    openBlindbox, gachaDraw, street, streetSettings, giftRedeem, setAvatar, createCharacter, vbGrant, records, ledger, shopRestock, settlementRead, shopSell, staffResume, shopExpandRead, shopExpand,
    touchOnline,
    settleIncome,
    leaderboard, leaderboardRound, mailRead, mailClaim, leaderboardStartRound,
    seriesList, seriesExchange, seriesEventClaim, activityChestClaim, cardsExchange, seriesEventAdmin, seriesEventsList,
    growthFundGet, growthFundBuy, growthFundClaim, levelGiftGet, levelGiftClaim,
    cardSynthesize, cardBreakdown, exchangeList,
    film, filmShoot, filmPromote, filmDeptRead, filmDeptPromote, filmSlotsRead, filmSlotsUnlock, filmCastRead, artistPerfume, artistCharmPoint, artistCheer, staffAptitudeExp, itemUse,
  popularityGet, popularityPromo, popularityEvent, popularityGift, popularityTravel, popularityMeet, popularityLike,
  outfitGet, outfitBuy, outfitEquip, outfitUnequip, outfitStarUp,
  roomsGet, roomsUpgrade, roomsSpecialTrain, roomsSpecialTrainClaim, trainingRoomBonusPct, grantTrainingReputation, // 第三批 Q4 三个房间
  techGet, techUpgrade, techReset,
  factoryRdGet, factoryRdAssign, factoryRdResearch,
    travelGet, travelGo, travelConfirm, travelDiscard,
    guild, guildLeaderboard, guildCreate, guildJoin, guildApply, guildLeave, guildKick, guildTransfer, guildPromote,
    guildUpdate, guildDissolve, guildTaskClaim, guildContribute, guildShopBuy, guildChat, guildAnnounce,
    guildManagers, settleGuildRanking,
    banquet, banquetHost, banquetGift, banquetShopBuy, banquetSynthesize,
    roundsList, roundsDetail, roundsSettle, grantsList, rewardsRead, rewardsWrite, dashboard,
    configRead, configWrite, grantItems, adminMailSend,
    announcementCreate, announcementUpdate, announcementRetract, announcementsList, announcementsPlayer,
    playersList, playersDetail, playerBan, playerUnban, aiAccounts, adminLogs, checkBan,
    giftCodeCreate, giftCodesList, giftCodeDetail, giftCodeInvalidate,
    _sessions: sessions, _config: CFG,
  };
}
