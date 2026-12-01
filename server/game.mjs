// 时尚都市 · 后端接口组（策划书 V1.3 §9.2，最终契约 V1.3；V1.4 续接 #18–#21）
// 玩家端 25 个接口（#1–#18 + #20 排行榜 + #20b 轮次状态 + #21 邮件读/领奖 + #28–#31 系列）+ 管理端 3 个（vb-grant、排行榜开轮、系列活动管理）。
// 零依赖，只用 node:sqlite + node:crypto。
// 约定：钞票金额为数值（REAL 列，阶段 1 仍为整数值）；VB/钻石为整数；时间一律服务器毫秒时间戳；货币增减只在服务端事务里完成并写 game_ledger；
// 玩家端任何路径不得使 vb / diamond 增加（服务端断言，见 applyDelta）；写接口全带 idem_key 幂等。
import {randomUUID, randomInt} from 'node:crypto';
import {ApiError} from './errors.mjs';
import {GAME_CONFIG as CFG} from './game-config.mjs';

const fail = (status, code, message) => { throw new ApiError(status, code, message); };
const isInt = v => Number.isInteger(v);
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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

  const q = {
    profile: db.prepare('SELECT * FROM game_profiles WHERE user_id=?'),
    insProfile: db.prepare('INSERT INTO game_profiles(user_id,level,exp,cash,diamond,vb,reputation_total,reputation_avail,outfit_id,monthly_expires_at,yearly_expires_at,music_on,sfx_on,last_seen_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'),
    updProfile: db.prepare('UPDATE game_profiles SET level=?,exp=?,cash=?,diamond=?,vb=?,reputation_total=?,reputation_avail=?,monthly_expires_at=?,yearly_expires_at=?,last_seen_at=? WHERE user_id=?'),
    updCardMonthly: db.prepare('UPDATE game_profiles SET monthly_expires_at=? WHERE user_id=?'),
    updCardYearly: db.prepare('UPDATE game_profiles SET yearly_expires_at=? WHERE user_id=?'),
    updCash: db.prepare('UPDATE game_profiles SET cash=? WHERE user_id=?'),
    addEarned: db.prepare('UPDATE game_profiles SET total_earned=total_earned+? WHERE user_id=?'),
    userExists: db.prepare('SELECT id FROM users WHERE id=?'),
    shops: db.prepare('SELECT * FROM game_shops WHERE user_id=? ORDER BY shop_key'),
    shop: db.prepare('SELECT * FROM game_shops WHERE user_id=? AND shop_key=?'),
    insShop: db.prepare('INSERT INTO game_shops(user_id,shop_key,level,unlocked_at,accrued_cash,accrued_updated_at) VALUES(?,?,?,?,?,?)'),
    updShop: db.prepare('UPDATE game_shops SET level=?,accrued_cash=?,accrued_updated_at=? WHERE user_id=? AND shop_key=?'),
    items: db.prepare('SELECT * FROM game_shop_items WHERE user_id=?'),
    item: db.prepare('SELECT * FROM game_shop_items WHERE user_id=? AND shop_key=? AND item_key=?'),
    upsertItem: db.prepare('INSERT INTO game_shop_items(user_id,shop_key,item_key,level) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key,item_key) DO UPDATE SET level=excluded.level'),
    staff: db.prepare('SELECT * FROM game_staff WHERE user_id=? ORDER BY obtained_at'),
    staffOne: db.prepare('SELECT * FROM game_staff WHERE user_id=? AND staff_key=?'),
    insStaff: db.prepare('INSERT INTO game_staff(user_id,staff_key,star,assigned_shop_key,obtained_at,obtained_via) VALUES(?,?,?,?,?,?)'),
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
    insRecord: db.prepare('INSERT INTO game_minigame_records(user_id,game_key,score,stars,cash_earned,played_at) VALUES(?,?,?,?,?,?)'),
    bestScore: db.prepare('SELECT score, stars FROM game_minigame_records WHERE user_id=? AND game_key=? ORDER BY score DESC LIMIT 1'),
    todayCount: db.prepare('SELECT COUNT(*) AS n FROM game_minigame_records WHERE user_id=? AND game_key=? AND played_at>=?'),
    totals: db.prepare('SELECT COUNT(*) AS games, COALESCE(SUM(cash_earned),0) AS cash FROM game_minigame_records WHERE user_id=?'),
    pendingEvent: db.prepare("SELECT * FROM game_events WHERE user_id=? AND status='pending' ORDER BY created_at DESC LIMIT 1"),
    eventById: db.prepare('SELECT * FROM game_events WHERE id=? AND user_id=?'),
    lastEvent: db.prepare('SELECT * FROM game_events WHERE user_id=? ORDER BY created_at DESC LIMIT 1'),
    eventsToday: db.prepare('SELECT event_key, COUNT(*) AS n FROM game_events WHERE user_id=? AND created_at>=? GROUP BY event_key'),
    eventsWeek: db.prepare('SELECT event_key, COUNT(*) AS n FROM game_events WHERE user_id=? AND created_at>=? GROUP BY event_key'),
    insEvent: db.prepare("INSERT INTO game_events(user_id,event_key,status,created_at,resolved_at,reward_json) VALUES(?,?,'pending',?,NULL,'{}')"),
    updEvent: db.prepare("UPDATE game_events SET status='resolved',resolved_at=?,reward_json=? WHERE id=?"),
    ledgerByIdem: db.prepare('SELECT * FROM game_ledger WHERE idem_key=? AND user_id=?'),
    insLedger: db.prepare('INSERT INTO game_ledger(user_id,delta_cash,delta_diamond,delta_vb,delta_reputation,reason,ref_id,idem_key,created_at) VALUES(?,?,?,?,?,?,?,?,?)'),
    cashEarnedTotal: db.prepare('SELECT COALESCE(SUM(delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND delta_cash>0'),
    shopsMaxed: db.prepare('SELECT COUNT(*) AS n FROM game_shops WHERE user_id=? AND level>=?'),
    staffCount: db.prepare('SELECT COUNT(*) AS n FROM game_staff WHERE user_id=?'),
    blindboxAll: db.prepare('SELECT * FROM game_blindbox_items WHERE user_id=? ORDER BY obtained_at'),
    blindboxOne: db.prepare('SELECT * FROM game_blindbox_items WHERE user_id=? AND item_key=?'),
    insBlindbox: db.prepare('INSERT OR IGNORE INTO game_blindbox_items(user_id,item_key,obtained_at) VALUES(?,?,?)'),
    // V1.4：货架 / 加速卡 / 商场 / 每日结算
    stockOne: db.prepare('SELECT * FROM game_shop_stock WHERE user_id=? AND shop_key=?'),
    upsertStock: db.prepare('INSERT INTO game_shop_stock(user_id,shop_key,stock_hours,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,shop_key) DO UPDATE SET stock_hours=excluded.stock_hours, updated_at=excluded.updated_at'),
    delStock: db.prepare('DELETE FROM game_shop_stock WHERE user_id=? AND shop_key=?'),
    updRestock: db.prepare('UPDATE game_profiles SET restock_left=?, restock_recover_at=?, restock_day=? WHERE user_id=?'),
    updAutoRestock: db.prepare('UPDATE game_profiles SET auto_restock_on=?, auto_restock_at=? WHERE user_id=?'),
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
    incomeByShopDay: db.prepare("SELECT ref_id AS shop_key, SUM(delta_cash) AS n FROM game_ledger WHERE user_id=? AND reason IN ('collect','offline') AND delta_cash>0 AND created_at>=? AND created_at<? GROUP BY ref_id"),
    incomeTotalDay: db.prepare("SELECT COALESCE(SUM(delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND reason IN ('collect','offline','minigame','event','task_claim') AND delta_cash>0 AND created_at>=? AND created_at<?"),
    restockCostDay: db.prepare("SELECT COALESCE(SUM(-delta_cash),0) AS n FROM game_ledger WHERE user_id=? AND reason='restock' AND delta_cash<0 AND created_at>=? AND created_at<?"),
    delShop: db.prepare('DELETE FROM game_shops WHERE user_id=? AND shop_key=?'),
    delShopItems: db.prepare('DELETE FROM game_shop_items WHERE user_id=? AND shop_key=?'),
    unassignShopStaff: db.prepare('UPDATE game_staff SET assigned_shop_key=NULL, assigned_at=NULL WHERE user_id=? AND assigned_shop_key=?'),
    addShopSpent: db.prepare('UPDATE game_shops SET total_upgrade_spent=total_upgrade_spent+? WHERE user_id=? AND shop_key=?'),
    updStaffAssign: db.prepare('UPDATE game_staff SET star=?,assigned_shop_key=?,assigned_at=? WHERE user_id=? AND staff_key=?'),
    updStaffLeave: db.prepare('UPDATE game_staff SET on_leave=?,leave_wage=? WHERE user_id=? AND staff_key=?'),
    updStaffDispatch: db.prepare('UPDATE game_staff SET dispatch_level=? WHERE user_id=? AND staff_key=?'),
    // §E3 排行榜 + 邮件（契约 V1.4 §A2/§A3）
    mailAll: db.prepare('SELECT * FROM game_mail WHERE user_id=? ORDER BY created_at DESC, id DESC'),
    mailOne: db.prepare('SELECT * FROM game_mail WHERE id=? AND user_id=?'),
    insMail: db.prepare('INSERT INTO game_mail(user_id,title,body,reward_json,created_at) VALUES(?,?,?,?,?)'),
    updMailClaim: db.prepare('UPDATE game_mail SET claimed_at=? WHERE id=?'),
    roundActive: db.prepare("SELECT * FROM game_leaderboard_rounds WHERE status='active' ORDER BY ends_at ASC LIMIT 1"),
    insRound: db.prepare("INSERT INTO game_leaderboard_rounds(boards,starts_at,ends_at,status,created_by,created_at) VALUES(?,?,?,'active',?,?)"),
    updRoundSettled: db.prepare("UPDATE game_leaderboard_rounds SET status='settled', settled_at=? WHERE id=? AND status='active'"),
    titleOne: db.prepare('SELECT * FROM game_titles WHERE user_id=? AND title=?'),
    upsertTitle: db.prepare('INSERT INTO game_titles(user_id,title,expires_at) VALUES(?,?,?) ON CONFLICT(user_id,title) DO UPDATE SET expires_at=excluded.expires_at'),
    delTitle: db.prepare('DELETE FROM game_titles WHERE user_id=? AND title=?'),
    delMaterial: db.prepare('DELETE FROM game_materials WHERE user_id=? AND material_key=?'),
    // 排行榜聚合：昵称（profiles.display_name 优先，缺省用 users.username）与 VEXO 双向好友/拉黑
    nicknameAll: db.prepare("SELECT u.id AS user_id, COALESCE(NULLIF(p.display_name, ''), u.username) AS nickname FROM users u LEFT JOIN profiles p ON p.user_id=u.id"),
    friendIds: db.prepare("SELECT CASE WHEN user_lo=? THEN user_hi ELSE user_lo END AS fid FROM friendships WHERE status='accepted' AND (user_lo=? OR user_hi=?)"),
    blockIds: db.prepare('SELECT CASE WHEN blocker_id=? THEN blocked_id ELSE blocker_id END AS bid FROM blocks WHERE blocker_id=? OR blocked_id=?'),
    // TEST-005：人气不再读 game_mall.popularity——该列插入写 0 后无任何路径更新，榜上恒 0。
    // 人气实时算，口径 = 商场等级提案 §二：Σ店等级×2000 + 人才数×5000 + 艺人总魅力。
    boardMallAll: db.prepare('SELECT p.user_id, COALESCE(m.mall_level,1) AS mall_level, (SELECT COALESCE(SUM(level),0)*2000 FROM game_shops WHERE user_id=p.user_id) + (SELECT COUNT(*)*5000 FROM game_staff WHERE user_id=p.user_id) + (SELECT COALESCE(SUM(charm),0) FROM game_artists WHERE user_id=p.user_id) AS popularity, p.cash + COALESCE(s.spent,0) AS assets FROM game_profiles p LEFT JOIN game_mall m ON m.user_id=p.user_id LEFT JOIN (SELECT user_id, COALESCE(SUM(total_upgrade_spent),0) AS spent FROM game_shops GROUP BY user_id) s ON s.user_id=p.user_id'),
    profileIds: db.prepare('SELECT user_id FROM game_profiles'),
    // 系列系统 V1.5（#28–#31）：碎片数以 game_materials 为准，game_series 只记卡/集齐/加成旗标
    seriesOne: db.prepare('SELECT * FROM game_series WHERE user_id=? AND series_id=?'),
    seriesCompleted: db.prepare('SELECT series_id FROM game_series WHERE user_id=? AND completed=1'),
    markSeriesComplete: db.prepare('INSERT INTO game_series(user_id,series_id,fragments,card_obtained,completed,bonus_active,updated_at) VALUES(?,?,0,0,1,1,?) ON CONFLICT(user_id,series_id) DO UPDATE SET completed=1, bonus_active=1, updated_at=excluded.updated_at'),
    markSeriesCard: db.prepare('INSERT INTO game_series(user_id,series_id,fragments,card_obtained,completed,bonus_active,updated_at) VALUES(?,?,0,1,1,1,?) ON CONFLICT(user_id,series_id) DO UPDATE SET card_obtained=1, completed=1, bonus_active=1, updated_at=excluded.updated_at'),
    eventOne: db.prepare('SELECT * FROM game_series_events WHERE series_id=?'),
    eventUpsert: db.prepare('INSERT INTO game_series_events(series_id,status,starts_at,ends_at,daily_cap,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(series_id) DO UPDATE SET status=excluded.status, starts_at=excluded.starts_at, ends_at=excluded.ends_at, daily_cap=excluded.daily_cap, updated_at=excluded.updated_at'),
    artistOne: db.prepare('SELECT * FROM game_artists WHERE user_id=? AND artist_key=?'),
    artistsAll: db.prepare('SELECT * FROM game_artists WHERE user_id=? ORDER BY obtained_at'),
    insArtist: db.prepare('INSERT INTO game_artists(user_id,artist_key,tier,charm,obtained_via,obtained_at) VALUES(?,?,?,?,?,?)'),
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

  // ---- 档案 ----
  // 新档种子（建档时一次写全）：档案 + 快餐店 + 开快餐店解锁的伙伴 + 40 个主线任务
  function seedNewProfile(userId, t) {
    q.insProfile.run(userId, 1, 0, CFG.initialCash, 0, 0, 0, 0, 'default', null, null, 1, 1, t, t);
    q.insShop.run(userId, 'fastfood', 1, t, CFG.initialAccruedCash, t);
    for (const def of CFG.staff.filter(s => s.unlock === 'shop' && s.shop === 'fastfood')) {
      q.insStaff.run(userId, def.key, 1, null, t, 'shop_unlock');
    }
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
    const base = [...CFG.mainTasks, ...CFG.dailyTasks].find(t => t.key === key);
    if (base) return base;
    if (key === 'daily_chest' && userId) {
      const p = q.profile.get(userId);
      if (!p) return {};
      const count = CFG.chestBaseMaterials * (activeCards(p).yearly ? 2 : 1);
      return {key: 'daily_chest', title: '每日宝箱', reward: {materials: {random_material: count}}};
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
    // 身份等级每次读档都按（阅历，累计收入）双门槛刷新，收入补够时当场升级
    withTx(() => { ensureDailyTasks(userId); runDailySettlement(userId); maybeAutoRestock(userId); refreshIdentity(userId); });
    return q.profile.get(userId);
  }
  // ---- V1.4 帮手：货架 / 加速卡 / 商场 / 进货次数 / 每日结算 ----
  const staffDef = key => CFG.staff.find(x => x.key === key);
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
  function incomeMult(userId, t = now()) {
    return activeBoost(userId, 'income_x2', t) ? 2 : 1;
  }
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
    reputation_total: p.reputation_total, reputation_avail: p.reputation_avail,
    outfit_id: p.outfit_id, cards: cardsOf(p),
    music_on: !!p.music_on, sfx_on: !!p.sfx_on, last_seen_at: p.last_seen_at,
  });
  const balancesOf = p => ({cash: p.cash, diamond: p.diamond, vb: p.vb});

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
  // 设备加成（每级 +20%/3）+ 派工加成（资质 × 星级 × 0.02%，对口全额/不对口一半；休假伙伴不加成）。
  // 每日收益加成上限（资质 × 星级 × 店等级 × 1,000 钞票/天）按费率折算进 eps：上限 ÷ 86400 秒，卖满 24 小时恰好触顶。
  // 年卡离线 +20% 与收益 ×2 都不进这个池：离线结算时单独乘系数，见 settleOffline；进货成本按本函数的基础收益算（OQ-16）。
  function epsOf(shopRow, itemsByShop, staffByShop, completedSeries) {
    const cfg = CFG.shops[shopRow.shop_key];
    const base = cfg.baseCashPerMin * growthMultiplier(shopRow.level) / 60;
    const itemLv = (itemsByShop[shopRow.shop_key] || []).reduce((s, r) => s + r.level, 0);
    let bonus = itemLv * CFG.itemBonusPerLevel;
    const assigned = (staffByShop[shopRow.shop_key] || []).filter(s => !s.on_leave);
    for (const s of assigned) {
      const def = CFG.staff.find(x => x.key === s.staff_key);
      if (!def) continue;
      const t = CFG.talentTiers[def.tier];
      if (!t) continue;
      const match = def.shop === shopRow.shop_key;
      const frac = t.aptitude * s.star * (match ? CFG.staffBonusRate : CFG.staffBonusMismatchRate);
      const capRate = (t.aptitude * s.star * shopRow.level * 1000) / 86400;
      // 系列集齐加成（系列 V1.2 §五）：该系集齐后，该系每人专精加成 ×(1+seriesBonusRate)，进 +300% 池
      const seriesMult = def.series && completedSeries && completedSeries.has(def.series) ? 1 + CFG.seriesBonusRate : 1;
      bonus += Math.min(frac, capRate / base) * seriesMult;
    }
    bonus = Math.min(bonus, CFG.bonusCap);
    return base * (1 + bonus);
  }
  function loadEconomy(userId) {
    const shops = q.shops.all(userId);
    const itemsByShop = {};
    for (const r of q.items.all(userId)) (itemsByShop[r.shop_key] = itemsByShop[r.shop_key] || []).push(r);
    const staffByShop = {};
    for (const r of q.staff.all(userId)) {
      if (r.assigned_shop_key) (staffByShop[r.assigned_shop_key] = staffByShop[r.assigned_shop_key] || []).push(r);
    }
    const completedSeries = new Set(q.seriesCompleted.all(userId).map(r => r.series_id));
    const epsByShop = shops.map(s => ({shop_key: s.shop_key, eps: epsOf(s, itemsByShop, staffByShop, completedSeries)}));
    return {shops, epsByShop, epsTotal: epsByShop.reduce((a, b) => a + b.eps, 0)};
  }
  // 卡特权读取：双卡并行，各取生效卡里最大的（离线上限 / 双倍次数 / 气泡上限均取两卡中高的）。
  // 未配置或无卡时回落到基础值。离线 +20% 不走这里（它是离线结算时单独乘的系数，见 settleOffline）。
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
  // 收益 ×2 生效时按双倍累积；进货框架店按货架余量卖（余量是还能卖几小时，空了这段时间不产；其余店常满）。
  function accrueShops(userId) {
    const {shops, epsByShop} = loadEconomy(userId);
    const t = now();
    const epsMap = Object.fromEntries(epsByShop.map(e => [e.shop_key, e.eps]));
    const mult = incomeMult(userId, t);
    for (const s of shops) {
      const elapsed = Math.max(0, (t - s.accrued_updated_at) / 1000);
      if (elapsed <= 0) continue;
      let sellSec = elapsed;
      if (CFG.stockFrameworkShops.includes(s.shop_key)) {
        const stock = getStock(userId, s.shop_key);
        sellSec = Math.min(elapsed, stock.stock_hours * 3600);
        if (sellSec > 0) setStock(userId, s.shop_key, stock.stock_hours - sellSec / 3600, t);
      }
      const eps = epsMap[s.shop_key] * mult;
      const add = Math.floor(eps * sellSec);
      const cap = Math.floor(eps * cardPerk(userId, 'bubbleCapHours', CFG.bubbleCapHours) * 3600);
      q.updShop.run(s.level, Math.min(s.accrued_cash + add, cap), t, userId, s.shop_key);
    }
  }
  // 离线结算（契约 V1.3 §3.2：分段算）。只在 profile() 触发；以服务器时间为准。
  // 双卡分段：离线窗口 [last_seen_at, now] 按两张卡的过期时刻切分；每段按段内生效卡取上限
  // （年卡 24h > 月卡 12h > 无卡 6h）。年卡离线 +20% 不进店铺每秒收益：每段收益 = 段内时长 × eps × 离线系数，
  // 离线系数 = 1 + 月卡加成 + 年卡加成（卡方案 V1.1 §3；当前月卡 0、年卡 +20%，双卡同开仍 +20%）。
  function settleOffline(p) {
    const t0 = p.last_seen_at, t1 = now();
    const empty = {hours_settled: 0, cash: 0, segments: [], per_shop: []};
    if (t1 <= t0) return empty;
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
    const epsFor = shopKey => econ.epsByShop.find(e => e.shop_key === shopKey)?.eps || 0;
    // 收益 ×2 加速卡：只对与卡有效期重叠的离线时段双倍（OQ-16：与年卡 +20% 叠乘 ×2.4）。
    // 进货框架店：离线可卖秒数不超货架余量（stock_hours × 3600），卖掉的部分从货架扣。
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
    const perShop = econ.epsByShop.map(({shop_key}) => {
      // 每家店先把各段精确收益加总再取整（一段一取整会在毫秒边界丢 1 钞票）
      let exact = 0, settledSec = 0;
      const stockCapSec = isStockShop(shop_key) ? getStock(p.user_id, shop_key).stock_hours * 3600 : Infinity;
      segments.forEach((s, i) => {
        const segSec = Math.min(s.seconds, s.capSec);
        const take = Math.min(segSec, Math.max(0, stockCapSec - settledSec));
        if (take <= 0) return;
        const overlap = x2OverlapSec(s.startMs, s.startMs + take * 1000);
        const c = take * epsFor(shop_key) * s.mult + overlap * epsFor(shop_key) * s.mult;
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
    const totalCash = perShop.reduce((a, b) => a + b.cash, 0);
    const detail = {
      hours_settled: Math.round(segments.reduce((a, s) => a + Math.min(s.seconds, s.capSec), 0) / 3600 * 100) / 100,
      cash: totalCash,
      segments: segments.map((s, i) => ({segment: s.segment, hours_settled: Math.round(Math.min(s.seconds, s.capSec) / 3600 * 100) / 100, cash: Math.floor(segCash[i])})),
      per_shop: perShop,
    };
    // 入账 + 更新 last_seen_at；各店气泡计时重置到 t1（离线窗口已按离线钞票结算，不再重复计入气泡）
    const np = {...p, cash: p.cash + totalCash, last_seen_at: t1};
    q.updProfile.run(np.level, np.exp, np.cash, np.diamond, np.vb, np.reputation_total, np.reputation_avail, np.monthly_expires_at, np.yearly_expires_at, t1, p.user_id);
    for (const s of q.shops.all(p.user_id)) q.updShop.run(s.level, s.accrued_cash, t1, p.user_id, s.shop_key);
    if (totalCash > 0) q.insLedger.run(p.user_id, totalCash, 0, 0, 0, 'offline', null, `offline:${p.user_id}:${t0}`, t1);
    if (totalCash > 0) addEarned(p.user_id, totalCash);
    return detail;
  }

  // ---- 货币 / 材料 / 经验 ----
  // 任何增减都在调用方事务内完成并写流水。铁律：非管理端调用时 vb / diamond 增量必须 <= 0。
  function applyDelta(p, d, reason, refId, idemKey, {admin = false} = {}) {
    const dg = d.cash || 0, dd = d.diamond || 0, dv = d.vb || 0, dr = d.reputation || 0;
    if (!admin && (dv > 0 || dd > 0)) fail(403, 'GAME_CURRENCY_FORBIDDEN', '玩家端接口不能增加 VB 或钻石');
    const ng = p.cash + dg, nd = p.diamond + dd, nv = p.vb + dv;
    const nt = p.reputation_total + dr, na = p.reputation_avail + dr;
    if (ng < 0) fail(400, 'INSUFFICIENT_CASH', '钞票不足');
    if (nd < 0) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
    if (nv < 0) fail(400, 'INSUFFICIENT_VB', 'VB 不足');
    if (na < 0) fail(400, 'INSUFFICIENT_REPUTATION', '口碑不足');
    q.updProfile.run(p.level, p.exp, ng, nd, nv, nt, na, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, p.user_id);
    q.insLedger.run(p.user_id, dg, dd, dv, dr, reason, refId || null, idemKey, now());
    return {...p, cash: ng, diamond: nd, vb: nv, reputation_total: nt, reputation_avail: na};
  }
  // 无货币变动的写操作也记一行零流水，作用是持久化幂等键（writeOp 靠它识别重放）。
  function recordLedger(userId, reason, refId, idemKey) {
    q.insLedger.run(userId, 0, 0, 0, 0, reason, refId || null, idemKey, now());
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
  // 升级费用：升到 level 级那一级的单级费用（expSegments 段价）。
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
  // 赚速门（表②，用户 2026-12-02 认，100% 口径）：升到 L 级的门槛 = (10/60) × 1.1^(L−2) × shops(L−1)。
  // shops(L) = 身份 L 级时已解锁店数（identityShopUnlockLevels 梯子）。门按公式精确值算；
  // income_threshold_next 给前端的是 2 位小数显示值（与表②全表一致，测试逐行核对过）。
  function shopsAtLevel(level) {
    let n = 0;
    for (const u of CFG.identityShopUnlockLevels) if (u <= level) n++;
    return n;
  }
  function rateThreshold(level) {
    if (level < 2 || level > CFG.maxLevel) return null;
    return (10 / 60) * Math.pow(1.1, level - 2) * shopsAtLevel(level - 1);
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
  function computeLevelUp(userId, currentLevel, exp) {
    let level = currentLevel, remaining = exp;
    const eps = loadEconomy(userId).epsTotal; // 升级期间赚速不变，一次算好
    while (level < CFG.maxLevel) {
      const cost = levelCost(level + 1);
      if (remaining < cost) break;
      if (eps + 1e-9 < rateThreshold(level + 1)) break; // 赚速不够：停住，阅历不扣
      remaining -= cost;
      level++;
      const title = CFG.identityThresholds.titles[level];
      if (title) grantTitle(userId, title);
      const outfit = CFG.identityThresholds.outfits[level];
      if (outfit) addMaterial(userId, `outfit:${outfit}`, 1);
    }
    return {level, exp: remaining};
  }
  function refreshIdentity(userId) {
    const p = q.profile.get(userId);
    if (!p) return null;
    const res = computeLevelUp(userId, p.level, p.exp);
    if (res.level !== p.level || res.exp !== p.exp) {
      q.updProfile.run(res.level, res.exp, p.cash, p.diamond, p.vb, p.reputation_total, p.reputation_avail, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, userId);
      return q.profile.get(userId);
    }
    return p;
  }
  // 累计收入（只记数：收钱 + 离线 + 小游戏 + 事件 + 任务的正向钞票；卖店/结算不计）。
  // 收入门是赚速门（用户 2026-12-01 23:24 定；表② 2026-12-02 落地，见 computeLevelUp）——入账不触发升级，只累计 total_earned。
  function addEarned(userId, amount) {
    if (!amount || amount <= 0) return;
    q.addEarned.run(amount, userId);
  }
  function grantExp(p, amount) {
    const res = computeLevelUp(p.user_id, p.level, p.exp + amount);
    q.updProfile.run(res.level, res.exp, p.cash, p.diamond, p.vb, p.reputation_total, p.reputation_avail, p.monthly_expires_at, p.yearly_expires_at, p.last_seen_at, p.user_id);
    return {...p, level: res.level, exp: res.exp};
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
      else if (tg.type === 'minigame_stars') progress = (q.bestScore.get(userId, tg.game_key) || {stars: 0}).stars;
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
  function profile(user) {
    return withTx(() => {
      const p = ensureProfile(user.id);
      const offline = settleOffline(p);
      maybeGenerateEvent(user.id);
      const st = restockState(user.id);
      const lastSet = q.settlementsAll.all(user.id)[0];
      const fresh = q.profile.get(user.id);
      return {
        ...pubProfile(fresh), offline,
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

  function state(user) {
    return withTx(() => {
      ensureProfile(user.id);
      accrueShops(user.id);
      const {epsByShop} = loadEconomy(user.id);
      const epsMap = Object.fromEntries(epsByShop.map(e => [e.shop_key, e.eps]));
      const shops = q.shops.all(user.id).map(s => ({
        shop_key: s.shop_key, name: CFG.shops[s.shop_key].name, floor: CFG.shops[s.shop_key].floor,
        level: s.level, unlocked_at: s.unlocked_at, accrued_cash: s.accrued_cash, eps_per_sec: epsMap[s.shop_key],
        // 进货框架店才有货架：余量是还能卖几小时（0–12），其余店常满为 null
        stock_hours: isStockShop(s.shop_key) ? getStock(user.id, s.shop_key).stock_hours : null,
        stock_pct: isStockShop(s.shop_key) ? Math.round(getStock(user.id, s.shop_key).stock_hours / CFG.shelfFullHours * 100) : null,
      }));
      const shop_items = q.items.all(user.id).map(r => ({shop_key: r.shop_key, item_key: r.item_key, level: r.level}));
      const staff = q.staff.all(user.id).map(r => {
        const def = CFG.staff.find(x => x.key === r.staff_key) || {};
        const t = def.tier ? CFG.talentTiers[def.tier] : null;
        return {
          staff_key: r.staff_key, name: def.name || r.staff_key, shop: def.shop || null, specialty: def.specialty || null,
          domain: def.domain || null, tier: def.tier || null, tier_name: t ? t.name : null,
          aptitude: t ? t.aptitude : null, wage_coef: t ? t.wageCoef : null,
          star: r.star, assigned_shop_key: r.assigned_shop_key, obtained_via: r.obtained_via,
          dispatch_level: r.dispatch_level || 0,
          sales_ability: CFG.salesAbilityBase + (r.dispatch_level || 0) * CFG.salesAbilityPerLevel,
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
      return {shops, shop_items, staff, materials, tasks, blindbox_items, events_pending: pubEvent(q.pendingEvent.get(user.id)) ? [pubEvent(q.pendingEvent.get(user.id))] : [], restock: (() => { const st = restockState(user.id); return {left: st.left, recover_at: st.recoverAt, free_per_day: CFG.restockFreePerDay}; })(), boosts: activeBoosts(user.id)};
    });
  }

  // ---- 3. 收钱 ----
  function collect(user, b = {}) {
    const idemKey = reqIdem(b);
    const shopKey = b.shop_key ? String(b.shop_key) : 'all';
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      accrueShops(user.id);
      const targets = shopKey === 'all' ? q.shops.all(user.id) : [q.shop.get(user.id, shopKey)].filter(Boolean);
      if (!targets.length) fail(400, 'BAD_SHOP', '店铺不存在或未解锁');
      const t = now();
      let collected = 0;
      const perShop = targets.map(s => {
        collected += s.accrued_cash;
        q.updShop.run(s.level, 0, t, user.id, s.shop_key);
        return {shop_key: s.shop_key, cash: s.accrued_cash};
      });
      let p = q.profile.get(user.id);
      if (collected > 0) {
        p = applyDelta(p, {cash: collected}, 'collect', shopKey, idemKey);
        addEarned(user.id, collected);
        bumpDaily(user.id, 'collect_3');
      } else {
        recordLedger(user.id, 'collect', shopKey, idemKey);
      }
      maybeGenerateEvent(user.id);
      return {collected_cash: collected, per_shop: perShop, cash: p.cash};
    }, () => ({collected_cash: 0, per_shop: [], cash: q.profile.get(user.id).cash}));
  }

  // ---- 4. 升级店铺 / 设备 ----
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
        // 无上限：费用 = 当前每分钟收益（含设备/派工加成）× (5 + 0.05×当前等级) 分钟；
      // 费用按加成后实际收益定价，回本时间不受加成影响（用户 2026-12-01 03:36 已确认）
        const perMin = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === shopKey)?.eps || 0) * 60;
        const cost = Math.ceil(perMin * (CFG.shopUpgradeCostBaseMin + CFG.shopUpgradeCostPerLevelMin * shop.level));
        p = applyDelta(p, {cash: -cost}, 'upgrade', shopKey, idemKey);
        q.updShop.run(shop.level + 1, shop.accrued_cash, shop.accrued_updated_at, user.id, shopKey);
        q.addShopSpent.run(cost, user.id, shopKey); // 累计升级投入（OQ-14 清算/卖店变现基数）
        bumpDaily(user.id, 'upgrade_1');
        refreshMainTasks(user.id);
        return {shop_key: shopKey, target: 'shop', level: shop.level + 1, cash: p.cash};
      }
      const itemKey = reqStr(b, 'item_key');
      const idx = cfg.items.findIndex((_, i) => CFG.itemKey(i) === itemKey);
      if (idx < 0) fail(400, 'BAD_ITEM', '设备不存在');
      const row = q.item.get(user.id, shopKey, itemKey);
      const lv = row ? row.level : 0;
      if (lv >= CFG.itemMaxLevel) fail(400, 'ITEM_MAX_LEVEL', '设备已满级');
      const cost = Math.ceil(cfg.baseCashPerMin * 10 * (lv + 1));
      p = applyDelta(p, {cash: -cost}, 'upgrade', `${shopKey}:${itemKey}`, idemKey);
      q.upsertItem.run(user.id, shopKey, itemKey, lv + 1);
      q.addShopSpent.run(cost, user.id, shopKey); // 设备升级费也计入累计升级投入（OQ-14）
      bumpDaily(user.id, 'upgrade_1');
      return {shop_key: shopKey, target: 'item', item_key: itemKey, level: lv + 1, cash: p.cash};
    }, () => {
      const s = q.shop.get(user.id, shopKey);
      return {shop_key: shopKey, target, level: s ? s.level : 0, cash: q.profile.get(user.id).cash};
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
  // 派回同一家店保留派驻等级与 assigned_at；休假中的伙伴须先复工。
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
        if (row.on_leave) fail(400, 'STAFF_ON_LEAVE', '伙伴休假中，先复工再派工');
        const others = q.staffInShop.all(user.id, shopKey).filter(s => s.staff_key !== staffKey);
        if (others.length >= CFG.staffSlots) fail(400, 'SHOP_SLOTS_FULL', '该店派工位已满');
        const needLevel = CFG.slotUnlockLevels[others.length];
        if (p.level < needLevel) fail(400, 'SLOT_LOCKED', `第 ${others.length + 1} 个派工位在身份 ${needLevel} 级开放`);
        const sameShop = row.assigned_shop_key === shopKey;
        q.updStaffAssign.run(row.star, shopKey, sameShop ? row.assigned_at : now(), user.id, staffKey);
        if (!sameShop && row.dispatch_level) q.updStaffDispatch.run(0, user.id, staffKey);
      } else {
        q.updStaffAssign.run(row.star, null, null, user.id, staffKey);
      }
      recordLedger(user.id, 'staff_assign', `${staffKey}:${shopKey || ''}`, idemKey);
      bumpDaily(user.id, 'assign_1');
      const after = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, assigned_shop_key: shopKey, dispatch_level: after.dispatch_level || 0};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      return {staff_key: staffKey, assigned_shop_key: row ? row.assigned_shop_key : null, dispatch_level: row ? (row.dispatch_level || 0) : 0};
    });
  }

  // ---- 7. 伙伴升星（契约 V1.4 §C）：升星价 = 档位碎片 × 当前星（黑铁 10/星 … 皇冠 100/星）
  function staffStarup(user, b = {}) {
    const idemKey = reqIdem(b);
    const staffKey = reqStr(b, 'staff_key');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const row = q.staffOne.get(user.id, staffKey);
      if (!row) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      if (row.star >= CFG.starMax) fail(400, 'STAR_MAX', '伙伴已满星');
      const def = staffDef(staffKey);
      const t = def && tierDef(def.tier);
      if (!t) fail(400, 'STAFF_NOT_OWNED', '尚未拥有该伙伴');
      const cost = t.starupShards * row.star;
      addMaterial(user.id, 'star_shard', -cost);
      q.updStaff.run(row.star + 1, row.assigned_shop_key, user.id, staffKey);
      recordLedger(user.id, 'staff_starup', staffKey, idemKey);
      return {staff_key: staffKey, star: row.star + 1, tier: def.tier, tier_name: t.name};
    }, () => {
      const row = q.staffOne.get(user.id, staffKey);
      const def = staffDef(staffKey);
      const t = def && tierDef(def.tier);
      return {staff_key: staffKey, star: row ? row.star : 0, tier: def ? def.tier : null, tier_name: t ? t.name : null};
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
      sessions.set(sessionId, {userId: user.id, gameKey, shopKey, purpose: 'play', seed, createdAt: t, expiresAt: t + CFG.sessionTtlMs});
      const playedToday = q.todayCount.get(user.id, gameKey, shanghaiDayStart(t)).n;
      const doublePerDay = cardPerk(user.id, 'doublePerDay', CFG.doubleRewardPerDay);
      recordLedger(user.id, 'minigame_start', sessionId, idemKey);
      return {session_id: sessionId, seed, duration_sec: cfg.durationSec, double_reward_left: Math.max(0, doublePerDay - playedToday)};
    }, () => ({session_id: '', seed: 0, duration_sec: cfg.durationSec, double_reward_left: 0}));
  }

  // ---- 10. 交结算 ----
  function minigameFinish(user, b = {}) {
    const idemKey = reqIdem(b);
    const sessionId = reqStr(b, 'session_id', 128);
    const ops = b.ops_summary || {};
    const scoreClaim = b.score_claim;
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
      const playedToday = q.todayCount.get(user.id, s.gameKey, shanghaiDayStart(t)).n;
      const doubleReward = playedToday < cardPerk(user.id, 'doublePerDay', CFG.doubleRewardPerDay);
      const baseCash = Math.floor(computed / cfg.cashPerScore);
      const cashEarned = doubleReward ? baseCash * 2 : baseCash;
      const stars = computed >= cfg.starAt[3] ? 3 : computed >= cfg.starAt[2] ? 2 : computed >= cfg.starAt[1] ? 1 : 0;
      // 进货对局（#18 开局，purpose=restock）：星级→箱数，不发钞票/碎片、不吃双倍；
      // 按实际补进的小时数收费（基础每分钟收益 ×720×60%×补进小时/12），货架顶满 12h。
      if (s.purpose === 'restock') {
        const boxes = CFG.restockBoxesByStars[stars] ?? 1;
        const stock = getStock(user.id, s.shopKey);
        const hoursAdded = Math.min(CFG.shelfFullHours - stock.stock_hours, boxes * CFG.boxHours);
        const perMin = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === s.shopKey)?.eps || 0) * 60;
        const cost = Math.ceil(perMin * CFG.restockCostMin * CFG.restockCostRate * (hoursAdded / CFG.shelfFullHours));
        let p = applyDelta(p0, {cash: -cost}, 'restock', s.shopKey, idemKey);
        setStock(user.id, s.shopKey, stock.stock_hours + hoursAdded, t);
        q.insRecord.run(user.id, s.gameKey, computed, stars, 0, t);
        p = grantExp(p, cfg.expByStars[stars] ?? 0); // 阅历按星给（TEST-004：1★ 10 / 2★ 15 / 3★ 20 / 0★ 0）
        bumpDaily(user.id, 'minigame_2');
        refreshMainTasks(user.id);
        const after = getStock(user.id, s.shopKey);
        return {score: computed, stars, boxes_received: boxes, hours_added: hoursAdded, stock_hours: after.stock_hours, restock_cost: cost, cash: p.cash, exp: p.exp, level: p.level};
      }
      const repGain = stars * 5;
      const shards = CFG.minigameShards[stars];
      q.insRecord.run(user.id, s.gameKey, computed, stars, cashEarned, t);
      let p = applyDelta(p0, {cash: cashEarned, reputation: repGain}, 'minigame', sessionId, idemKey);
      addEarned(user.id, cashEarned);
      addMaterial(user.id, 'star_shard', shards);
      p = grantExp(p, cfg.expByStars[stars] ?? 0); // 阅历按星给（TEST-004：1★ 10 / 2★ 15 / 3★ 20 / 0★ 0）
      bumpDaily(user.id, 'minigame_2');
      refreshMainTasks(user.id);
      const best = q.bestScore.get(user.id, s.gameKey);
      return {score: computed, stars, cash_earned: cashEarned, reputation_gained: repGain, best_score: best ? best.score : computed, cash: p.cash, exp: p.exp, level: p.level, double_reward: doubleReward};
    }, () => {
      const p = q.profile.get(user.id);
      return {score: 0, stars: 0, cash_earned: 0, reputation_gained: 0, best_score: 0, cash: p.cash, exp: p.exp, level: p.level, double_reward: false};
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
      const isDaily = taskKey === 'card_daily' || taskKey === 'daily_chest' || CFG.dailyTasks.some(t => t.key === taskKey);
      const day = isDaily ? dayKey(now()) : 'main';
      const row = q.task.get(user.id, taskKey, day);
      if (!row) fail(404, 'TASK_NOT_FOUND', '任务不存在');
      if (row.status === 'claimed') fail(400, 'ALREADY_CLAIMED', '奖励已领取');
      if (row.status !== 'done') fail(400, 'TASK_NOT_DONE', '任务尚未完成');
      const def = taskDef(taskKey, user.id);
      const reward = def.reward || {};
      let p = p0;
      if (reward.cash || reward.reputation) p = applyDelta(p, {cash: reward.cash || 0, reputation: reward.reputation || 0}, 'task_claim', taskKey, idemKey);
      if (reward.cash) addEarned(user.id, reward.cash);
      else recordLedger(user.id, 'task_claim', taskKey, idemKey);
      if (reward.materials) grantMaterials(user.id, reward.materials);
      q.updTask.run(row.progress, 'claimed', user.id, taskKey, day);
      return {reward, cash: p.cash, diamond: p.diamond};
    }, () => {
      const p = q.profile.get(user.id);
      return {reward: {}, cash: p.cash, diamond: p.diamond};
    });
  }

  // ---- 14. 商店列表 ----
  function store(user) {
    const p = ensureProfile(user.id);
    return {
      balances: balancesOf(p),
      owned_cards: cardsOf(p),
      diamond_packs: CFG.diamondPacks.map(x => ({sku: x.sku, price_diamond: x.priceDiamond, contents: x.contents})),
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
    };
  }

  // ---- 15. 购买 ----
  function storeBuy(user, b = {}) {
    const idemKey = reqIdem(b);
    const sku = reqStr(b, 'sku');
    return writeOp(user.id, idemKey, () => {
      let p = ensureProfile(user.id);
      const pack = CFG.diamondPacks.find(x => x.sku === sku);
      if (pack) {
        if (!pack.contents) fail(409, 'STORE_CONTENT_TBD', '礼包内容待定，暂未上架');
        if (p.diamond < pack.priceDiamond) fail(400, 'INSUFFICIENT_DIAMOND', '钻石不足');
        const c = pack.contents;
        // 一次事务内同时完成扣钻石与发奖（钞票 / 口碑进同一笔流水）
        p = applyDelta(p, {diamond: -pack.priceDiamond, cash: c.cash || 0, reputation: c.reputation || 0}, 'store_buy', sku, idemKey);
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
      fail(404, 'BAD_SKU', '商品不存在');
    }, () => {
      const p = q.profile.get(user.id);
      return {sku, balances: balancesOf(p), cards: cardsOf(p), gift_staff: null, gift_star_shards: 0, boosts: activeBoosts(user.id)};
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
      p = applyDelta(p, d, currency === 'vb' ? 'vb_grant_official' : 'diamond_grant_official', `admin:${admin.id}`, idemKey, {admin: true});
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
      if (!isStockShop(shopKey)) fail(400, 'BAD_SHOP', '只有进货框架店（生鲜超市/美妆精品店）可以进货');
      const shop = q.shop.get(user.id, shopKey);
      if (!shop) fail(400, 'SHOP_LOCKED', '店铺未解锁');
      const stock = getStock(user.id, shopKey);
      if (stock.stock_hours >= CFG.shelfFullHours) fail(400, 'STOCK_FULL', '货架已满，无需进货');
      const perMin = (loadEconomy(user.id).epsByShop.find(e => e.shop_key === shopKey)?.eps || 0) * 60;
      const maxCost = Math.ceil(perMin * CFG.restockCostMin * CFG.restockCostRate);
      if (p.cash < maxCost) fail(400, 'INSUFFICIENT_CASH', '钞票不足，付不起满补进货价');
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
    if (board === 'income') {
      const rows = [];
      for (const {user_id} of q.profileIds.all()) {
        rows.push({user_id, nickname: nick(user_id), value: round4(loadEconomy(user_id).epsTotal)});
      }
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    if (board === 'friends') {
      // 好友榜是每人自己的朋友圈：自己 + 已接受的 VEXO 双向好友（拉黑的排除），只排玩过游戏的（有档案才有人气值）
      const blocked = new Set(q.blockIds.all(userId, userId, userId).map(r => r.bid));
      const ids = new Set([userId]);
      for (const r of q.friendIds.all(userId, userId, userId)) if (!blocked.has(r.fid)) ids.add(r.fid);
      const pop = new Map(q.boardMallAll.all().map(r => [r.user_id, r.popularity]));
      const rows = [...ids]
        .filter(id => q.profile.get(id))
        .map(id => ({user_id: id, nickname: nick(id), value: pop.get(id) || 0}));
      rows.sort((a, b) => b.value - a.value || a.user_id - b.user_id);
      return assignRanks(rows, r => r.value);
    }
    const rows = q.boardMallAll.all().map(r => ({
      user_id: r.user_id, nickname: nick(r.user_id),
      mall_level: r.mall_level, popularity: r.popularity, assets: r.assets,
      value: board === 'mall' ? r.mall_level : r.popularity,
    }));
    if (board === 'mall') {
      rows.sort((a, b) => b.mall_level - a.mall_level || b.assets - a.assets || a.user_id - b.user_id);
      return assignRanks(rows, r => `${r.mall_level}:${r.assets}`);
    }
    rows.sort((a, b) => b.popularity - a.popularity || a.user_id - b.user_id);
    return assignRanks(rows, r => r.popularity);
  }
  // 按名次取奖励档（档 = 第一个 maxRank >= 名次的档）；公共榜 100 名外钞票 10,000，好友榜 100 名外无奖励
  function rewardForRank(rank, board) {
    const isFriends = board === 'friends';
    const tiers = isFriends ? CFG.leaderboardRewards.friends : CFG.leaderboardRewards.public;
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
        if (Object.keys(materials).length) reward.materials = materials;
        if (t.title) reward.title = t.title;
        return reward;
      }
    }
    if (!isFriends) return {...CFG.leaderboardRewards.publicBeyond};
    return {...CFG.leaderboardRewards.friendsBeyond};
  }
  const REWARD_LABELS = {cash: '钞票', diamond: '钻石', vb: 'VB', lottery_ticket: '抽奖券', star_shard: '星光碎片', war_coin: '商战币'};
  function rewardText(reward) {
    const parts = [];
    if (reward.cash) parts.push(`${REWARD_LABELS.cash} ${reward.cash}`);
    if (reward.diamond) parts.push(`${REWARD_LABELS.diamond} ${reward.diamond}`);
    if (reward.vb) parts.push(`${REWARD_LABELS.vb} ${reward.vb}`);
    for (const [k, c] of Object.entries(reward.materials || {})) parts.push(`${REWARD_LABELS[k] || k} ${c}`);
    if (reward.title) parts.push(`限时称号「${reward.title}」（${CFG.leaderboardTitleDays} 天）`);
    return parts.join('、');
  }
  function settleRound(round) {
    const boards = JSON.parse(round.boards || '[]');
    const t = now();
    const names = nicknames();
    for (const board of boards) {
      if (board === 'friends') {
        // 好友榜按每人自己的朋友圈结算：逐人算排名发奖
        for (const {user_id} of q.profileIds.all()) {
          const rows = computeBoard('friends', user_id, names);
          if (rows.length < 2) continue; // 只有自己、无竞争不发奖（防刷：零好友白拿第 1 名奖励）
          const me = rows.find(r => r.user_id === user_id);
          if (!me) continue;
          const reward = rewardForRank(me.rank, 'friends');
          if (!reward) continue;
          q.insMail.run(user_id, '排行榜结算奖励', `你在好友榜获得第 ${me.rank} 名，奖励：${rewardText(reward)}。请在邮件中领取。`, JSON.stringify(reward), t);
        }
        continue;
      }
      for (const r of computeBoard(board, null, names)) {
        const reward = rewardForRank(r.rank, board);
        if (!reward) continue;
        q.insMail.run(r.user_id, '排行榜结算奖励', `你在${CFG.leaderboardBoardNames[board]}获得第 ${r.rank} 名，奖励：${rewardText(reward)}。请在邮件中领取。`, JSON.stringify(reward), t);
      }
    }
    q.updRoundSettled.run(t, round.id);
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
    if (!CFG.leaderboardBoards.includes(board)) fail(400, 'BAD_BOARD', 'board 只能是 mall|popularity|income|friends');
    maybeSettleRounds();
    ensureProfile(user.id);
    const rows = computeBoard(board, user.id);
    const top = rows.slice(0, CFG.leaderboardTopN).map(r => ({user_id: r.user_id, nickname: r.nickname, value: r.value}));
    const idx = rows.findIndex(r => r.user_id === user.id);
    let myRank = null, gap = 0;
    if (idx >= 0) {
      myRank = rows[idx].rank;
      if (idx > 0) gap = round4(rows[idx - 1].value - rows[idx].value);
    }
    return {board, my_rank: myRank, gap_to_prev: gap, top};
  }
  // ---- 20b. 轮次状态（排行榜页倒计时用）：当前轮次起止时间 + 各榜是否在本轮。
  // 先惰性结算（到期轮次在此结掉，再返回最新状态）；无进行中轮次时 round 为 null、各榜 idle。
  function leaderboardRound(user) {
    maybeSettleRounds();
    ensureProfile(user.id);
    const round = q.roundActive.get();
    const boards = round ? JSON.parse(round.boards || '[]') : [];
    return {
      now: now(),
      round: round ? {id: round.id, boards, starts_at: round.starts_at, ends_at: round.ends_at, status: 'active'} : null,
      boards: CFG.leaderboardBoards.map(b => ({
        board: b, name: CFG.leaderboardBoardNames[b],
        in_round: boards.includes(b),
        status: boards.includes(b) ? 'active' : 'idle',
      })),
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
      const reward = JSON.parse(mail.reward_json || '{}');
      let p = ensureProfile(user.id);
      // 货币一次进同一笔流水：reason 用 leaderboard_weekly（X-02 现值；4 天冲榜后是否改名等合同定）。
      // admin: true——金额是服务端按奖励档定额的，不是玩家自选；玩家端铁律只拦玩家自选增量（见 applyDelta）。
      const d = {cash: reward.cash || 0, diamond: reward.diamond || 0, vb: reward.vb || 0};
      if (d.cash || d.diamond || d.vb) p = applyDelta(p, d, 'leaderboard_weekly', `mail:${mail.id}`, idemKey, {admin: true});
      else recordLedger(user.id, 'leaderboard_weekly', `mail:${mail.id}`, idemKey);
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
  // 入参 boards（可选，默认 4 榜全上）+ 轮次时间（starts_at / ends_at / duration_days，可选，默认现在起 4 天）。
  // 同一时间只能有一轮进行中；开新轮前先把到期的旧轮结掉（同一轮只结一次）。
  function leaderboardStartRound(admin, b = {}, ip = '') {
    let boards;
    if (b.boards == null) boards = [...CFG.leaderboardBoards];
    else if (Array.isArray(b.boards)) boards = [...new Set(b.boards.map(String))];
    else fail(400, 'BAD_BOARD', 'boards 须为数组');
    if (!boards.length || boards.some(x => !CFG.leaderboardBoards.includes(x))) fail(400, 'BAD_BOARD', 'boards 只能是 mall|popularity|income|friends 的子集');
    const durationDays = b.duration_days == null ? CFG.leaderboardRoundDays : Number(b.duration_days);
    if (!Number.isFinite(durationDays) || durationDays <= 0) fail(400, 'BAD_PARAM', 'duration_days 须为正数');
    const startsAt = b.starts_at == null ? now() : Number(b.starts_at);
    const endsAt = b.ends_at == null ? startsAt + durationDays * 86400 * 1000 : Number(b.ends_at);
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) fail(400, 'BAD_PARAM', '轮次时间不正确（ends_at 须晚于 starts_at）');
    if (endsAt <= now()) fail(400, 'BAD_PARAM', '轮次结束时间须在未来');
    return withTx(() => {
      maybeSettleRounds();
      if (q.roundActive.get()) fail(409, 'ROUND_ACTIVE', '已有进行中的轮次，先等它结算');
      const id = q.insRound.run(JSON.stringify(boards), startsAt, endsAt, admin.id, now()).lastInsertRowid;
      if (audit) audit(admin.id, 'admin.game.leaderboard.start_round', `round:${id}`, ip, {boards, starts_at: startsAt, ends_at: endsAt});
      return {round: {id, boards, starts_at: startsAt, ends_at: endsAt, status: 'active'}};
    });
  }

  // ---- 系列系统 V1.5（#28–#31，系列 V1.2 + 契约 V1.5 §A10–§A13）----
  // 材料键：星光碎片 starlight_fragment、魅力碎片 charm_fragment、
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
      price: CFG.cardExchange.starlight[d.tier], owned: !!q.staffOne.get(user.id, d.key)}));
    const charm = CFG.artistRoster.filter(a => !a.fixedCard).map(a => ({target_key: a.key, kind: 'artist', name: a.name, tier: a.tier,
      price: CFG.cardExchange.charm[a.tier], owned: !!q.artistOne.get(user.id, a.key)}));
    return {series, exchange: {starlight, charm}};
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
      if (compStar) addMaterial(user.id, 'starlight_fragment', compStar);
      if (compCharm) addMaterial(user.id, 'charm_fragment', compCharm);
      addMaterial(user.id, seriesCardKey(seriesId), 1);
      q.markSeriesCard.run(user.id, seriesId, t);
      recordLedger(user.id, 'series_exchange', seriesId, idemKey);
      const compensation = {};
      if (compStar) compensation.starlight_fragment = compStar;
      if (compCharm) compensation.charm_fragment = compCharm;
      return {series_id: seriesId, card_obtained: true, members_obtained: def.members.map(m => m.key),
        members_new: membersNew, compensation, fragments_left: matCount(user.id, seriesFragKey(seriesId)), bonus_active: true};
    }, () => {
      const row = q.seriesOne.get(user.id, seriesId);
      return {series_id: seriesId, card_obtained: !!(row && row.card_obtained), members_obtained: def.members.map(m => m.key),
        fragments_left: matCount(user.id, seriesFragKey(seriesId)), bonus_active: !!(row && row.bonus_active)};
    });
  }

  // #30 系列专属活动领奖：活动须在开（game_series_events，管理端开），每次领 1 张本系碎片，每天上限 daily_cap（默认 3 张）。
  // 任务目录未定（活动提案出）：task_key 有就记下来（按天按任务计数），无就按当日领取记；当前每次领奖 = 完成 1 次当日任务。
  function seriesEventClaim(user, b = {}) {
    const idemKey = reqIdem(b);
    const seriesId = reqStr(b, 'series_id');
    const taskKey = b.task_key == null ? '' : String(b.task_key);
    const def = seriesDef(seriesId);
    if (!def) fail(400, 'BAD_SERIES', '未知系列');
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const ev = q.eventOne.get(seriesId);
      const t = now();
      const open = ev && ev.status === 'active' && (ev.starts_at == null || t >= ev.starts_at) && (ev.ends_at == null || t <= ev.ends_at);
      if (!open) fail(400, 'SERIES_EVENT_CLOSED', '该系列活动未开启');
      const cap = ev.daily_cap || CFG.seriesEventDefaultDailyCap;
      const today = dayKey(t);
      const used = q.claimsToday.get(user.id, seriesId, today).n;
      if (used >= cap) fail(400, 'SERIES_EVENT_DAILY_CAP', '今日该系列碎片已领满');
      q.claimUpsert.run(user.id, seriesId, today, taskKey);
      addMaterial(user.id, seriesFragKey(seriesId), 1);
      recordLedger(user.id, 'series_event_claim', `${seriesId}:${taskKey || 'daily'}`, idemKey);
      return {series_id: seriesId, fragments_gained: 1, fragments: matCount(user.id, seriesFragKey(seriesId)), task_done: true};
    }, () => {
      return {series_id: seriesId, fragments_gained: 1, fragments: matCount(user.id, seriesFragKey(seriesId)), task_done: true, idempotent: true};
    });
  }

  // #31 星光卡/魅力卡个人兑换：碎片 → 1 名人才/艺人（每人限换 1 次）。
  // 覆盖：56 新角色 + 补充渠道（Q6 已确认）：全部 52 名人才（20 现有 + 32 新）走星光卡；
  // 艺人走魅力卡，但人资卡固定人表 4 人（慕星澜/宋清漪/薛宴礼/谢星玥）除外 → 41 名（24 新 + 17 现有）。
  // 已拥有的人重复换：不扣碎片，返回 idempotent: true + already_owned: true。
  function cardsExchange(user, b = {}) {
    const idemKey = reqIdem(b);
    const card = reqStr(b, 'card');
    const targetKey = reqStr(b, 'target_key');
    if (card !== 'starlight' && card !== 'charm') fail(400, 'BAD_PARAM', 'card 须为 starlight 或 charm');
    const staffD = staffDef(targetKey);
    const artistD = artistDef(targetKey);
    if (card === 'starlight') {
      if (!staffD) fail(400, 'BAD_TARGET', '没有该人才');
    } else {
      if (!artistD) fail(400, 'BAD_TARGET', '没有该艺人');
      if (artistD.fixedCard) fail(400, 'NOT_EXCHANGEABLE', '该艺人走人资卡固定人表，不走魅力卡兑换');
    }
    const kind = card === 'starlight' ? 'staff' : 'artist';
    const tier = card === 'starlight' ? staffD.tier : artistD.tier;
    const price = card === 'starlight' ? CFG.cardExchange.starlight[tier] : CFG.cardExchange.charm[tier];
    const fragKey = card === 'starlight' ? 'starlight_fragment' : 'charm_fragment';
    return writeOp(user.id, idemKey, () => {
      ensureProfile(user.id);
      const owned = kind === 'staff' ? q.staffOne.get(user.id, targetKey) : q.artistOne.get(user.id, targetKey);
      if (owned) return {target_key: targetKey, kind, tier, fragments_left: matCount(user.id, fragKey), idempotent: true, already_owned: true};
      if (matCount(user.id, fragKey) < price) fail(400, 'CARD_FRAGMENTS_SHORT', '碎片不足');
      addMaterial(user.id, fragKey, -price);
      const t = now();
      if (kind === 'staff') q.insStaff.run(user.id, targetKey, 1, null, t, 'card');
      else q.insArtist.run(user.id, targetKey, tier, CFG.artistCharmAtTier[tier], 'card', t);
      refreshSeriesCompletion(user.id);
      recordLedger(user.id, 'cards_exchange', `${card}:${targetKey}`, idemKey);
      return {target_key: targetKey, kind, tier, fragments_left: matCount(user.id, fragKey)};
    }, () => {
      const owned = kind === 'staff' ? q.staffOne.get(user.id, targetKey) : q.artistOne.get(user.id, targetKey);
      return {target_key: targetKey, kind, tier, fragments_left: matCount(user.id, fragKey), idempotent: !!owned};
    });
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
    if (audit) audit(admin.id, 'admin.game.series.event', seriesId, ip, {status, starts_at: startsAt, ends_at: endsAt, daily_cap: cap});
    return {series_id: seriesId, status, starts_at: startsAt, ends_at: endsAt, daily_cap: cap};
  }

  // ---- 22. 我的纪录 ----
  function records(user) {
    ensureProfile(user.id);
    const best = ['cook', 'stock', 'outfit'].map(gameKey => {
      const r = q.bestScore.get(user.id, gameKey);
      return {game_key: gameKey, score: r ? r.score : 0, stars: r ? r.stars : 0};
    });
    const t = q.totals.get(user.id);
    return {
      best,
      totals: {
        cash_earned_total: t.cash,
        games_played: t.games,
        shops_maxed: q.shopsMaxed.get(user.id, CFG.shopTopTierLevel).n,
        staff_count: q.staffCount.get(user.id).n,
      },
    };
  }

  return {
    profile, state, collect, shopUpgrade, shopUnlock, staffAssign, staffStarup, staffDraw,
    minigameStart, minigameFinish, eventTrigger, eventResolve, taskClaim, store, storeBuy,
    openBlindbox, vbGrant, records, shopRestock, settlementRead, shopSell, staffResume,
    leaderboard, leaderboardRound, mailRead, mailClaim, leaderboardStartRound,
    seriesList, seriesExchange, seriesEventClaim, cardsExchange, seriesEventAdmin,
    _sessions: sessions, _config: CFG,
  };
}
