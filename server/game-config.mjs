// 时尚都市 · 服务端静态配置（策划书 V1.3 §10.2：策划数值只放配置，不进数据库）
// 改数值只改这里发新配置即可。数值是起始建议，阶段 4 用 30 天模拟校准后再定稿。
// 卡价已定（用户 2026-12-01）：月卡 30 VB / 年卡 198 VB；权益按卡权益方案 V1.1（主聊 03:36 已审，
// 数字均为建议值，阶段 4 按 30 天模拟校准）。双卡并行：月卡年卡可同开，各自独立续期；叠加规则见 game.mjs。
// 年卡三项已实现：离线 +20%（perks.offlineBonus，离线结算时单独乘系数，不进加成池，见 game.mjs settleOffline）、
// 开卡赠随机未拥有伙伴 ×1（storeBuy，集齐转星光碎片 ×30）、每日宝箱翻倍（每日任务全清给宝箱，年卡有效期内材料 ×2，见 game.mjs daily_chest）。
// 跨卡种 1:1 折算已作废（没有换卡这回事）。
export const GAME_CONFIG = {
  // 离线收益上限（小时）：无卡 / 月卡 / 年卡（策划书 §2.3）
  offlineCaps: {none: 6, monthly: 12, yearly: 24},
  // 自动入账任务节流（主聊 2026-12-03 定）：每次读路径都结算，收钱任务 bump 不能跟结算走；
  // 同一玩家两次 bump 之间至少隔 bumpBucketMs（10 分钟），目标 3/5 不变；collect_3 完成至少
  // 20 分钟跨度、guild_collect 至少 40 分钟——正常玩一天能完成，几秒刷不出来。
  autoCredit: {bumpBucketMs: 10 * 60 * 1000},
  // 新手建档（主聊已批）：cash = 0，快餐店 accrued = 10（1 级 1 分钟产出）
  initialCash: 0,
  initialAccruedCash: 10,
  // 对局内存 TTL 15 分钟（主聊已批）
  sessionTtlMs: 15 * 60 * 1000,
  // VB / 钻石官方发放单次上限（主聊已批，两种货币同限）
  grantMaxAmount: 100000,
  // 身份上限 100 级（契约 V1.4 §E8，已批；V1.3 的上限 15 级 + 每级经验 = 当前等级 ×100 作废）。
  // 升级扣费（用户 2026-12-01 23:24 定）：升级时扣掉该级的阅历费用，多余部分留到下一级，不是清零。
  // 费用段（升到该级那一级的费用，表① 校准 A 每级 ×1.2，用户 2026-12-02 认）：2–10 级 120、11–20 级 240、21–30 级 360、31–40 级 1,200、
  // 41–50 级 1,440、51–60 级 2,400、61–70 级 3,600、71–80 级 5,400、81–90 级 7,800、91–100 级 10,800；
  // 全段加总 333,480（30 级段末累计 7,080、40 级 19,080、50 级 33,480、60 级 57,480）。
  // 收入门是赚速门（用户 2026-12-01 23:24 定：每秒收入门槛，不是累计收入；表② 用户 2026-12-02 认，100% 口径）：
  // 升到 L 级的门槛 = (10/60) × 1.1^(L−2) × shops(L−1)（钞票/秒），店等级 = 身份等级、不计加成（口径 B 保守口径）；
  // 门按公式精确值算，表里 2 位小数是显示值（L2 档 0.17 是 0.1667 的四舍五入；新号快餐店 1 级赚速正好 0.1667/秒，可直接过 L2 门）。
  // 赚速取玩家当前全店合计每秒收入（含加成后的实际值，见 game.mjs loadEconomy）。
  // 开店梯子（身份等级 → 已解锁店数；与 identityThresholds.unlocks 的开店行一致）：1 快餐店、5 生鲜超市、10 服装店、
  // 15 玩具盲盒店、20 甜品咖啡店、25 美妆精品店、35 宠物店、40 花店、45 书店、50 珠宝店、55 运动用品店、
  // 60 家居生活馆、65 母婴店、70 电器店、75 文具店、80 箱包店、85 健身房、90 电影院、95 美发沙龙、100 游戏厅。
  identityShopUnlockLevels: [1, 5, 10, 15, 20, 25, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100],
  maxLevel: 100,
  identityThresholds: {
    expSegments: [
      {until: 10, cost: 90}, {until: 20, cost: 180}, {until: 30, cost: 270},
      {until: 40, cost: 900}, {until: 50, cost: 1080}, {until: 60, cost: 1800},
      {until: 70, cost: 2700}, {until: 80, cost: 4050}, {until: 90, cost: 5850},
      {until: 100, cost: 8100},
    ], // 段价 = 旧表 ×0.75（用户 2026-12-03 定，就留 ×0.75；第一种 ×0.8 曾上服、用户 18:1x 定作废回滚）。累计到 100 级 250,110、到 90 级 169,110、到 30 级 5,310。
    // 解锁梯子（计划 V1.4 §5.2 表；每 5 级区间另 2 个小解锁未定级数，不进本表）
    unlocks: {
      1: '快餐店（初始店）', 5: '生鲜超市 + 自动经营', 10: '服装店',
      15: '玩具盲盒店 + 2 层开放', 20: '甜品咖啡店', 25: '美妆精品店',
      30: '宴会系统 + 称号「百货传奇」+ 主角换装第 6 套',
      35: '宠物店（3 层首店）+ 艺人进阶', 40: '花店 + 关卡/工厂二阶 + 商场进阶',
      45: '书店 + 跨国贸易预告 + 会员系统', 50: '珠宝店（4 层首店）+ 加楼预告',
      55: '运动用品店 + 股市预告 + 线上商城/外卖', 60: '家居生活馆 + 危机系统正式开',
      65: '母婴店（5 层首店）+ 影视城三阶 + 员工培训学校', 70: '电器店',
      75: '文具店（6 层首店）+ 豪华宴会', 80: '箱包店 + 股市二阶',
      85: '健身房 + 危机二阶', 90: '电影院（7 层首店）+ 全系统大师',
      95: '美发沙龙 + 满级前置', 100: '游戏厅 + 满级称号「百货传奇·满级」+ 纪念换装',
    },
    titles: {30: '百货传奇', 100: '百货传奇·满级'},
    outfits: {30: 6}, // 30 级解锁换装第 6 套；100 级纪念换装未编号，等 §5.9 定
    // 赚速门槛表（用户表 9 行梯子，与前端 EPS_ROWS 一致；主聊 2026-12-03 定梯子口径）：
    // 全级按表查（行间继承，30 级以上恒 43.26）；L35+ 绝不按公式。
    rateThresholds: [[2, 0.50], [3, 0.55], [4, 0.61], [5, 1.46], [10, 3.54], [15, 7.59], [20, 15.29], [25, 29.55], [30, 43.26]],
  },
  // 店铺升级没有上限（用户 2026-12-01 决定：可无限升；31 级以上保持 21-30 级最豪华外观不变，
  // 只涨等级数字）。分段升级倍率（契约 V1.4 §D，已批）：Lv1–99 每级 +10%、Lv100–499 每级 +5%、Lv500+ 每级 +2%；
  // 升级费 = 当前每分钟收益 × (5 + 0.05×当前等级) 分钟，回本 5 分钟（1 级）→ 10 分钟（100 级）→ 55 分钟（1000 级），与加成、分段无关。
  // 全部百分比加成相加、不连乘，总额封顶 +300%（bonusCap，建议值，阶段 4 校准）；费用按加成后实际收益定价，回本时间不受加成影响。
  // 气泡上限 = 该店若干小时产出（基础 2h，持卡按 perks 覆盖）。
  shopGrowthSegments: [{until: 99, rate: 0.10}, {until: 499, rate: 0.05}, {until: null, rate: 0.02}],
  // 考试 21 场（契约 §E9，任务指导 V1.6，已定，用户 2026-12-01 18:06）：
  // 三把锁同时达标——①身份等级；②店铺等级（第 1–6 章为本章主角店，中章与 35–100 级为任意一家店）；③人物锁（自选 ≤5 名人才，能力 =（派驻等级 + 星级）× 1,000，5 人之和 ≥ 要求）。
  // 第 2 章附加锁：进货次数 ≥3 次（进货小游戏开局数，ledger reason='shop_restock' 计）。
  // 60/65/90/100 级附加锁：艺人晋升档位（拥有艺人的最高档 ≥ N 档）。
  // 奖励（相对值）：钞票 = 1 小时全店总收入；阅历 = 下一级费用 ×10%；抽奖券 ×2；中章另给称号「百货传奇」+ 换装第 6 套。
  exams: [
    {id: 'ch1', name: '第 1 章考试', identity: 2, shop: {key: 'fastfood', level: 5}, ability: 5000, unlocks: '第 2 章主线'},
    {id: 'ch2', name: '第 2 章考试', identity: 5, shop: {key: 'supermarket', level: 5}, ability: 10000, restock: 3, unlocks: '第 3 章主线；商场等级任务线；互联网舆论任务线'},
    {id: 'ch3', name: '第 3 章考试', identity: 10, shop: {key: 'clothing', level: 8}, ability: 30000, unlocks: '第 4 章主线；人才差旅任务线'},
    {id: 'ch4', name: '第 4 章考试', identity: 15, shop: {key: 'toy', level: 8}, ability: 30000, unlocks: '第 5 章主线；影视城拍戏任务线；艺人见面任务线'},
    {id: 'ch5', name: '第 5 章考试', identity: 20, shop: {key: 'dessert', level: 10}, ability: 45000, unlocks: '第 6 章主线；关卡/工厂任务线'},
    {id: 'ch6', name: '第 6 章考试', identity: 25, shop: {key: 'beauty', level: 10}, ability: 45000, unlocks: '30 级中章考试预告；图鉴收集任务线'},
    {id: 'mid30', name: '中章考试（30 级）', identity: 30, shop: {key: null, level: 30}, ability: 80000, title: '百货传奇', outfit: 6, unlocks: '宴会系统；31–100 级长线'},
    {id: 'lv35', name: '35 级考试', identity: 35, shop: {key: null, level: 35}, ability: 90000, unlocks: '第 7 家店：宠物店；艺人进阶任务线；称号「百货新锐」'},
    {id: 'lv40', name: '40 级考试', identity: 40, shop: {key: null, level: 40}, ability: 100000, unlocks: '第 8 家店：花店；关卡/工厂二阶任务线；交易合作一阶：批量采购合同'},
    {id: 'lv45', name: '45 级考试', identity: 45, shop: {key: null, level: 45}, ability: 110000, unlocks: '第 9 家店：书店；跨国贸易预告任务线；会员系统'},
    {id: 'lv50', name: '50 级考试', identity: 50, shop: {key: null, level: 50}, ability: 120000, unlocks: '第 10 家店：珠宝店；加楼预告任务线；交易合作二阶：供货合同'},
    {id: 'lv55', name: '55 级考试', identity: 55, shop: {key: null, level: 55}, ability: 130000, unlocks: '第 11 家店：运动用品店；股市预告任务线；线上商城/外卖任务线'},
    {id: 'lv60', name: '60 级考试', identity: 60, shop: {key: null, level: 60}, ability: 140000, artistTier: 3, unlocks: '第 12 家店：家居生活馆；危机系统任务线；交易合作三阶：联名商品；称号「百货巨擘」'},
    {id: 'lv65', name: '65 级考试', identity: 65, shop: {key: null, level: 65}, ability: 150000, artistTier: 4, unlocks: '第 13 家店：母婴店；影视城三阶任务线；员工培训学校'},
    {id: 'lv70', name: '70 级考试', identity: 70, shop: {key: null, level: 70}, ability: 160000, unlocks: '第 14 家店：电器店；交易合作四阶：店铺转让/收购'},
    {id: 'lv75', name: '75 级考试', identity: 75, shop: {key: null, level: 75}, ability: 170000, unlocks: '第 15 家店：文具店；豪华宴会任务线；称号「商场传奇」'},
    {id: 'lv80', name: '80 级考试', identity: 80, shop: {key: null, level: 80}, ability: 180000, unlocks: '第 16 家店：箱包店；主角换装第 8 套'},
    {id: 'lv85', name: '85 级考试', identity: 85, shop: {key: null, level: 85}, ability: 190000, unlocks: '第 17 家店：健身房'},
    {id: 'lv90', name: '90 级考试', identity: 90, shop: {key: null, level: 90}, ability: 200000, artistTier: 5, unlocks: '第 18 家店：电影院；全系统大师任务线；称号「百货宗师」'},
    {id: 'lv95', name: '95 级考试', identity: 95, shop: {key: null, level: 95}, ability: 210000, unlocks: '第 19 家店：美发沙龙；满级前置任务线'},
    {id: 'lv100', name: '100 级考试（满级）', identity: 100, shop: {key: null, level: 100}, ability: 220000, artistTier: 5, unlocks: '第 20 家店：游戏厅；称号「百货传奇·满级」；满级纪念换装'},
  ],
  // 小解锁（任务指导 V1.6 §6.5，31–100 级每 5 级区间第 2/4 级各 1 个，到了就给，不用考试；纯配置）：
  // 31–60 级的 16 个已定；61–100 级名目等二期定，本表暂不列（不编造）。
  examSmallUnlocks: [
    {level: 32, name: '差旅新目的地“海滨小镇”+ 随机事件新类型“明星路过”'},
    {level: 34, name: '拍戏新剧本类型“喜剧”+ 图鉴新页“海滨图鉴”'},
    {level: 37, name: '差旅新目的地“山间温泉”+ 盲盒新系列预告'},
    {level: 39, name: '拍戏新剧本类型“古装”+ 主角换装部件“海滨发饰”'},
    {level: 42, name: '工厂新生产线“零食线”+ 商场管理新功能“盈亏单按周汇总”'},
    {level: 44, name: '拍戏新剧本类型“科幻”+ 随机事件新类型“美食节”'},
    {level: 47, name: '差旅新目的地“海外集市”+ 图鉴新页“海外图鉴”'},
    {level: 49, name: '盲盒新系列预告 + 称号碎片“旅行家”'},
    {level: 52, name: '工厂新生产线“美妆线”+ 拍戏新剧本类型“悬疑”'},
    {level: 54, name: '差旅新目的地“雪山小镇”+ 主角换装部件“雪山围巾”'},
    {level: 57, name: '随机事件新类型“商场周年庆”+ 图鉴新页“周年图鉴”'},
    {level: 59, name: '商场管理新功能“盈亏单按月汇总”+ 称号碎片“周年庆典”'},
  ],
  shopUpgradeCostBaseMin: 10, // 平衡 V1（2026-12-02 已批）：回本时间 5 + 0.05×级 → 10 + 0.1×级，升级费 ×6
  shopUpgradeCostPerLevelMin: 0.1,
  bonusCap: 3.0,
  // 拓展等级（时光 V3 §12/§2.2，2.5 批）：店铺等级上限 = 50 × (拓展等级 + 1)；每 50 级拓展 1 次，耗拓展图纸（blueprint）。
  // 拓展费用（用户 2026-12-03 13:24 定，斐波那契表作废）：第 1 次 10、第 2 次 30、第 3 次 50、第 4 次 80、第 5 次 120、第 6 次 150、第 7 次 180，之后每次 +30（210、240……；拓满 7 级共 620 张）。
  // 拓展收入加成：每级 +5% 进 (1+B) 池，按店序倍率放大：1–6 店 ×1、7–13 店 ×1.5、14–20 店 ×2（店序 = CFG.shops 键顺序）。
  shopExpand: {
    levelsPerExpand: 50,
    costTable: [10, 30, 50, 80, 120, 150, 180],
    costStepAfterTable: 30,
    bonusPerLevel: 0.05,
    orderMultipliers: [[6, 1], [13, 1.5], [20, 2]],
  },
  shopTopTierLevel: 30, // 外观档顶级（21-30 级档）；31 级以上外观不变，只涨数字
  // 气泡上限基础值 = 该店 2 小时产出；持卡按 perks.bubbleCapHours 覆盖（月卡 3h / 年卡 4h）
  bubbleCapHours: 2,
  // 设备/货架：每店 5 件，各 3 级；每件满级 +20% 该店收益（每级 +20%/3）
  itemMaxLevel: 3,
  itemBonusPerLevel: 0.2 / 3,
  // 派工（契约 V1.4 §C，已批；时光 V3 §7：每店最多 4 名）：每店最多 4 个工位，第 1 工位开局、第 2 工位身份 10 级、第 3 工位身份 20 级、第 4 工位身份 30 级（第 4 工位解锁级文档未给，按 +10 递进补 30）；
  // 只能派到同专精领域店铺，跨领域接口直接拒绝；派工加成 = 委任（全店）+ 打理（本店），见专精两技能（伙伴 V2 §二）。
  staffSlots: 4,
  slotUnlockLevels: [1, 10, 20, 30],
  // 派驻等级：派到店里每天 +1 级，上限 50 级（每实例状态）；能力值 = (派驻等级 + 星级) × 1,000 + 人才等级 × 10
  // + 晋升次数 × 500 + 服装 + 缘分（人才升级 V1 §五 + 伙伴 V2 §六；服装/缘分系统未落地，暂 0）
  dispatchLevelMax: 50,
  // 人才 7 档（契约 V1.4 §C，已批；档位获得时定死永不变）：资质 / 工资系数 / 升星碎片 /星 / 抽权重
  talentTiers: {
    1: {name: '黑铁', aptitude: 70, wageCoef: 1.0, drawWeight: 7},
    2: {name: '青铜', aptitude: 85, wageCoef: 1.2, drawWeight: 6},
    3: {name: '白银', aptitude: 100, wageCoef: 1.5, drawWeight: 5},
    4: {name: '黄金', aptitude: 115, wageCoef: 1.8, drawWeight: 4},
    5: {name: '铂金', aptitude: 130, wageCoef: 2.2, drawWeight: 3},
    6: {name: '钻石', aptitude: 145, wageCoef: 2.6, drawWeight: 2},
    7: {name: '皇冠', aptitude: 165, wageCoef: 3.0, drawWeight: 1},
  },
  // 艺人 11 档（契约 §C2，艺人星级 V3，已批；档位决定拍戏收入档位序号 1–11 与店铺加成；
  // 晋升条件 4 项同时满足才升（魅力 + 作品 + 星光碎片 + 钞票），一步一级不可跳级，手动点“晋升”才升；
  // 档位与星级可不同步：星级只看魅力自动升，档位要 4 条件全满足）
  // filmBonusPct 保留在配置里、不乘进拍戏收入（主聊 2026-12-02 04:40 定：拍戏收入档位效果只用序号，再乘就是算两遍）；
  // shopBonusPct 进 epsOf 的 +300% 池。
  artistTiers: {
    1: {name: '新人', color: '蓝', charm: 0, works: null, starlight: 0, cash: 0, filmBonusPct: 0, shopBonusPct: 0},
    2: {name: '新锐', color: '蓝紫', charm: 300, works: {count: 3, minStars: 2}, starlight: 100, cash: 50000, filmBonusPct: 10, shopBonusPct: 2},
    3: {name: '明星', color: '紫', charm: 800, works: {count: 3, minStars: 3}, starlight: 200, cash: 100000, filmBonusPct: 20, shopBonusPct: 4},
    4: {name: '当红', color: '紫橙', charm: 1800, works: {count: 3, minStars: 4}, starlight: 400, cash: 300000, filmBonusPct: 35, shopBonusPct: 6},
    5: {name: '巨星', color: '橙', charm: 3500, works: {count: 3, minStars: 5}, starlight: 600, cash: 800000, filmBonusPct: 50, shopBonusPct: 8},
    6: {name: '超巨星', color: '橙红', charm: 6000, works: {count: 60, minStars: 5}, starlight: 900, cash: 2000000, filmBonusPct: 70, shopBonusPct: 10},
    7: {name: '传奇', color: '红', charm: 10000, works: {count: 5, minStars: 6}, starlight: 1200, cash: 5000000, filmBonusPct: 100, shopBonusPct: 12},
    8: {name: '殿堂', color: '金', charm: 10000, works: {count: 3, minStars: 8}, starlight: 1500, cash: 5000000, filmBonusPct: 150, shopBonusPct: 15},
    9: {name: '国家级', color: '金红', charm: 50000, works: {count: 10, minStars: 8}, starlight: 2000, cash: 10000000, filmBonusPct: 200, shopBonusPct: 18},
    10: {name: '世界级', color: '金紫', charm: 100000, works: {count: 10, minStars: 9}, starlight: 3000, cash: 20000000, filmBonusPct: 250, shopBonusPct: 20},
    11: {name: '宇宙级', color: '彩金', charm: 400000, works: {count: 10, minStars: 10}, starlight: 5000, cash: 50000000, filmBonusPct: 300, shopBonusPct: 25},
  },
  // 艺人星级表（契约 §C2，V3 §一：星级只看魅力自动升，无上限；1 星 100 → 15 星 3,000,000）
  artistStars: [100, 300, 600, 1000, 1500, 2500, 5000, 10000, 50000, 100000, 400000, 800000, 1500000, 2000000, 3000000],
  // 拍戏（契约 §J 影视城骨架 + 拍戏 V1.2 收入公式 + 艺人 V3 表）：剧本倍率、票房系数、配角/才艺加成率、拍戏魅力得数。
  // 注意：拍戏收入档位效果只用序号（V1.2），artistTiers.filmBonusPct 不乘进拍戏收入（主聊 2026-12-02 04:40 定：
  // 档位序号已是档位效果，再乘 filmBonusPct 就是算两遍）；shopBonusPct 仍进 epsOf 的 +300% 池。
  film: {
    scripts: {small: {name: '小成本', mult: 1.0}, medium: {name: '中成本', mult: 1.5}, big: {name: '大制作', mult: 2.0}},
    boxOfficeMult: 10, // 票房系数（V1.2 §一）
    supportingRate: 0.1, // 每名配角 +10%（V1.2 §一）
    talentRate: 0.05, // 才艺每级 +5%（V1.2 §一）；才艺系统未落地，当前 talent_level 恒 0、因子恒 1.0
    charmGainBase: 10, // 拍戏魅力得数（准数，主聊 2026-12-02 04:40 批）：基础 +10
    charmGainPerStar: 10, // 每星 +10；0 星艺人拍 1 部 +10 魅力，不会卡死在 0 魅力
  },
  // 影视推广部门（时光 V3 §9/§2.2，2.4 批）：4 部门各 1–10 级；宣传→小成本、公关→中成本、美工→大制作各 +5%/级，
  // 剪辑→全部类型 +2%/级（不是 +5%，防一家独大：剪辑升满 = 全部 +20%，其他部门升满 = 对应类型 +50%）。
  // 升 1 级费用 = 当前等级 × 10,000 钞票 + 当前等级 × 10 钻石（Lv.1→2：10,000 + 10；升满 9 次累计 450,000 + 450）。
  // 注意：部门默认 1 级，新号拍戏已吃 +7%（对应部门 5% + 剪辑 2%），拍戏收入基线随之变（见 game.test.mjs 重钉）。
  filmDepartments: {
    maxLevel: 10,
    costCashPerLevel: 10000,
    costDiamondPerLevel: 10,
    departments: {
      publicity: {name: '宣传部', script: 'small', rate: 0.05},
      pr: {name: '公关部', script: 'medium', rate: 0.05},
      art: {name: '美工部', script: 'big', rate: 0.05},
      editing: {name: '剪辑部', script: null, rate: 0.02},
    },
  },
  // 拍摄槽位（拍戏 V1.2 §5.3，Q3 已决，2026-12-03 后端一号）：12 个槽位；1 号免费；2–10 号身份 Lv.15/30/40/50/60/70/80/90/100
  // + 钞票或钻石（二选一，一次性，钻石价 = 钞票价 ÷ 10,000）；11 号月卡、12 号年卡（卡本身就是费用，不另收费；卡过期槽位关闭，
  // 槽位里进行中的作品继续拍完，不能开新剧本）。月卡/年卡槽位独立于身份槽位：有卡的玩家 15 级前就能用 11/12 号（提前解锁）。
  filmSlots: {
    slots: [
      {slot: 1, name: '一号摄影棚', unlock: 'free'},
      {slot: 2, name: '二号摄影棚', unlock: 'level', level: 15, costCash: 500000, costDiamond: 50},
      {slot: 3, name: '三号摄影棚', unlock: 'level', level: 30, costCash: 5000000, costDiamond: 500},
      {slot: 4, name: '四号摄影棚', unlock: 'level', level: 40, costCash: 10000000, costDiamond: 1000},
      {slot: 5, name: '五号摄影棚', unlock: 'level', level: 50, costCash: 20000000, costDiamond: 2000},
      {slot: 6, name: '六号摄影棚', unlock: 'level', level: 60, costCash: 50000000, costDiamond: 5000},
      {slot: 7, name: '七号摄影棚', unlock: 'level', level: 70, costCash: 100000000, costDiamond: 10000},
      {slot: 8, name: '八号摄影棚', unlock: 'level', level: 80, costCash: 200000000, costDiamond: 20000},
      {slot: 9, name: '九号摄影棚', unlock: 'level', level: 90, costCash: 500000000, costDiamond: 50000},
      {slot: 10, name: '十号摄影棚', unlock: 'level', level: 100, costCash: 1000000000, costDiamond: 100000},
      {slot: 11, name: '十一号摄影棚', unlock: 'monthly'},
      {slot: 12, name: '十二号摄影棚', unlock: 'yearly'},
    ],
  },
  // 专精两技能（伙伴 V2 §二；时光 V3 §7：委派改名“委任”，打理不变）：委任 = 资质 × 星级 × 0.02% × 委任等级（派驻后全店都吃）；
  // 打理 = 资质 × 星级 × 0.01% × 打理等级（只加派驻的那家店）；加法进 +300% 池；
  // 每日收益加成上限 = 资质 × 星级 × 店铺等级 × 1,000 钞票（逐人每店封顶；实现时按费率折算进 eps：上限 ÷ 86400 秒）
  staffDelegateRate: 0.0002,
  staffManageRate: 0.0001,
  // 技能单独升级（伙伴 V2 §二，已批）：每条技能 1–10 级，初始 1 级；升级花资质经验，每升 1 级 = 10 × 当前技能等级
  skillUpgrade: {material: 'partner_exp', costPerLevel: 10}, // 技能升级费用材料（用户 2026-12-03 定：资质经验 → 伙伴经验；公式 10×当前级不变；2026-12-04 用户定不设上限，maxLevel 已删，SKILL_MAXED 废弃——改技能本时只换费用，不碰帽子）
  // 第三技能费率（设计 talent-third-skill-design-v1.md V1.1，用户 2026-12-03 17:38 定；6 类全不进 +300% 池；管理端 G1 special_skill 段可改）：
  // ①本店精通：派驻店收入 ×(1+2%×级)，同店多人加算；②人气引流：该人才人气贡献 5000+600×级；③商战战力：出战战力 ×(1+3%×级)；
  // ④工厂增产：培训产出 ×(1+3%×级)，向下取整；⑤阅历精进：考试+每日任务阅历 ×(1+3%×级)，向下取整；⑥才艺熏陶：羁绊艺人主演拍戏收入 ×(1+2%×级)。
  specialSkill: {shopMasteryPerLevel: 0.02, popularityBase: 5000, popularityPerLevel: 600, warPerLevel: 0.03, factoryPerLevel: 0.03, expPerLevel: 0.03, filmPerLevel: 0.02},
  // 人才升级（V1 稿 §二，用户 2026-12-03 定先建此系统再做晋升）：伙伴经验升人才等级 1–1000；每级费用 = 5 × 当前级（Lv.1→2 花 5、Lv.99→100 花 495；累计到 N 级 = 2.5×(N−1)×N，到 100 级 24,750、到 1000 级 2,497,500）；每级 +10 能力（abilityOf 已含）。
  talentLevelUp: {material: 'partner_exp', costPerLevel: 5, maxLevel: 1000},
  // 人才升级里程碑（用户 2026-12-03 13:24 表，V3 §14；主聊纠正：晋升就是升级，一个系统——里程碑并进升级口，不另做晋升口；700 不是终点，表先做到 700）：
  // 里程碑是等级上限（主聊再纠正：不是升到里程碑那级要碎片，是升过里程碑那级要碎片）：1–100 级只花伙伴经验，100 级封顶；
  // 从里程碑那级升到下一级才要碎片（level = 封顶级）：100→101 低各 ×1、150→151 低各 ×3、200→201 低各 ×10、250→251 中各 ×1、300→301 中各 ×3、350→351 中各 ×10、
  // 400→401 高各 ×1、450→451 高各 ×3、500→501 高各 ×10、550→551 特级各 ×1、600→601 特级各 ×3、650→651 特级各 ×10、700→701 神级各 ×1；
  // 400 级那步起每步另要录用通知 ×1（共 7 张）；伙伴经验就是正常升级费（5×当前级），里程碑不另收。
  // 每突破一个里程碑能力 +500（正常 +10 之外；promotions 列计数突破的里程碑数，abilityOf 已含 promotions×500）。
  talentMilestones: [
    {level: 100, tier: 'low', count: 1}, {level: 150, tier: 'low', count: 3}, {level: 200, tier: 'low', count: 10},
    {level: 250, tier: 'mid', count: 1}, {level: 300, tier: 'mid', count: 3}, {level: 350, tier: 'mid', count: 10},
    {level: 400, tier: 'high', count: 1, hireNotice: 1}, {level: 450, tier: 'high', count: 3, hireNotice: 1}, {level: 500, tier: 'high', count: 10, hireNotice: 1},
    {level: 550, tier: 'elite', count: 1, hireNotice: 1}, {level: 600, tier: 'elite', count: 3, hireNotice: 1}, {level: 650, tier: 'elite', count: 10, hireNotice: 1},
    {level: 700, tier: 'divine', count: 1, hireNotice: 1},
  ],
  // 碎片兑换（20:1 只往上，拆解以后再出）：同件同档 20 个合 1 个上一档（低→中→高→特级→神级；神级无上档不可兑）。
  fragmentSynthesize: {rate: 20, tiers: ['low', 'mid', 'high', 'elite', 'divine'], pieces: ['outfit', 'pants', 'shoes']},
  // 伙伴升星：星级 1-5；升星消耗 = 档位升星碎片 × 当前星（黑铁升满 5 星共 100、皇冠共 1,000）
  starMax: 5,
  // 工资：工资/天 = 派遣店当日收入 × 1% × 星级 × 工资系数
  wageRate: 0.01,
  // 抽奖：抽到重复伙伴转星光碎片
  drawDuplicateCompensation: {material_key: 'star_shard', count: 5},
  // 小游戏每日双倍次数（每款每天 5 次；持卡按卡 perks.doublePerDay 覆盖，见 game.mjs cardPerk）
  doubleRewardPerDay: 5,
  // 随机材料池（random_material 的落点）：材料 V2 §一 3 种等权（与客户端 game/js/mock.js 同池）；
  // 2026-12-02 福利批：原来只有 2 种（星光碎片/新鲜度），福利表 V1.2 的随机材料是 3 种，补升星碎片进来
  randomMaterialPool: ['star_shard', 'starup_fragment', 'freshness'],
  // 背包材料展示定义（与客户端 game/js/mock.js MAT_DEFS 同源；count 不放这里，读 game_materials 实时数；
  // kind 是背包页 9 个页签的分组：全部/材料/经验材料/货币/进度点数/演出道具/扩建材料/盲盒/称号）
  materialDefs: [
    {key: 'lottery_ticket', name: '抽奖券', kind: '材料', icon: 'mat_draw_ticket.png', desc: '用于幸运扭蛋，每次抽奖消耗 1 张。'},
    {key: 'travel_ticket', name: '差旅券', kind: '材料', icon: 'mat_travel_ticket.png', desc: '用于差旅，1 张 = 1 次差旅（池空时自动用券，券不占上限）。'},
    {key: 'star_shard', name: '星光碎片', kind: '材料', icon: 'mat_starlight_fragment.png', desc: '用于兑换抽奖券、升级装备。'}, // TEST-006 统一键：星光碎片只有一个材料键 star_shard（#29 补偿、#31 换卡、晋升、升星、全部奖励发放同键；旧键 starlight_fragment 作废，live 库 0 行无迁移；图标文件名保留）
    {key: 'starup_fragment', name: '升星碎片', kind: '材料', icon: 'mat_starup_fragment.png', desc: '用于伙伴升星。'},
    {key: 'talent_fragment', name: '人才碎片', kind: '材料', icon: 'mat_talent_fragment.png', desc: '扭蛋稀有奖品，用于抽取/兑换人才。'},
    {key: 'charm_fragment', name: '魅力碎片', kind: '材料', icon: 'mat_charm_fragment.png', desc: '用于提升艺人魅力。'},
    {key: 'freshness', name: '新鲜度', kind: '材料', icon: 'mat_freshness.png', desc: '生鲜超市进货获得，售卖商品时消耗。'},
    {key: 'microphone', name: '品牌联名话筒', kind: '演出道具', icon: 'mat_mic_brand.png', desc: '演出道具，用于举办演出。'},
    {key: 'partner_exp', name: '伙伴经验', kind: '经验材料', icon: 'mat_exp_partner.png', desc: '用于提升伙伴技能。'},
    {key: 'aptitude_exp', name: '资质经验', kind: '经验材料', icon: 'mat_exp_aptitude.png', desc: '用于提升伙伴资质。'},
    {key: 'training_insight', name: '特训感悟', kind: '经验材料', icon: 'mat_exp_training.png', desc: '用于伙伴特训。'},
    {key: 'school_exp', name: '培训经验', kind: '经验材料', icon: 'mat_exp_school.png', desc: '用于伙伴培训。'},
    // 心得经验 / 培训币（Batch 3-1 工厂招工—培训—奸商对决：培训产出；培训经验用现成 school_exp 键，不新建；
    // 图标 mat_exp_insight/mat_coin_train.png 待美术补，同 banquet_coin 先例：未获得前不渲染）
    {key: 'insight_exp', name: '心得经验', kind: '经验材料', icon: 'mat_exp_insight.png', desc: '用于提升人才天赋。'},
    {key: 'train_coin', name: '培训币', kind: '货币', icon: 'mat_coin_train.png', desc: '培训兑换商店货币，用于兑换成长道具。'},
    {key: 'promo_exp', name: '宣传经验', kind: '经验材料', icon: 'mat_exp_promo.png', desc: '用于提升宣传等级。'},
    {key: 'charm_point', name: '魅力点', kind: '进度点数', icon: 'mat_charm.png', desc: '用于提升艺人魅力。'},
    // 时尚度（活动系统 V1.2 §九第 0 步前置：系列活动任务完成时同步给 ×5，走 game_materials；
    // 图标 mat_fashion.png 待美术补，同 Batch 3-1 的 insight_exp/train_coin 先例：未获得前不渲染；
    // 时尚等级消费端不存在，先发只攒不用，等时尚等级系统落地再花）
    {key: 'fashion', name: '时尚度', kind: '进度点数', icon: 'mat_fashion.png', desc: '系列活动任务完成获得，用于提升时尚等级（时尚等级系统未落地前只攒不用）。'},
    {key: 'magnifier', name: '放大镜', kind: '扩建材料', icon: 'mat_magnifier.png', desc: '扩建材料，用于扩建店铺。'},
    {key: 'cheer_stick', name: '应援荧光棒', kind: '演出道具', icon: 'mat_lightstick.png', desc: '演出道具，用于艺人应援。'},
    {key: 'blueprint', name: '拓展图纸', kind: '扩建材料', icon: 'mat_blueprint.png', desc: '扩建材料，用于扩建店铺。'},
    {key: 'perfume_common', name: '香水·普通', kind: '演出道具', icon: 'mat_perfume_common.png', desc: '演出道具，送给艺人提升魅力 +1。'},
    {key: 'perfume_collection', name: '香水·典藏', kind: '演出道具', icon: 'mat_perfume_collection.png', desc: '演出道具，送给艺人提升魅力 +10。'},
    {key: 'perfume_supreme', name: '香水·至臻', kind: '演出道具', icon: 'mat_perfume_supreme.png', desc: '演出道具，送给艺人提升魅力 +20。'},
    {key: 'toolbox', name: '工具箱', kind: '扩建材料', icon: 'mat_toolbox.png', desc: '扩建材料，用于店铺装修。'},
    {key: 'furniture_coin', name: '家具币', kind: '货币', icon: 'mat_coin_furniture.png', desc: '用于购买家具装饰。'},
    {key: 'club_coin', name: '会馆币', kind: '货币', icon: 'mat_coin_club.png', locked: true, lockText: '未解锁', desc: '会馆货币，加入会馆后获得。'},
    {key: 'war_coin', name: '商战币', kind: '货币', icon: 'mat_coin_business.png', locked: true, lockText: '3名人才开', desc: '商战货币，拥有 3 名人才开启商战后获得。'},
    {key: 'banquet_coin', name: '宴会币', kind: '货币', icon: 'mat_coin_banquet.png', locked: true, lockText: '30级开', desc: '宴会货币，办宴/随礼获得。'}, // 宴会币图标 mat_coin_banquet.png 尚未画（art/materials 里只有商战/会馆/家具币），待美术补；玩家未获得宴会币前不渲染，无破图
    // 商城新增 V1（2026-12-02，主聊派单）：以下 24 种是钻石礼包/商战商城/会馆商城/宴会商城发放的材料，
    // 键/名/种/图标/描述与前端 mock.js MAT_DEFS 一字不差（前端 24 张真图标已就位，art/materials/ 512×512 RGBA）。
    {key: 'challenge_card', name: '挑战卡', kind: '材料', icon: 'mat_challenge_card.png', desc: '商战挑战用。'},
    {key: 'renovation_blueprint', name: '改造图纸', kind: '扩建材料', icon: 'mat_blueprint_renovation.png', desc: '人才升级道具。'},
    {key: 'hire_notice', name: '录用通知', kind: '材料', icon: 'mat_hire_notice.png', desc: '人才升级道具。'},
    {key: 'film_roll', name: '胶卷', kind: '演出道具', icon: 'mat_film_roll.png', desc: '拍戏用胶卷。'},
    {key: 'outfit_low', name: '低级衣服', kind: '材料', icon: 'mat_outfit_low.png', desc: '人才升级道具（衣服），低档。'},
    {key: 'pants_low', name: '低级裤子', kind: '材料', icon: 'mat_pants_low.png', desc: '人才升级道具（裤子），低档。'},
    {key: 'shoes_low', name: '低级鞋子', kind: '材料', icon: 'mat_shoes_low.png', desc: '人才升级道具（鞋子），低档。'},
    {key: 'outfit_mid', name: '中级衣服', kind: '材料', icon: 'mat_outfit_mid.png', desc: '人才升级道具（衣服），中档。'},
    {key: 'pants_mid', name: '中级裤子', kind: '材料', icon: 'mat_pants_mid.png', desc: '人才升级道具（裤子），中档。'},
    {key: 'shoes_mid', name: '中级鞋子', kind: '材料', icon: 'mat_shoes_mid.png', desc: '人才升级道具（鞋子），中档。'},
    {key: 'outfit_high', name: '高级衣服', kind: '材料', icon: 'mat_outfit_high.png', desc: '人才升级道具（衣服），高档。'},
    {key: 'pants_high', name: '高级裤子', kind: '材料', icon: 'mat_pants_high.png', desc: '人才升级道具（裤子），高档。'},
    {key: 'shoes_high', name: '高级鞋子', kind: '材料', icon: 'mat_shoes_high.png', desc: '人才升级道具（鞋子），高档。'},
    // 特级/神级碎片（人才晋升 V1 §三 + 用户 2026-12-03 13:24 表；设计 ID 特级 101064–101066、神级 101067–101069；只升不降，只能 20:1 合成上来 + 榜单/邮件得，商城不卖）
    {key: 'outfit_elite', name: '特级衣服', kind: '材料', icon: 'mat_outfit_elite.png', desc: '人才升级道具（衣服），特级。'},
    {key: 'pants_elite', name: '特级裤子', kind: '材料', icon: 'mat_pants_elite.png', desc: '人才升级道具（裤子），特级。'},
    {key: 'shoes_elite', name: '特级鞋子', kind: '材料', icon: 'mat_shoes_elite.png', desc: '人才升级道具（鞋子），特级。'},
    {key: 'outfit_divine', name: '神级衣服', kind: '材料', icon: 'mat_outfit_divine.png', desc: '人才升级道具（衣服），神级。'},
    {key: 'pants_divine', name: '神级裤子', kind: '材料', icon: 'mat_pants_divine.png', desc: '人才升级道具（裤子），神级。'},
    {key: 'shoes_divine', name: '神级鞋子', kind: '材料', icon: 'mat_shoes_divine.png', desc: '人才升级道具（鞋子），神级。'},
    {key: 'fish_small', name: '清蒸鲈鱼', kind: '材料', icon: 'mat_fish_small.png', desc: '开小型宴会的鱼道具。'},
    {key: 'wine_small', name: '桂花米酒', kind: '材料', icon: 'mat_wine_small.png', desc: '开小型宴会的酒道具。'},
    {key: 'fish_medium', name: '香煎银鳕鱼', kind: '材料', icon: 'mat_fish_medium.png', desc: '开中型宴会的鱼道具。'},
    {key: 'wine_medium', name: '陈年花雕', kind: '材料', icon: 'mat_wine_medium.png', desc: '开中型宴会的酒道具。'},
    {key: 'fish_large', name: '蓝鳍金枪鱼', kind: '材料', icon: 'mat_fish_large.png', desc: '开大型宴会的鱼道具。'},
    {key: 'wine_large', name: '窖藏佳酿', kind: '材料', icon: 'mat_wine_large.png', desc: '开大型宴会的酒道具。'},
    {key: 'fish_luxury', name: '深海鱼王盛宴', kind: '材料', icon: 'mat_fish_luxury.png', desc: '开豪华宴会的鱼道具。'},
    {key: 'wine_luxury', name: '大红袍茶', kind: '材料', icon: 'mat_wine_luxury.png', desc: '开豪华宴会的酒道具。'},
    {key: 'gift_pack_small', name: '小档随礼礼包', kind: '材料', icon: 'mat_gift_pack_small.png', desc: '随礼用礼包（小档）。'},
    {key: 'gift_pack_medium', name: '中档随礼礼包', kind: '材料', icon: 'mat_gift_pack_medium.png', desc: '随礼用礼包（中档）。'},
    {key: 'gift_pack_high', name: '高档随礼礼包', kind: '材料', icon: 'mat_gift_pack_high.png', desc: '随礼用礼包（高档）。'},
    {key: 'gift_pack_luxury', name: '特级随礼礼包', kind: '材料', icon: 'mat_gift_pack_luxury.png', desc: '随礼用礼包（特级）。'},
    // 阅历卡（V3 §15，2026-12-03 主聊派单；ID 101070/101071 按现有材料 ID 规则编，现有最大 101069 神级鞋子碎片）：
    // 背包“使用”直接加阅历（小卡 +10、大卡 +100），无等级限制、无每日使用上限，不占每日 280 阅历额度。
    // 图标 mat_exp_card_small/large.png 待美术补（同 banquet_coin 先例：未获得前不渲染）。
    {key: 'exp_card_small', name: '小阅历卡', kind: '经验材料', icon: 'mat_exp_card_small.png', desc: '使用 1 张 +10 阅历，不占每日阅历额度。'},
    {key: 'exp_card_large', name: '大阅历卡', kind: '经验材料', icon: 'mat_exp_card_large.png', desc: '使用 1 张 +100 阅历，不占每日阅历额度。'},
  ],
  // 阅历卡使用效果（V3 §15）：小卡 +10、大卡 +100（game.mjs itemUse 读这张表）。
  expCardExp: {exp_card_small: 10, exp_card_large: 100},
  // 工厂/关卡（mock FACTORY + 工厂 V5.1 公式，契约 V1.4）：单厂生鲜食品厂；收入 = incomePerSec × 等级/秒；
  // 气泡上限 bubbleCapSec（2 小时产出，客户端 levels 视图同口径按 2 小时封顶）；按压 120 次/级
  factory: {key: 'factory_1', name: '生鲜食品厂', pressesPerLevel: 120, incomePerSec: 2, bubbleCapSec: 7200},
  // Boss 战 V1（boss-battle-v1.md + boss-battle-numbers-v1.md + boss-hp-fix-v1.md (b)，主聊 2026-12-03 00:37 定 (b)）：
  // 每关满 120 次按压进 Boss 战（不直接升关），Boss 血归零才升关（+20 阅历）；玩家血归零卡住，Boss 血不重置；
  // 再打一次只回满玩家血，不动 Boss 血。玩家攻击力 = 1 + 工厂关卡等级 × 0.1（小数）；玩家血上限 = 100 + 工厂关卡等级；
  // “等级”口径定工厂关卡等级（主聊 2026-12-03 01:00 定；派单的“身份等级”是写错了——设计文件 + 模拟器 + mock 全是工厂等级，
  // 只有工厂等级才自洽，(b) 的验算才成立）。
  // Boss 每 10 秒攻击一次（技能伤害按档），懒结算。Boss 血 (b)：100/200/500/1000/1400/3000/3000。
  // Boss 名/技能/立绘与 files/art/boss/boss_01..07 对应。
  boss: {
    attackIntervalSec: 10, expOnWin: 20,
    playerHpBase: 100, playerHpPerLevel: 1,
    // 奸商对决 V2（时光 V3 §3，用户 2026-12-03 13:10 定）：攻击力 = 玩家最高单人才能力 / 200；
    // Boss 血量 = 预期最高能力 / 20（打 10 下）；门槛 = 血量 / 10（攻击力），不够打不动。
    // 预期最高单人才能力锚点（V3 §3 + V4 能力值算例）：Lv.2 林小满 2,010；Lv.10 11,100（派驻 10 + 1 星 + 人才 10 级）；
    // Lv.20 22,200；Lv.50 55,500；Lv.100 68,500（满级单人：派驻 50 + 5 星 + 人才 700 级 + 晋升 13 次）。
    // 锚点之间线性插值；Lv.1 按 Lv.2 取（血 100）；Lv.100 以上按 68,500 取（血 3,425）。
    // 总能力口径不取：5 人满队总能力 342,500 会让 Lv.100 的 Boss 形同虚设，单人满级才是锚点单位。
    attackDivisor: 200,
    abilityAnchors: [[2, 2000], [10, 11100], [20, 22200], [50, 55500], [100, 68500]],
    bands: [
      {maxLevel: 10, key: 'boss_01', name: '生鲜大亨', skill: '生鲜降价', image: 'boss_01_生鲜大亨.png', skillDamage: 2},
      {maxLevel: 20, key: 'boss_02', name: '服装巨头', skill: '服装打折', image: 'boss_02_服装巨头.png', skillDamage: 2},
      {maxLevel: 30, key: 'boss_03', name: '玩具霸主', skill: '玩具降价', image: 'boss_03_玩具霸主.png', skillDamage: 3},
      {maxLevel: 50, key: 'boss_04', name: '甜品女王', skill: '甜品降价', image: 'boss_04_甜品女王.png', skillDamage: 3},
      {maxLevel: 100, key: 'boss_05', name: '美妆巨头', skill: '美妆降价', image: 'boss_05_美妆巨头.png', skillDamage: 5},
      {maxLevel: 150, key: 'boss_06', name: '商场巨头', skill: '商场降价', image: 'boss_06_商场巨头.png', skillDamage: 5},
      {maxLevel: 300, key: 'boss_07', name: '时尚大亨', skill: '时尚降价', image: 'boss_07_时尚大亨.png', skillDamage: 10},
    ],
  },
  // 商战六人阵容 + 绝活（时光 V3 §2.2，第二批 2.2；用户 2026-12-03 13:10 定六人阵容 + 绝活 + 挑战卡 + 6 小时恢复）。
  // 对手是 PvE 段位 ladder（不是真人 PvP）：AI 生成 6 名对手，名字从人才池里取，单人能力按段位定。
  // 段位 7 档每档 3 星：赢 +1 星，输 −1 星（青铜不掉星）；3 星满升档，0 星输了掉回上一档（掉档后 2 星）。
  // 绝活每名人才 1 个，分 3 类，各 +10%/级，1–5 级：①积分加成（商战积分多得）、②对手减分（对手战力打折）、
  // ③能力加成（己方出战能力加成）。类型按人才 domain 定（商贸→积分、时尚→减分、潮玩→能力、餐饮→积分）。
  // 战斗：比双方 6 名人才总能力 + 绝活：己方战力 = 能力之和 × (1 + 10% × ③绝活总级数）；
  // 对手战力 = 能力之和 × max(0.5, 1 − 10% × ②绝活总级数）（减分最多打五折，不归零）；战力高者赢，平局算玩家赢。
  // 积分：赢 +30、输 +10，再 × (1 + 10% × ①绝活总级数）取整。商战币：赢 +100、输 +30，每日首胜另 +200。
  // 每周结算：周一（上海）按段位发商战币（懒结算，读战况/出战时发，一周一次）。
  // 挑战机会：上限 1 次，6 小时恢复 1 次；挑战卡（材料 challenge_card）可在无机会时立即顶 1 次。
  war: {
    teamSize: 6,
    challengesMax: 1, challengeRecoverHours: 6,
    // 商战 V1.2：周一–周六全天开放，周日关闭（危机日）；周日挑战报 WAR_CLOSED_SUNDAY。
    closedWeekday: 0, // 0 = 周日（Intl weekday: Sun=0）
    tiers: [
      {key: 'bronze', name: '青铜'}, {key: 'silver', name: '白银'}, {key: 'gold', name: '黄金'},
      {key: 'platinum', name: '铂金'}, {key: 'diamond', name: '钻石'}, {key: 'master', name: '大师'},
      {key: 'king', name: '王者'},
    ],
    starsMax: 3,
    // 对手单人能力（后端定）：6 人队总能力约青铜 7.2k → 王者 330k；新号队（林小满 2010 + 5 名 1k 档）约 7k 可打青铜；
    // 满级队（6 名 68.5k）约 411k 可打王者。每人 ±10% 随机浮动。
    opponentAbilityPerStaff: [1200, 2500, 5000, 10000, 20000, 35000, 55000],
    opponentAbilityJitter: 0.10,
    opponentReduceCap: 0.5,
    winPoints: 30, losePoints: 10,
    winWarCoin: 100, loseWarCoin: 30, dailyFirstWinWarCoin: 200,
    weeklyRewardWarCoin: [50, 100, 200, 300, 500, 800, 1200],
    skills: {
      score: {key: 'war_skill_score', name: '聚财有道', type: 'score', desc: '商战积分 +10%/级'},
      reduce: {key: 'war_skill_reduce', name: '釜底抽薪', type: 'reduce', desc: '对手战力 −10%/级'},
      power: {key: 'war_skill_power', name: '势如破竹', type: 'power', desc: '出战人才能力 +10%/级'},
    },
    skillDomainMap: {商贸: 'score', 时尚: 'reduce', 潮玩: 'power', 餐饮: 'score'},
    skillMaxLevel: 5,
    skillUpgradeCostPerLevel: 100, // 升到 L 级花费 100×L 商战币（1→2 花 200，4→5 花 500）
    // 商战鼓舞 V1.2 §2.4（用户定，2026-12-04）：每场最多 5 次，每次 +10% 伤害（加法叠加，5 次 +50%），
    // 只对本场有效；第 n 次花费 5,000×n 钞票（满 5 次共 75,000）。鼓舞乘在己方战力（伤害）上，不加积分；与星级制并行。
    inspireMaxCount: 5, inspireDamagePerCount: 0.10, inspireCostPerCount: 5000,
  },
  // 艺人羁绊（时光机制第二批 2.3，V3 §2.2）：45 名艺人各配 1 名羁绊人才（配对表见 bonds；
  // 规则：同性别优先、同档位优先，林小满—安琪固定；苏棠是人才不是艺人，林小满—苏棠那对作废。
  // 配置里无 gender 字段，性别按名字惯用性别推断——45 对里 44 对同性别（男艺人 23 名、男人才 22 名，
  // 必然有 1 对跨性别：王霁寒—林梦瑶）；同档位 32/45；剩下 7 名人才无羁绊艺人（等新艺人出了再配）。
  // 技能类型按艺人档位定（后端定）：T1–T2 固定（每级 +100 能力）、T3–T5 百分比（每级 +1% 基础能力）。
  bond: {
    maxLevel: 10,
    upgradeCostPerLevel: 100, // 升到 L 级花费 100×L 宣传经验（1→2 花 200，9→10 花 1000；满级累计 5400）
    fixedBonusPerLevel: 100,
    percentBonusPerLevel: 1, // 每级 +1% 基础能力（(派驻+星级)×1000 部分，向下取整）
    promoExpPerFilm: 10, // 每拍 1 部戏 +10 宣传经验
    promoExpPerCheer: 5, // 每天每名艺人首次点赞 +5 宣传经验
    skillNames: {fixed: '情比金坚', percent: '珠联璧合'},
  },
  // 羁绊配对表：artist_key → {staff_key, skill_type}（后端按 V3 §2.2 规则生成，见 /tmp/bond_pair.py；
  // 档位/性别按 CFG.staff 与 CFG.artistRoster 的 tier + 名字惯用性别配，单表可改）。
  bonds: {
    houwanqing: {staff_key: 'sutang', skill_type: 'percent'}, // 侯婉清 T3 — 苏棠 T3
    linxiaowan: {staff_key: 'lutiantian', skill_type: 'percent'}, // 林小婉 T3 — 陆甜甜 T3
    chensisi: {staff_key: 'guwanqing', skill_type: 'percent'}, // 陈思思 T4 — 顾晚晴 T4
    zhouyutong: {staff_key: 'qiaoyinuo', skill_type: 'percent'}, // 周雨桐 T3 — 乔一诺 T3
    luman: {staff_key: 'liangzhengyan', skill_type: 'percent'}, // 陆瀚 T4 — 梁正言 T4
    lexuanxuan: {staff_key: 'xuman', skill_type: 'percent'}, // 乐莹莹 T3 — 许蔓 T3
    suke: {staff_key: 'yeqinghe', skill_type: 'fixed'}, // 苏可 T2 — 叶青禾 T2
    yaoanran: {staff_key: 'chensiyu', skill_type: 'fixed'}, // 姚安然 T2 — 陈思雨 T2
    tianxinyue: {staff_key: 'tangxiaotang', skill_type: 'percent'}, // 甜心玥 T5 — 唐小糖 T5
    yangli: {staff_key: 'baizhi', skill_type: 'percent'}, // 杨丽 T4 — 白芷 T4
    qinxue: {staff_key: 'suwenjing', skill_type: 'fixed'}, // 秦雪 T2 — 苏文静 T2
    dailuming: {staff_key: 'hexiaoyu', skill_type: 'fixed'}, // 戴鹿鸣 T1 — 何晓雨 T1
    linyan: {staff_key: 'xuziang', skill_type: 'percent'}, // 林炎 T4 — 徐子昂 T4
    litianyou: {staff_key: 'guotiancheng', skill_type: 'percent'}, // 李天佑 T4 — 郭天成 T5
    lichengze: {staff_key: 'zhaotianyu', skill_type: 'percent'}, // 李承泽 T3 — 赵天宇 T3
    luyuan: {staff_key: 'limingyuan', skill_type: 'percent'}, // 陆远 T3 — 李明远 T3
    chenjunyu: {staff_key: 'chenzhiyuan', skill_type: 'percent'}, // 陈君玉 T4 — 陈志远 T5
    wujunfeng: {staff_key: 'zhouzihao', skill_type: 'percent'}, // 吴峻峰 T3 — 周子豪 T3
    zhangyida: {staff_key: 'liuwenbo', skill_type: 'fixed'}, // 张益达 T2 — 刘文博 T2
    wuhao: {staff_key: 'cuijianjun', skill_type: 'percent'}, // 吴浩 T3 — 崔建军 T3
    dapeng: {staff_key: 'hanyian', skill_type: 'fixed'}, // 大鹏 T1 — 韩亦安 T1
    handong: {staff_key: 'zhangwei', skill_type: 'fixed'}, // 韩东 T2 — 张伟 T2
    zhangyang: {staff_key: 'zhangjinsong', skill_type: 'fixed'}, // 张扬 T2 — 张劲松 T2
    zhouxingyu: {staff_key: 'jiangchaosheng', skill_type: 'percent'}, // 周星宇 T5 — 江潮生 T7
    anqi: {staff_key: 'linxiaoman', skill_type: 'fixed'}, // 安琪 T1 — 林小满 T2（开局赠送对，固定）
    luoyufei: {staff_key: 'gaoya', skill_type: 'fixed'}, // 洛雨霏 T1 — 高雅 T1
    yanruoxi: {staff_key: 'zhanglihua', skill_type: 'fixed'}, // 颜若溪 T2 — 张丽华 T2
    wenyanning: {staff_key: 'xiameng', skill_type: 'fixed'}, // 温雅宁 T2 — 夏梦 T2
    muxinglan: {staff_key: 'tangyouyou', skill_type: 'percent'}, // 慕星澜 T3 — 唐悠悠 T3
    songqingyi: {staff_key: 'liwanting', skill_type: 'percent'}, // 宋清漪 T3 — 李婉婷 T3
    huojingshu: {staff_key: 'qinguanlan', skill_type: 'percent'}, // 霍静姝 T4 — 秦观澜 T4
    liuxingyao: {staff_key: 'shenmanqing', skill_type: 'percent'}, // 柳星遥 T4 — 沈曼卿 T4
    xiexingyue: {staff_key: 'suqing', skill_type: 'percent'}, // 谢星玥 T4 — 苏晴 T4
    yuwanzhou: {staff_key: 'miduoduo', skill_type: 'percent'}, // 郁晚舟 T5 — 米朵朵 T5
    jixuanji: {staff_key: 'ailin', skill_type: 'percent'}, // 纪璇玑 T5 — 艾琳 T6
    fujingxing: {staff_key: 'luozijie', skill_type: 'fixed'}, // 傅景行 T1 — 罗子杰 T1
    zhouyushen: {staff_key: 'zhaodahai', skill_type: 'fixed'}, // 周聿深 T2 — 赵大海 T2
    weilinyuan: {staff_key: 'chenmo', skill_type: 'percent'}, // 魏临渊 T3 — 陈默 T4
    xueyanli: {staff_key: 'shenxingye', skill_type: 'percent'}, // 薛宴礼 T4 — 沈星野 T6
    zhongyanbai: {staff_key: 'gaoyongnian', skill_type: 'percent'}, // 钟砚白 T5 — 高永年 T7
    fengziqi: {staff_key: 'zhaoyanzhou', skill_type: 'fixed'}, // 冯子期 T1 — 赵砚舟 T2
    jiangyunche: {staff_key: 'chengyu', skill_type: 'fixed'}, // 蒋云澈 T2 — 程聿 T3
    caimingyan: {staff_key: 'wanghaoyu', skill_type: 'percent'}, // 蔡明晏 T3 — 王浩宇 T4
    zhengshutong: {staff_key: 'zhangyuhang', skill_type: 'percent'}, // 郑疏桐 T4 — 张宇航 T6
    wangjihan: {staff_key: 'linmengyao', skill_type: 'percent'}, // 王霁寒 T5 — 林梦瑶 T4（唯一跨性别对：男艺人 23 名、男人才 22 名）
  },
  // 自动研发 V1（用户 2026-12-02 23:18 原话为准，auto-rd-v1.md 的 5 分钟/3 分钟作废）：
  // 月卡/年卡都是一秒按一次；年卡只要在线就按（任意界面），月卡必须待在工厂界面才按（离开停）。
  // 按压次数无每日上限——用户 2026-12-02 23:44 定：120 次是每关的按压数（满 120 升关），
  // 不是每天的上限；每天硬上限 PRESS_DAILY_CAP 已删（2026-12-03），每按一次都给经验，无例外。
  // 只在线时进行（懒结算：levels()/state() 读时补算）；开关默认开（可关），无卡不可用。
  // 费用/奖励与手动按压完全一致（见 levelsPress）。
  autoRd: {intervalSec: {monthly: 1, yearly: 1}},
  // 特训每日上限（用户 2026-12-02 23:44 决定⑦：每人每天 5 次培训按压；mock 同口径——
  // 计数在玩家身上，不按伙伴分；超了返 TRAINING_DAILY_LIMIT，不扣费、不耗感悟）
  training: {dailyLimit: 5},
  // 工厂招工—培训—奸商对决（Batch 3-1，设计 files/batch3-factory-recruit-train-duel-design-v1.md；
  // 总指挥 2026-12-03 17:40 定：按压先不动、新系统并行；招工扁平 100/人；对决每下给 Boss 血量上限/100；
  // 培训经验用现成 school_exp 键；心得经验/培训币是新材料；数值除 trainDailyLimit 外都是工作值）
  factoryRecruitTrain: {
    recruitCostPerWorker: 100, // 招工 100 钞票/人，扁平（工作值）
    workersPerLevel: 10, // 员工上限 = 工厂等级 × 10（工作值）
    progressPerLevel: 100, // 升 1 关要 100 点进度（工作值）
    trainCostPerLevel: 100, // 培训 100 钞票/级（工作值）
    trainPartnerExpPerLevel: 10, // 培训产出伙伴经验 = 培训等级 × 10（工作值）
    trainDailyLimit: 5, // 培训每天 5 次（已批数，与现行特训 5 次/天同值，不同计数器）
    inspireCost: 1000, // 鼓舞 1,000 钞票/次（工作值）
    inspireBoostPct: 10, // 鼓舞每次 +10% 攻击力，叠加、1 次对决有效（用户 2026-12-04 定）
    inspireBoostMaxPct: 50, // 鼓舞叠加上限 +50%（5 次封顶，用户 2026-12-04 定）
    inspireDailyLimit: 5, // 鼓舞每天 5 次（用户 2026-12-04 定，原工作值 3 次）
  },
  // 活动系统 + 活跃宝箱（设计 files/event-system-activity-chest-design-v1.md；总指挥 2026-12-03 18:04 定）：
  // 活跃度 7 个来源（每来源给数 + 日上限；主线任务无日上限）；差旅的数与开关仍以 CFG.travel 为准
  // （activityPerTrip/activityDailyCap，钩子已实现不改），本段 sources.travel 只作 G1 管理端视图的镜像，
  // 写回时透传到 CFG.travel。宝箱三档 50/100/150（已定）；时尚度 ×5/次与活跃度同速（已定）。
  activity: {
    chestTiers: [
      {tier: 1, threshold: 50, rewards: {cash: 5000, random_material: 1}},
      {tier: 2, threshold: 100, rewards: {cash: 10000, random_material: 2, lottery_ticket: 1}},
      {tier: 3, threshold: 150, rewards: {diamond: 20, random_material: 3, lottery_ticket: 1, star_shard: 10}},
    ],
    sources: {
      daily_tasks: {points: 20, cap: 100, enabled: true}, // 每日任务 ×20/个，5 个 = 日 cap 100
      checkin: {points: 10, cap: 10, enabled: true}, // 签到 ×10/天，日 cap 10
      travel: {points: 5, cap: 30, enabled: true}, // 差旅 ×5/次，日 cap 30（与 CFG.travel 同值，见上注）
      event: {points: 5, cap: 30, enabled: true}, // 系列活动任务 ×5/次，events 桶日 cap 30
      film: {points: 5, cap: 15, enabled: true}, // 拍戏 ×5/部，日 cap 15
      war: {points: 5, cap: 10, enabled: true}, // 商战 ×5/次，日 cap 10
      main: {points: 10, cap: null, enabled: true}, // 主线任务 ×10/条，无日上限（有意：单日可冲档）
    },
    fashionPerEvent: 5, // 系列活动任务完成同步给时尚度 ×5（不占活跃度桶，不设日上限）
  },
  // 系列活动任务目录（设计 files/series-event-task-catalog-design-v1.md V1.3；总指挥 2026-12-03 17:59 定）：
  // 10 项每日系列任务 + 8 项系列任务；任务键全局唯一，14 个系列共用；检查源在 game.mjs 里按 key 落，
  // 管理端只能改每项的 target 数值与 enabled 开关（走 G1 新段 series_event_tasks），改键/改检查源要发版。
  seriesEventTasks: [
    {key: 'se_daily_tasks_3', title: '每日任务达人', kind: 'daily', target: 3},
    {key: 'se_daily_minigame_2', title: '小游戏热身', kind: 'daily', target: 2},
    {key: 'se_daily_restock_1', title: '进货上架', kind: 'daily', target: 1},
    {key: 'se_daily_film_1', title: '开机拍戏', kind: 'daily', target: 1},
    {key: 'se_daily_press_30', title: '工厂开工', kind: 'daily', target: 30},
    {key: 'se_daily_train_1', title: '培训一次', kind: 'daily', target: 1},
    {key: 'se_daily_gacha_1', title: '幸运一抽', kind: 'daily', target: 1},
    {key: 'se_daily_travel_1', title: '出差一次', kind: 'daily', target: 1},
    {key: 'se_daily_war_1', title: '商战一场', kind: 'daily', target: 1},
    {key: 'se_daily_online_30', title: '在线半小时', kind: 'daily', target: 30},
    {key: 'se_series_shops_3', title: '三店掌柜', kind: 'series', target: 3},
    {key: 'se_series_income_100w', title: '百万身家', kind: 'series', target: 1000000},
    {key: 'se_series_film_10', title: '十部作品', kind: 'series', target: 10},
    {key: 'se_series_levels_10', title: '工厂十级', kind: 'series', target: 10},
    {key: 'se_series_exam_ch3', title: '通过第三章考试', kind: 'series', target: 1},
    {key: 'se_series_staff_6', title: '六名人才', kind: 'series', target: 6},
    {key: 'se_series_minigame_3star_5', title: '五次三星', kind: 'series', target: 5},
    {key: 'se_series_gacha_10', title: '十连抽奖', kind: 'series', target: 10},
  ],
  // 伙伴经验重算 V1（partner-exp-recalc-v1.md，用户 2026-12-02 23:18 原话：越给越多、随关卡涨）：
  // 按压一次给多少随工厂关卡走：[关卡上限, 经验]；L1–10 +10、L11–20 +100、L21–30 +1,000、
  // L31–40 +2,000、L41–50 +5,000、L51–60 +10,000、L61–70 +20,000、L71–80 +50,000、
  // L81–90 +100,000、L91–100 +200,000、L101–150 +500,000、L151–200 +1,000,000、L201–300 +2,000,000；
  // 300 关以上按最后一档 +2,000,000。每天 120 次上限内都给（超上限的按压不存在，硬上限拦住）。
  // 工厂研发伙伴经验按百分比（factory-partner-exp-percent-v2，用户 2026-12-01 23:24 定 Q1；审计 9 项⑨，2026-12-04 落地）：
  // 每次按压 max(1, min(2, floor(当次钞票 × 0.01%)))；特训翻倍 max(2, min(4, floor(当次钞票 × 0.02%)))；每按一次都给，无每日上限（用户 2026-12-02 23:44 决定⑥）。
  // 随关卡表 partnerExpByLevel 已作废删除。
  partnerExpPercent: {rate: 0.0001, min: 1, max: 2, trainingRate: 0.0002, trainingMin: 2, trainingMax: 4},

  // 6 家店：基础收益 = 1 级每分钟钞票；每升 1 级 +10%（用户已确认）；
  // 升级费 = 当前每分钟收益 × (5 + 0.05×当前等级) 分钟
  shops: {
    fastfood: {name: '快餐店', floor: 1, domain: '餐饮', unlockLevel: 1, unlockCash: 0, baseCashPerMin: 30,
      items: ['烤炉', '炸锅', '收银台', '餐桌', '外卖柜']},
    supermarket: {name: '生鲜超市', floor: 1, domain: '商贸', unlockLevel: 5, unlockCash: 500, baseCashPerMin: 54,
      items: ['冷柜', '蔬果架', '收银台', '仓储间', '促销区']},
    clothing: {name: '服装店', floor: 1, domain: '时尚', unlockLevel: 10, unlockCash: 2000, baseCashPerMin: 90,
      items: ['衣架', '模特', '试衣间', '收银台', '橱窗']},
    toy: {name: '玩具盲盒店', floor: 2, domain: '潮玩', unlockLevel: 15, unlockCash: 8000, baseCashPerMin: 165,
      items: ['盲盒墙', '玩偶架', '收银台', '展示柜', '扭蛋机']},
    dessert: {name: '甜品咖啡店', floor: 2, domain: '餐饮', unlockLevel: 20, unlockCash: 25000, baseCashPerMin: 285,
      items: ['蛋糕柜', '咖啡机', '烤箱', '座位区', '收银台']},
    beauty: {name: '美妆精品店', floor: 2, domain: '时尚', unlockLevel: 25, unlockCash: 80000, baseCashPerMin: 480,
      items: ['香水架', '口红墙', '试妆台', '收银台', '橱窗']},
    // 7–20 号店（用户 2026-12-02 23:44 决定①：20 家店全上；解锁等级按该决定，
    // floor/domain/unlockCash/设备名照前端 mock.js SHOPS + SHOP_EQUIPMENT 原样抄——mock 是镜像源；
    // 每分钟收益：用户 2026-12-03 06:30 定按策划重标表（pet-shop-gap-analysis-v1.md §二，×1.6 从美妆 480 起：
    // 宠物 768……游戏厅 345,876），2026-12-03 06:31 后端改；解锁阶梯与开店费不动。
    // 注意：unlockCash 是布局稿/mock 的建议值，计划 V1.4 F11 已标明 14–20 店超开店费铁律
    // （≤该级玩家 3 天日收入），阶段 4 按 F2 统一口径后下调，本批只求与 mock 一致，不自算新价；
    // 2026-12-04 曾按模拟器 unlock-fee-cut-v1 下调 13–20 店（母婴 2.25 亿……游戏厅 108 亿）并上服，
    // 用户当即叫停（降太多：到那阶段玩家日收入已过百亿，降完太便宜）、表作废，2026-12-04 ~01:3x 已滚回原价；
    // 等模拟器按真实收入重算、新表批了再改。
    // 新店开店不送人才（每店 1 名对口人才名字待美术提案，计划 V1.4 §5.1），staff_unlocked 为空。
    pet: {name: '宠物店', floor: 3, domain: '商贸', unlockLevel: 35, unlockCash: 250000, baseCashPerMin: 768,
      items: ['宠物笼', '洗澡台', '美容台', '收银台', '寄养区']},
    flower: {name: '花店', floor: 3, domain: '时尚', unlockLevel: 40, unlockCash: 800000, baseCashPerMin: 1229,
      items: ['花架', '冷藏柜', '包装台', '收银台', '插花区']},
    book: {name: '书店', floor: 3, domain: '商贸', unlockLevel: 45, unlockCash: 2500000, baseCashPerMin: 1966,
      items: ['书架', '阅读区', '收银台', '展示柜', '借阅台']},
    jewel: {name: '珠宝店', floor: 4, domain: '时尚', unlockLevel: 50, unlockCash: 8000000, baseCashPerMin: 3146,
      items: ['珠宝柜', '展示台', '鉴定台', '收银台', '保险柜']},
    sport: {name: '运动用品店', floor: 4, domain: '潮玩', unlockLevel: 55, unlockCash: 25000000, baseCashPerMin: 5033,
      items: ['货架', '展示区', '试穿区', '收银台', '器材区']},
    home: {name: '家居生活馆', floor: 4, domain: '商贸', unlockLevel: 60, unlockCash: 80000000, baseCashPerMin: 8053,
      items: ['样板间', '货架', '收银台', '展示柜', '定制台']},
    baby: {name: '母婴店', floor: 5, domain: '商贸', unlockLevel: 65, unlockCash: 250000000, baseCashPerMin: 12885,
      items: ['货架', '试用区', '收银台', '展示柜', '课堂区']},
    appliance: {name: '电器店', floor: 5, domain: '商贸', unlockLevel: 70, unlockCash: 800000000, baseCashPerMin: 20616,
      items: ['货架', '展示区', '维修台', '收银台', '体验区']},
    stationery: {name: '文具店', floor: 6, domain: '商贸', unlockLevel: 75, unlockCash: 2400000000, baseCashPerMin: 32985,
      items: ['货架', '展示柜', '收银台', '定制台', '书写区']},
    bag: {name: '箱包店', floor: 6, domain: '时尚', unlockLevel: 80, unlockCash: 7200000000, baseCashPerMin: 52777,
      items: ['展示柜', '货架', '收银台', '修复台', '橱窗']},
    gym: {name: '健身房', floor: 6, domain: '潮玩', unlockLevel: 85, unlockCash: 21600000000, baseCashPerMin: 84442,
      items: ['器械区', '瑜伽室', '更衣室', '前台', '淋浴区']},
    cinema: {name: '电影院', floor: 7, domain: '潮玩', unlockLevel: 90, unlockCash: 64800000000, baseCashPerMin: 135108,
      items: ['放映厅', '售票处', '零食柜', '座椅区', '海报墙']},
    salon: {name: '美发沙龙', floor: 7, domain: '时尚', unlockLevel: 95, unlockCash: 194400000000, baseCashPerMin: 216173,
      items: ['洗发区', '剪发椅', '染发区', '美甲台', '前台']},
    arcade: {name: '游戏厅', floor: 7, domain: '潮玩', unlockLevel: 100, unlockCash: 583200000000, baseCashPerMin: 345876,
      items: ['娃娃机区', '赛车区', '跳舞机', 'VR 区', '兑币机']},
  },
  // 每家店的设备名按 items 顺序编号：item_key = `item_${index + 1}`
  itemKey: index => `item_${index + 1}`,

  // 20 名伙伴（计划 V1.4 §5.1，用户 2026-12-01 18:06 已批；档位与资质定死，获得时不变）：
  // 6 名开店解锁（每店 1 名），14 名抽奖券抽取；domain 为专精领域，只能派到同领域店铺；
  // specialty 为原特长（小游戏专长，计划 §5.1 建议值，本版后端不做服务端落点，见契约 V1.4 §C）
  staff: [
    {key: 'linxiaoman', name: '林小满', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 2, unlock: 'shop', special: {type: 1, name: '快餐手艺', icon: 'special_shop'}},
    {key: 'sutang', name: '苏棠', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'shop', special: {type: 2, name: '人见人爱', icon: 'special_popularity'}},
    {key: 'guwanqing', name: '顾晚晴', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 4, unlock: 'shop', special: {type: 5, name: '腹有诗书', icon: 'special_exp'}},
    {key: 'shenxingye', name: '沈星野', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 6, unlock: 'shop', special: {type: 6, name: '星途璀璨', icon: 'special_film'}, fixedCard: true},
    {key: 'lutiantian', name: '陆甜甜', shop: 'dessert', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'shop', special: {type: 6, name: '星光甜心', icon: 'special_film'}},
    {key: 'baizhi', name: '白芷', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 4, unlock: 'shop', special: {type: 6, name: '点睛之笔', icon: 'special_film'}},
    {key: 'qiaoyinuo', name: '乔一诺', shop: 'fastfood', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'draw', special: {type: 2, name: '流量担当', icon: 'special_popularity'}},
    {key: 'chenmo', name: '陈默', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'draw', special: {type: 3, name: '沉默利刃', icon: 'special_war'}},
    {key: 'tangxiaotang', name: '唐小糖', shop: 'dessert', domain: '餐饮', specialty: '收益加成', tier: 5, unlock: 'draw', special: {type: 6, name: '星途护航', icon: 'special_film'}, fixedCard: true},
    {key: 'ailin', name: '艾琳', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 6, unlock: 'draw', special: {type: 6, name: '霓裳羽衣', icon: 'special_film'}, fixedCard: true},
    {key: 'jiangchaosheng', name: '江潮生', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 7, unlock: 'draw', special: {type: 3, name: '商海弄潮', icon: 'special_war'}, fixedCard: true},
    {key: 'miduoduo', name: '米朵朵', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 5, unlock: 'draw', special: {type: 6, name: '星光萌主', icon: 'special_film'}, fixedCard: true},
    {key: 'qinguanlan', name: '秦观澜', shop: 'toy', domain: '潮玩', specialty: '收益加成', tier: 4, unlock: 'draw', special: {type: 3, name: '运筹帷幄', icon: 'special_war'}},
    {key: 'xuman', name: '许蔓', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 3, unlock: 'draw', special: {type: 6, name: '红毯造型', icon: 'special_film'}},
    {key: 'yeqinghe', name: '叶青禾', shop: 'beauty', domain: '时尚', specialty: '上架速度', tier: 2, unlock: 'draw', special: {type: 2, name: '美妆主播', icon: 'special_popularity'}},
    {key: 'shenmanqing', name: '沈曼卿', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 4, unlock: 'draw', special: {type: 2, name: '颜值担当', icon: 'special_popularity'}},
    {key: 'chengyu', name: '程聿', shop: 'dessert', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'draw', special: {type: 1, name: '烘焙巧手', icon: 'special_shop'}},
    {key: 'hexiaoyu', name: '何晓雨', shop: 'fastfood', domain: '餐饮', specialty: '耐心延长', tier: 1, unlock: 'draw', special: {type: 1, name: '出餐神速', icon: 'special_shop'}},
    {key: 'zhaoyanzhou', name: '赵砚舟', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'draw', special: {type: 4, name: '精益求精', icon: 'special_factory'}},
    {key: 'hanyian', name: '韩亦安', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 1, unlock: 'draw', special: {type: 4, name: '任劳任怨', icon: 'special_factory'}},
    // 系列 V1.2 新人才 32 名（unlock: 'series'）：只走星光卡/系列卡，不进 #8 抽奖池、不进年卡赠礼池。
    // 专精领域与主场店：策划 2026-12-02 02:39 确认（商贸 16 / 时尚 7 / 潮玩 6 / 餐饮 3）：商贸=职业丽人+知性干练+商务精英+知性学者（含徐子昂医生，医疗商业）；
    // 时尚=明艳华贵+青春活力（夏梦/王小美/许晴）；潮玩=休闲街头+赵雨欣+张劲松；餐饮=高永年/崔建军/赵大海（厨师）。主场店取该领域的首店（餐饮 fastfood / 商贸 supermarket / 时尚 clothing / 潮玩 toy），管理端可改。
    {key: 'suqing', name: '苏晴', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 5, name: '蕙质兰心', icon: 'special_exp'}, series: 'zhiyeliren'},
    {key: 'tangyouyou', name: '唐悠悠', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', special: {type: 1, name: '鲜品行家', icon: 'special_shop'}, series: 'zhiyeliren'},
    {key: 'chensiyu', name: '陈思雨', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', special: {type: 4, name: '细致入微', icon: 'special_factory'}, series: 'zhiyeliren'},
    {key: 'linmengyao', name: '林梦瑶', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 5, name: '学富五车', icon: 'special_exp'}, series: 'zhiyeliren'},
    {key: 'wangxiaoyun', name: '汪晓芸', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 5, name: '书香门第', icon: 'special_exp'}, series: 'zhixingganlian'},
    {key: 'liwanting', name: '李婉婷', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', special: {type: 4, name: '井井有条', icon: 'special_factory'}, series: 'zhixingganlian'},
    {key: 'suwenjing', name: '苏文静', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', special: {type: 4, name: '心灵手巧', icon: 'special_factory'}, series: 'zhixingganlian'},
    {key: 'zhanglihua', name: '张丽华', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', special: {type: 1, name: '生鲜管家', icon: 'special_shop'}, series: 'zhixingganlian'},
    {key: 'zhaowanqing', name: '赵婉清', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 4, unlock: 'series', special: {type: 5, name: '才华横溢', icon: 'special_exp'}, series: 'mingyanhuagui'},
    {key: 'chenmeiling', name: '陈美玲', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 3, unlock: 'series', special: {type: 5, name: '知书达理', icon: 'special_exp'}, series: 'mingyanhuagui'},
    {key: 'gaoya', name: '高雅', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 1, unlock: 'series', special: {type: 2, name: '优雅代言', icon: 'special_popularity'}, series: 'mingyanhuagui'},
    {key: 'tangwaner', name: '唐婉儿', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 6, unlock: 'series', special: {type: 1, name: '量体裁衣', icon: 'special_shop'}, series: 'mingyanhuagui'},
    {key: 'xiameng', name: '夏梦', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 2, unlock: 'series', special: {type: 1, name: '穿搭达人', icon: 'special_shop'}, series: 'qingchunhuoli'},
    {key: 'wangxiaomei', name: '王小美', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 1, unlock: 'series', special: {type: 1, name: '巧手缝纫', icon: 'special_shop'}, series: 'qingchunhuoli'},
    {key: 'xuqing', name: '许晴', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 3, unlock: 'series', special: {type: 1, name: '穿衣有道', icon: 'special_shop'}, series: 'qingchunhuoli'},
    {key: 'zhaoyuxin', name: '赵雨欣', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 3, unlock: 'series', special: {type: 2, name: '萌力全开', icon: 'special_popularity'}, series: 'qingchunhuoli'},
    {key: 'wanghaoyu', name: '王浩宇', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 4, name: '效率专家', icon: 'special_factory'}, series: 'shangwujingying'},
    {key: 'zhaotianyu', name: '赵天宇', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', special: {type: 3, name: '锋芒毕露', icon: 'special_war'}, series: 'shangwujingying'},
    {key: 'guotiancheng', name: '郭天成', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 5, unlock: 'series', special: {type: 3, name: '纵横商场', icon: 'special_war'}, series: 'shangwujingying'},
    {key: 'chenzhiyuan', name: '陈志远', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 5, unlock: 'series', special: {type: 3, name: '志在必得', icon: 'special_war'}, series: 'shangwujingying'},
    {key: 'limingyuan', name: '李明远', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', special: {type: 5, name: '博闻强记', icon: 'special_exp'}, series: 'zhixingxuezhe'},
    {key: 'liuwenbo', name: '刘文博', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', special: {type: 1, name: '精打细算', icon: 'special_shop'}, series: 'zhixingxuezhe'},
    {key: 'liangzhengyan', name: '梁正言', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 5, name: '学识渊博', icon: 'special_exp'}, series: 'zhixingxuezhe'},
    {key: 'xuziang', name: '徐子昂', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', special: {type: 2, name: '妙手仁心', icon: 'special_popularity'}, series: 'zhixingxuezhe'},
    {key: 'zhangwei', name: '张伟', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 2, unlock: 'series', special: {type: 4, name: '生产能手', icon: 'special_factory'}, series: 'xiuxianjietou'},
    {key: 'zhangyuhang', name: '张宇航', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 6, unlock: 'series', special: {type: 3, name: '雷霆出击', icon: 'special_war'}, series: 'xiuxianjietou'},
    {key: 'zhouzihao', name: '周子豪', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 3, unlock: 'series', special: {type: 6, name: '造星推手', icon: 'special_film'}, series: 'xiuxianjietou'},
    {key: 'luozijie', name: '罗子杰', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 1, unlock: 'series', special: {type: 2, name: '人气主播', icon: 'special_popularity'}, series: 'xiuxianjietou'},
    {key: 'gaoyongnian', name: '高永年', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 7, unlock: 'series', special: {type: 1, name: '老店掌柜', icon: 'special_shop'}, series: 'jiangxinzhiren'},
    {key: 'zhangjinsong', name: '张劲松', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 2, unlock: 'series', special: {type: 4, name: '匠心独运', icon: 'special_factory'}, series: 'jiangxinzhiren'},
    {key: 'cuijianjun', name: '崔建军', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 3, unlock: 'series', special: {type: 3, name: '铁血硬汉', icon: 'special_war'}, series: 'jiangxinzhiren'},
    {key: 'zhaodahai', name: '赵大海', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 2, unlock: 'series', special: {type: 1, name: '火候大师', icon: 'special_shop'}, series: 'jiangxinzhiren'},
  ],

  // 系列系统 V1.5（系列 V1.2 + 契约 V1.5 §A10–§A13 / §E11）：14 系 56 人；碎片 ID 101033–101046 按 §六顺序排。
  seriesFragmentsPerCard: 20, // 换 1 张系列卡要 20 张本系碎片
  seriesBonusRate: 0.1, // 集齐加成：该系人才每人专精加成 ×1.1（进 +300% 池）；艺人魅力 ×1.1（艺人系统读数时算）
  seriesEventDefaultDailyCap: 3, // 系列活动每日碎片上限默认 3 张（契约 V1.5 #30 最小模型：每次 1 张、每天上限 3；旧提案“2–4 张/天”已作废）
  cardExchange: {
    // 系列 #29 已有人补偿用碎片价（已拥有成员按档价补碎片，见 game.mjs seriesExchange）——不再是兑换价，兑换改吃卡后仍留作补偿口径。
    starlight: {1: 50, 2: 100, 3: 150, 4: 200, 5: 250, 6: 400, 7: 500}, // 人才：星光碎片按档（黑铁→皇冠），仅 #29 补偿用
    charm: {1: 20, 2: 40, 3: 60, 4: 100, 5: 200}, // 艺人：魅力碎片按档（1 档→5 档），仅 #29 补偿用
    // 兑换吃卡价（用户 2026-12-04 定：兑换改吃卡，不吃碎片；价 = 碎片价折卡：星光 ÷50、魅力 ÷20）。
    starlightCard: {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 8, 7: 10}, // 人才：星光卡张数按档（黑铁→皇冠）
    charmCard: {1: 1, 2: 2, 3: 3, 4: 5, 5: 10}, // 艺人：魅力卡张数按档（1 档→5 档）
  },
  // 星光卡/魅力卡合成与分解（talent-card-exchange-v1.md §五）：50 星光碎片合 1 张星光卡、20 魅力碎片合 1 张魅力卡；分解同价返还。人资卡无合成/分解口。
  cardSynthesize: {
    starlight: {material: 'star_shard', cost: 50, cardKey: 'starlight_card'},
    charm: {material: 'charm_fragment', cost: 20, cardKey: 'charm_card'},
  },
  artistCharmAtTier: {1: 0, 2: 300, 3: 800, 4: 1800, 5: 3500, 6: 6000, 7: 10000, 8: 10000, 9: 50000, 10: 100000, 11: 400000}, // 艺人获得时魅力 = 档门槛值（V3 11 档，与 artistTiers 同值）
  seriesConfig: [
    {id: 'zhiyeliren', name: '职业丽人', fragmentId: 101033, members: [
      {key: 'suqing', kind: 'staff', name: '苏晴', tier: 4},
      {key: 'tangyouyou', kind: 'staff', name: '唐悠悠', tier: 3},
      {key: 'chensiyu', kind: 'staff', name: '陈思雨', tier: 2},
      {key: 'linmengyao', kind: 'staff', name: '林梦瑶', tier: 4}]},
    {id: 'zhixingganlian', name: '知性干练', fragmentId: 101034, members: [
      {key: 'wangxiaoyun', kind: 'staff', name: '汪晓芸', tier: 4},
      {key: 'liwanting', kind: 'staff', name: '李婉婷', tier: 3},
      {key: 'suwenjing', kind: 'staff', name: '苏文静', tier: 2},
      {key: 'zhanglihua', kind: 'staff', name: '张丽华', tier: 2}]},
    {id: 'mingyanhuagui', name: '明艳华贵', fragmentId: 101035, members: [
      {key: 'zhaowanqing', kind: 'staff', name: '赵婉清', tier: 4},
      {key: 'chenmeiling', kind: 'staff', name: '陈美玲', tier: 3},
      {key: 'gaoya', kind: 'staff', name: '高雅', tier: 1},
      {key: 'tangwaner', kind: 'staff', name: '唐婉儿', tier: 6}]},
    {id: 'qingchunhuoli', name: '青春活力', fragmentId: 101036, members: [
      {key: 'xiameng', kind: 'staff', name: '夏梦', tier: 2},
      {key: 'wangxiaomei', kind: 'staff', name: '王小美', tier: 1},
      {key: 'xuqing', kind: 'staff', name: '许晴', tier: 3},
      {key: 'zhaoyuxin', kind: 'staff', name: '赵雨欣', tier: 3}]},
    {id: 'shangwujingying', name: '商务精英', fragmentId: 101037, members: [
      {key: 'wanghaoyu', kind: 'staff', name: '王浩宇', tier: 4},
      {key: 'zhaotianyu', kind: 'staff', name: '赵天宇', tier: 3},
      {key: 'guotiancheng', kind: 'staff', name: '郭天成', tier: 5},
      {key: 'chenzhiyuan', kind: 'staff', name: '陈志远', tier: 5}]},
    {id: 'zhixingxuezhe', name: '知性学者', fragmentId: 101038, members: [
      {key: 'limingyuan', kind: 'staff', name: '李明远', tier: 3},
      {key: 'liuwenbo', kind: 'staff', name: '刘文博', tier: 2},
      {key: 'liangzhengyan', kind: 'staff', name: '梁正言', tier: 4},
      {key: 'xuziang', kind: 'staff', name: '徐子昂', tier: 4}]},
    {id: 'xiuxianjietou', name: '休闲街头', fragmentId: 101039, members: [
      {key: 'zhangwei', kind: 'staff', name: '张伟', tier: 2},
      {key: 'zhangyuhang', kind: 'staff', name: '张宇航', tier: 6},
      {key: 'zhouzihao', kind: 'staff', name: '周子豪', tier: 3},
      {key: 'luozijie', kind: 'staff', name: '罗子杰', tier: 1}]},
    {id: 'jiangxinzhiren', name: '匠心职人', fragmentId: 101040, members: [
      {key: 'gaoyongnian', kind: 'staff', name: '高永年', tier: 7},
      {key: 'zhangjinsong', kind: 'staff', name: '张劲松', tier: 2},
      {key: 'cuijianjun', kind: 'staff', name: '崔建军', tier: 3},
      {key: 'zhaodahai', kind: 'staff', name: '赵大海', tier: 2}]},
    {id: 'guofeng', name: '国风', fragmentId: 101041, members: [
      {key: 'houwanqing', kind: 'artist', name: '侯婉清', tier: 3},
      {key: 'linxiaowan', kind: 'artist', name: '林小婉', tier: 3},
      {key: 'chensisi', kind: 'artist', name: '陈思思', tier: 4},
      {key: 'zhouyutong', kind: 'artist', name: '周雨桐', tier: 3}]},
    {id: 'kusayese', name: '酷飒夜色', fragmentId: 101042, members: [
      {key: 'luman', kind: 'artist', name: '陆瀚', tier: 4},
      {key: 'lexuanxuan', kind: 'artist', name: '乐莹莹', tier: 3},
      {key: 'suke', kind: 'artist', name: '苏可', tier: 2},
      {key: 'yaoanran', kind: 'artist', name: '姚安然', tier: 2}]},
    {id: 'cuicanxingguang', name: '璀璨星光', fragmentId: 101043, members: [
      {key: 'tianxinyue', kind: 'artist', name: '甜心玥', tier: 5},
      {key: 'yangli', kind: 'artist', name: '杨丽', tier: 4},
      {key: 'qinxue', kind: 'artist', name: '秦雪', tier: 2},
      {key: 'dailuming', kind: 'artist', name: '戴鹿鸣', tier: 1}]},
    {id: 'shenshilifu', name: '绅士礼服', fragmentId: 101044, members: [
      {key: 'linyan', kind: 'artist', name: '林炎', tier: 4},
      {key: 'litianyou', kind: 'artist', name: '李天佑', tier: 4},
      {key: 'lichengze', kind: 'artist', name: '李承泽', tier: 3},
      {key: 'luyuan', kind: 'artist', name: '陆远', tier: 3}]},
    {id: 'kushuaijietou', name: '酷帅街头', fragmentId: 101045, members: [
      {key: 'chenjunyu', kind: 'artist', name: '陈君玉', tier: 4},
      {key: 'wujunfeng', kind: 'artist', name: '吴峻峰', tier: 3},
      {key: 'zhangyida', kind: 'artist', name: '张益达', tier: 2},
      {key: 'wuhao', kind: 'artist', name: '吴浩', tier: 3}]},
    {id: 'yangguangxingnan', name: '阳光型男', fragmentId: 101046, members: [
      {key: 'dapeng', kind: 'artist', name: '大鹏', tier: 1},
      {key: 'handong', kind: 'artist', name: '韩东', tier: 2},
      {key: 'zhangyang', kind: 'artist', name: '张扬', tier: 2},
      {key: 'zhouxingyu', kind: 'artist', name: '周星宇', tier: 5}]},
  ],
  // 艺人名册 45 人：24 名系列新艺人（series 有值）+ 21 名现有艺人（series 为 null）。
  // fixedCard=true 的 4 人在扭蛋人资卡固定人表里（慕星澜/宋清漪/薛宴礼/谢星玥），不走 #31 魅力卡兑换。
  artistRoster: [
    {key: 'houwanqing', name: '侯婉清', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'linxiaowan', name: '林小婉', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'chensisi', name: '陈思思', tier: 4, series: 'guofeng', fixedCard: false},
    {key: 'zhouyutong', name: '周雨桐', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'luman', name: '陆瀚', tier: 4, series: 'kusayese', fixedCard: false},
    {key: 'lexuanxuan', name: '乐莹莹', tier: 3, series: 'kusayese', fixedCard: false},
    {key: 'suke', name: '苏可', tier: 2, series: 'kusayese', fixedCard: false},
    {key: 'yaoanran', name: '姚安然', tier: 2, series: 'kusayese', fixedCard: false},
    {key: 'tianxinyue', name: '甜心玥', tier: 5, series: 'cuicanxingguang', fixedCard: false},
    {key: 'yangli', name: '杨丽', tier: 4, series: 'cuicanxingguang', fixedCard: false},
    {key: 'qinxue', name: '秦雪', tier: 2, series: 'cuicanxingguang', fixedCard: false},
    {key: 'dailuming', name: '戴鹿鸣', tier: 1, series: 'cuicanxingguang', fixedCard: false},
    {key: 'linyan', name: '林炎', tier: 4, series: 'shenshilifu', fixedCard: false},
    {key: 'litianyou', name: '李天佑', tier: 4, series: 'shenshilifu', fixedCard: false},
    {key: 'lichengze', name: '李承泽', tier: 3, series: 'shenshilifu', fixedCard: false},
    {key: 'luyuan', name: '陆远', tier: 3, series: 'shenshilifu', fixedCard: false},
    {key: 'chenjunyu', name: '陈君玉', tier: 4, series: 'kushuaijietou', fixedCard: false},
    {key: 'wujunfeng', name: '吴峻峰', tier: 3, series: 'kushuaijietou', fixedCard: false},
    {key: 'zhangyida', name: '张益达', tier: 2, series: 'kushuaijietou', fixedCard: false},
    {key: 'wuhao', name: '吴浩', tier: 3, series: 'kushuaijietou', fixedCard: false},
    {key: 'dapeng', name: '大鹏', tier: 1, series: 'yangguangxingnan', fixedCard: false},
    {key: 'handong', name: '韩东', tier: 2, series: 'yangguangxingnan', fixedCard: false},
    {key: 'zhangyang', name: '张扬', tier: 2, series: 'yangguangxingnan', fixedCard: false},
    {key: 'zhouxingyu', name: '周星宇', tier: 5, series: 'yangguangxingnan', fixedCard: false},
    {key: 'anqi', name: '安琪', tier: 1, series: null, fixedCard: false},
    {key: 'luoyufei', name: '洛雨霏', tier: 1, series: null, fixedCard: false},
    {key: 'yanruoxi', name: '颜若溪', tier: 2, series: null, fixedCard: false},
    {key: 'wenyanning', name: '温雅宁', tier: 2, series: null, fixedCard: false},
    {key: 'muxinglan', name: '慕星澜', tier: 3, series: null, fixedCard: true},
    {key: 'songqingyi', name: '宋清漪', tier: 3, series: null, fixedCard: true},
    {key: 'huojingshu', name: '霍静姝', tier: 4, series: null, fixedCard: false},
    {key: 'liuxingyao', name: '柳星遥', tier: 4, series: null, fixedCard: false},
    {key: 'xiexingyue', name: '谢星玥', tier: 4, series: null, fixedCard: true},
    {key: 'yuwanzhou', name: '郁晚舟', tier: 5, series: null, fixedCard: false},
    {key: 'jixuanji', name: '纪璇玑', tier: 5, series: null, fixedCard: false},
    {key: 'fujingxing', name: '傅景行', tier: 1, series: null, fixedCard: false},
    {key: 'zhouyushen', name: '周聿深', tier: 2, series: null, fixedCard: false},
    {key: 'weilinyuan', name: '魏临渊', tier: 3, series: null, fixedCard: false},
    {key: 'xueyanli', name: '薛宴礼', tier: 4, series: null, fixedCard: true},
    {key: 'zhongyanbai', name: '钟砚白', tier: 5, series: null, fixedCard: false},
    {key: 'fengziqi', name: '冯子期', tier: 1, series: null, fixedCard: false},
    {key: 'jiangyunche', name: '蒋云澈', tier: 2, series: null, fixedCard: false},
    {key: 'caimingyan', name: '蔡明晏', tier: 3, series: null, fixedCard: false},
    {key: 'zhengshutong', name: '郑疏桐', tier: 4, series: null, fixedCard: false},
    {key: 'wangjihan', name: '王霁寒', tier: 5, series: null, fixedCard: false},
  ],

  // 三款小游戏：game_key → 店内小游戏；后三家店复用框架（theme 用 shop_key 区分）
  // 7–20 号店按 mock.js SHOPS 的 game 字段挂框架（cook: sport/baby/gym/salon；
  // stock: pet/book/home/appliance/arcade；outfit: flower/jewel/stationery/bag/cinema）
  minigames: {
    cook: {name: '按单制作', durationSec: 0, shops: ['fastfood', 'dessert', 'sport', 'baby', 'gym', 'salon'], // 不限时（2026-12-04 快餐 V1.2：0 = 前端不显示倒计时；session 也不过期）
      // 计分：完成一单 +100，连击最高值每点 +20，做错一单 -30；score_claim 必须与该公式一致
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 60,
      starAt: {3: 3000, 2: 1800, 1: 600}, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
    stock: {name: '进货上架', durationSec: 10, shops: ['supermarket', 'beauty', 'pet', 'book', 'home', 'appliance', 'arcade'], // 十秒点多少进多少（restock-10s-tap-spec-v1.md，2026-12-03 主聊定 B）：75→10
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 100, // live 验抓到：10 秒局 3★ 要 ≥40 点、封顶 100 点，旧 60 会把 61–100 点的合法局 400 掉（2026-12-03）
      starAt: {3: 3000, 2: 1800, 1: 600}, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
    outfit: {name: '搭配评分', durationSec: 90, shops: ['clothing', 'toy', 'flower', 'jewel', 'stationery', 'bag', 'cinema'],
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 60,
      starAt: {3: 3000, 2: 1800, 1: 600}, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
  },
  // 小游戏结算 V1（minigame-settlement-design-v1.md，用户 2026-12-03 06:30 定⑦）：
  // 钞票 = 该店小时收入 × 星率（向上取整），双倍次数内 ×2（只翻钞票）；口碑 3★ +10 其余 0；随机材料 3★ ×1；
  // 新鲜度 3★ ×2 仅生鲜/美妆。旧 minigameShards（三星 5 碎片/二星 3/一星及以下 1）作废，不再发星光碎片。
  minigameCashPct: {3: 0.2, 2: 0.1, 1: 0.05, 0: 0},
  minigameFreshness: {shops: ['supermarket', 'beauty'], threeStar: 2},

  // 随机事件：频次上限 + 处理选项奖励（收益暂停等状态首版不做持久化，见 game.mjs）
  events: {
    lost_item: {name: '顾客丢东西', dailyMax: 2, cooldownMin: 30,
      choices: {found: {cash: 200, reputation: 10}, missed: {cash: 0, reputation: 0}}},
    thief: {name: '抓小偷', dailyMax: 1, cooldownMin: 30,
      choices: {caught: {cash: 500, reputation: 15}, escaped: {cash: 50, reputation: 0}}},
    vip_customer: {name: '大客户临门', weeklyMax: 3, cooldownMin: 30,
      choices: {serve: {cash: 300, reputation: 10}, ignore: {cash: 0, reputation: 0}}},
    breakdown: {name: '设备小故障', weeklyMax: 1, cooldownMin: 30, noNewbieDays: 3,
      choices: {repair: {cash: -500, reputation: 5}, wait: {cash: 0, reputation: 0}}},
  },
  eventOrder: ['lost_item', 'thief', 'vip_customer', 'breakdown'],

  // 每日任务（5 个）：day_key 当天重置
  dailyTasks: [
    {key: 'collect_3', title: '自动进账 3 次', target: 3, reward: {cash: 100, materials: {random_material: 1}, exp: 10}},
    {key: 'minigame_2', title: '玩任意小游戏 2 局', target: 2, reward: {cash: 100, materials: {random_material: 1}, exp: 10}},
    {key: 'upgrade_1', title: '升级 1 次', target: 1, reward: {cash: 100, materials: {random_material: 1}, exp: 10}},
    {key: 'assign_1', title: '派驻 1 次', target: 1, reward: {cash: 100, materials: {random_material: 1}, exp: 10}},
    {key: 'event_1', title: '处理事件 1 次', target: 1, reward: {cash: 100, materials: {random_material: 1}, exp: 10}},
  ],

  // 福利任务（福利表 V1.2，已批；2026-12-02 后端补口）：在线奖励 5 档 + 每日签到 D1–D7 + 补签。
  // 单独一张表，不进 dailyTasks——每日宝箱的“5 个每日任务全完成”只认 dailyTasks 这 5 个，
  // 福利任务进来会把宝箱条件拖垮。kind 驱动领取规则：online 档服务端验时长（game_online_daily 当日在线秒数，
  // online_minutes_today >= target 才可领，主聊 2026-12-03 07:16 定）；checkin 由客户端按连续签到断言已达成
  // （服务端没记连续天数，无法独立核验），服务端只控每天 1 个格子；makeup 另走补签逻辑（扣 20 钻，每周 2 次）。
  // 钻石只在 3 处给：online_90min 5、checkin_d1 5、checkin_d7 20（reason 见 game.mjs taskClaim：online→welfare，checkin→checkin）。
  welfareTasks: [
    {key: 'online_5min', title: '在线 5 分钟', target: 5, kind: 'online', reward: {cash: 2000, materials: {random_material: 1}}},
    {key: 'online_15min', title: '在线 15 分钟', target: 15, kind: 'online', reward: {materials: {random_material: 2, freshness: 3}}},
    {key: 'online_30min', title: '在线 30 分钟', target: 30, kind: 'online', reward: {materials: {star_shard: 5, starup_fragment: 2}}},
    {key: 'online_60min', title: '在线 60 分钟', target: 60, kind: 'online', reward: {cash: 5000, materials: {lottery_ticket: 1}}},
    {key: 'online_90min', title: '在线 90 分钟', target: 90, kind: 'online', reward: {diamond: 5, materials: {aptitude_exp: 10, random_material: 3}}},
    {key: 'checkin_d1', title: '签到第 1 天', target: 1, kind: 'checkin', reward: {diamond: 5, materials: {lottery_ticket: 1}}},
    {key: 'checkin_d2', title: '签到第 2 天', target: 2, kind: 'checkin', reward: {materials: {random_material: 3}}},
    {key: 'checkin_d3', title: '签到第 3 天', target: 3, kind: 'checkin', reward: {cash: 5000}},
    {key: 'checkin_d4', title: '签到第 4 天', target: 4, kind: 'checkin', reward: {materials: {lottery_ticket: 2, random_material: 3}}},
    {key: 'checkin_d5', title: '签到第 5 天', target: 5, kind: 'checkin', reward: {cash: 10000}},
    {key: 'checkin_d6', title: '签到第 6 天', target: 6, kind: 'checkin', reward: {materials: {lottery_ticket: 2}}},
    {key: 'checkin_d7', title: '签到第 7 天', target: 7, kind: 'checkin', reward: {diamond: 20, materials: {lottery_ticket: 2, star_shard: 10}}},
    {key: 'checkin_makeup', title: '补签', target: 1, kind: 'makeup', reward: {}},
  ],
  // 补签（福利表 V1.2 §三 3.3，用户 2026-12-02 01:27 定）：20 钻石/次，每周最多 2 次（周一起算），仅可补最近缺失的一天
  welfareMakeup: {diamondCost: 20, maxPerWeek: 2},
  // 等级礼包表（福利中心等级礼包 tab，设计 level-gift-growth-fund-v1.md §一；每 5 级一档，10 档）
  // 数值按已批口径：钞票 5 级 5,000 起每 5 级 +5,000；抽奖券 5 级 ×1 起；随机材料 5 级 ×1 起；
  // 20 级起加钻石 ×20（成长任务每个钻石 ×20），50 级钻石 ×40。表是字面值，不用公式推。
  levelGifts: [
    {level: 5, cash: 5000, lottery_ticket: 1, random_material: 1, diamond: 0},
    {level: 10, cash: 10000, lottery_ticket: 2, random_material: 2, diamond: 0},
    {level: 15, cash: 15000, lottery_ticket: 2, random_material: 3, diamond: 0},
    {level: 20, cash: 20000, lottery_ticket: 3, random_material: 3, diamond: 20},
    {level: 25, cash: 25000, lottery_ticket: 3, random_material: 4, diamond: 20},
    {level: 30, cash: 30000, lottery_ticket: 4, random_material: 4, diamond: 20},
    {level: 35, cash: 35000, lottery_ticket: 4, random_material: 5, diamond: 20},
    {level: 40, cash: 40000, lottery_ticket: 5, random_material: 5, diamond: 20},
    {level: 45, cash: 45000, lottery_ticket: 5, random_material: 6, diamond: 20},
    {level: 50, cash: 50000, lottery_ticket: 6, random_material: 6, diamond: 40},
  ],
  // 成长基金（福利中心成长基金 tab，设计 level-gift-growth-fund-v1.md §二）
  // 30 VB 终身买 1 次（建议值，与月卡同价；改价只改 priceVb，不改结构），9 档共返钻石 ×6,000
  growthFund: {
    priceVb: 30,
    tranches: [
      {level: 5, diamond: 300},
      {level: 10, diamond: 400},
      {level: 15, diamond: 500},
      {level: 20, diamond: 600},
      {level: 25, diamond: 700},
      {level: 30, diamond: 800},
      {level: 35, diamond: 900},
      {level: 40, diamond: 1000},
      {level: 50, diamond: 800},
    ],
  },

  // 幸运扭蛋 V3（2026-12-02 后端补口；奖池与概率与客户端 game/js/mock.js GACHA_POOL 同源）：
  // 单抽免费（每日 10 次）或 1 券；10 连 9 券；10 连保底：前 9 发全普通时第 10 发强制人才碎片 ×2。
  // 概率 V3（gacha-probability-pity-v1.md，2026-12-03 主聊派单）：单项权重（分母 100,000），
  // 设计表原数合计 100,005（8×12,250 + 2,000 + 2 + 2 + 1），归一化：随机材料 12,250→12,245（−5），
  // 其余不动；7×12,250 + 12,245 + 2,000 + 2 + 2 + 1 = 100,000。保底：每 500 抽必得人资卡 ×1
  // （随机抽中人资卡不重置计数；免费抽也算；计数跨天、单池子内有效）。
  gacha: {
    freePerDay: 10,
    tenPullTickets: 9,
    pityThreshold: 500,
    tierNames: {common: '普通', rare: '稀有', epic: '史诗'},
    pool: [
      {key: 'star_shard', name: '星光碎片', count: 5, tier: 'common', weight: 12000},
      {key: 'lottery_ticket', name: '抽奖券', count: 1, tier: 'common', weight: 12000},
      {key: 'starup_fragment', name: '升星碎片', count: 1, tier: 'common', weight: 12000},
      {key: 'partner_exp', name: '伙伴经验', count: 10, tier: 'common', weight: 12000},
      {key: 'freshness', name: '新鲜度', count: 5, tier: 'common', weight: 12000},
      {key: 'aptitude_exp', name: '资质经验', count: 10, tier: 'common', weight: 12000},
      {key: 'charm_point', name: '魅力点', count: 5, tier: 'common', weight: 12000},
      {key: 'random_material', name: '随机材料', count: 1, tier: 'common', weight: 11995},
      {key: 'perfume_common', name: '香水·普通', count: 1, tier: 'common', weight: 2000},
      {key: 'talent_fragment', name: '人才碎片', count: 2, tier: 'rare', weight: 2000},
      {key: 'starlight_card', name: '星光卡', count: 1, tier: 'epic', weight: 2},
      {key: 'charm_card', name: '魅力卡', count: 1, tier: 'epic', weight: 2},
      {key: 'hr_card', name: '人资卡', count: 1, tier: 'epic', weight: 1},
    ],
  },

  // 主线任务：40 个节点（开店 / 店铺等级 / 主角等级 / 伙伴数 / 小游戏三星 / 累计钞票）
  // 主线任务 40 个（契约 §E8 准表，主聊 2026-12-02 03:4x 定）：阅历按难度档位给，20–50；
  // 开店 20 / 店 10 级 30 / 店 20 级 40 / 店 30 级 50；主角 2–3 级 20、5–7 级 30、10 级 40、15 级 50；
  // 伙伴 3 名 20、6 名 30、10 名 40；小游戏三星 30；累计赚钱 1 万 20、10 万 30、100 万 50；首次抽卡 20；40 个合计 1,330。
  mainTasks: (() => {
    const list = [];
    // 成长任务钻石（§E10：40 个主线任务每个 20 钻，合计 800）：统一规则，走 helper 一处加，新增任务自动带上。
    const add = (key, title, target, reward) => list.push({key, title, target, reward: {...reward, diamond: 20}});
    for (const [shopKey, shop] of Object.entries({
      fastfood: '快餐店', supermarket: '生鲜超市', clothing: '服装店',
      toy: '玩具盲盒店', dessert: '甜品咖啡店', beauty: '美妆精品店',
    })) {
      add(`unlock_${shopKey}`, `开出${shop}`, {type: 'shop_unlock', shop_key: shopKey}, {cash: 200, reputation: 10, exp: 20});
      add(`${shopKey}_lv10`, `${shop}升到 10 级`, {type: 'shop_level', shop_key: shopKey, level: 10}, {cash: 500, reputation: 15, exp: 30});
      add(`${shopKey}_lv20`, `${shop}升到 20 级`, {type: 'shop_level', shop_key: shopKey, level: 20}, {cash: 1500, reputation: 20, exp: 40});
      add(`${shopKey}_lv30`, `${shop}升到 30 级`, {type: 'shop_level', shop_key: shopKey, level: 30}, {cash: 5000, reputation: 30, exp: 50});
    }
    const expByLevel = {2: 20, 3: 20, 5: 30, 7: 30, 10: 40, 15: 50};
    for (const level of [2, 3, 5, 7, 10, 15]) {
      add(`level_${level}`, `主角升到 ${level} 级`, {type: 'level', level}, {cash: 300 * level, reputation: 10, exp: expByLevel[level]});
    }
    const expByStaff = {3: 20, 6: 30, 10: 40};
    for (const n of [3, 6, 10]) {
      add(`staff_${n}`, `拥有 ${n} 名伙伴`, {type: 'staff_count', count: n}, {cash: 400 * n, reputation: 15, exp: expByStaff[n]});
    }
    for (const gameKey of ['cook', 'stock', 'outfit']) {
      add(`star3_${gameKey}`, `小游戏拿到三星`, {type: 'minigame_stars', game_key: gameKey, stars: 3}, {cash: 800, reputation: 20, exp: 30});
    }
    for (const [n, cash, exp] of [[10000, 1000, 20], [100000, 3000, 30], [1000000, 10000, 50]]) {
      add(`earn_${n}`, `累计赚到 ${n} 钞票`, {type: 'cash_total', amount: n}, {cash, reputation: 20, exp});
    }
    add('draw_first', '第一次抽到伙伴', {type: 'draw_count', count: 1}, {cash: 500, reputation: 10, materials: {lottery_ticket: 1}, exp: 20});
    return list;
  })(),

  // 商店：VB 礼包 6 档（§E10 VB 礼包化，主聊 2026-12-02 04:24 派单；1 VB = 100 钻石是礼包内含价，不是真钱买钻石）；
  // 价是 VB，contents.diamond 是礼包里含的钻石数（4→388、7→688、10→988、20→1,988、30→2,988、40→3,988）；
  // 4,988 档已取消（pack_4988 不卖）；称号「璀璨店长」移到最高档 40 VB 礼包当赠品（永久，grantTitle 只写材料标记、不写 game_titles 行）；
  // 其余 contents（钞票/口碑/材料）沿旧档不变；月卡 / 年卡 VB 价已定（30/198，不动）。
  // contents 里 random_material 在发放时从 RANDOM_MATERIAL_POOL 随机落点；title 以材料标记发放。
  vbPacks: [
    {sku: 'pack_388', priceVb: 4, contents: {diamond: 388, cash: 8000, materials: {lottery_ticket: 3, random_material: 5}}},
    {sku: 'pack_688', priceVb: 7, contents: {diamond: 688, cash: 12000, materials: {lottery_ticket: 5, random_material: 10, star_shard: 5}}},
    {sku: 'pack_988', priceVb: 10, contents: {diamond: 988, cash: 25000, materials: {lottery_ticket: 8, random_material: 15, star_shard: 10}}},
    {sku: 'pack_1988', priceVb: 20, contents: {diamond: 1988, cash: 60000, reputation: 100, materials: {lottery_ticket: 15, star_shard: 20, freshness: 20}}},
    {sku: 'pack_2988', priceVb: 30, contents: {diamond: 2988, cash: 120000, reputation: 200, materials: {lottery_ticket: 25, star_shard: 30, freshness: 30}}},
    {sku: 'pack_3988', priceVb: 40, contents: {diamond: 3988, cash: 200000, reputation: 300, materials: {lottery_ticket: 35, star_shard: 45, freshness: 40}, title: '璀璨店长'}},
  ],
  // 商城新增 V1（2026-12-02，主聊派单，全按建议值）：钻石礼包 6 档 + 录用通知限量 1 件（100 钻石/张，每周 1 张，V3 §14 ④，2026-12-03 用户“加上，不用问”）+ 商战商城 12 件 + 会馆商城 21 件 + 宴会商城 15 件。
  // 与前端 mock.js 的 DIAMOND_PACKS / WAR_SHOP / GUILD_SHOP / BANQUET_SHOP 一字不差（sku/价格/内容/限购/解锁级），
  // 后端是唯一真源，前端商城页/会馆页/宴会页都读同一批配置，不各自抄一份。
  // 价格字段名即货币：price_diamond（扣 profile.diamond）、price_war_coin（扣 war_coin 材料）、
  // price_guild_coin（扣会馆币材料，材料键 club_coin，前端显示名 guild_coin）、price_banquet_coin（扣 banquet_coin 材料）。
  // 限购 limit：{period: 'daily'|'weekly'|'monthly', count}，周期键见迁移 089，每天 0 点刷新。
  // title：{name, days, kind?}，days=30 是 30 天限时称号（grantTitleWithExpiry），kind='frame' 是头像框、'bubble' 是聊天气泡。
  // 钻石礼包 6 档内容按“奸商价”V1（diamond-pack-merchant-price-v1.md，已批，2026-12-03 落地）：
  // 原已批内容每档减半（抽奖券/钞票/碎片都减半；工具箱：至臻 ×1 不变，限定 ×3→×1；称号「钻石大亨」不变）；
  // 价格不变（100/200/500/1,000/2,000/5,000 钻石），限购不变（每档每天 1 个）。
  diamondPacks: [
    {sku: 'diamond_pack_100', name: '钻石小礼包', price_diamond: 100,
      contents: {cash: 25000, materials: {lottery_ticket: 2, star_shard: 5, random_material: 2}},
      limit: {period: 'daily', count: 1}},
    {sku: 'diamond_pack_200', name: '钻石中礼包', price_diamond: 200,
      contents: {cash: 50000, materials: {lottery_ticket: 5, star_shard: 10, random_material: 5, starup_fragment: 2}},
      limit: {period: 'daily', count: 1}},
    {sku: 'diamond_pack_500', name: '钻石大礼包', price_diamond: 500,
      contents: {cash: 125000, materials: {lottery_ticket: 10, star_shard: 25, random_material: 10, starup_fragment: 5, charm_fragment: 2}},
      limit: {period: 'daily', count: 1}},
    {sku: 'diamond_pack_1000', name: '钻石豪华礼包', price_diamond: 1000,
      contents: {cash: 250000, materials: {lottery_ticket: 20, star_shard: 50, random_material: 20, starup_fragment: 10, charm_fragment: 5, talent_fragment: 2}},
      limit: {period: 'daily', count: 1}},
    {sku: 'diamond_pack_2000', name: '钻石至臻礼包', price_diamond: 2000,
      contents: {cash: 500000, materials: {lottery_ticket: 40, star_shard: 100, random_material: 40, starup_fragment: 20, charm_fragment: 10, talent_fragment: 5, toolbox: 1}},
      limit: {period: 'daily', count: 1}},
    {sku: 'diamond_pack_5000', name: '钻石限定礼包', price_diamond: 5000,
      contents: {cash: 1250000, materials: {lottery_ticket: 100, star_shard: 250, random_material: 100, starup_fragment: 50, charm_fragment: 25, talent_fragment: 12, toolbox: 1},
                  title: {name: '钻石大亨', days: 30}},
      limit: {period: 'daily', count: 1}},
    // 录用通知限量（V3 §14 ④）：主商城钻石页 100 钻石/张，每周 1 张；与商战/会馆两路同价不同币。
    {sku: 'mall_hire_notice_1', name: '录用通知 ×1', price_diamond: 100,
      contents: {materials: {hire_notice: 1}},
      limit: {period: 'weekly', count: 1}},
    // 阅历卡（V3 §15，用户定的主商城钻石价）：小卡 50 钻石/张、日限 20；大卡 200 钻石/张、日限 5。
    {sku: 'mall_exp_card_small_1', name: '小阅历卡 ×1', price_diamond: 50,
      contents: {materials: {exp_card_small: 1}},
      limit: {period: 'daily', count: 20}},
    {sku: 'mall_exp_card_large_1', name: '大阅历卡 ×1', price_diamond: 200,
      contents: {materials: {exp_card_large: 1}},
      limit: {period: 'daily', count: 5}},
    // 晋升碎片（用户 2026-12-03 13:28/13:46 定，V3 §14）：商城只卖低/中——低碎片 5 钻石/个、中碎片 15 钻石/个、低整套 50 钻石/套、中整套 150 钻石/套（整套 = 衣服+裤子+鞋子各 ×1）；高/特级/神级不卖（只能合成上来 + 榜单/邮件得）。日限按阅历卡口径仿（低碎片 20、中碎片 5、低套 5、中套 2，主聊未定限额，按此先行）。
    {sku: 'mall_outfit_low_1', name: '低级衣服 ×1', price_diamond: 5,
      contents: {materials: {outfit_low: 1}},
      limit: {period: 'daily', count: 20}},
    {sku: 'mall_pants_low_1', name: '低级裤子 ×1', price_diamond: 5,
      contents: {materials: {pants_low: 1}},
      limit: {period: 'daily', count: 20}},
    {sku: 'mall_shoes_low_1', name: '低级鞋子 ×1', price_diamond: 5,
      contents: {materials: {shoes_low: 1}},
      limit: {period: 'daily', count: 20}},
    {sku: 'mall_outfit_mid_1', name: '中级衣服 ×1', price_diamond: 15,
      contents: {materials: {outfit_mid: 1}},
      limit: {period: 'daily', count: 5}},
    {sku: 'mall_pants_mid_1', name: '中级裤子 ×1', price_diamond: 15,
      contents: {materials: {pants_mid: 1}},
      limit: {period: 'daily', count: 5}},
    {sku: 'mall_shoes_mid_1', name: '中级鞋子 ×1', price_diamond: 15,
      contents: {materials: {shoes_mid: 1}},
      limit: {period: 'daily', count: 5}},
    {sku: 'mall_outfit_set_low_1', name: '低级整套 ×1', price_diamond: 50,
      contents: {materials: {outfit_low: 1, pants_low: 1, shoes_low: 1}},
      limit: {period: 'daily', count: 5}},
    {sku: 'mall_outfit_set_mid_1', name: '中级整套 ×1', price_diamond: 150,
      contents: {materials: {outfit_mid: 1, pants_mid: 1, shoes_mid: 1}},
      limit: {period: 'daily', count: 2}},
  ],
  // 香水商城（perfume-three-tiers-v1.md，已批，P1 ②）：花钻石买香水三档，不设身份门（与钻石礼包同口径）。
  perfumeShop: [
    {sku: 'perfume_common', name: '香水·普通', price_diamond: 10, contents: {materials: {perfume_common: 1}}, limit: {period: 'daily', count: 10}},
    {sku: 'perfume_collection', name: '香水·典藏', price_diamond: 50, contents: {materials: {perfume_collection: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'perfume_supreme', name: '香水·至臻', price_diamond: 100, contents: {materials: {perfume_supreme: 1}}, limit: {period: 'daily', count: 3}},
  ],
  // 香水使用加魅力（perfume-three-tiers-v1.md §一）：普通 +1、典藏 +10、至臻 +20，不限每天使用次数。
  perfumeCharm: {perfume_common: 1, perfume_collection: 10, perfume_supreme: 20},
  // 影视城商店胶卷（用户 2026-12-03 06:30 定⑥，P1 ②③ 影视城商店缺口补上）：花钞票买胶卷，500 钞票/张，每日限 20 张，无身份门。
  // 日限 20 张是用户 06:32 的纠正（原派单写 5 张，用户改 20 张）。
  filmCityShop: [
    {sku: 'film_city_film_roll', name: '胶卷', price_cash: 500, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}},
    // 阅历卡（V3 §15）：小卡 10,000 钞票/张、日限 10；大卡 50,000 钞票/张、日限 2（影视城没有自己的货币，花钞票）。
    {sku: 'film_city_exp_card_small', name: '小阅历卡 ×1', price_cash: 10000, contents: {materials: {exp_card_small: 1}}, limit: {period: 'daily', count: 10}},
    {sku: 'film_city_exp_card_large', name: '大阅历卡 ×1', price_cash: 50000, contents: {materials: {exp_card_large: 1}}, limit: {period: 'daily', count: 2}},
  ],
  // 主商城钻石买胶卷（用户 2026-12-03 06:30 定⑥）：花钻石买胶卷，20 钻石/张，每日限 20 张，无身份门（与香水商城同口径）。
  // 日限 20 张是用户 06:32 的纠正（原派单写 5 张，用户改 20 张）。
  filmDiamondShop: [
    {sku: 'film_mall_film_roll', name: '胶卷', price_diamond: 20, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}},
  ],
  // 差旅系统 V4（2026-12-03 主聊派单，按 V4/V4.1 + V3 §三建；单按钮随机 40 城）：
  // 门：第 3 章考试（ch3）考后开（V2 §一；V4 §四把这条等同为身份 10 级——ch3 本身锁身份 ≥10，考试口径即身份口径）。
  // 上限取最高（10/30/60/90/120），恢复取最快（30/25/20/15 分钟）；次数是恢复池，每天 00:00 不重置，满池不溢出。
  // 抽取：基础权重（CFG.travel.weights，全 1）× 未结识艺人城加成（unmetMeetWeight = 4，用户 2026-12-03 定）——
  // 未结识的艺人城（10 结识城里、该玩家还没结识对应艺人）权重 ×4；其余城（30 奖励城 + 已结识艺人城）权重 ×1。
  // 已结识 = 拥有该艺人 或 结识进度已满；权重按玩家状态动态算（见 game.mjs travelCityWeight），城视图返每城当前 weight。
  // 集齐期望（蒙特卡洛，定种 5000 次）：×4 约 706 次（中位 702，p10 629，p90 789；等概率约 2162 次）——
  // 派单写的“约 388 次”是按初期命中率 40/70 恒定算的（221 次结识访问 ÷ 0.571），没算命中率随结识完成下降；
  // 要 ~388 次需 ×12（蒙特卡洛约 383 次），等用户/主聊定要不要改倍数。
  // 获得时魅力按 V3 §3.1（计划 V1.4 §5.1 的档门槛：2 档 100/3 档 300/4 档 800/5 档 1800，1 档 0）——
  // 注意与现行 artistCharmAtTier（2 档 300/3 档 800/4 档 1800/5 档 3500，艺人星级 V3）错一位，差旅获得按本表，主聊要统一再改。
  // 获得后该城变奖励城，再抽中给对应档位阅历（1 档 6/2 档 16/3 档 26/4 档 36/5 档 56，V3 §四第 5 步）。
  travel: {
    unlockExam: 'ch3', unlockLevel: 10,
    poolCaps: {base: 10, level20: 30, monthly: 60, yearly: 90, both: 120},
    recoverMin: {base: 30, level40: 25, monthly: 20, yearly: 15},
    activityPerTrip: 5, activityDailyCap: 30, activityEnabled: true, // 差旅活跃度开关（活动系统 V1.2 §八：7 来源各有 enabled 开关；默认开，关了差旅不再给活跃度）
    unmetMeetWeight: 4, // 未结识艺人城权重倍数（用户 2026-12-03 定）；其余城 ×1
    obtainCharmByTier: {1: 0, 2: 100, 3: 300, 4: 800, 5: 1800},
    postObtainExpByTier: {1: 6, 2: 16, 3: 26, 4: 36, 5: 56},
    weights: {
      jingcheng: 1, lucheng: 1, pengcheng: 1, hangcheng: 1, longcheng: 1, jinling: 1, jiangcheng: 1, hecheng: 1, wudu: 1, bingcheng: 1,
      rongcheng_cd: 1, qindao: 1, bincheng: 1, shencheng: 1, yancheng: 1, yecheng: 1,
      bianjing: 1, luzhou: 1, rongcheng_fz: 1, quancheng: 1, chuncheng: 1, ludao: 1,
      yangcheng: 1, lvcheng: 1, cidu: 1, yandu: 1, jiudu: 1, meidu: 1, youcheng: 1, gangcheng_as: 1, yudu: 1, xuedu: 1,
      huicheng: 1, gangcheng_nb: 1, caocheng: 1, kuangcheng: 1, jincheng: 1, lincheng: 1, zhicheng: 1, xingdu: 1,
    },
    cities: [
      // 结识艺人城（10 个，V3 §3.1；7 女 3 男；结识次数 1/5/10/30/50 按档位）
      {key: 'jingcheng', name: '京城', kind: 'meet', artistKey: 'luoyufei', tier: 1, visits: 1},
      {key: 'lucheng', name: '鹿城', kind: 'meet', artistKey: 'zhouyushen', tier: 2, visits: 5},
      {key: 'pengcheng', name: '鹏城', kind: 'meet', artistKey: 'wenyanning', tier: 2, visits: 5},
      {key: 'hangcheng', name: '杭城', kind: 'meet', artistKey: 'muxinglan', tier: 3, visits: 10},
      {key: 'longcheng', name: '龙城', kind: 'meet', artistKey: 'weilinyuan', tier: 3, visits: 10},
      {key: 'jinling', name: '金陵', kind: 'meet', artistKey: 'huojingshu', tier: 4, visits: 30},
      {key: 'jiangcheng', name: '江城', kind: 'meet', artistKey: 'liuxingyao', tier: 4, visits: 30},
      {key: 'hecheng', name: '鹤城', kind: 'meet', artistKey: 'xueyanli', tier: 4, visits: 30},
      {key: 'wudu', name: '雾都', kind: 'meet', artistKey: 'yuwanzhou', tier: 5, visits: 50},
      {key: 'bingcheng', name: '冰城', kind: 'meet', artistKey: 'jixuanji', tier: 5, visits: 50},
      // 阅历城（6 个，V3 §3.2）
      {key: 'rongcheng_cd', name: '蓉城', kind: 'exp', exp: 20},
      {key: 'qindao', name: '琴岛', kind: 'exp', exp: 25},
      {key: 'bincheng', name: '滨城', kind: 'exp', exp: 30},
      {key: 'shencheng', name: '沈城', kind: 'exp', exp: 35},
      {key: 'yancheng', name: '雁城', kind: 'exp', exp: 40},
      {key: 'yecheng', name: '椰城', kind: 'exp', exp: 50},
      // 人才能力城（6 个，V3 §3.2：指定 1 名人才，随机加能力值，临时 24 小时）
      {key: 'bianjing', name: '汴京', kind: 'talent', abilityMin: 1000, abilityMax: 3000},
      {key: 'luzhou', name: '庐州', kind: 'talent', abilityMin: 2000, abilityMax: 5000},
      {key: 'rongcheng_fz', name: '榕城', kind: 'talent', abilityMin: 3000, abilityMax: 8000},
      {key: 'quancheng', name: '泉城', kind: 'talent', abilityMin: 5000, abilityMax: 10000},
      {key: 'chuncheng', name: '春城', kind: 'talent', abilityMin: 8000, abilityMax: 15000},
      {key: 'ludao', name: '鹭岛', kind: 'talent', abilityMin: 10000, abilityMax: 20000},
      // 魅力城（10 个，V3 §3.2：指定 1 名艺人加魅力）
      {key: 'yangcheng', name: '羊城', kind: 'charm', charm: 20},
      {key: 'lvcheng', name: '绿城', kind: 'charm', charm: 5},
      {key: 'cidu', name: '瓷都', kind: 'charm', charm: 10},
      {key: 'yandu', name: '盐都', kind: 'charm', charm: 15},
      {key: 'jiudu', name: '酒都', kind: 'charm', charm: 25},
      {key: 'meidu', name: '煤都', kind: 'charm', charm: 30},
      {key: 'youcheng', name: '油城', kind: 'charm', charm: 40},
      {key: 'gangcheng_as', name: '钢城', kind: 'charm', charm: 50},
      {key: 'yudu', name: '渔都', kind: 'charm', charm: 60},
      {key: 'xuedu', name: '雪都', kind: 'charm', charm: 80},
      // 钞票/材料城（8 个，V3 §3.2；三城改：林城升星碎片 ×2、织城新鲜度 ×5、矿城钞票 +30,000）
      {key: 'huicheng', name: '汇城', kind: 'cash', cash: 5000},
      {key: 'gangcheng_nb', name: '港城', kind: 'cash', cash: 10000},
      {key: 'caocheng', name: '漕城', kind: 'cash', cash: 20000},
      {key: 'kuangcheng', name: '矿城', kind: 'cash', cash: 30000},
      {key: 'jincheng', name: '金城', kind: 'cash', cash: 50000},
      {key: 'lincheng', name: '林城', kind: 'material', material: 'starup_fragment', materialCount: 2},
      {key: 'zhicheng', name: '织城', kind: 'material', material: 'freshness', materialCount: 5},
      {key: 'xingdu', name: '星都', kind: 'material', material: 'star_shard', materialCount: 5},
    ],
  },
  // 差旅券礼包（V3 §六：差旅券 ×5 = 100 钻石，每天限购 2 礼包；走 storeBuy 钻石路，券进材料栏）
  travelTicketPack: [
    {sku: 'travel_ticket_pack', name: '差旅券礼包', price_diamond: 100, contents: {materials: {travel_ticket: 5}}, limit: {period: 'daily', count: 2}},
  ],
  // 商战商城：花商战币，身份 60 级开（storeBuy 校验 level >= 60，否则 LEVEL_LOW）。
  warShop: [
    // 挑战卡下架（用户 V1.2 定：商战商店不卖挑战卡；来源只走活动、官方发、1,988 钻石礼包赠品 ×3——2026-12-04 核：pack_1988 内容里暂无挑战卡，见主聊报告，等定）。
    {sku: 'war_star_shard_10', name: '星光碎片 ×10', price_war_coin: 100, contents: {materials: {star_shard: 10}}, limit: {period: 'daily', count: 3}},
    {sku: 'war_starup_shard_5', name: '升星碎片 ×5', price_war_coin: 150, contents: {materials: {starup_fragment: 5}}, limit: {period: 'daily', count: 2}},
    {sku: 'war_partner_exp_50', name: '伙伴经验 ×50', price_war_coin: 100, contents: {materials: {partner_exp: 50}}, limit: {period: 'daily', count: 2}},
    {sku: 'war_lottery_ticket_1', name: '抽奖券 ×1', price_war_coin: 150, contents: {materials: {lottery_ticket: 1}}, limit: {period: 'daily', count: 1}},
    {sku: 'war_diamond_50', name: '钻石 ×50', price_war_coin: 500, contents: {diamond: 50}, limit: {period: 'weekly', count: 1}},
    {sku: 'war_diamond_200', name: '钻石 ×200', price_war_coin: 2000, contents: {diamond: 200}, limit: {period: 'monthly', count: 1}},
    {sku: 'war_toolbox_1', name: '工具箱 ×1', price_war_coin: 5000, contents: {materials: {toolbox: 1}}, limit: {period: 'weekly', count: 1}},
    {sku: 'war_blueprint_1', name: '改造图纸 ×1', price_war_coin: 1000, contents: {materials: {renovation_blueprint: 1}}, limit: {period: 'daily', count: 1}},
    {sku: 'war_expand_blueprint_1', name: '拓展图纸 ×1', price_war_coin: 300, contents: {materials: {blueprint: 1}}, limit: {period: 'daily', count: 1}},
    {sku: 'war_hire_notice_1', name: '录用通知 ×1', price_war_coin: 3000, contents: {materials: {hire_notice: 1}}, limit: {period: 'weekly', count: 1}},
    // 阅历卡（V3 §15）：小卡 1,000 商战币/张、日限 10；大卡 5,000 商战币/张、日限 2（同商战商店 3 人才门）。
    {sku: 'war_exp_card_small_1', name: '小阅历卡 ×1', price_war_coin: 1000, contents: {materials: {exp_card_small: 1}}, limit: {period: 'daily', count: 10}},
    {sku: 'war_exp_card_large_1', name: '大阅历卡 ×1', price_war_coin: 5000, contents: {materials: {exp_card_large: 1}}, limit: {period: 'daily', count: 2}},
    {sku: 'war_title_king', name: '商战限定称号「商战王者」', price_war_coin: 10000, contents: {title: {name: '商战王者', days: 30}}, limit: {period: 'monthly', count: 1}},
  ],
  // 会馆商城（Guild V1.2 §六，23 件：21 件 + 阅历卡 2 件）：花会馆币，unlock_level = 会馆等级要求。
  // 本批只放配置进 store() 供展示；购买口随会馆系统（item 4）一起落——买之前要验会馆成员 + 会馆等级，现在没会馆系统验不了。
  guildShop: [
    {sku: 'guild_star_shard_10', name: '星光碎片 ×10', price_guild_coin: 50, contents: {materials: {star_shard: 10}}, limit: {period: 'daily', count: 3}, unlock_level: 1},
    {sku: 'guild_starup_shard_5', name: '升星碎片 ×5', price_guild_coin: 150, contents: {materials: {starup_fragment: 5}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_partner_exp_50', name: '伙伴经验 ×50', price_guild_coin: 100, contents: {materials: {partner_exp: 50}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_aptitude_exp_20', name: '资质经验 ×20', price_guild_coin: 100, contents: {materials: {aptitude_exp: 20}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_charm_point_10', name: '魅力点 ×10', price_guild_coin: 100, contents: {materials: {charm_point: 10}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_film_roll_5', name: '胶卷 ×5', price_guild_coin: 100, contents: {materials: {film_roll: 5}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_lottery_ticket_1', name: '抽奖券 ×1', price_guild_coin: 100, contents: {materials: {lottery_ticket: 1}}, limit: {period: 'daily', count: 1}, unlock_level: 1},
    {sku: 'guild_blueprint_1', name: '拓展图纸 ×1', price_guild_coin: 200, contents: {materials: {blueprint: 1}}, limit: {period: 'weekly', count: 2}, unlock_level: 3},
    {sku: 'guild_freshness_10', name: '新鲜度 ×10', price_guild_coin: 50, contents: {materials: {freshness: 10}}, limit: {period: 'daily', count: 3}, unlock_level: 1},
    {sku: 'guild_toolbox_1', name: '工具箱 ×1', price_guild_coin: 20000, contents: {materials: {toolbox: 1}}, limit: {period: 'weekly', count: 1}, unlock_level: 3},
    {sku: 'guild_outfit_low_1', name: '低级衣服 ×1', price_guild_coin: 1000, contents: {materials: {outfit_low: 1}}, limit: {period: 'daily', count: 5}, unlock_level: 1},
    {sku: 'guild_pants_low_1', name: '低级裤子 ×1', price_guild_coin: 1000, contents: {materials: {pants_low: 1}}, limit: {period: 'daily', count: 5}, unlock_level: 1},
    {sku: 'guild_shoes_low_1', name: '低级鞋子 ×1', price_guild_coin: 1000, contents: {materials: {shoes_low: 1}}, limit: {period: 'daily', count: 5}, unlock_level: 1},
    {sku: 'guild_hire_notice_1', name: '录用通知 ×1', price_guild_coin: 5000, contents: {materials: {hire_notice: 1}}, limit: {period: 'weekly', count: 1}, unlock_level: 5},
    // 阅历卡（V3 §15）：小卡 1,000 会馆币/张、日限 10；大卡 5,000 会馆币/张、日限 2（会馆 1 级开，与多数会馆商品同门）。
    {sku: 'guild_exp_card_small_1', name: '小阅历卡 ×1', price_guild_coin: 1000, contents: {materials: {exp_card_small: 1}}, limit: {period: 'daily', count: 10}, unlock_level: 1},
    {sku: 'guild_exp_card_large_1', name: '大阅历卡 ×1', price_guild_coin: 5000, contents: {materials: {exp_card_large: 1}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
    {sku: 'guild_renovation_blueprint_1', name: '改造图纸 ×1', price_guild_coin: 2000, contents: {materials: {renovation_blueprint: 1}}, limit: {period: 'daily', count: 1}, unlock_level: 5},
    {sku: 'guild_diamond_50', name: '钻石 ×50', price_guild_coin: 500, contents: {diamond: 50}, limit: {period: 'weekly', count: 1}, unlock_level: 5},
    {sku: 'guild_diamond_500', name: '钻石 ×500', price_guild_coin: 10000, contents: {diamond: 500}, limit: {period: 'monthly', count: 1}, unlock_level: 7},
    {sku: 'guild_title_elite', name: '会馆限定称号「会馆精英」', price_guild_coin: 10000, contents: {title: {name: '会馆精英', days: 30}}, limit: {period: 'monthly', count: 1}, unlock_level: 7},
    {sku: 'guild_avatar_frame_elite', name: '会馆限定头像框「会馆精英框」', price_guild_coin: 15000, contents: {title: {name: '会馆精英框', days: 30, kind: 'frame'}}, limit: {period: 'monthly', count: 1}, unlock_level: 7},
    {sku: 'guild_bubble_gold', name: '会馆限定聊天气泡「会馆金泡」', price_guild_coin: 10000, contents: {title: {name: '会馆金泡', days: 30, kind: 'bubble'}}, limit: {period: 'monthly', count: 1}, unlock_level: 7},
    {sku: 'guild_random_material_3', name: '随机材料 ×3', price_guild_coin: 100, contents: {materials: {random_material: 3}}, limit: {period: 'daily', count: 2}, unlock_level: 1},
  ],
  // 宴会商城（Banquet V3 §四，20 件：原 15 件 + P1 ② 香水三档 + 阅历卡 2 件）：花宴会币，钻石区 3 件花钻石。
  // 本批只放配置进 store() 供展示；购买口随宴会系统（item 4）一起落——宴会币要靠办宴/随礼得，现在没宴会系统发不了。
  banquetShop: [
    {sku: 'banquet_outfit_low', name: '低级衣服', price_banquet_coin: 100, contents: {materials: {outfit_low: 1}}, limit: {period: 'daily', count: 20}},
    {sku: 'banquet_pants_low', name: '低级裤子', price_banquet_coin: 100, contents: {materials: {pants_low: 1}}, limit: {period: 'daily', count: 20}},
    {sku: 'banquet_shoes_low', name: '低级鞋子', price_banquet_coin: 100, contents: {materials: {shoes_low: 1}}, limit: {period: 'daily', count: 20}},
    {sku: 'banquet_outfit_mid', name: '中级衣服', price_banquet_coin: 200, contents: {materials: {outfit_mid: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_pants_mid', name: '中级裤子', price_banquet_coin: 200, contents: {materials: {pants_mid: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_shoes_mid', name: '中级鞋子', price_banquet_coin: 200, contents: {materials: {shoes_mid: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_outfit_high', name: '高级衣服', price_banquet_coin: 6000, contents: {materials: {outfit_high: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_pants_high', name: '高级裤子', price_banquet_coin: 6000, contents: {materials: {pants_high: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_shoes_high', name: '高级鞋子', price_banquet_coin: 6000, contents: {materials: {shoes_high: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_film_roll', name: '胶卷', price_banquet_coin: 5, contents: {materials: {film_roll: 1}}, limit: {period: 'daily', count: 20}},
    {sku: 'banquet_charm_point_10', name: '魅力点 ×10', price_banquet_coin: 100, contents: {materials: {charm_point: 10}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_cheer_stick_1', name: '应援荧光棒 ×1', price_banquet_coin: 200, contents: {materials: {cheer_stick: 1}}, limit: {period: 'daily', count: 2}},
    // 阅历卡（V3 §15）：小卡 1,000 宴会币/张、日限 10；大卡 5,000 宴会币/张、日限 2（同宴会商城 30 级门）。
    {sku: 'banquet_exp_card_small_1', name: '小阅历卡 ×1', price_banquet_coin: 1000, contents: {materials: {exp_card_small: 1}}, limit: {period: 'daily', count: 10}},
    {sku: 'banquet_exp_card_large_1', name: '大阅历卡 ×1', price_banquet_coin: 5000, contents: {materials: {exp_card_large: 1}}, limit: {period: 'daily', count: 2}},
    {sku: 'banquet_perfume_common', name: '香水·普通', price_banquet_coin: 50, contents: {materials: {perfume_common: 1}}, limit: {period: 'daily', count: 10}},
    {sku: 'banquet_perfume_collection', name: '香水·典藏', price_banquet_coin: 200, contents: {materials: {perfume_collection: 1}}, limit: {period: 'daily', count: 5}},
    {sku: 'banquet_perfume_supreme', name: '香水·至臻', price_banquet_coin: 500, contents: {materials: {perfume_supreme: 1}}, limit: {period: 'daily', count: 3}},
    {sku: 'banquet_fish_small', name: '清蒸鲈鱼（小鱼）', price_diamond: 200, contents: {materials: {fish_small: 1}}, limit: {period: 'daily', count: 3}},
    {sku: 'banquet_wine_small', name: '桂花米酒（小酒）', price_diamond: 200, contents: {materials: {wine_small: 1}}, limit: {period: 'daily', count: 3}},
    {sku: 'banquet_gift_pack_small', name: '小档随礼礼包', price_diamond: 388, contents: {materials: {gift_pack_small: 1}}, limit: {period: 'daily', count: 2}},
  ],
  // 会馆系统（Guild V1.2 已批，item 4 会馆先）：建会馆/加会馆/任务/建设/商店/排行/聊天/公告/派遣。
  // 贡献度只存一个数（累计升级用，本周排行用）；得贡献度同时按 1:1 得等量会馆币（材料键 club_coin）。
  guild: {
    createLevel: 10,            // 建会馆/加会馆都要身份 ≥10 级
    createCostDiamond: 200,     // 建会馆扣钻石 ×200
    nameMinLen: 2, nameMaxLen: 8,
    mottoMaxLen: 20, announcementMaxLen: 20,
    maxViceLeaders: 2,          // 副会长最多 2 名
    renameCooldownDays: 7,      // 会长改名每周 1 次
    leaderInactiveDays: 7,      // 会长 7 天未登录自动转让
    rejoinCooldownHours: 24,    // 退出/被踢后 24h 内不能加新会馆
    applyExpireHours: 24,       // 审核型会馆申请 24h 内不批自动过期
    // 人数上限（按会馆等级，Guild V1.2 §五 5.2）
    maxMembers: {1: 20, 2: 30, 3: 40, 4: 50, 5: 80, 6: 110, 7: 140, 8: 180, 9: 230, 10: 290},
    // 升级阈值（累计贡献度，Guild V1.2 §五 5.1；1 级 0，升到该级要累计贡献度达到阈值）
    levelThresholds: {2: 5000, 3: 10000, 4: 30000, 5: 60000, 6: 150000, 7: 300000, 8: 600000, 9: 1200000, 10: 2500000},
    // 贡献度建设 4 法（Guild V1.2 §五 5.3）：cost 是每次扣的（cash/diamond/toolbox 材料/free 免费）；
    // daily 是每天次数上限，gain 是每次 +贡献度（同时 +等量会馆币）。
    buildMethods: {
      cash:    {cost: {cash: 10000}, daily: 2, gain: 20},
      diamond: {cost: {diamond: 200}, daily: 1, gain: 200},
      toolbox: {cost: {materials: {toolbox: 1}}, daily: 1, gain: 1000},
      free:    {cost: {}, daily: 5, gain: 10},
    },
    // 月卡/年卡免费建设（Guild V1.2 §五 5.3）：月卡钻石建设每天免费 1 次；年卡钻石 + 工具箱每天各免费 1 次。
    // 免费的就是当日这 1 次（钻石建设每天只有 1 次，月卡/年卡免费的就是这 1 次），不额外加次数，不扣费，照样 +贡献度。
    // 每日 3 个会馆任务（Guild V1.2 §四）：从任务池随机 3 个，每天 0 点刷新；做完 3 个不能再做。
    // reward.guild_coin 会随会馆等级 +2%/级（1 级 ×1.0、10 级 ×1.18），contribution 固定 ×10 不随等级涨。
    // available=false 的任务系统未建（挑战后端还没有对应动作，选了也做不了），每日 3 个只从可完成项里选；
    // 差旅系统已落（2026-12-03，迁移 099），guild_travel 已改 true 放回池子；挑战落地后再把 guild_challenge 改 true（见契约 §A22）。
    taskPool: [
      {key: 'guild_donate_cash', title: '捐钞票', target: 1, reward: {guild_coin: 15, contribution: 10}, cost: {cash: 10000}, available: true},
      {key: 'guild_donate_star', title: '捐星光碎片', target: 1, reward: {guild_coin: 15, contribution: 10}, cost: {materials: {star_shard: 5}}, available: true},
      {key: 'guild_collect', title: '收钱 5 次', target: 5, reward: {guild_coin: 10, contribution: 10}, available: true},
      {key: 'guild_travel', title: '差旅 1 次', target: 1, reward: {guild_coin: 20, contribution: 10}, available: true},
      {key: 'guild_challenge', title: '挑战通关 1 关', target: 1, reward: {guild_coin: 20, contribution: 10}, available: false},
      {key: 'guild_film', title: '拍戏 1 部', target: 1, reward: {guild_coin: 20, contribution: 10}, available: true},
    ],
    taskCoinBonusPerLevel: 0.02,  // 会馆任务会馆币奖励 +2%/级
    // 会馆周任务（Guild V1.2 §四）：全会馆本周累计完成会馆任务数 ≥ 成员数 × 10；完成全员各得 reward；
    // 周一 00:00 与会馆排行同批结算，游戏内邮件发。
    weeklyTask: {targetPerMember: 10, reward: {guild_coin: 100, contribution: 500}},
    // 会馆排行奖励（Guild V1.2 §七）：按本周贡献度排，4 天一轮跟冲榜轮次走；奖励按会馆名次全员各得；
    // VB 不跟 4 榜统一（第 1 名 ×5、第 2–3 名 ×2）；排行奖励不再给贡献度（只给 VB/会馆币/钻石）。
    rankingRewards: [
      {rankMin: 1, rankMax: 1, vb: 5, guild_coin: 500, diamond: 100},
      {rankMin: 2, rankMax: 3, vb: 2, guild_coin: 300, diamond: 50},
      {rankMin: 4, rankMax: 10, guild_coin: 100, diamond: 20},
      {rankMin: 11, guild_coin: 50},
    ],
    // 会馆派遣人才（Guild V1.2 §九）：管理层人数上限 = 会馆等级；单个人才收入加成 % = 能力值 / 40,000 %；
    // 管理层 % 总和加到每成员每秒收入，进 +300% 加成区（超了不溢出，见跨系统文档 V1 §二）。
    dispatchAbilityDivisor: 40000,
  },
  // 游戏 AI 会馆发言试点 V1（主聊 2026-12-03 03:29 定，AI 双通道 5 决定之②③④⑤）：
  // 只做会馆发言快通道、模板消息、不调 LLM；慢通道（AI 评论/发帖）延后，不用供方。
  // 总闸是环境开关 GAME_AI_SCHEDULER=1（默认关）；管理端开关 enabled 是运行开关，两者都要开才发。
  // 节奏（游戏另定，比应用层温和）：每会馆每 3–10 分钟随机发 1 条，每会馆每小时最多 12 条，
  // 活跃 7:00–01:00（上海），凌晨 1–7 点静默；账号目标数/节奏全走管理端可调（store 键 game_ai_pilot）。
  gameAi: {
    pilot: {
      enabled: false,
      accountTarget: 100,      // 从 badge='internal' 取前 N 个（默认 100）
      intervalMinSec: 180,     // 每会馆 3–10 分钟随机发 1 条
      intervalMaxSec: 600,
      hourlyCap: 12,           // 每会馆每小时最多 12 条
      activeStartHour: 7,      // 活跃 7:00–01:00（上海）
      activeEndHour: 1,
      tickSec: 60,             // 定时器每 60 秒扫一轮
    },
    // 会馆频道模板（快通道，不调 LLM；每条 ≤20 字，与会馆频道 20 字以内一致）
    chatTemplates: [
      '刚开了一家新店，来看看呀',
      '今天生意特别好',
      '大家今天都开了什么店',
      '快餐店又升级了，开心',
      '谁有多余的星光碎片呀',
      '今晚一起冲榜呀',
      '刚抽到一张新伙伴卡',
      '商场三层终于开出来了',
      '今天的顾客特别多',
      '有人要一起办宴会吗',
      '攒了好久的钻石终于够了',
      '新店开业，来捧个场呀',
      '今天手气不错，抽到了好卡',
      '会馆里真热闹呀',
      '刚完成一个主线任务',
      '明天继续加油开店',
    ],
  },
  // 宴会系统（Banquet V3 已批，item 4 宴会后；前端 mock BANQUET_TIERS 同源，后端是唯一真源）
  // 办宴：1 对鱼+酒（档位须成对），每周最多 2 次（触发宴会不占），宴会只存在 6 小时；
  // 随礼：客人得与主人相同 100% 宴会币，主人另得 +50 阅历；每人每宴只能随礼 1 次；
  // 结算：6 小时后懒结算——档位奖（抽奖券/随机材料/豪华钻石 ×50）+ 保底 +100 宴会币直接发主人，
  // 人气按到场比例给（仅展示，无其他作用，不进 popularityOf/榜单口径）。
  banquet: {
    unlockLevel: 30,           // 宴会系统 30 级考试后解锁
    hostLimitWeekly: 2,        // 每周最多办 2 次（手动办宴；触发宴会不占）
    durationHours: 6,          // 宴会只存在 6 小时
    settleBonusCoin: 100,      // 办宴保底 +100 宴会币（6 小时结算时发，没人随礼也有）
    hostExpPerGift: 50,        // 主人每收到 1 次随礼 +50 阅历（固定，不随礼包档位变）
    triggerStarThreshold: 8,   // 拍出 ≥8 星作品自动触发 1 场小型宴会
    // 4 档（与 mock BANQUET_TIERS 一字不差）：guests 是总人数（含主人 1 名，客人最多 guests-1 名）；
    // income_bonus_pct 是 6 小时内全店收益加成（进 +300% 池）；popularity 仅展示。
    tiers: [
      {tier: 'small', name: '小型宴会', level: 30, fish: '清蒸鲈鱼', wine: '桂花米酒', fish_key: 'fish_small', wine_key: 'wine_small', guests: 6, income_bonus_pct: 5, popularity: 100, lottery_ticket: 1, random_material: 3},
      {tier: 'medium', name: '中型宴会', level: 40, fish: '香煎银鳕鱼', wine: '陈年花雕', fish_key: 'fish_medium', wine_key: 'wine_medium', guests: 20, income_bonus_pct: 8, popularity: 200, lottery_ticket: 2, random_material: 5},
      {tier: 'large', name: '大型宴会', level: 75, fish: '蓝鳍金枪鱼', wine: '窖藏佳酿', fish_key: 'fish_large', wine_key: 'wine_large', guests: 50, income_bonus_pct: 15, popularity: 500, lottery_ticket: 3, random_material: 10},
      {tier: 'luxury', name: '豪华宴会', level: 90, fish: '深海鱼王盛宴', wine: '大红袍茶', fish_key: 'fish_luxury', wine_key: 'wine_luxury', guests: 100, income_bonus_pct: 20, popularity: 800, lottery_ticket: 5, random_material: 15, diamond: 50},
    ],
    // 随礼 5 种（与 mock giftBanquet gains 一致）：key 是前端 kind；gain 是主客各得的宴会币；
    // diamond 随 100 钻石；gift_* 随 1 个对应档位的随礼礼包（材料键 gift_pack_*）。
    giftGains: {diamond: 100, gift_small: 50, gift_medium: 100, gift_high: 200, gift_luxury: 1000},
    giftPackKeys: {gift_small: 'gift_pack_small', gift_medium: 'gift_pack_medium', gift_high: 'gift_pack_high', gift_luxury: 'gift_pack_luxury'},
  },
  // 商城页 5 个页签（商城新增 V1 §一）：VB 礼包 / 钻石礼包 / 商战商城 / 会馆商城 / 宴会商城。
  // unlock：商战商城要身份 60 级、会馆商城要加入会馆、宴会商城要身份 30 级；未开显示对应文案（见 store.js）。
  mallTabs: [
    {key: 'vb', label: 'VB 礼包'},
    {key: 'diamond', label: '钻石礼包'},
    {key: 'war', label: '商战商城', require_staff: 3, locked_text: '3名人才开'},
    {key: 'guild', label: '会馆商城', require_member: true, locked_text: '加入会馆后解锁'},
    {key: 'banquet', label: '宴会商城', require_level: 30, locked_text: '30级开'},
  ],
  // 年卡有效期内材料数量 ×2（卡方案 V1.1 §2）。宝箱走 task/claim（task_key = daily_chest）。
  chestBaseMaterials: 5,
  // 年卡开卡赠礼：集齐全部伙伴后转星光碎片（卡方案 V1.1 §4，建议值）
  cardGiftAllOwnedShards: 30,
  cards: [
    {sku: 'card_monthly', name: '月卡', priceVb: 30, days: 30, offlineCapHours: 12,
      perks: {doublePerDay: 7, bubbleCapHours: 3, offlineBonus: 0,
        dailyReward: {cash: 3000, materials: {lottery_ticket: 1, random_material: 3}},
        instantReward: {materials: {lottery_ticket: 5}}}},
    {sku: 'card_yearly', name: '年卡', priceVb: 198, days: 365, offlineCapHours: 24,
      perks: {doublePerDay: 10, bubbleCapHours: 4, title: '时尚大亨', offlineBonus: 0.2,
        dailyReward: {cash: 8000, materials: {lottery_ticket: 2, random_material: 5, star_shard: 2}},
        instantReward: {materials: {lottery_ticket: 10, star_shard: 10}}}},
  ],
  // 进货/货架（真实经营 V2：补货只限生鲜超市）：进货框架店只有生鲜超市；美妆精品店不进货、不记库存；
  // 美妆小游戏改名“选品上架”是前端展示，后端 game_key 仍是 stock（play 模式不产新鲜度，见下）；
  // 货架满 = 12 小时；满补 4 箱，1 箱 = 3 小时；进货价 = 该店每分钟收益 × 720 分钟 × 60%，按实际箱数折算；
  // 免费每天 10 次，每 30 分钟恢复 1 次（不满 10 才恢复），每天 00:00 回满；星级→箱数 3★=4、2★=3、1★=2、0★=1（后端定，建议值）
  stockFrameworkShops: ['supermarket'],
  shelfFullHours: 12,
  boxesPerSession: 4,
  boxHours: 3,
  restockFreePerDay: 10,
  restockRecoverMin: 30,
  restockCostMin: 720,
  restockCostRate: 0.6,
  restockBoxesByStars: {3: 4, 2: 3, 1: 2, 0: 1},
  // 每日结算（契约 V1.4 §E1/E4，已批）：租金 5%（当日总收入）；营业税 = 利润 ×（10% + 商场等级每 5 级 +1%，封顶 30%），有利润才征；
  // 亏损按结算后钞票 < 0；连续 2 天黄预警、3 天红预警 + 倒计时、第 4 天清算；清算按累计升级投入 50% 变现、商场等级 −5；
  // 只剩 1 家不够 → 重置 Lv.1 + 发 50,000 扶持金；新手保护（前 7 天或商场 Lv.1–3）只预警不清算
  settlement: {
    rentRate: 0.05,
    taxBase: 0.10,
    taxPerMallLevels: 5,
    taxPerStep: 0.01,
    taxCap: 0.30,
    lossWarnYellowDays: 2,
    lossWarnRedDays: 3,
    lossLiquidateDays: 4,
    liquidationRate: 0.5,
    liquidationMallPenalty: 5,
    resetSupportCash: 50000,
    newbieDays: 7,
    newbieMallLevel: 3,
  },
  // VB 加速卡（契约 V1.4 §E1，已批，走 store/buy 扩展 SKU）：收益 ×2 20VB/2h（一次一张）；
  // 立即补货 5VB/次（全店货架补满，不占免费次数）；免税卡 15VB/天（当天营业税为 0）；破产保护卡 50VB/次（免除一次清算且亏损天数清零）
  boosts: [
    {sku: 'boost_income_x2', name: '收益加速卡', priceVb: 20, durationMs: 2 * 3600 * 1000},
    {sku: 'boost_instant_restock', name: '立即补货卡', priceVb: 5},
    {sku: 'boost_tax_free', name: '免税卡', priceVb: 15},
    {sku: 'boost_protection', name: '破产保护卡', priceVb: 50},
  ],
  // 排行榜（契约 V1.4 §A2/§E3，已批；用户 2026-12-01 23:19 定 4 天一轮 + 官方排期，轮次由管理端开）：
  // 榜（2026-12-03 用户定：5 榜，能力榜/魅力榜新建，好友榜去掉；从第 2 轮起生效，第 1 轮快照旧表不受影响）：
  // mall 商场（商场等级，同级按总资产）/ popularity 人气（商场人气值）/ income 收益（全部店铺每秒总收入）/
  // ability 能力（人才总能力涨幅 = 当前人才总能力 − 开轮时人才总能力）/ charm 魅力（艺人魅力涨幅 = 当前艺人魅力总值 − 开轮时总值）。
  // 好友榜已去掉（新轮次不开）；friends 名仍留 leaderboardBoardNames，供第 1 轮结算邮件文案用，见下。
  // 总资产口径（策划未定义，后端定）：钞票 + 各店累计升级投入（game_shops.total_upgrade_spent 之和）。
  // 奖励档按 1224 排法共享名次 + 共享奖励；5 榜 100 名外钞票 10,000。
  // 商战币材料键 war_coin（新键；背包/前端同步时用同一键）。称号「商场之星」自发奖起 7 天有效（LB-06）。
  // VB 数额按 VB 统一方案 V6（主聊 2026-12-02 02:41 代用户批，用户已放权）：VB 只到 50 名（5 榜同档 100/60/30/10/2，每榜 590）；
  // 51–1000 名其他奖励：5 榜同档 51–100 钻石 50+券 1+商战币 50、101–200 钻石 30+券 1+商战币 30、201–500 钻石 20+商战币 20、501–1000 钻石 10+商战币 10、1000 名外钞票 10,000。
  // 每轮发行量 3,209–3,569 VB（5 榜全开：5×590=2,950 + 会馆 225–585 + 商战 34；旧 4 榜口径 2,619–2,979 作废，契约 §E3 待同步）。
  leaderboardBoards: ['mall', 'popularity', 'income', 'ability', 'charm'],
  leaderboardBoardNames: {mall: '商场榜', popularity: '人气榜', income: '收益榜', ability: '能力榜', charm: '魅力榜',
    friends: '好友榜'}, // friends 遗留：第 1 轮结算邮件文案用（第 1 轮 boards 含 friends）；新轮次不开好友榜。
  leaderboardRoundDays: 3, // 时光 V3 §1：冲榜周期 3 天一期（4 天作废；用户 2026-12-03 13:10 定）。改配置只影响之后开的轮次——ends_at 开轮时已存行；第 1 轮 2026-12-02 15:15–12-06 15:15 按 4 天跑完，不动。
  leaderboardTopN: 100,
  leaderboardTitleDays: 7,
  // 排行榜奖励 V6（VB 只到 50 名；5 榜各 9 档，见 §A17/§E3）。
  // 冲榜奖励分开 V1（2026-12-02 23:3x 用户定：各榜各一套，不再共用一个）：
  // 5 榜默认值都是 V6 公共表 9 档的复制；beyond 五榜各钞票 10,000。
  // 录用通知只发能力榜（2026-12-03 用户定，从第 2 轮起）：能力榜前 3 档 hire_notice 3/2/1，其余四榜删掉。
  // 能力榜第 1 档称号「能力之星」、魅力榜第 1 档称号「魅力之星」，7 天（策划 2026-12-03 定，跟商场之星成套；备选实力之星/风华之星未用）。
  // 各榜共用同一份字面表会互相牵连，所以先定义一份再深拷贝五份（每榜独立数组 + 独立档位对象，改一榜不影响其他榜）。
  leaderboardRewards: (() => {
    const pub = [
      // 阅历卡（V3 §15）：前 10 名加卡——1 名大卡 ×5/小卡 ×10、2–3 名大卡 ×3/小卡 ×5、4–10 名大卡 ×1/小卡 ×3。
      // 只对下一轮生效：第 1 轮快照无此字段，结算按快照发奖，不回填（与录用通知同口径）。
      {maxRank: 1, diamond: 500, lottery_ticket: 10, star_shard: 50, war_coin: 500, vb: 100, hire_notice: 3, exp_card_large: 5, exp_card_small: 10, title: '商场之星'},
      {maxRank: 3, diamond: 300, lottery_ticket: 5, star_shard: 30, war_coin: 300, vb: 60, hire_notice: 2, exp_card_large: 3, exp_card_small: 5},
      {maxRank: 10, diamond: 100, lottery_ticket: 3, star_shard: 10, war_coin: 100, vb: 30, hire_notice: 1, exp_card_large: 1, exp_card_small: 3},
      {maxRank: 20, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 10},
      {maxRank: 50, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 2},
      {maxRank: 100, diamond: 50, lottery_ticket: 1, war_coin: 50},
      {maxRank: 200, diamond: 30, lottery_ticket: 1, war_coin: 30},
      {maxRank: 500, diamond: 20, war_coin: 20},
      {maxRank: 1000, diamond: 10, war_coin: 10},
    ];
    const copy = () => pub.map(t => ({...t}));
    const noHire = a => { a.forEach(t => delete t.hire_notice); return a; };
    const setTitle = (a, name) => { a[0].title = name; return a; }; // 第 1 档（maxRank 1）称号改名，其余档无称号
    return {
      mall: noHire(copy()),
      popularity: noHire(copy()),
      income: noHire(copy()),
      ability: setTitle(copy(), '能力之星'), // 只能力榜发录用通知：前 3 档 3/2/1，每轮 14 张；第 1 档称号「能力之星」7 天
      charm: setTitle(noHire(copy()), '魅力之星'), // 第 1 档称号「魅力之星」7 天
      mallBeyond: {cash: 10000},
      popularityBeyond: {cash: 10000},
      incomeBeyond: {cash: 10000},
      abilityBeyond: {cash: 10000},
      charmBeyond: {cash: 10000},
    };
  })(),
  // 盲盒开盒（盲盒设计 files/blindbox-opening-design.md；主聊 2026-12-01 04:00 裁决写进契约 V1.3）：
  // 8 个系列，每系列 3 件奖品（普通 2 件各 45% + 稀有 1 件 8%）+ 神秘 4 件全系列共享（2%，各 0.5%）。
  // 盒子价是钞票：星愿 2000 / 梦幻 3000 / 海洋 4000 / 太空 6000（附录 A 有）；森林 5000 / 糖果 3500 / 星空 5500 / 萌宠 4500（建议值，阶段 4 校准）。
  // 奖品与直接卖的现成玩具是两套，奖品只进图鉴表 game_blindbox_items，不进 game_materials。
  // 奖品图：24 件 prop_toy_prize_<系列>_<物品>.png；神秘 4 件复用神秘款图 prop_toy_mystery_*（不另画）。
  blindbox: {
    rates: {common: 0.90, rare: 0.08, mythic: 0.02},
    // 重复奖品转星光碎片（建议值，阶段 4 校准）
    duplicateShards: 5,
    series: [
      {key: 'starwish', name: '星愿', priceCash: 2000, prizes: [
        {key: 'starwish_keychain', name: '星星钥匙扣', rarity: 'common'},
        {key: 'starwish_bottle', name: '许愿瓶', rarity: 'common'},
        {key: 'starwish_bear', name: '星愿小熊', rarity: 'rare'}]},
      {key: 'dream', name: '梦幻', priceCash: 3000, prizes: [
        {key: 'dream_pillow', name: '月亮抱枕', rarity: 'common'},
        {key: 'dream_bubble', name: '梦境泡泡', rarity: 'common'},
        {key: 'dream_pony', name: '梦幻小马', rarity: 'rare'}]},
      {key: 'ocean', name: '海洋', priceCash: 4000, prizes: [
        {key: 'ocean_keychain', name: '小鱼挂件', rarity: 'common'},
        {key: 'ocean_bracelet', name: '贝壳手链', rarity: 'common'},
        {key: 'ocean_whale', name: '海洋小鲸鱼', rarity: 'rare'}]},
      {key: 'space', name: '太空', priceCash: 6000, prizes: [
        {key: 'space_rocket', name: '火箭模型', rarity: 'common'},
        {key: 'space_badge', name: '宇航员徽章', rarity: 'common'},
        {key: 'space_bunny', name: '太空小兔', rarity: 'rare'}]},
      {key: 'forest', name: '森林', priceCash: 5000, prizes: [
        {key: 'forest_mushroom', name: '蘑菇摆件', rarity: 'common'},
        {key: 'forest_bear', name: '松果小熊', rarity: 'common'},
        {key: 'forest_deer', name: '森林小鹿', rarity: 'rare'}]},
      {key: 'candy', name: '糖果', priceCash: 3500, prizes: [
        {key: 'candy_keychain', name: '棒棒糖挂件', rarity: 'common'},
        {key: 'candy_earrings', name: '糖果耳环', rarity: 'common'},
        {key: 'candy_kitty', name: '糖果小猫', rarity: 'rare'}]},
      {key: 'starsky', name: '星空', priceCash: 5500, prizes: [
        {key: 'starsky_meteor', name: '流星摆件', rarity: 'common'},
        {key: 'starsky_cards', name: '星座卡片', rarity: 'common'},
        {key: 'starsky_fox', name: '星空小狐狸', rarity: 'rare'}]},
      {key: 'pets', name: '萌宠', priceCash: 4500, prizes: [
        {key: 'pets_keychain', name: '猫爪挂件', rarity: 'common'},
        {key: 'pets_bed', name: '宠物小窝', rarity: 'common'},
        {key: 'pets_puppy', name: '萌宠小狗', rarity: 'rare'}]},
    ],
    mythic: [
      {key: 'mythic_gold_teddy', name: '金色泰迪', rarity: 'mythic'},
      {key: 'mythic_silver_bunny', name: '银色兔子', rarity: 'mythic'},
      {key: 'mythic_rainbow_unicorn', name: '彩虹独角兽', rarity: 'mythic'},
      {key: 'mythic_blackgold_robot', name: '黑金机器人', rarity: 'mythic'},
    ],
  },
};
