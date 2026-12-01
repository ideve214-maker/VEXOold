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
      {until: 10, cost: 120}, {until: 20, cost: 240}, {until: 30, cost: 360},
      {until: 40, cost: 1200}, {until: 50, cost: 1440}, {until: 60, cost: 2400},
      {until: 70, cost: 3600}, {until: 80, cost: 5400}, {until: 90, cost: 7800},
      {until: 100, cost: 10800},
    ],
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
  },
  // 店铺升级没有上限（用户 2026-12-01 决定：可无限升；31 级以上保持 21-30 级最豪华外观不变，
  // 只涨等级数字）。分段升级倍率（契约 V1.4 §D，已批）：Lv1–99 每级 +10%、Lv100–499 每级 +5%、Lv500+ 每级 +2%；
  // 升级费 = 当前每分钟收益 × (5 + 0.05×当前等级) 分钟，回本 5 分钟（1 级）→ 10 分钟（100 级）→ 55 分钟（1000 级），与加成、分段无关。
  // 全部百分比加成相加、不连乘，总额封顶 +300%（bonusCap，建议值，阶段 4 校准）；费用按加成后实际收益定价，回本时间不受加成影响。
  // 气泡上限 = 该店若干小时产出（基础 2h，持卡按 perks 覆盖）。
  shopGrowthSegments: [{until: 99, rate: 0.10}, {until: 499, rate: 0.05}, {until: null, rate: 0.02}],
  shopUpgradeCostBaseMin: 5,
  shopUpgradeCostPerLevelMin: 0.05,
  bonusCap: 3.0,
  shopTopTierLevel: 30, // 外观档顶级（21-30 级档）；31 级以上外观不变，只涨数字
  // 气泡上限基础值 = 该店 2 小时产出；持卡按 perks.bubbleCapHours 覆盖（月卡 3h / 年卡 4h）
  bubbleCapHours: 2,
  // 设备/货架：每店 5 件，各 3 级；每件满级 +20% 该店收益（每级 +20%/3）
  itemMaxLevel: 3,
  itemBonusPerLevel: 0.2 / 3,
  // 派工（契约 V1.4 §C，已批）：每店最多 3 个工位，第 1 工位开局、第 2 工位身份 10 级、第 3 工位身份 20 级；
  // 只能派到同专精领域店铺，跨领域接口直接拒绝；对口（与伙伴对口店相同）全额加成，不对口（同领域不同店）一半。
  staffSlots: 3,
  slotUnlockLevels: [1, 10, 20],
  // 派驻等级：派到店里每天 +1 级，上限 50 级（每实例状态）；销售能力 = 1,000 + 等级 × 300，只展示不另算加成
  dispatchLevelMax: 50,
  salesAbilityBase: 1000,
  salesAbilityPerLevel: 300,
  // 人才 7 档（契约 V1.4 §C，已批；档位获得时定死永不变）：资质 / 工资系数 / 升星碎片 /星 / 抽权重
  talentTiers: {
    1: {name: '黑铁', aptitude: 70, wageCoef: 1.0, starupShards: 10, drawWeight: 7},
    2: {name: '青铜', aptitude: 85, wageCoef: 1.2, starupShards: 15, drawWeight: 6},
    3: {name: '白银', aptitude: 100, wageCoef: 1.5, starupShards: 20, drawWeight: 5},
    4: {name: '黄金', aptitude: 115, wageCoef: 1.8, starupShards: 30, drawWeight: 4},
    5: {name: '铂金', aptitude: 130, wageCoef: 2.2, starupShards: 40, drawWeight: 3},
    6: {name: '钻石', aptitude: 145, wageCoef: 2.6, starupShards: 60, drawWeight: 2},
    7: {name: '皇冠', aptitude: 165, wageCoef: 3.0, starupShards: 100, drawWeight: 1},
  },
  // 专精加成 = 资质 × 星级 × 0.02%（对口全额；不对口 ×0.01%），加法进 +300% 池；
  // 每日收益加成上限 = 资质 × 星级 × 店铺等级 × 1,000 钞票（逐人封顶；实现时按费率折算进 eps：上限 ÷ 86400 秒）
  staffBonusRate: 0.0002,
  staffBonusMismatchRate: 0.0001,
  // 伙伴升星：星级 1-5；升星消耗 = 档位升星碎片 × 当前星（黑铁升满 5 星共 100、皇冠共 1,000）
  starMax: 5,
  // 工资：工资/天 = 派遣店当日收入 × 1% × 星级 × 工资系数
  wageRate: 0.01,
  // 抽奖：抽到重复伙伴转星光碎片
  drawDuplicateCompensation: {material_key: 'star_shard', count: 5},
  // 小游戏每日双倍次数（每款每天 5 次；持卡按卡 perks.doublePerDay 覆盖，见 game.mjs cardPerk）
  doubleRewardPerDay: 5,
  // 随机材料池（random_material 的落点）：升星材料 + 新鲜度（均为策划书已提到的材料）
  randomMaterialPool: ['star_shard', 'freshness'],

  // 6 家店：基础收益 = 1 级每分钟钞票；每升 1 级 +10%（用户已确认）；
  // 升级费 = 当前每分钟收益 × (5 + 0.05×当前等级) 分钟
  shops: {
    fastfood: {name: '快餐店', floor: 1, domain: '餐饮', unlockLevel: 1, unlockCash: 0, baseCashPerMin: 10,
      items: ['烤炉', '炸锅', '收银台', '餐桌', '外卖柜']},
    supermarket: {name: '生鲜超市', floor: 1, domain: '商贸', unlockLevel: 5, unlockCash: 500, baseCashPerMin: 18,
      items: ['冷柜', '蔬果架', '收银台', '仓储间', '促销区']},
    clothing: {name: '服装店', floor: 1, domain: '时尚', unlockLevel: 10, unlockCash: 2000, baseCashPerMin: 30,
      items: ['衣架', '模特', '试衣间', '收银台', '橱窗']},
    toy: {name: '玩具盲盒店', floor: 2, domain: '潮玩', unlockLevel: 15, unlockCash: 8000, baseCashPerMin: 55,
      items: ['盲盒墙', '玩偶架', '收银台', '展示柜', '扭蛋机']},
    dessert: {name: '甜品咖啡店', floor: 2, domain: '餐饮', unlockLevel: 20, unlockCash: 25000, baseCashPerMin: 95,
      items: ['蛋糕柜', '咖啡机', '烤箱', '座位区', '收银台']},
    beauty: {name: '美妆精品店', floor: 2, domain: '时尚', unlockLevel: 25, unlockCash: 80000, baseCashPerMin: 160,
      items: ['香水架', '口红墙', '试妆台', '收银台', '橱窗']},
  },
  // 每家店的设备名按 items 顺序编号：item_key = `item_${index + 1}`
  itemKey: index => `item_${index + 1}`,

  // 20 名伙伴（计划 V1.4 §5.1，用户 2026-12-01 18:06 已批；档位与资质定死，获得时不变）：
  // 6 名开店解锁（每店 1 名），14 名抽奖券抽取；domain 为专精领域，只能派到同领域店铺；
  // specialty 为原特长（小游戏专长，计划 §5.1 建议值，本版后端不做服务端落点，见契约 V1.4 §C）
  staff: [
    {key: 'linxiaoman', name: '林小满', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 2, unlock: 'shop'},
    {key: 'sutang', name: '苏棠', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'shop'},
    {key: 'guwanqing', name: '顾晚晴', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 4, unlock: 'shop'},
    {key: 'shenxingye', name: '沈星野', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 6, unlock: 'shop'},
    {key: 'lutiantian', name: '陆甜甜', shop: 'dessert', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'shop'},
    {key: 'baizhi', name: '白芷', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 4, unlock: 'shop'},
    {key: 'qiaoyinuo', name: '乔一诺', shop: 'fastfood', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'draw'},
    {key: 'chenmo', name: '陈默', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'draw'},
    {key: 'tangxiaotang', name: '唐小糖', shop: 'dessert', domain: '餐饮', specialty: '收益加成', tier: 5, unlock: 'draw'},
    {key: 'ailin', name: '艾琳', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 6, unlock: 'draw'},
    {key: 'jiangchaosheng', name: '江潮生', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 7, unlock: 'draw'},
    {key: 'miduoduo', name: '米朵朵', shop: 'toy', domain: '潮玩', specialty: '搭配灵感', tier: 5, unlock: 'draw'},
    {key: 'qinguanlan', name: '秦观澜', shop: 'toy', domain: '潮玩', specialty: '收益加成', tier: 4, unlock: 'draw'},
    {key: 'xuman', name: '许蔓', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 3, unlock: 'draw'},
    {key: 'yeqinghe', name: '叶青禾', shop: 'beauty', domain: '时尚', specialty: '上架速度', tier: 2, unlock: 'draw'},
    {key: 'shenmanqing', name: '沈曼卿', shop: 'beauty', domain: '时尚', specialty: '收益加成', tier: 4, unlock: 'draw'},
    {key: 'chengyu', name: '程聿', shop: 'dessert', domain: '餐饮', specialty: '耐心延长', tier: 3, unlock: 'draw'},
    {key: 'hexiaoyu', name: '何晓雨', shop: 'fastfood', domain: '餐饮', specialty: '耐心延长', tier: 1, unlock: 'draw'},
    {key: 'zhaoyanzhou', name: '赵砚舟', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'draw'},
    {key: 'hanyian', name: '韩亦安', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 1, unlock: 'draw'},
    // 系列 V1.2 新人才 32 名（unlock: 'series'）：只走星光卡/系列卡，不进 #8 抽奖池、不进年卡赠礼池。
    // 专精领域与主场店：策划 2026-12-02 02:39 确认（商贸 16 / 时尚 7 / 潮玩 6 / 餐饮 3）：商贸=职业丽人+知性干练+商务精英+知性学者（含徐子昂医生，医疗商业）；
    // 时尚=明艳华贵+青春活力（夏梦/王小美/许晴）；潮玩=休闲街头+赵雨欣+张劲松；餐饮=高永年/崔建军/赵大海（厨师）。主场店取该领域的首店（餐饮 fastfood / 商贸 supermarket / 时尚 clothing / 潮玩 toy），管理端可改。
    {key: 'suqing', name: '苏晴', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'zhiyeliren'},
    {key: 'tangyouyou', name: '唐悠悠', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', series: 'zhiyeliren'},
    {key: 'chensiyu', name: '陈思雨', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', series: 'zhiyeliren'},
    {key: 'linmengyao', name: '林梦瑶', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'zhiyeliren'},
    {key: 'wangxiaoyun', name: '汪晓芸', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'zhixingganlian'},
    {key: 'liwanting', name: '李婉婷', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', series: 'zhixingganlian'},
    {key: 'suwenjing', name: '苏文静', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', series: 'zhixingganlian'},
    {key: 'zhanglihua', name: '张丽华', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', series: 'zhixingganlian'},
    {key: 'zhaowanqing', name: '赵婉清', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 4, unlock: 'series', series: 'mingyanhuagui'},
    {key: 'chenmeiling', name: '陈美玲', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 3, unlock: 'series', series: 'mingyanhuagui'},
    {key: 'gaoya', name: '高雅', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 1, unlock: 'series', series: 'mingyanhuagui'},
    {key: 'tangwaner', name: '唐婉儿', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 6, unlock: 'series', series: 'mingyanhuagui'},
    {key: 'xiameng', name: '夏梦', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 2, unlock: 'series', series: 'qingchunhuoli'},
    {key: 'wangxiaomei', name: '王小美', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 1, unlock: 'series', series: 'qingchunhuoli'},
    {key: 'xuqing', name: '许晴', shop: 'clothing', domain: '时尚', specialty: '搭配灵感', tier: 3, unlock: 'series', series: 'qingchunhuoli'},
    {key: 'zhaoyuxin', name: '赵雨欣', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 3, unlock: 'series', series: 'qingchunhuoli'},
    {key: 'wanghaoyu', name: '王浩宇', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'shangwujingying'},
    {key: 'zhaotianyu', name: '赵天宇', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', series: 'shangwujingying'},
    {key: 'guotiancheng', name: '郭天成', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 5, unlock: 'series', series: 'shangwujingying'},
    {key: 'chenzhiyuan', name: '陈志远', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 5, unlock: 'series', series: 'shangwujingying'},
    {key: 'limingyuan', name: '李明远', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 3, unlock: 'series', series: 'zhixingxuezhe'},
    {key: 'liuwenbo', name: '刘文博', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 2, unlock: 'series', series: 'zhixingxuezhe'},
    {key: 'liangzhengyan', name: '梁正言', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'zhixingxuezhe'},
    {key: 'xuziang', name: '徐子昂', shop: 'supermarket', domain: '商贸', specialty: '上架速度', tier: 4, unlock: 'series', series: 'zhixingxuezhe'},
    {key: 'zhangwei', name: '张伟', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 2, unlock: 'series', series: 'xiuxianjietou'},
    {key: 'zhangyuhang', name: '张宇航', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 6, unlock: 'series', series: 'xiuxianjietou'},
    {key: 'zhouzihao', name: '周子豪', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 3, unlock: 'series', series: 'xiuxianjietou'},
    {key: 'luozijie', name: '罗子杰', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 1, unlock: 'series', series: 'xiuxianjietou'},
    {key: 'gaoyongnian', name: '高永年', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 7, unlock: 'series', series: 'jiangxinzhiren'},
    {key: 'zhangjinsong', name: '张劲松', shop: 'toy', domain: '潮玩', specialty: '耐心延长', tier: 2, unlock: 'series', series: 'jiangxinzhiren'},
    {key: 'cuijianjun', name: '崔建军', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 3, unlock: 'series', series: 'jiangxinzhiren'},
    {key: 'zhaodahai', name: '赵大海', shop: 'fastfood', domain: '餐饮', specialty: '收益加成', tier: 2, unlock: 'series', series: 'jiangxinzhiren'},
  ],

  // 系列系统 V1.5（系列 V1.2 + 契约 V1.5 §A10–§A13 / §E11）：14 系 56 人；碎片 ID 101033–101046 按 §六顺序排。
  seriesFragmentsPerCard: 20, // 换 1 张系列卡要 20 张本系碎片
  seriesBonusRate: 0.1, // 集齐加成：该系人才每人专精加成 ×1.1（进 +300% 池）；艺人魅力 ×1.1（艺人系统读数时算）
  seriesEventDefaultDailyCap: 3, // 系列活动每日碎片上限默认 3 张（提案 2–4 张/天，建议值）
  cardExchange: {
    starlight: {1: 50, 2: 100, 3: 150, 4: 200, 5: 250, 6: 400, 7: 500}, // 人才：星光碎片按档（黑铁→皇冠）
    charm: {1: 20, 2: 40, 3: 60, 4: 100, 5: 200}, // 艺人：魅力碎片按档（1 档→5 档）
  },
  artistCharmAtTier: {1: 0, 2: 100, 3: 300, 4: 800, 5: 1800}, // 艺人获得时魅力 = 档门槛值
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
      {key: 'luman', kind: 'artist', name: '陆满', tier: 4},
      {key: 'lexuanxuan', kind: 'artist', name: '乐萱萱', tier: 3},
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
      {key: 'zhangyang', kind: 'artist', name: '张杨', tier: 2},
      {key: 'zhouxingyu', kind: 'artist', name: '周星宇', tier: 5}]},
  ],
  // 艺人名册 45 人：24 名系列新艺人（series 有值）+ 21 名现有艺人（series 为 null）。
  // fixedCard=true 的 4 人在扭蛋人资卡固定人表里（慕星澜/宋清漪/薛宴礼/谢星玥），不走 #31 魅力卡兑换。
  artistRoster: [
    {key: 'houwanqing', name: '侯婉清', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'linxiaowan', name: '林小婉', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'chensisi', name: '陈思思', tier: 4, series: 'guofeng', fixedCard: false},
    {key: 'zhouyutong', name: '周雨桐', tier: 3, series: 'guofeng', fixedCard: false},
    {key: 'luman', name: '陆满', tier: 4, series: 'kusayese', fixedCard: false},
    {key: 'lexuanxuan', name: '乐萱萱', tier: 3, series: 'kusayese', fixedCard: false},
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
    {key: 'zhangyang', name: '张杨', tier: 2, series: 'yangguangxingnan', fixedCard: false},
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
  minigames: {
    cook: {name: '按单制作', durationSec: 75, shops: ['fastfood', 'dessert'],
      // 计分：完成一单 +100，连击最高值每点 +20，做错一单 -30；score_claim 必须与该公式一致
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 60,
      starAt: {3: 3000, 2: 1800, 1: 600}, cashPerScore: 10, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
    stock: {name: '进货上架', durationSec: 75, shops: ['supermarket', 'beauty'],
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 60,
      starAt: {3: 3000, 2: 1800, 1: 600}, cashPerScore: 10, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
    outfit: {name: '搭配评分', durationSec: 90, shops: ['clothing', 'toy'],
      scorePerDone: 100, scorePerCombo: 20, scorePerError: -30, maxActions: 60,
      starAt: {3: 3000, 2: 1800, 1: 600}, cashPerScore: 10, expByStars: {0: 0, 1: 10, 2: 15, 3: 20}},
  },
  // 小游戏结算材料：三星 5 碎片 / 二星 3 / 一星及以下 1
  minigameShards: {3: 5, 2: 3, 1: 1, 0: 1},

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
    {key: 'collect_3', title: '收钱 3 次', target: 3, reward: {cash: 100}},
    {key: 'minigame_2', title: '玩任意小游戏 2 局', target: 2, reward: {cash: 150, materials: {lottery_ticket: 1}}},
    {key: 'upgrade_1', title: '升级 1 次', target: 1, reward: {cash: 100}},
    {key: 'assign_1', title: '派工 1 次', target: 1, reward: {cash: 50}},
    {key: 'event_1', title: '处理事件 1 次', target: 1, reward: {cash: 150, materials: {lottery_ticket: 1}}},
  ],

  // 主线任务：40 个节点（开店 / 店铺等级 / 主角等级 / 伙伴数 / 小游戏三星 / 累计钞票）
  mainTasks: (() => {
    const list = [];
    const add = (key, title, target, reward) => list.push({key, title, target, reward});
    for (const [shopKey, shop] of Object.entries({
      fastfood: '快餐店', supermarket: '生鲜超市', clothing: '服装店',
      toy: '玩具盲盒店', dessert: '甜品咖啡店', beauty: '美妆精品店',
    })) {
      add(`unlock_${shopKey}`, `开出${shop}`, {type: 'shop_unlock', shop_key: shopKey}, {cash: 200, reputation: 10});
      add(`${shopKey}_lv10`, `${shop}升到 10 级`, {type: 'shop_level', shop_key: shopKey, level: 10}, {cash: 500, reputation: 15});
      add(`${shopKey}_lv20`, `${shop}升到 20 级`, {type: 'shop_level', shop_key: shopKey, level: 20}, {cash: 1500, reputation: 20});
      add(`${shopKey}_lv30`, `${shop}升到 30 级`, {type: 'shop_level', shop_key: shopKey, level: 30}, {cash: 5000, reputation: 30});
    }
    for (const level of [2, 3, 5, 7, 10, 15]) {
      add(`level_${level}`, `主角升到 ${level} 级`, {type: 'level', level}, {cash: 300 * level, reputation: 10});
    }
    for (const n of [3, 6, 10]) {
      add(`staff_${n}`, `拥有 ${n} 名伙伴`, {type: 'staff_count', count: n}, {cash: 400 * n, reputation: 15});
    }
    for (const gameKey of ['cook', 'stock', 'outfit']) {
      add(`star3_${gameKey}`, `小游戏拿到三星`, {type: 'minigame_stars', game_key: gameKey, stars: 3}, {cash: 800, reputation: 20});
    }
    for (const [n, cash] of [[10000, 1000], [100000, 3000], [1000000, 10000]]) {
      add(`earn_${n}`, `累计赚到 ${n} 钞票`, {type: 'cash_total', amount: n}, {cash, reputation: 20});
    }
    add('draw_first', '第一次抽到伙伴', {type: 'draw_count', count: 1}, {cash: 500, reputation: 10, materials: {lottery_ticket: 1}});
    return list;
  })(),

  // 商店：钻石礼包内容按卡权益方案 V1.0 第五节（主聊 03:24 已审）；月卡 / 年卡 VB 价已定。
  // contents 里 random_material 在发放时从 RANDOM_MATERIAL_POOL 随机落点；title 以材料标记发放。
  diamondPacks: [
    {sku: 'pack_388', priceDiamond: 388, contents: {cash: 8000, materials: {lottery_ticket: 3, random_material: 5}}},
    {sku: 'pack_688', priceDiamond: 688, contents: {cash: 12000, materials: {lottery_ticket: 5, random_material: 10, star_shard: 5}}},
    {sku: 'pack_988', priceDiamond: 988, contents: {cash: 25000, materials: {lottery_ticket: 8, random_material: 15, star_shard: 10}}},
    {sku: 'pack_1988', priceDiamond: 1988, contents: {cash: 60000, reputation: 100, materials: {lottery_ticket: 15, star_shard: 20, freshness: 20}}},
    {sku: 'pack_2988', priceDiamond: 2988, contents: {cash: 120000, reputation: 200, materials: {lottery_ticket: 25, star_shard: 30, freshness: 30}}},
    {sku: 'pack_3988', priceDiamond: 3988, contents: {cash: 200000, reputation: 300, materials: {lottery_ticket: 35, star_shard: 45, freshness: 40}}},
    {sku: 'pack_4988', priceDiamond: 4988, contents: {cash: 300000, reputation: 500, materials: {lottery_ticket: 50, star_shard: 60, freshness: 50}, title: '璀璨店长'}},
  ],
  // 每日宝箱：5 个每日任务全清后给随机材料（基数 chestBaseMaterials = 5，主聊 2026-12-01 03:56 已定，建议值，阶段 4 校准）；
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
  // 进货/货架（契约 V1.4 §A0/§E1，已批）：进货框架店 = 小游戏框架为 stock 的店（生鲜超市/美妆精品店）；
  // 货架满 = 12 小时；满补 4 箱，1 箱 = 3 小时；进货价 = 该店每分钟收益 × 720 分钟 × 60%，按实际箱数折算；
  // 免费每天 10 次，每 30 分钟恢复 1 次（不满 10 才恢复），每天 00:00 回满；星级→箱数 3★=4、2★=3、1★=2、0★=1（后端定，建议值）
  stockFrameworkShops: ['supermarket', 'beauty'],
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
  // 榜：mall 商场（商场等级，同级按总资产）/ popularity 人气（商场人气值）/ income 收益（全部店铺每秒总收入）/ friends 好友（只排好友，按人气值）。
  // 总资产口径（策划未定义，后端定）：钞票 + 各店累计升级投入（game_shops.total_upgrade_spent 之和）。
  // 奖励档按 1224 排法共享名次 + 共享奖励；公共榜 100 名外钞票 10,000；好友榜 50 名外无奖励。
  // 商战币材料键 war_coin（新键；背包/前端同步时用同一键）。称号「商场之星」自发奖起 7 天有效（LB-06）。
  // VB 数额按 VB 统一方案 V6（主聊 2026-12-02 02:41 代用户批，用户已放权）：VB 只到 50 名（公共榜/好友榜 100/60/30/10/2）；
  // 51–1000 名其他奖励：公共榜 51–100 钻石 50+券 1+商战币 50、101–200 钻石 30+券 1+商战币 30、201–500 钻石 20+商战币 20、501–1000 钻石 10+商战币 10、1000 名外钞票 10,000；
  // 好友榜 51–100 钻石 10、101–1000 钞票 5,000、1000 名外钞票 1,000。每轮发行量 2,619–2,979 VB（4 榜全开）。
  leaderboardBoards: ['mall', 'popularity', 'income', 'friends'],
  leaderboardBoardNames: {mall: '商场榜', popularity: '人气榜', income: '收益榜', friends: '好友榜'},
  leaderboardRoundDays: 4,
  leaderboardTopN: 100,
  leaderboardTitleDays: 7,
  leaderboardRewards: {
    public: [
      {maxRank: 1, diamond: 500, lottery_ticket: 10, star_shard: 50, war_coin: 500, vb: 100, title: '商场之星'},
      {maxRank: 3, diamond: 300, lottery_ticket: 5, star_shard: 30, war_coin: 300, vb: 60},
      {maxRank: 10, diamond: 100, lottery_ticket: 3, star_shard: 10, war_coin: 100, vb: 30},
      {maxRank: 20, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 10},
      {maxRank: 50, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 2},
      {maxRank: 100, diamond: 50, lottery_ticket: 1, war_coin: 50},
      {maxRank: 200, diamond: 30, lottery_ticket: 1, war_coin: 30},
      {maxRank: 500, diamond: 20, war_coin: 20},
      {maxRank: 1000, diamond: 10, war_coin: 10},
    ],
    publicBeyond: {cash: 10000},
    friends: [
      {maxRank: 1, diamond: 100, lottery_ticket: 3, vb: 100},
      {maxRank: 3, diamond: 50, lottery_ticket: 2, vb: 60},
      {maxRank: 10, diamond: 20, lottery_ticket: 1, vb: 30},
      {maxRank: 20, vb: 10},
      {maxRank: 50, vb: 2},
      {maxRank: 100, diamond: 10},
      {maxRank: 1000, cash: 5000},
    ],
    friendsBeyond: {cash: 1000},
  },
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
