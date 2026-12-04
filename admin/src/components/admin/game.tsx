import { useEffect, useState } from "react";
import { apiBinary, apiRequest, readErrorMessage } from "@/lib/admin/backend";
import { parseSeriesEventsResponse, type SeriesEventRow } from "@/lib/admin/series-events";
import {
  BOARD_NAME_MAX_LEN,
  orderBoardNameKeys,
  parseBoardNames,
  validateBoardName,
  type BoardNamesMap,
} from "@/lib/admin/board-names";
import {
  parseSeriesEventTasks,
  taskKind,
  validateSeriesEventTaskTarget,
} from "@/lib/admin/series-event-tasks";
import { useAdmin } from "@/lib/admin/store";
import { Card } from "./marketing";
import { Field, inputClass, PrimaryButton, Screen, Seg } from "./ui";

/** 时尚都市游戏管理：管理页内入口。礼包码 #37–#40 按契约 V1.5 §A15 接；奖励档位 #42–#43 按 §A17 接；轮次列表/详情/手动结算 #34–#36、数据看板 #44、通用配置 #45–#46 按 §A14/§A19 接；后端未实现前调了会报接口不存在。 */

const GRANT_MAX = 100000;
const ROUND_DAYS_DEFAULT = 4;
const SERIES_CAP_DEFAULT = 3;
const GIFT_DIAMOND_LIMIT = 500;
const GIFT_VB_LIMIT = 50;
const GIFT_PAGE_LIMIT = 50;
/** 奖励档位守门（契约 §A17）：含 VB 的档最大名次 ≤ 50；单档单人 VB ≤ 100，超了二次确认。 */
const REWARDS_VB_MAX_RANK = 50;
const REWARDS_TIER_VB_LIMIT = 100;

/** 奖励档位 V6 默认值（契约 §A17，已批；读口未实现时编辑器先按它填）。 */
const REWARDS_V6_PUBLIC = [
  { maxRank: 1, diamond: 500, lottery_ticket: 10, star_shard: 50, war_coin: 500, vb: 100, title: "商场之星" },
  { maxRank: 3, diamond: 300, lottery_ticket: 5, star_shard: 30, war_coin: 300, vb: 60 },
  { maxRank: 10, diamond: 100, lottery_ticket: 3, star_shard: 10, war_coin: 100, vb: 30 },
  { maxRank: 20, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 10 },
  { maxRank: 50, diamond: 50, lottery_ticket: 1, war_coin: 50, vb: 2 },
  { maxRank: 100, diamond: 50, lottery_ticket: 1, war_coin: 50 },
  { maxRank: 200, diamond: 30, lottery_ticket: 1, war_coin: 30 },
  { maxRank: 500, diamond: 20, war_coin: 20 },
  { maxRank: 1000, diamond: 10, war_coin: 10 },
];
const REWARDS_V6_FRIENDS = [
  { maxRank: 1, diamond: 100, lottery_ticket: 3, vb: 100 },
  { maxRank: 3, diamond: 50, lottery_ticket: 2, vb: 60 },
  { maxRank: 10, diamond: 20, lottery_ticket: 1, vb: 30 },
  { maxRank: 20, vb: 10 },
  { maxRank: 50, vb: 2 },
  { maxRank: 100, diamond: 10 },
  { maxRank: 1000, cash: 5000 },
];
const REWARDS_V6_BEYOND_PUBLIC_CASH = 10000;
const REWARDS_V6_BEYOND_FRIENDS_CASH = 1000;

const BOARDS = [
  { id: "mall", label: "商场榜" },
  { id: "popularity", label: "人气榜" },
  { id: "income", label: "收益榜" },
  { id: "friends", label: "好友榜" },
] as const;

/** 系列列表与服务端 seriesConfig 同步；服务端出系列一览读口后改从接口取。 */
const SERIES = [
  { id: "zhiyeliren", label: "职业丽人" },
  { id: "zhixingganlian", label: "知性干练" },
  { id: "mingyanhuagui", label: "明艳华贵" },
  { id: "qingchunhuoli", label: "青春活力" },
  { id: "shangwujingying", label: "商务精英" },
  { id: "zhixingxuezhe", label: "知性学者" },
  { id: "xiuxianjietou", label: "休闲街头" },
  { id: "jiangxinzhiren", label: "匠心职人" },
  { id: "guofeng", label: "国风" },
  { id: "kusayese", label: "酷飒夜色" },
  { id: "cuicanxingguang", label: "璀璨星光" },
  { id: "shenshilifu", label: "绅士礼服" },
  { id: "kushuaijietou", label: "酷帅街头" },
  { id: "yangguangxingnan", label: "阳光型男" },
] as const;

const SERIES_STATUS = [
  { id: "upcoming", label: "待开始" },
  { id: "active", label: "进行中" },
  { id: "ended", label: "已结束" },
] as const;

/** 数值配置段（契约 §A19 #45–#46，G1；段名与键名与服务端 CONFIG_SECTIONS 同步）。 */
const CONFIG_SECTIONS = [
  { id: "ai", label: "AI 账号" },
  { id: "switches", label: "功能开关" },
  { id: "economy", label: "经济数值" },
  { id: "identity", label: "身份等级" },
  { id: "shops", label: "店铺" },
  { id: "rewards", label: "奖励数值" },
  { id: "tiers", label: "档位与星级" },
  { id: "staff", label: "人才配置" },
  { id: "series_event_tasks", label: "系列活动任务" },
] as const;

const FEATURE_SWITCHES = [
  { id: "film", label: "拍戏" },
  { id: "banquet", label: "宴会" },
  { id: "travel", label: "差旅" },
  { id: "business_war", label: "商战" },
  { id: "guild", label: "会馆" },
  { id: "rounds", label: "排行榜轮次" },
  { id: "series_events", label: "系列活动" },
] as const;

const ECONOMY_KEYS = [
  { id: "grantMaxAmount", label: "单次发放上限", int: true },
  { id: "bonusCap", label: "加成封顶倍数", int: false },
  { id: "bubbleCapHours", label: "气泡上限小时", int: false },
  { id: "shopUpgradeCostBaseMin", label: "店铺升级费基准分钟", int: false },
  { id: "shopUpgradeCostPerLevelMin", label: "店铺升级费每级分钟", int: false },
  { id: "shopTopTierLevel", label: "店铺顶级等级", int: false },
  { id: "itemMaxLevel", label: "道具最高等级", int: true },
  { id: "itemBonusPerLevel", label: "道具每级加成", int: false },
  { id: "staffSlots", label: "人才槽位数", int: true },
  { id: "dispatchLevelMax", label: "派驻最高等级", int: true },
  { id: "sessionTtlMs", label: "会话有效毫秒", int: true },
  { id: "maxLevel", label: "最高身份等级", int: true },
] as const;

const REWARDS_CONFIG_KEYS = [
  { id: "seriesEventDefaultDailyCap", label: "系列活动每日碎片上限默认", int: true },
  { id: "seriesFragmentsPerCard", label: "每张系列卡碎片数", int: true },
  { id: "seriesBonusRate", label: "系列加成比例", int: false },
  { id: "doubleRewardPerDay", label: "每日双倍次数", int: true },
] as const;

const CONFIG_SHOPS = [
  { id: "fastfood", label: "快餐店" },
  { id: "supermarket", label: "生鲜超市" },
  { id: "clothing", label: "服装店" },
  { id: "toy", label: "玩具盲盒店" },
  { id: "dessert", label: "甜品咖啡店" },
  { id: "beauty", label: "美妆精品店" },
] as const;

const STAFF_DOMAINS = ["商贸", "时尚", "潮玩", "餐饮"] as const;

/** 系列人才 32 名（与服务端 CFG.staff 的 series 项同步；服务端出人才一览读口后改从接口取）。 */
const SERIES_STAFF = [
  { key: "suqing", name: "苏晴" },
  { key: "tangyouyou", name: "唐悠悠" },
  { key: "chensiyu", name: "陈思雨" },
  { key: "linmengyao", name: "林梦瑶" },
  { key: "wangxiaoyun", name: "汪晓芸" },
  { key: "liwanting", name: "李婉婷" },
  { key: "suwenjing", name: "苏文静" },
  { key: "zhanglihua", name: "张丽华" },
  { key: "zhaowanqing", name: "赵婉清" },
  { key: "chenmeiling", name: "陈美玲" },
  { key: "gaoya", name: "高雅" },
  { key: "tangwaner", name: "唐婉儿" },
  { key: "xiameng", name: "夏梦" },
  { key: "wangxiaomei", name: "王小美" },
  { key: "xuqing", name: "许晴" },
  { key: "zhaoyuxin", name: "赵雨欣" },
  { key: "wanghaoyu", name: "王浩宇" },
  { key: "zhaotianyu", name: "赵天宇" },
  { key: "guotiancheng", name: "郭天成" },
  { key: "chenzhiyuan", name: "陈志远" },
  { key: "limingyuan", name: "李明远" },
  { key: "liuwenbo", name: "刘文博" },
  { key: "liangzhengyan", name: "梁正言" },
  { key: "xuziang", name: "徐子昂" },
  { key: "zhangwei", name: "张伟" },
  { key: "zhangyuhang", name: "张宇航" },
  { key: "zhouzihao", name: "周子豪" },
  { key: "luozijie", name: "罗子杰" },
  { key: "gaoyongnian", name: "高永年" },
  { key: "zhangjinsong", name: "张劲松" },
  { key: "cuijianjun", name: "崔建军" },
  { key: "zhaodahai", name: "赵大海" },
] as const;

const DASHBOARD_PERIODS = [
  { id: "today", label: "今天" },
  { id: "7d", label: "近 7 天" },
  { id: "30d", label: "近 30 天" },
] as const;

const ROUND_STATUS = [
  { id: "", label: "全部" },
  { id: "active", label: "进行中" },
  { id: "settled", label: "已结算" },
] as const;

const ROUND_PAGE_LIMIT = 50;

const PLAYER_PAGE_LIMIT = 50;

const PLAYER_STATUS = [
  { id: "", label: "全部" },
  { id: "active", label: "正常" },
  { id: "banned", label: "已封禁" },
] as const;

const GRANT_CURRENCY = [
  { id: "", label: "全部" },
  { id: "vb", label: "VB" },
  { id: "diamond", label: "钻石" },
  { id: "cash", label: "钞票" },
] as const;

const GRANT_REASON = [
  { id: "", label: "全部原因" },
  { id: "vb_grant_official", label: "VB 官方发放" },
  { id: "diamond_grant_official", label: "钻石官方发放" },
  { id: "admin_grant_items", label: "给道具" },
  { id: "compensation", label: "补偿" },
  { id: "admin_mail_reward", label: "邮件奖励" },
] as const;

const GRANT_AI = [
  { id: "", label: "全部" },
  { id: "1", label: "AI 账号" },
  { id: "0", label: "真实玩家" },
] as const;

function grantReasonLabel(r: string | null): string {
  return GRANT_REASON.find((x) => x.id === r)?.label ?? r ?? "—";
}

function grantCurrencyLabel(c: string | null): string {
  if (c === "vb") return "VB";
  if (c === "diamond") return "钻石";
  if (c === "cash") return "钞票";
  return c ?? "—";
}

const GRANT_ITEM_LIMIT_DIAMOND = 500;
const GRANT_ITEM_LIMIT_VB = 50;

/** 给道具可选的物品（货币 3 种 + 服务端 materialDefs 的 21 种材料；自定义键可填系列碎片等其他键）。 */
const GRANT_ITEM_OPTIONS = [
  { key: "cash", label: "钞票" },
  { key: "diamond", label: "钻石" },
  { key: "vb", label: "VB" },
  { key: "lottery_ticket", label: "抽奖券" },
  { key: "star_shard", label: "星光碎片" },
  { key: "starup_fragment", label: "升星碎片" },
  { key: "talent_fragment", label: "人才碎片" },
  { key: "charm_fragment", label: "魅力碎片" },
  { key: "freshness", label: "新鲜度" },
  { key: "microphone", label: "品牌联名话筒" },
  { key: "partner_exp", label: "伙伴经验" },
  { key: "aptitude_exp", label: "资质经验" },
  { key: "training_insight", label: "特训感悟" },
  { key: "school_exp", label: "培训经验" },
  { key: "promo_exp", label: "宣传经验" },
  { key: "charm_point", label: "魅力点" },
  { key: "magnifier", label: "放大镜" },
  { key: "cheer_stick", label: "应援荧光棒" },
  { key: "blueprint", label: "拓展图纸" },
  { key: "perfume_common", label: "香水·普通" },
  { key: "toolbox", label: "工具箱" },
  { key: "furniture_coin", label: "家具币" },
  { key: "club_coin", label: "会馆币" },
  { key: "war_coin", label: "商战币" },
] as const;

function grantItemLabel(key: string): string {
  return GRANT_ITEM_OPTIONS.find((o) => o.key === key)?.label ?? key;
}

function cloneJson<T>(v: T): T {
  return v == null ? v : (JSON.parse(JSON.stringify(v)) as T);
}

function roundStatusLabel(s: string | null): string {
  if (s === "active") return "进行中";
  if (s === "settled") return "已结算";
  return s ?? "—";
}

function fmtBoardList(boards: unknown): string {
  if (!Array.isArray(boards)) return "—";
  return boards.map((id) => BOARDS.find((b) => b.id === String(id))?.label ?? String(id)).join("、") || "—";
}

const GIFT_STATUS = [
  { id: "", label: "全部" },
  { id: "active", label: "生效中" },
  { id: "invalidated", label: "已作废" },
  { id: "expired", label: "已过期" },
] as const;

function giftStatusLabel(s: string | null): string {
  if (s === "active") return "生效中";
  if (s === "invalidated") return "已作废";
  if (s === "expired") return "已过期";
  return s ?? "—";
}

function fmtRewards(v: unknown): string {
  const r = rec(v);
  if (!r) return "—";
  const parts: string[] = [];
  const cash = num(r.cash);
  if (cash != null && cash > 0) parts.push(`钞票 ×${fmtNum(cash)}`);
  const diamond = num(r.diamond);
  if (diamond != null && diamond > 0) parts.push(`钻石 ×${fmtNum(diamond)}`);
  const vb = num(r.vb);
  if (vb != null && vb > 0) parts.push(`VB ×${fmtNum(vb)}`);
  const mats = rec(r.materials);
  if (mats) {
    for (const [k, q] of Object.entries(mats)) {
      const n = num(q);
      if (n != null && n > 0) parts.push(`${k} ×${fmtNum(n)}`);
    }
  }
  return parts.length > 0 ? parts.join("、") : "—";
}

function fmtExpiry(ms: number | null): string {
  return ms == null ? "永不过期" : fmtTime(ms);
}

/** 6 或 8 位，大写字母 + 数字，字母不含 O、I、L。 */
function validGiftCode(code: string): boolean {
  if (code.length !== 6 && code.length !== 8) return false;
  return /^[0-9A-Z]+$/.test(code) && !/[OIL]/.test(code);
}

function rec(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}
function fmtTime(ms: number | null): string {
  if (ms == null) return "服务器默认";
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? "服务器默认" : d.toLocaleString("zh-CN", { hour12: false });
}
function fmtNum(n: number | null): string {
  return n == null ? "—" : n.toLocaleString("zh-CN");
}
function newIdemKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function toMs(v: string): number | null {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

function toLocalInput(ms: number | null): string {
  if (ms == null) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ANNOUNCE_STATUS = [
  { id: "", label: "全部" },
  { id: "draft", label: "草稿" },
  { id: "published", label: "已发布" },
  { id: "retracted", label: "已撤回" },
  { id: "expired", label: "已过期" },
] as const;

const ANNOUNCE_PAGE_LIMIT = 50;

function announceStatusLabel(a: { status: string | null; endsAt: number | null }): string {
  if (a.status === "draft") return "草稿";
  if (a.status === "retracted") return "已撤回";
  if (a.status === "published" && a.endsAt != null && a.endsAt <= Date.now()) return "已过期";
  if (a.status === "published") return "已发布";
  return a.status ?? "—";
}

function GrantForm() {
  const flash = useAdmin((s) => s.flash);
  const [userId, setUserId] = useState("");
  const [currency, setCurrency] = useState<"vb" | "diamond">("vb");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<{ userId: number; currency: string; amount: number; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ granted: number; currency: string; vb: number | null; diamond: number | null } | null>(null);

  const submit = () => {
    const uid = Number(userId);
    if (!/^\d+$/.test(userId.trim()) || !Number.isInteger(uid) || uid <= 0) { setErr("用户 ID 须为正整数"); return; }
    const n = Number(amount);
    if (!/^\d+$/.test(amount.trim()) || !Number.isInteger(n) || n < 1 || n > GRANT_MAX) { setErr(`数量须为 1–${GRANT_MAX} 的整数`); return; }
    if (note.length > 200) { setErr("备注最多 200 字"); return; }
    setErr("");
    setConfirm({ userId: uid, currency, amount: n, note });
  };

  const doGrant = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = await apiRequest("adminGameVbGrant", {
      method: "POST",
      body: { user_id: confirm.userId, amount: confirm.amount, currency: confirm.currency, note: confirm.note, idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "发放失败")); return; }
    const body = rec(r.json);
    const balances = body ? rec(body.balances) : null;
    setResult({
      granted: num(body?.granted) ?? 0,
      currency: str(body?.currency) ?? confirm.currency,
      vb: balances ? num(balances.vb) : null,
      diamond: balances ? num(balances.diamond) : null,
    });
    setConfirm(null);
    setAmount("");
    setNote("");
    flash("已发放");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">VB 与钻石只能官方发放。单次上限 {GRANT_MAX.toLocaleString("zh-CN")}。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="用户 ID">
            <input className={inputClass} type="text" inputMode="numeric" value={userId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="数字用户 ID" enterKeyHint="next" onChange={(e) => { setUserId(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="发放种类">
            <Seg value={currency} options={[{ id: "vb", label: "VB" }, { id: "diamond", label: "钻石" }]} onChange={(id) => setCurrency(id as "vb" | "diamond")} />
          </Field>
          <Field label={`数量（1–${GRANT_MAX.toLocaleString("zh-CN")}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={amount} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="发放数量" enterKeyHint="next" onChange={(e) => { setAmount(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="备注（可选，最多 200 字）">
            <input className={inputClass} type="text" value={note} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="发放原因" enterKeyHint="done" onChange={(e) => { setNote(e.target.value); setErr(""); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在发放…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对发放内容</p>
          <p className="text-[13px] leading-5 text-muted">用户 ID：{confirm.userId}</p>
          <p className="text-[13px] leading-5 text-muted">发放：{confirm.currency === "vb" ? "VB" : "钻石"} × {fmtNum(confirm.amount)}</p>
          {confirm.note && <p className="text-[13px] leading-5 text-muted">备注：{confirm.note}</p>}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doGrant()}>{busy ? "正在发放…" : "确认发放"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">已发放 {result.currency === "vb" ? "VB" : "钻石"} × {fmtNum(result.granted)}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">该用户当前 VB：{fmtNum(result.vb)}；钻石：{fmtNum(result.diamond)}</p>
        </Card>
      )}
      <GrantsList />
    </div>
  );
}

function RoundForm() {
  const flash = useAdmin((s) => s.flash);
  const [boards, setBoards] = useState<string[]>(BOARDS.map((b) => b.id));
  const [days, setDays] = useState(String(ROUND_DAYS_DEFAULT));
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [confirm, setConfirm] = useState<{ boards: string[]; durationDays: number; startsAt: number | null; endsAt: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ id: number | null; boards: string[]; startsAt: number | null; endsAt: number | null; status: string | null } | null>(null);

  const toggleBoard = (id: string) => {
    setBoards((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setErr("");
    setResult(null);
  };

  const submit = () => {
    if (boards.length === 0) { setErr("至少选一个榜"); return; }
    const d = Number(days);
    if (!/^\d+$/.test(days.trim()) || !Number.isInteger(d) || d <= 0) { setErr("天数须为正整数"); return; }
    const s = toMs(startsAt);
    const e = toMs(endsAt);
    if (startsAt && s == null) { setErr("开始时间格式不正确"); return; }
    if (endsAt && e == null) { setErr("结束时间格式不正确"); return; }
    if (s != null && e != null && e <= s) { setErr("结束时间须晚于开始时间"); return; }
    if (s == null && e != null && e <= Date.now()) { setErr("结束时间须在未来"); return; }
    setErr("");
    setConfirm({ boards, durationDays: d, startsAt: s, endsAt: e });
  };

  const doStart = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { boards: confirm.boards, duration_days: confirm.durationDays };
    if (confirm.startsAt != null) body.starts_at = confirm.startsAt;
    if (confirm.endsAt != null) body.ends_at = confirm.endsAt;
    const r = await apiRequest("adminGameLeaderboardStartRound", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "开轮失败")); return; }
    const round = rec(rec(r.json)?.round);
    setResult({
      id: round ? num(round.id) : null,
      boards: Array.isArray(round?.boards) ? (round.boards as unknown[]).map(String) : confirm.boards,
      startsAt: round ? num(round.starts_at) : null,
      endsAt: round ? num(round.ends_at) : null,
      status: round ? str(round.status) : null,
    });
    setConfirm(null);
    flash("轮次已开启");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">一轮默认 {ROUND_DAYS_DEFAULT} 天。同一时间只能有一个进行中的轮次。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="榜单">
            <div className="flex flex-wrap gap-2">
              {BOARDS.map((b) => (
                <button key={b.id} type="button" aria-pressed={boards.includes(b.id)} onClick={() => toggleBoard(b.id)}
                  className={`h-9 rounded-full px-3 text-[13px] ${boards.includes(b.id) ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>
                  {b.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="天数">
            <input className={inputClass} type="text" inputMode="numeric" value={days} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="next" onChange={(e) => { setDays(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="开始时间（不填为现在）">
            <input className={inputClass} type="datetime-local" value={startsAt}
              onChange={(e) => { setStartsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="结束时间（不填为开始 + 天数）">
            <input className={inputClass} type="datetime-local" value={endsAt}
              onChange={(e) => { setEndsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在开启…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对轮次</p>
          <p className="text-[13px] leading-5 text-muted">榜单：{confirm.boards.map((id) => BOARDS.find((b) => b.id === id)?.label ?? id).join("、")}</p>
          <p className="text-[13px] leading-5 text-muted">天数：{confirm.durationDays}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(confirm.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(confirm.endsAt)}</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doStart()}>{busy ? "正在开启…" : "确认开启"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">轮次已开启{result.id != null ? `（第 ${result.id} 轮）` : ""}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">榜单：{result.boards.map((id) => BOARDS.find((b) => b.id === id)?.label ?? id).join("、")}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(result.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(result.endsAt)}</p>
          {result.status && <p className="text-[13px] leading-5 text-muted">状态：{result.status}</p>}
        </Card>
      )}
      <RoundList />
    </div>
  );
}

function SeriesForm() {
  const flash = useAdmin((s) => s.flash);
  const [seriesId, setSeriesId] = useState<string>(SERIES[0].id);
  const [status, setStatus] = useState<"upcoming" | "active" | "ended">("upcoming");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [cap, setCap] = useState(String(SERIES_CAP_DEFAULT));
  const [confirm, setConfirm] = useState<{ seriesId: string; status: string; startsAt: number | null; endsAt: number | null; dailyCap: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ seriesId: string; status: string; startsAt: number | null; endsAt: number | null; dailyCap: number | null } | null>(null);
  const [events, setEvents] = useState<SeriesEventRow[]>([]);
  const [listBusy, setListBusy] = useState(false);
  const [listErr, setListErr] = useState("");
  const [listKey, setListKey] = useState(0);
  const [didPrefill, setDidPrefill] = useState(false);

  /** 把一条已存记录填进表单（没有记录时不动，保持默认值）。 */
  const applyRow = (row: SeriesEventRow | null) => {
    if (!row) return;
    if (row.status === "upcoming" || row.status === "active" || row.status === "ended") setStatus(row.status);
    setStartsAt(toLocalInput(row.startsAt));
    setEndsAt(toLocalInput(row.endsAt));
    if (row.dailyCap != null) setCap(String(row.dailyCap));
  };

  const selectSeries = (id: string, rows: SeriesEventRow[]) => {
    setSeriesId(id);
    setErr("");
    setResult(null);
    setConfirm(null);
    applyRow(rows.find((r) => r.seriesId === id) ?? null);
  };

  const loadEvents = async () => {
    setListBusy(true);
    setListErr("");
    const r = await apiRequest("adminGameSeriesEventsList", { timeoutMs: 15000 });
    setListBusy(false);
    if (!r.ok) { setListErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const rows = parseSeriesEventsResponse(r.json);
    setEvents(rows);
    // 首次加载时表单还是初始默认值，把当前系列的已存值填进去。
    if (!didPrefill) {
      if (status === "upcoming" && startsAt === "" && endsAt === "" && cap === String(SERIES_CAP_DEFAULT)) {
        applyRow(rows.find((x) => x.seriesId === seriesId) ?? null);
      }
      setDidPrefill(true);
    }
  };

  useEffect(() => {
    void loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  const submit = () => {
    const c = Number(cap);
    if (!/^\d+$/.test(cap.trim()) || !Number.isInteger(c) || c < 1 || c > 10) { setErr("每日上限须为 1–10 的整数"); return; }
    const s = toMs(startsAt);
    const e = toMs(endsAt);
    if (startsAt && s == null) { setErr("开始时间格式不正确"); return; }
    if (endsAt && e == null) { setErr("结束时间格式不正确"); return; }
    if (s != null && e != null && e <= s) { setErr("结束时间须晚于开始时间"); return; }
    setErr("");
    setConfirm({ seriesId, status, startsAt: s, endsAt: e, dailyCap: c });
  };

  const doSave = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = await apiRequest("adminGameSeriesEvent", {
      method: "POST",
      body: { series_id: confirm.seriesId, status: confirm.status, starts_at: confirm.startsAt, ends_at: confirm.endsAt, daily_cap: confirm.dailyCap },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存失败")); return; }
    const body = rec(r.json);
    setResult({
      seriesId: str(body?.series_id) ?? confirm.seriesId,
      status: str(body?.status) ?? confirm.status,
      startsAt: num(body?.starts_at),
      endsAt: num(body?.ends_at),
      dailyCap: num(body?.daily_cap),
    });
    setConfirm(null);
    flash("已保存");
    setListKey((k) => k + 1);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="mb-2 text-[15px] font-medium">系列活动列表</p>
        {listErr && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{listErr}</p>}
        {events.length === 0 && !listBusy && !listErr && <p className="mt-2 text-[13px] leading-5 text-muted">暂无系列活动</p>}
        <div className="mt-2 divide-y divide-line">
          {events.map((row) => (
            <div key={row.seriesId} className="py-2.5">
              <span className="text-[15px]">{SERIES.find((s) => s.id === row.seriesId)?.label ?? row.seriesId} · {SERIES_STATUS.find((s) => s.id === row.status)?.label ?? row.status ?? "—"}</span>
              <span className="mt-0.5 block text-[13px] leading-5 text-muted">{fmtTime(row.startsAt)} 至 {fmtTime(row.endsAt)}</span>
              <span className="block text-[13px] leading-5 text-muted">每日上限：{row.dailyCap ?? "—"}</span>
              <span className="block text-[13px] leading-5 text-muted">创建：{row.createdAt != null ? fmtTime(row.createdAt) : "—"}</span>
            </div>
          ))}
        </div>
        {events.length > 0 && <p className="mt-2 text-[13px] leading-5 text-muted">共 {events.length} 个系列活动</p>}
      </Card>
      <Card>
        <p className="text-[13px] leading-5 text-muted">每日上限默认 {SERIES_CAP_DEFAULT}，范围 1–10。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="系列">
            <select className={inputClass} value={seriesId} onChange={(e) => { selectSeries(e.target.value, events); }}>
              {SERIES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </Field>
          <Field label="状态">
            <Seg value={status} options={SERIES_STATUS.map((s) => ({ id: s.id, label: s.label }))} onChange={(id) => setStatus(id as "upcoming" | "active" | "ended")} />
          </Field>
          <Field label="开始时间（可不填）">
            <input className={inputClass} type="datetime-local" value={startsAt}
              onChange={(e) => { setStartsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="结束时间（可不填）">
            <input className={inputClass} type="datetime-local" value={endsAt}
              onChange={(e) => { setEndsAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="每日上限（1–10）">
            <input className={inputClass} type="text" inputMode="numeric" value={cap} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="done" onChange={(e) => { setCap(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在保存…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对系列活动</p>
          <p className="text-[13px] leading-5 text-muted">系列：{SERIES.find((s) => s.id === confirm.seriesId)?.label ?? confirm.seriesId}</p>
          <p className="text-[13px] leading-5 text-muted">状态：{SERIES_STATUS.find((s) => s.id === confirm.status)?.label ?? confirm.status}</p>
          <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(confirm.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(confirm.endsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">每日上限：{confirm.dailyCap}</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSave()}>{busy ? "正在保存…" : "确认保存"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">{SERIES.find((s) => s.id === result.seriesId)?.label ?? result.seriesId}：{SERIES_STATUS.find((s) => s.id === result.status)?.label ?? result.status}</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">开始：{fmtTime(result.startsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(result.endsAt)}</p>
          <p className="text-[13px] leading-5 text-muted">每日上限：{result.dailyCap ?? "—"}</p>
        </Card>
      )}
    </div>
  );
}

type GiftMaterialRow = { key: string; qty: string };

type GiftCreateConfirm = {
  code: string;
  rewards: { cash?: number; diamond?: number; vb?: number; materials?: Record<string, number> };
  maxUses: number | null;
  perUserLimit: number;
  expiresAt: number | null;
  note: string;
  overLimit: boolean;
};

function GiftCodeForm({ onCreated }: { onCreated: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [code, setCode] = useState("");
  const [cash, setCash] = useState("");
  const [diamond, setDiamond] = useState("");
  const [vb, setVb] = useState("");
  const [materials, setMaterials] = useState<GiftMaterialRow[]>([]);
  const [maxUses, setMaxUses] = useState("");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [expiresAt, setExpiresAt] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<GiftCreateConfirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ code: string; status: string | null } | null>(null);

  const parseNonNegInt = (v: string): number | null => {
    if (v.trim() === "") return 0;
    if (!/^\d+$/.test(v.trim())) return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : null;
  };

  const submit = () => {
    const c = code.trim().toUpperCase();
    if (c !== "" && !validGiftCode(c)) { setErr("礼包码须为 6 位或 8 位，字母不含 O、I、L"); return; }
    const cashN = parseNonNegInt(cash);
    const diamondN = parseNonNegInt(diamond);
    const vbN = parseNonNegInt(vb);
    if (cashN == null || diamondN == null || vbN == null) { setErr("钞票、钻石、VB 须为非负整数"); return; }
    const mats: Record<string, number> = {};
    const seen = new Set<string>();
    for (const row of materials) {
      const k = row.key.trim();
      if (k === "" && row.qty.trim() === "") continue;
      if (k === "") { setErr("材料键不能为空"); return; }
      if (!/^\d+$/.test(row.qty.trim()) || Number(row.qty) <= 0) { setErr("材料数量须为正整数"); return; }
      if (seen.has(k)) { setErr("材料键重复"); return; }
      seen.add(k);
      mats[k] = Number(row.qty);
    }
    if (cashN === 0 && diamondN === 0 && vbN === 0 && Object.keys(mats).length === 0) { setErr("至少填一种奖励"); return; }
    let maxN: number | null = null;
    if (maxUses.trim() !== "") {
      if (!/^\d+$/.test(maxUses.trim()) || Number(maxUses) <= 0) { setErr("总兑换上限须为正整数"); return; }
      maxN = Number(maxUses);
    }
    if (!/^\d+$/.test(perUserLimit.trim()) || Number(perUserLimit) <= 0) { setErr("每人限兑次数须为正整数"); return; }
    const exp = toMs(expiresAt);
    if (expiresAt && exp == null) { setErr("过期时间格式不正确"); return; }
    if (note.length > 200) { setErr("备注最多 200 字"); return; }
    const rewards: GiftCreateConfirm["rewards"] = {};
    if (cashN > 0) rewards.cash = cashN;
    if (diamondN > 0) rewards.diamond = diamondN;
    if (vbN > 0) rewards.vb = vbN;
    if (Object.keys(mats).length > 0) rewards.materials = mats;
    setErr("");
    setConfirm({
      code: c,
      rewards,
      maxUses: maxN,
      perUserLimit: Number(perUserLimit),
      expiresAt: exp,
      note,
      overLimit: diamondN > GIFT_DIAMOND_LIMIT || vbN > GIFT_VB_LIMIT,
    });
  };

  const doCreate = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = {
      rewards: confirm.rewards,
      per_user_limit: confirm.perUserLimit,
      idem_key: newIdemKey(),
    };
    if (confirm.code !== "") body.code = confirm.code;
    if (confirm.maxUses != null) body.max_uses = confirm.maxUses;
    if (confirm.expiresAt != null) body.expires_at = confirm.expiresAt;
    if (confirm.note !== "") body.note = confirm.note;
    if (confirm.overLimit) body.confirm_over_limit = true;
    const r = await apiRequest("adminGameGiftCodeCreate", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "创建失败")); return; }
    const b = rec(r.json);
    setResult({ code: str(b?.code) ?? confirm.code, status: str(b?.status) });
    setConfirm(null);
    setCode("");
    setCash("");
    setDiamond("");
    setVb("");
    setMaterials([]);
    setMaxUses("");
    setExpiresAt("");
    setNote("");
    flash("礼包码已创建");
    onCreated();
  };

  const setMat = (i: number, patch: Partial<GiftMaterialRow>) => {
    setMaterials((prev) => prev.map((row, j) => (j === i ? { ...row, ...patch } : row)));
    setErr("");
    setResult(null);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">6 位是通用码（永不过期），8 位是限时码（有过期）。不填码由服务端生成。单码单人钻石最多 500、VB 最多 50，超了要二次确认。</p>
        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
        >
          <Field label="礼包码（不填由服务端生成）">
            <input className={inputClass} type="text" value={code} maxLength={8} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="6 或 8 位，字母不含 O、I、L" enterKeyHint="next" onChange={(e) => { setCode(e.target.value.toUpperCase()); setErr(""); setResult(null); }} />
          </Field>
          <Field label="钞票">
            <input className={inputClass} type="text" inputMode="numeric" value={cash} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setCash(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label={`钻石（单码单人最多 ${GIFT_DIAMOND_LIMIT}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={diamond} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setDiamond(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label={`VB（单码单人最多 ${GIFT_VB_LIMIT}）`}>
            <input className={inputClass} type="text" inputMode="numeric" value={vb} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="不填为 0" enterKeyHint="next" onChange={(e) => { setVb(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="材料（键与背包同口径，如 lottery_ticket）">
            {materials.map((row, i) => (
              <div key={i} className="mb-2 flex gap-2">
                <input className={inputClass} type="text" value={row.key} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="材料键" onChange={(e) => setMat(i, { key: e.target.value })} />
                <input className={`${inputClass} w-24 shrink-0`} type="text" inputMode="numeric" value={row.qty} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="数量" onChange={(e) => setMat(i, { qty: e.target.value })} />
                <button type="button" className="h-11 w-11 shrink-0 rounded-full bg-subtle text-[15px] font-semibold" onClick={() => setMaterials((prev) => prev.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {materials.length < 5 && (
              <button type="button" className="h-9 rounded-full bg-subtle px-3 text-[13px] font-semibold" onClick={() => setMaterials((prev) => [...prev, { key: "", qty: "" }])}>+ 加一种材料</button>
            )}
          </Field>
          <Field label="总兑换上限（不填为不限）">
            <input className={inputClass} type="text" inputMode="numeric" value={maxUses} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="全服总兑换次数" enterKeyHint="next" onChange={(e) => { setMaxUses(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="每人限兑次数">
            <input className={inputClass} type="text" inputMode="numeric" value={perUserLimit} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              enterKeyHint="next" onChange={(e) => { setPerUserLimit(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="过期时间（不填为永不过期）">
            <input className={inputClass} type="datetime-local" value={expiresAt}
              onChange={(e) => { setExpiresAt(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="备注（可选，最多 200 字）">
            <input className={inputClass} type="text" value={note} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="建码原因" enterKeyHint="done" onChange={(e) => { setNote(e.target.value); setErr(""); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在创建…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对礼包码</p>
          <p className="text-[13px] leading-5 text-muted">礼包码：{confirm.code !== "" ? confirm.code : "服务端生成"}</p>
          <p className="text-[13px] leading-5 text-muted">奖励：{fmtRewards(confirm.rewards)}</p>
          <p className="text-[13px] leading-5 text-muted">总兑换上限：{confirm.maxUses != null ? fmtNum(confirm.maxUses) : "不限"}</p>
          <p className="text-[13px] leading-5 text-muted">每人限兑：{confirm.perUserLimit} 次</p>
          <p className="text-[13px] leading-5 text-muted">过期：{fmtExpiry(confirm.expiresAt)}</p>
          {confirm.note && <p className="text-[13px] leading-5 text-muted">备注：{confirm.note}</p>}
          {confirm.code.length === 8 && confirm.expiresAt == null && (
            <p className="text-[13px] leading-5 text-muted">8 位码不填过期时间，服务端默认 +30 天。</p>
          )}
          {confirm.code === "" && confirm.expiresAt != null && (
            <p className="text-[13px] leading-5 text-muted">不填码且填了过期时间，服务端生成 8 位限时码。</p>
          )}
          {confirm.code === "" && confirm.expiresAt == null && (
            <p className="text-[13px] leading-5 text-muted">不填码且不填过期时间，服务端生成 6 位通用码。</p>
          )}
          {confirm.overLimit && (
            <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">钻石或 VB 超过单码单人上限（钻石 {GIFT_DIAMOND_LIMIT}、VB {GIFT_VB_LIMIT}）。确认后会传 confirm_over_limit，服务端放行并记审计。</p>
          )}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doCreate()}>{busy ? "正在创建…" : confirm.overLimit ? "确认创建（超限放行）" : "确认创建"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">礼包码已创建：{result.code}</p>
          {result.status && <p className="mt-1 text-[13px] leading-5 text-muted">状态：{giftStatusLabel(result.status)}</p>}
        </Card>
      )}
    </div>
  );
}

type GiftCodeRow = {
  code: string;
  rewards: unknown;
  maxUses: number | null;
  usedCount: number | null;
  perUserLimit: number | null;
  expiresAt: number | null;
  status: string | null;
};

function GiftCodeList({ listKey, onSelect }: { listKey: number; onSelect: (code: string) => void }) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState<{ status: string; q: string }>({ status: "", q: "" });
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<GiftCodeRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (f: { status: string; q: string }, off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeList", {
      query: { status: f.status, q: f.q, limit: GIFT_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.codes) ? body.codes : [];
    setRows(list.map((item) => {
      const it = rec(item);
      return {
        code: it ? str(it.code) ?? "" : "",
        rewards: it?.rewards ?? null,
        maxUses: it ? num(it.max_uses) : null,
        usedCount: it ? num(it.used_count) : null,
        perUserLimit: it ? num(it.per_user_limit) : null,
        expiresAt: it ? num(it.expires_at) : null,
        status: it ? str(it.status) : null,
      };
    }).filter((row) => row.code !== ""));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(applied, offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset, listKey]);

  const search = () => {
    setApplied({ status, q: q.trim() });
    setOffset(0);
  };

  const doExport = async () => {
    setBusy(true);
    setErr("");
    const r = await apiBinary("adminGameGiftCodeList", {
      query: { status: applied.status, q: applied.q, format: "csv" },
      timeoutMs: 30000,
    });
    setBusy(false);
    if (!r.ok || !r.blob) { setErr(r.error || "导出失败"); return; }
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gift-codes.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <form
          onSubmit={(e) => { e.preventDefault(); void search(); }}
        >
          <Field label="状态">
            <Seg value={status} options={GIFT_STATUS.map((s) => ({ id: s.id, label: s.label }))} onChange={(id) => setStatus(id)} />
          </Field>
          <Field label="按码搜索">
            <input className={inputClass} type="text" value={q} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="输入码的一部分" enterKeyHint="search" onChange={(e) => setQ(e.target.value.toUpperCase())} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <div className="flex gap-2">
            <PrimaryButton type="submit" disabled={busy}>{busy ? "正在查询…" : "查询"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => void doExport()}>导出 CSV</button>
          </div>
        </form>
      </Card>
      <Card>
        <p className="text-[13px] leading-5 text-muted">
          {total != null ? `共 ${fmtNum(total)} 个码` : "礼包码列表"}{busy ? "（加载中…）" : ""}
        </p>
        <div className="mt-2 divide-y divide-line">
          {rows.length === 0 && !busy && <p className="py-2.5 text-[13px] text-muted">没有符合条件的礼包码。</p>}
          {rows.map((row) => (
            <button key={row.code} type="button" className="block w-full py-2.5 text-left" onClick={() => onSelect(row.code)}>
              <span className="block text-[15px] font-medium">{row.code}</span>
              <span className="block text-[13px] leading-5 text-muted">{fmtRewards(row.rewards)}</span>
              <span className="block text-[13px] leading-5 text-muted">
                已兑 {fmtNum(row.usedCount)}{row.maxUses != null ? ` / ${fmtNum(row.maxUses)}` : " / 不限"} · 每人 {row.perUserLimit ?? "—"} 次 · {fmtExpiry(row.expiresAt)} · {giftStatusLabel(row.status)}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || offset === 0} onClick={() => setOffset((o) => Math.max(0, o - GIFT_PAGE_LIMIT))}>上一页</button>
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || rows.length < GIFT_PAGE_LIMIT} onClick={() => setOffset((o) => o + GIFT_PAGE_LIMIT)}>下一页</button>
        </div>
      </Card>
    </div>
  );
}

function GiftCodeDetail({ code, onBack, onChanged }: { code: string; onBack: () => void; onChanged: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [claims, setClaims] = useState<Array<{ userId: number | null; nickname: string | null; claimedAt: number | null; channel: string | null }>>([]);
  const [claimsTotal, setClaimsTotal] = useState<number | null>(null);
  const [claimsOffset, setClaimsOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [invalidateConfirm, setInvalidateConfirm] = useState(false);
  const [invalidatedAt, setInvalidatedAt] = useState<number | null>(null);

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeDetail", {
      params: { code },
      query: { limit: GIFT_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    const body = rec(r.json);
    setDetail(body);
    const list = body && Array.isArray(body.claims) ? body.claims : [];
    setClaims(list.map((item) => {
      const it = rec(item);
      return {
        userId: it ? num(it.user_id) : null,
        nickname: it ? str(it.nickname) : null,
        claimedAt: it ? num(it.claimed_at) : null,
        channel: it ? str(it.channel) : null,
      };
    }));
    setClaimsTotal(body ? num(body.claims_total) : null);
  };

  useEffect(() => {
    void load(claimsOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, claimsOffset]);

  const doInvalidate = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGiftCodeInvalidate", {
      method: "POST",
      params: { code },
      body: { idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "作废失败")); return; }
    const body = rec(r.json);
    setInvalidatedAt(body ? num(body.invalidated_at) : null);
    setInvalidateConfirm(false);
    setDetail((prev) => (prev ? { ...prev, status: "invalidated" } : prev));
    flash("礼包码已作废");
    onChanged();
  };

  const status = detail ? str(detail.status) : null;

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[15px] font-medium">{code}</p>
        {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
        {detail ? (
          <div className="mt-1">
            <p className="text-[13px] leading-5 text-muted">奖励：{fmtRewards(detail.rewards)}</p>
            <p className="text-[13px] leading-5 text-muted">已兑 {fmtNum(num(detail.used_count))}{num(detail.max_uses) != null ? ` / ${fmtNum(num(detail.max_uses))}` : " / 不限"} · 每人 {num(detail.per_user_limit) ?? "—"} 次</p>
            <p className="text-[13px] leading-5 text-muted">过期：{fmtExpiry(num(detail.expires_at))}</p>
            <p className="text-[13px] leading-5 text-muted">状态：{giftStatusLabel(status)}</p>
            {str(detail.note) && <p className="text-[13px] leading-5 text-muted">备注：{str(detail.note)}</p>}
            <p className="text-[13px] leading-5 text-muted">创建：{str(detail.created_by) ?? "—"} · {fmtTime(num(detail.created_at))}</p>
          </div>
        ) : (
          <p className="mt-1 text-[13px] leading-5 text-muted">{busy ? "加载中…" : "未能加载详情。"}</p>
        )}
        {status === "active" && !invalidateConfirm && (
          <div className="mt-3">
            <button type="button" className="h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setInvalidateConfirm(true)}>作废此码</button>
          </div>
        )}
        {invalidateConfirm && (
          <div className="mt-3">
            <p role="alert" className="text-[13px] leading-5 text-danger">作废后失效、不可恢复，已兑换的不追回。确定作废 {code} 吗？</p>
            <div className="mt-3 flex gap-2">
              <PrimaryButton type="button" disabled={busy} onClick={() => void doInvalidate()}>{busy ? "正在作废…" : "确认作废"}</PrimaryButton>
              <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setInvalidateConfirm(false)}>取消</button>
            </div>
          </div>
        )}
        {invalidatedAt != null && (
          <p className="mt-2 text-[13px] leading-5 text-muted">已作废：{fmtTime(invalidatedAt)}</p>
        )}
        <div className="mt-3">
          <button type="button" className="h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" onClick={onBack}>返回列表</button>
        </div>
      </Card>
      <Card>
        <p className="text-[13px] leading-5 text-muted">兑换记录{claimsTotal != null ? `（共 ${fmtNum(claimsTotal)} 条）` : ""}</p>
        <div className="mt-2 divide-y divide-line">
          {claims.length === 0 && !busy && <p className="py-2.5 text-[13px] text-muted">暂无兑换记录。</p>}
          {claims.map((c, i) => (
            <div key={`${c.userId ?? "?"}-${c.claimedAt ?? i}`} className="py-2.5">
              <p className="text-[15px]">{c.nickname ?? "—"}</p>
              <p className="text-[13px] leading-5 text-muted">用户 ID：{fmtNum(c.userId)} · {fmtTime(c.claimedAt)}{c.channel ? ` · ${c.channel}` : ""}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || claimsOffset === 0} onClick={() => setClaimsOffset((o) => Math.max(0, o - GIFT_PAGE_LIMIT))}>上一页</button>
          <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy || claims.length < GIFT_PAGE_LIMIT} onClick={() => setClaimsOffset((o) => o + GIFT_PAGE_LIMIT)}>下一页</button>
        </div>
      </Card>
    </div>
  );
}

function GiftCodeTab() {
  const [selected, setSelected] = useState<string | null>(null);
  const [listKey, setListKey] = useState(0);
  if (selected) {
    return <GiftCodeDetail code={selected} onBack={() => setSelected(null)} onChanged={() => setListKey((k) => k + 1)} />;
  }
  return (
    <>
      <GiftCodeForm onCreated={() => setListKey((k) => k + 1)} />
      <GiftCodeList listKey={listKey} onSelect={setSelected} />
    </>
  );
}

const REWARD_SCOPES: { id: string; label: string }[] = [
  { id: "all", label: "全部 4 榜" },
  { id: "mall", label: "商场榜" },
  { id: "popularity", label: "人气榜" },
  { id: "income", label: "收益榜" },
  { id: "friends", label: "好友榜" },
];

type RewardTierEdit = {
  maxRank: string;
  cash: string;
  diamond: string;
  lottery_ticket: string;
  star_shard: string;
  war_coin: string;
  vb: string;
  title: string;
};

function tierToEdit(t: unknown): RewardTierEdit {
  const r = rec(t) ?? {};
  const s = (v: unknown) => {
    const n = num(v);
    return n == null ? "" : String(n);
  };
  return {
    maxRank: s(r.maxRank),
    cash: s(r.cash),
    diamond: s(r.diamond),
    lottery_ticket: s(r.lottery_ticket),
    star_shard: s(r.star_shard),
    war_coin: s(r.war_coin),
    vb: s(r.vb),
    title: str(r.title) ?? "",
  };
}

function editToTier(e: RewardTierEdit): Record<string, unknown> {
  const out: Record<string, unknown> = { maxRank: Number(e.maxRank) };
  const put = (k: string, v: string) => {
    const n = Number(v);
    if (v.trim() !== "" && Number.isInteger(n) && n > 0) out[k] = n;
  };
  put("cash", e.cash);
  put("diamond", e.diamond);
  put("lottery_ticket", e.lottery_ticket);
  put("star_shard", e.star_shard);
  put("war_coin", e.war_coin);
  put("vb", e.vb);
  if (e.title.trim() !== "") out.title = e.title.trim();
  return out;
}

function tierRange(list: RewardTierEdit[], i: number): string {
  const prev = i === 0 ? 0 : Number(list[i - 1].maxRank);
  const to = Number(list[i].maxRank);
  if (!Number.isInteger(prev) || !Number.isInteger(to) || to <= prev) return "—";
  return prev + 1 === to ? `第 ${to} 名` : `第 ${prev + 1}–${to} 名`;
}

function tierVbTotal(list: RewardTierEdit[]): number {
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const vb = Number(list[i].vb);
    const to = Number(list[i].maxRank);
    const from = i === 0 ? 1 : Number(list[i - 1].maxRank) + 1;
    if (Number.isInteger(vb) && vb > 0 && Number.isInteger(to) && Number.isInteger(from) && to >= from) total += vb * (to - from + 1);
  }
  return total;
}

function validateTiers(list: RewardTierEdit[]): { err: string; overLimit: boolean } {
  if (list.length === 0) return { err: "档位不能为空", overLimit: false };
  let overLimit = false;
  let prev = 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!/^\d+$/.test(e.maxRank.trim())) return { err: `第 ${i + 1} 档最大名次须为正整数`, overLimit: false };
    const m = Number(e.maxRank);
    if (m <= prev) return { err: "档位最大名次须按名次递增", overLimit: false };
    const amounts: [string, string][] = [
      ["钞票", e.cash],
      ["钻石", e.diamond],
      ["抽奖券", e.lottery_ticket],
      ["星光碎片", e.star_shard],
      ["商战币", e.war_coin],
      ["VB", e.vb],
    ];
    for (const [label, v] of amounts) {
      if (v.trim() !== "" && !/^\d+$/.test(v.trim())) return { err: `第 ${i + 1} 档${label}须为非负整数`, overLimit: false };
    }
    const vb = e.vb.trim() === "" ? 0 : Number(e.vb);
    if (vb > 0 && m > REWARDS_VB_MAX_RANK) return { err: `含 VB 的档最大名次须 ≤ ${REWARDS_VB_MAX_RANK}`, overLimit: false };
    if (vb > REWARDS_TIER_VB_LIMIT) overLimit = true;
    prev = m;
  }
  if (Number(list[list.length - 1].maxRank) !== 1000) return { err: "末档最大名次须为 1000", overLimit: false };
  return { err: "", overLimit };
}

function fmtUpdated(v: unknown): string {
  if (v == null) return "未改过";
  if (typeof v === "number") return fmtTime(v);
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? v : fmtTime(t);
  }
  return "—";
}

function TierTable(props: {
  title: string;
  list: RewardTierEdit[];
  onChange: (next: RewardTierEdit[]) => void;
}) {
  const { title, list, onChange } = props;
  const update = (i: number, key: keyof RewardTierEdit, value: string) => {
    onChange(list.map((t, j) => (j === i ? { ...t, [key]: value } : t)));
  };
  const removeTier = (i: number) => {
    if (list.length <= 1) return;
    const next = list.filter((_, j) => j !== i);
    if (i > 0) next[i - 1] = { ...next[i - 1], maxRank: list[i].maxRank };
    onChange(next);
  };
  const addTier = () => {
    let widest = 0;
    let widestWidth = 0;
    for (let i = 0; i < list.length; i++) {
      const from = i === 0 ? 1 : Number(list[i - 1].maxRank) + 1;
      const to = Number(list[i].maxRank);
      if (Number.isInteger(from) && Number.isInteger(to) && to - from + 1 > widestWidth) {
        widest = i;
        widestWidth = to - from + 1;
      }
    }
    if (widestWidth < 2) return;
    const from = widest === 0 ? 1 : Number(list[widest - 1].maxRank) + 1;
    const mid = from + Math.floor(widestWidth / 2) - 1;
    const split: RewardTierEdit = { ...list[widest], maxRank: String(mid), title: "" };
    const next = [...list];
    next.splice(widest, 0, split);
    onChange(next);
  };
  return (
    <Card>
      <p className="text-[15px] font-medium">{title}</p>
      <p className="mt-1 text-[13px] leading-5 text-muted">每轮 VB 合计：{fmtNum(tierVbTotal(list))}</p>
      <div className="mt-3 space-y-3">
        {list.map((t, i) => (
          <div key={i} className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-medium">{tierRange(list, i)}</span>
              {list.length > 1 && (
                <button type="button" className="text-[13px] text-muted" onClick={() => removeTier(i)}>删档</button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="到第几名">
                <input className={inputClass} inputMode="numeric" value={t.maxRank} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "maxRank", e.target.value)} />
              </Field>
              <Field label="称号（可空）">
                <input className={inputClass} value={t.title} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "title", e.target.value)} />
              </Field>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Field label="钞票">
                <input className={inputClass} inputMode="numeric" value={t.cash} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "cash", e.target.value)} />
              </Field>
              <Field label="钻石">
                <input className={inputClass} inputMode="numeric" value={t.diamond} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "diamond", e.target.value)} />
              </Field>
              <Field label="抽奖券">
                <input className={inputClass} inputMode="numeric" value={t.lottery_ticket} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "lottery_ticket", e.target.value)} />
              </Field>
              <Field label="星光碎片">
                <input className={inputClass} inputMode="numeric" value={t.star_shard} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "star_shard", e.target.value)} />
              </Field>
              <Field label="商战币">
                <input className={inputClass} inputMode="numeric" value={t.war_coin} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "war_coin", e.target.value)} />
              </Field>
              <Field label="VB">
                <input className={inputClass} inputMode="numeric" value={t.vb} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => update(i, "vb", e.target.value)} />
              </Field>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="mt-3 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" onClick={addTier}>加一档（拆分最宽的一档）</button>
    </Card>
  );
}

/** 4 榜各自的档位表（契约 §A17/§E3 拆分后：mall/popularity/income/friends 各一套；旧形状 public/friends 读到时按 public 给三榜各填一份）。 */
const REWARD_BOARDS = ["mall", "popularity", "income", "friends"] as const;
type RewardBoard = (typeof REWARD_BOARDS)[number];
const REWARD_BOARD_LABELS: Record<RewardBoard, string> = {
  mall: "商场榜",
  popularity: "人气榜",
  income: "收益榜",
  friends: "好友榜",
};
const V6_TIERS: Record<RewardBoard, RewardTierEdit[]> = {
  mall: REWARDS_V6_PUBLIC.map(tierToEdit),
  popularity: REWARDS_V6_PUBLIC.map(tierToEdit),
  income: REWARDS_V6_PUBLIC.map(tierToEdit),
  friends: REWARDS_V6_FRIENDS.map(tierToEdit),
};
const V6_BEYOND: Record<RewardBoard, string> = {
  mall: String(REWARDS_V6_BEYOND_PUBLIC_CASH),
  popularity: String(REWARDS_V6_BEYOND_PUBLIC_CASH),
  income: String(REWARDS_V6_BEYOND_PUBLIC_CASH),
  friends: String(REWARDS_V6_BEYOND_FRIENDS_CASH),
};
const cloneTiers = (src: Record<RewardBoard, RewardTierEdit[]>): Record<RewardBoard, RewardTierEdit[]> =>
  Object.fromEntries(REWARD_BOARDS.map((b) => [b, src[b].map((t) => ({ ...t }))])) as Record<RewardBoard, RewardTierEdit[]>;

/** 榜单名称自定义（G1 rewards 段、键 leaderboardBoardNames）：改后排行榜和结算邮件里的榜名跟着变。 */
function BoardNamesEditor() {
  const flash = useAdmin((s) => s.flash);
  const [names, setNames] = useState<BoardNamesMap | null>(null);
  const [draft, setDraft] = useState<BoardNamesMap>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<BoardNamesMap | null>(null);
  const [result, setResult] = useState(false);

  const load = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameConfigGet", { timeoutMs: 15000 });
    setBusy(false);
    setLoaded(true);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "读取榜单名称失败")); return; }
    const rewards = rec(rec(rec(r.json)?.config)?.rewards);
    const map = parseBoardNames(rewards?.leaderboardBoardNames);
    if (map) {
      setNames(map);
      setDraft({ ...map });
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const keys = names ? orderBoardNameKeys(names) : [];
  const changed = keys.filter((k) => draft[k] !== names?.[k]);
  const confirmChanged = confirm && names ? keys.filter((k) => confirm[k] !== names[k]) : [];

  const submit = () => {
    if (!names) return;
    for (const k of keys) {
      const bad = validateBoardName(draft[k] ?? "");
      if (bad) { setErr(`${names[k]}：${bad}`); return; }
    }
    setErr("");
    setConfirm({ ...draft });
  };

  const doSave = async () => {
    if (!confirm) return;
    setBusy(true);
    const r = await apiRequest("adminGameConfigWrite", {
      method: "POST",
      body: { section: "rewards", key: "leaderboardBoardNames", value: confirm, idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存失败")); return; }
    setNames({ ...confirm });
    setDraft({ ...confirm });
    setConfirm(null);
    setResult(true);
    flash("已保存");
  };

  return (
    <>
      <Card>
        <p className="text-[15px] font-medium">榜单名称</p>
        <p className="mt-1 text-[13px] leading-5 text-muted">改后排行榜和结算邮件里的榜名跟着变。</p>
        {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
        {loaded && !names && !err && <p className="mt-2 text-[13px] leading-5 text-muted">暂无榜单名称配置</p>}
        {names && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {keys.map((k) => (
              <Field key={k} label={names[k]}>
                <input className={inputClass} type="text" value={draft[k] ?? ""} maxLength={BOARD_NAME_MAX_LEN}
                  autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => { setDraft((d) => ({ ...d, [k]: e.target.value })); setErr(""); setResult(false); }} />
              </Field>
            ))}
          </div>
        )}
        {names && (
          <div className="mt-3">
            <PrimaryButton type="button" disabled={changed.length === 0 || busy} onClick={submit}>{busy ? "正在保存…" : "下一步：核对"}</PrimaryButton>
          </div>
        )}
      </Card>
      {confirm && names && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对榜单名称</p>
          {confirmChanged.map((k) => (
            <p key={k} className="text-[13px] leading-5 text-muted">{names[k]} → {confirm[k]}</p>
          ))}
          <p className="mt-1 text-[13px] leading-5 text-muted">未列出的榜不改。</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSave()}>{busy ? "正在保存…" : "确认保存"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">榜单名称已保存</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">排行榜和结算邮件里的榜名已跟着变。</p>
        </Card>
      )}
    </>
  );
}

function RewardsTab() {
  const flash = useAdmin((s) => s.flash);
  const [scope, setScope] = useState("all");
  const [tiers, setTiers] = useState<Record<RewardBoard, RewardTierEdit[]>>(() => cloneTiers(V6_TIERS));
  const [beyond, setBeyond] = useState<Record<RewardBoard, string>>(() => ({ ...V6_BEYOND }));
  const [defaults, setDefaults] = useState<{ tiers: Record<RewardBoard, RewardTierEdit[]>; beyond: Record<RewardBoard, string> }>({
    tiers: cloneTiers(V6_TIERS),
    beyond: { ...V6_BEYOND },
  });
  const [updatedAt, setUpdatedAt] = useState<unknown>(null);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<"server" | "contract" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ overLimit: boolean } | null>(null);
  const [result, setResult] = useState<{ updatedAt: unknown; updatedBy: string | null } | null>(null);

  useEffect(() => {
    (async () => {
      const r = await apiRequest("adminGameLeaderboardRewardsGet", { timeoutMs: 15000 });
      if (!r.ok) {
        setErr(readErrorMessage(r.json, r.error || "读取奖励档位失败"));
        setLoadedFrom("contract");
        return;
      }
      const body = rec(r.json);
      const rewards = body ? rec(body.rewards) : null;
      const d = body ? rec(body.defaults) : null;
      const toEdits = (v: unknown, fallback: RewardTierEdit[]): RewardTierEdit[] =>
        Array.isArray(v) && v.length > 0 ? v.map(tierToEdit) : fallback.map((t) => ({ ...t }));
      const parseBeyond = (v: unknown, fallback: string): string => {
        const b = rec(v);
        const n = b ? num(b.cash) : null;
        return n == null ? fallback : String(n);
      };
      const parseAll = (src: Record<string, unknown> | null) => {
        const pubList = toEdits(src?.public, V6_TIERS.mall);
        const pubBeyond = parseBeyond(rec(src?.beyond)?.public, V6_BEYOND.mall);
        const srcBeyond = rec(src?.beyond);
        return {
          tiers: {
            mall: toEdits(src?.mall, pubList),
            popularity: toEdits(src?.popularity, pubList),
            income: toEdits(src?.income, pubList),
            friends: toEdits(src?.friends, V6_TIERS.friends),
          },
          beyond: {
            mall: parseBeyond(srcBeyond?.mall, pubBeyond),
            popularity: parseBeyond(srcBeyond?.popularity, pubBeyond),
            income: parseBeyond(srcBeyond?.income, pubBeyond),
            friends: parseBeyond(srcBeyond?.friends, V6_BEYOND.friends),
          },
        };
      };
      const loaded = parseAll(rewards);
      const defLoaded = parseAll(d);
      setDefaults(defLoaded);
      setTiers(loaded.tiers);
      setBeyond(loaded.beyond);
      setUpdatedAt(body?.updated_at ?? null);
      setUpdatedBy(str(body?.updated_by));
      setLoadedFrom("server");
    })();
  }, []);

  const visibleBoards: RewardBoard[] = scope === "all" ? [...REWARD_BOARDS] : [scope as RewardBoard];
  const vbTotals = Object.fromEntries(REWARD_BOARDS.map((b) => [b, tierVbTotal(tiers[b])])) as Record<RewardBoard, number>;

  const submit = () => {
    let overLimit = false;
    for (const b of visibleBoards) {
      const v = validateTiers(tiers[b]);
      if (v.err) { setErr(`${REWARD_BOARD_LABELS[b]}：${v.err}`); return; }
      if (v.overLimit) overLimit = true;
    }
    if (scope === "all") {
      for (const b of REWARD_BOARDS) {
        if (!/^\d*$/.test(beyond[b].trim())) { setErr(`${REWARD_BOARD_LABELS[b]} 1000 名外钞票须为非负整数`); return; }
      }
    }
    setErr("");
    setConfirm({ overLimit });
  };

  const doSave = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { board: scope, idem_key: newIdemKey() };
    if (confirm.overLimit) body.confirm_over_limit = true;
    if (scope === "all") {
      for (const b of REWARD_BOARDS) body[b] = tiers[b].map(editToTier);
      body.beyond = Object.fromEntries(REWARD_BOARDS.map((b) => [b, { cash: Number(beyond[b]) || 0 }]));
    } else {
      const b = scope as RewardBoard;
      body[b] = tiers[b].map(editToTier);
    }
    const r = await apiRequest("adminGameLeaderboardRewardsWrite", { method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    setConfirm(null);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存奖励档位失败")); return; }
    const b = rec(r.json);
    setResult({ updatedAt: b?.updated_at ?? null, updatedBy: b ? str(b.updated_by) : null });
    setUpdatedAt(b?.updated_at ?? null);
    setUpdatedBy(b ? str(b.updated_by) : null);
    flash("奖励档位已保存，下一轮生效");
  };

  const restoreDefaults = () => {
    setTiers(cloneTiers(defaults.tiers));
    setBeyond({ ...defaults.beyond });
    setScope("all");
    setErr("");
    setResult(null);
    flash("已填入默认值，点保存后生效");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <BoardNamesEditor />
      <Card>
        <p className="text-[15px] font-medium">排行榜奖励档位（#42 读、#43 写）</p>
        <p className="mt-1 text-[13px] leading-5 text-muted">改后下一轮生效；进行中的轮次按开轮时的快照结算。VB 只到 50 名；单档单人 VB ≤ 100，超了要二次确认。</p>
        {loadedFrom === "contract" && (
          <p className="mt-1 text-[13px] leading-5 text-muted">读口未通，当前显示契约 §A17 默认值（V6）；保存会报接口不存在，等后端落地自动能用。</p>
        )}
        <p className="mt-1 text-[13px] leading-5 text-muted">
          上次修改：{fmtUpdated(updatedAt)}{updatedBy ? `（${updatedBy}）` : ""}
        </p>
      </Card>
      <Card>
        <Seg value={scope} options={REWARD_SCOPES} onChange={(id) => { setScope(id); setConfirm(null); setResult(null); }} />
        {scope !== "all" && (
          <p className="mt-2 text-[13px] leading-5 text-muted">只改{REWARD_BOARD_LABELS[scope as RewardBoard]}的档位，其他榜不动；单榜不改 1000 名外奖励。</p>
        )}
      </Card>
      {visibleBoards.map((b) => (
        <TierTable key={b} title={REWARD_BOARD_LABELS[b]} list={tiers[b]} onChange={(list) => setTiers((t) => ({ ...t, [b]: list }))} />
      ))}
      {scope === "all" && (
        <Card>
          <p className="text-[15px] font-medium">1000 名外奖励（只含钞票）</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {REWARD_BOARDS.map((b) => (
              <Field key={b} label={`${REWARD_BOARD_LABELS[b]}钞票`}>
                <input className={inputClass} inputMode="numeric" value={beyond[b]} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  onChange={(e) => setBeyond((v) => ({ ...v, [b]: e.target.value }))} />
              </Field>
            ))}
          </div>
        </Card>
      )}
      {err && <p role="alert" className="text-[13px] leading-5 text-danger">{err}</p>}
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对奖励档位</p>
          <p className="text-[13px] leading-5 text-muted">范围：{REWARD_SCOPES.find((s) => s.id === scope)?.label ?? scope}</p>
          {visibleBoards.map((b) => (
            <p key={b} className="text-[13px] leading-5 text-muted">{REWARD_BOARD_LABELS[b]} {tiers[b].length} 档，每轮 VB 合计 {fmtNum(vbTotals[b])}</p>
          ))}
          {scope === "all" && <p className="text-[13px] leading-5 text-muted">1000 名外：{REWARD_BOARDS.map((b) => `${REWARD_BOARD_LABELS[b]}钞票 ${fmtNum(Number(beyond[b]) || 0)}`).join("、")}</p>}
          {confirm.overLimit && <p className="mt-1 text-[13px] leading-5 text-danger">有档位单人 VB 超过 100，确认后将传 confirm_over_limit。</p>}
          <p className="mt-1 text-[13px] leading-5 text-muted">保存后下一轮生效，进行中的轮次不受影响。</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSave()}>{busy ? "保存中…" : "确认保存"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      <div className="flex gap-2">
        <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" onClick={restoreDefaults}>恢复默认</button>
        <PrimaryButton type="button" disabled={busy} onClick={submit}>保存</PrimaryButton>
      </div>
      {result && (
        <Card>
          <p className="text-[15px] font-medium">奖励档位已保存</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">下一轮生效；上次修改：{fmtUpdated(result.updatedAt)}{result.updatedBy ? `（${result.updatedBy}）` : ""}</p>
        </Card>
      )}
    </div>
  );
}

/** 数字输入：本地管文字，合法时才写回草稿（写回后不重置正在输的文字）。 */
function NumInput({ value, intOnly, onCommit }: { value: number | null; intOnly: boolean; onCommit: (n: number) => void }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    const cur = text.trim() === "" ? null : Number(text);
    if (cur !== value) setText(value == null ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input className={inputClass} type="text" inputMode={intOnly ? "numeric" : "decimal"} value={text}
      autoCapitalize="off" autoCorrect="off" spellCheck={false}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const t = raw.trim();
        if (t === "") return;
        const n = Number(t);
        if (!Number.isFinite(n)) return;
        if (intOnly && !Number.isInteger(n)) return;
        onCommit(n);
      }} />
  );
}

/** 逗号分隔整数列输入：合法时才写回草稿。 */
function IntListInput({ value, onCommit }: { value: number[]; onCommit: (ns: number[]) => void }) {
  const [text, setText] = useState(value.join("，"));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (text.split(/[,，]/).map((s) => s.trim()).filter(Boolean).join("，") !== value.join("，")) setText(value.join("，"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div>
      <input className={inputClass} type="text" value={text} autoCapitalize="off" autoCorrect="off" spellCheck={false}
        placeholder="用逗号分隔"
        onChange={(e) => {
          const raw = e.target.value;
          setText(raw);
          const parts = raw.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
          if (parts.length === 0) return;
          if (!parts.every((p) => /^-?\d+$/.test(p))) { setBad(true); return; }
          setBad(false);
          onCommit(parts.map(Number));
        }} />
      {bad && <p className="mt-1 text-[13px] leading-5 text-danger">须为逗号分隔的整数</p>}
    </div>
  );
}

/** 数值配置（契约 #45–#46，G1）：8 个段，一次改一个键，写后即时生效。 */
function ConfigTab() {
  const flash = useAdmin((s) => s.flash);
  const [config, setConfig] = useState<Record<string, Record<string, unknown>> | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, unknown>> | null>(null);
  const [section, setSection] = useState<string>("ai");
  const [taskTitles, setTaskTitles] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");

  const load = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameConfigGet", { timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    const cfg = rec(rec(r.json)?.config);
    if (!cfg) { setErr("加载失败"); return; }
    const next: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of Object.entries(cfg)) {
      const o = rec(v);
      if (o) next[k] = o;
    }
    // 系列活动任务：读口每项带 title（只读显示），写口不认 title；草稿里只留 {target, enabled}，
    // title 另存一份作行标签（没 title 的行用 task_key 当标签）。
    const parsedTasks = parseSeriesEventTasks(next.series_event_tasks);
    if (parsedTasks) {
      next.series_event_tasks = parsedTasks.tasks;
      setTaskTitles(parsedTasks.titles);
    }
    setConfig(next);
    setDraft(cloneJson(next));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const writeKey = async (sec: string, key: string, value: unknown) => {
    const r = await apiRequest("adminGameConfigWrite", {
      method: "POST",
      body: { section: sec, key, value, idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    if (!r.ok) throw new Error(readErrorMessage(r.json, r.error || "保存失败"));
  };

  const sectionDirty = (sec: string) => {
    if (!config || !draft) return false;
    return JSON.stringify(config[sec] ?? {}) !== JSON.stringify(draft[sec] ?? {});
  };

  const setDraftValue = (sec: string, key: string, value: unknown) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, [sec]: { ...(prev[sec] ?? {}), [key]: value } };
    });
    setErr("");
    setSaved("");
  };

  const saveSection = async (sec: string) => {
    if (!config || !draft) return;
    const before = config[sec] ?? {};
    const after = draft[sec] ?? {};
    const changed = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    if (changed.length === 0) return;
    setSaving(sec);
    setErr("");
    setSaved("");
    try {
      for (const k of changed) await writeKey(sec, k, after[k]);
      setConfig((prev) => (prev ? { ...prev, [sec]: cloneJson(after) } : prev));
      setSaved("已保存");
      flash("已保存");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(null);
    }
  };

  const toggleSwitch = async (key: string, value: boolean) => {
    if (!config || !draft) return;
    setSaving(`switch:${key}`);
    setErr("");
    try {
      await writeKey("switches", key, value);
      const nextSwitches = { ...(draft.switches ?? {}), [key]: value };
      setDraft((prev) => (prev ? { ...prev, switches: nextSwitches } : prev));
      setConfig((prev) => (prev ? { ...prev, switches: cloneJson(nextSwitches) } : prev));
      flash(value ? "已开启" : "已关闭");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(null);
    }
  };

  const saveButton = (sec: string) => (
    <PrimaryButton type="button" disabled={!sectionDirty(sec) || saving != null} onClick={() => void saveSection(sec)}>
      {saving === sec ? "正在保存…" : "保存"}
    </PrimaryButton>
  );

  const numField = (sec: string, key: string, label: string, intOnly: boolean) => {
    const v = draft?.[sec]?.[key];
    return (
      <Field label={label}>
        <NumInput value={typeof v === "number" ? v : null} intOnly={intOnly} onCommit={(n) => setDraftValue(sec, key, n)} />
      </Field>
    );
  };

  const renderSection = () => {
    if (!draft) return null;
    if (section === "ai") {
      return (
        <Card>
          {numField("ai", "target_count", "AI 账号目标数", true)}
          <p className="text-[13px] leading-5 text-muted">用户设定的目标值，不是写死的数量。</p>
          {saveButton("ai")}
        </Card>
      );
    }
    if (section === "switches") {
      const sw = draft.switches ?? {};
      return (
        <Card>
          <p className="text-[13px] leading-5 text-muted">关掉后对应玩家端接口返回功能未开启。</p>
          <div className="mt-2 divide-y divide-line">
            {FEATURE_SWITCHES.map((f) => {
              const on = sw[f.id] === true;
              const busyKey = saving === `switch:${f.id}`;
              return (
                <div key={f.id} className="flex items-center justify-between py-2.5">
                  <span className="text-[15px]">{f.label}</span>
                  <div className="flex gap-2">
                    <button type="button" disabled={busyKey || saving != null} onClick={() => void toggleSwitch(f.id, true)}
                      className={`h-9 rounded-full px-3 text-[13px] ${on ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>开</button>
                    <button type="button" disabled={busyKey || saving != null} onClick={() => void toggleSwitch(f.id, false)}
                      className={`h-9 rounded-full px-3 text-[13px] ${!on ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>关</button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      );
    }
    if (section === "economy") {
      return (
        <Card>
          {ECONOMY_KEYS.map((k) => (
            <div key={k.id}>{numField("economy", k.id, k.label, k.int)}</div>
          ))}
          {saveButton("economy")}
        </Card>
      );
    }
    if (section === "identity") {
      const segs = Array.isArray(draft.identity?.expSegments) ? (draft.identity.expSegments as unknown[]) : [];
      const setSegs = (next: unknown[]) => setDraftValue("identity", "expSegments", next);
      const slotLevels = Array.isArray(draft.identity?.slotUnlockLevels) ? (draft.identity.slotUnlockLevels as unknown[]).filter((x) => typeof x === "number") as number[] : [];
      const shopLevels = Array.isArray(draft.identity?.identityShopUnlockLevels) ? (draft.identity.identityShopUnlockLevels as unknown[]).filter((x) => typeof x === "number") as number[] : [];
      return (
        <Card>
          <p className="mb-1 text-[15px] font-medium">阅历分段</p>
          <p className="mb-2 text-[13px] leading-5 text-muted">每段：阅历到该数为止，每级费用。</p>
          {segs.map((s, i) => {
            const row = rec(s);
            return (
              <div key={i} className="mb-2 flex items-end gap-2">
                <div className="flex-1">
                  <Field label="到该阅历">
                    <NumInput value={row ? num(row.until) : null} intOnly onCommit={(n) => {
                      const next = segs.map((x) => cloneJson(x));
                      const r = rec(next[i]) ?? {};
                      next[i] = { ...r, until: n };
                      setSegs(next);
                    }} />
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label="每级费用">
                    <NumInput value={row ? num(row.cost) : null} intOnly onCommit={(n) => {
                      const next = segs.map((x) => cloneJson(x));
                      const r = rec(next[i]) ?? {};
                      next[i] = { ...r, cost: n };
                      setSegs(next);
                    }} />
                  </Field>
                </div>
                <button type="button" className="mb-2 h-11 rounded-full bg-subtle px-3 text-[13px] font-semibold"
                  onClick={() => setSegs(segs.filter((_, j) => j !== i))}>删除</button>
              </div>
            );
          })}
          <button type="button" className="mb-3 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold"
            onClick={() => {
              const last = rec(segs[segs.length - 1]);
              setSegs([...segs.map((x) => cloneJson(x)), { until: (last ? num(last.until) ?? 0 : 0) + 100, cost: 0 }]);
            }}>加一段</button>
          <Field label="槽位解锁等级（逗号分隔）">
            <IntListInput value={slotLevels} onCommit={(ns) => setDraftValue("identity", "slotUnlockLevels", ns)} />
          </Field>
          <Field label="身份开店解锁等级（逗号分隔）">
            <IntListInput value={shopLevels} onCommit={(ns) => setDraftValue("identity", "identityShopUnlockLevels", ns)} />
          </Field>
          {saveButton("identity")}
        </Card>
      );
    }
    if (section === "shops") {
      return (
        <div className="space-y-3">
          {CONFIG_SHOPS.map((shop) => {
            const v = rec(draft.shops?.[shop.id]) ?? {};
            const setShop = (key: string, n: number) => {
              const next = { ...v, [key]: n };
              setDraftValue("shops", shop.id, next);
            };
            return (
              <Card key={shop.id}>
                <p className="mb-1 text-[15px] font-medium">{shop.label}</p>
                <Field label="开店钞票">
                  <NumInput value={num(v.unlockCash)} intOnly onCommit={(n) => setShop("unlockCash", n)} />
                </Field>
                <Field label="每分钟基础收益">
                  <NumInput value={num(v.baseCashPerMin)} intOnly onCommit={(n) => setShop("baseCashPerMin", n)} />
                </Field>
                <Field label="解锁身份等级">
                  <NumInput value={num(v.unlockLevel)} intOnly onCommit={(n) => setShop("unlockLevel", n)} />
                </Field>
              </Card>
            );
          })}
          {saveButton("shops")}
        </div>
      );
    }
    if (section === "rewards") {
      return (
        <Card>
          {REWARDS_CONFIG_KEYS.map((k) => (
            <div key={k.id}>{numField("rewards", k.id, k.label, k.int)}</div>
          ))}
          {saveButton("rewards")}
        </Card>
      );
    }
    if (section === "tiers") {
      const stars = Array.isArray(draft.tiers?.artistStars) ? (draft.tiers.artistStars as unknown[]).filter((x) => typeof x === "number") as number[] : [];
      return (
        <div className="space-y-3">
          <Card>
            <Field label="艺人星级魅力阈值（逗号分隔，1 星起）">
              <IntListInput value={stars} onCommit={(ns) => setDraftValue("tiers", "artistStars", ns)} />
            </Field>
            {saveButton("tiers")}
          </Card>
          {(["talentTiers", "artistTiers"] as const).map((key) => (
            <TierJsonEditor key={key} label={key === "talentTiers" ? "人才档位（JSON）" : "艺人档位（JSON）"}
              value={draft.tiers?.[key] ?? null}
              onCommit={(v) => setDraftValue("tiers", key, v)} />
          ))}
          {sectionDirty("tiers") && (
            <PrimaryButton type="button" disabled={saving != null} onClick={() => void saveSection("tiers")}>
              {saving === "tiers" ? "正在保存…" : "保存档位"}
            </PrimaryButton>
          )}
        </div>
      );
    }
    if (section === "staff") {
      const st = draft.staff ?? {};
      return (
        <div className="space-y-3">
          <Card>
            <p className="text-[13px] leading-5 text-muted">32 名系列人才的领域与主场店。改完点最下面的保存。</p>
          </Card>
          {SERIES_STAFF.map((s) => {
            const v = rec(st[s.key]) ?? {};
            const domain = typeof v.domain === "string" ? v.domain : "";
            const shop = typeof v.shop === "string" ? v.shop : "";
            const setStaff = (next: { domain: string | null; shop: string | null }) => setDraftValue("staff", s.key, next);
            return (
              <Card key={s.key}>
                <p className="mb-1 text-[15px] font-medium">{s.name}</p>
                <Field label="领域">
                  <select className={inputClass} value={domain}
                    onChange={(e) => setStaff({ domain: e.target.value || null, shop: shop || null })}>
                    <option value="">未设置</option>
                    {STAFF_DOMAINS.map((d) => (<option key={d} value={d}>{d}</option>))}
                  </select>
                </Field>
                <Field label="主场店">
                  <select className={inputClass} value={shop}
                    onChange={(e) => setStaff({ domain: domain || null, shop: e.target.value || null })}>
                    <option value="">未设置</option>
                    {CONFIG_SHOPS.map((sh) => (<option key={sh.id} value={sh.id}>{sh.label}</option>))}
                  </select>
                </Field>
              </Card>
            );
          })}
          {saveButton("staff")}
        </div>
      );
    }
    if (section === "series_event_tasks") {
      const tasks = rec(draft.series_event_tasks) ?? {};
      const keys = Object.keys(tasks);
      const setTask = (key: string, next: { target: number; enabled: boolean }) =>
        setDraftValue("series_event_tasks", key, next);
      const saveTasks = async () => {
        for (const k of keys) {
          const v = rec(tasks[k]);
          const bad = validateSeriesEventTaskTarget(v?.target);
          if (bad) { setErr(`${taskTitles[k] ?? k}：${bad}`); return; }
          if (typeof v?.enabled !== "boolean") { setErr(`${taskTitles[k] ?? k}：开关须为开或关`); return; }
        }
        await saveSection("series_event_tasks");
      };
      return (
        <div className="space-y-3">
          <Card>
            <p className="text-[13px] leading-5 text-muted">每项只能改目标数字和开关；任务名是后端定的，管理端改不了。改完点下面的保存。</p>
            {keys.length === 0 && <p className="mt-2 text-[13px] leading-5 text-muted">暂无系列活动任务配置</p>}
            {keys.length > 0 && (
              <div className="mt-2 divide-y divide-line">
                {keys.map((k) => {
                  const v = rec(tasks[k]) ?? {};
                  const target = typeof v.target === "number" ? v.target : null;
                  const enabled = v.enabled === true;
                  const kind = taskKind(k);
                  return (
                    <div key={k} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px]">
                          {taskTitles[k] ?? k}
                          {kind && <span className="ml-2 text-[12px] text-muted">{kind}</span>}
                        </p>
                        <p className="truncate text-[12px] leading-4 text-muted">{k}</p>
                      </div>
                      <div className="w-24 shrink-0">
                        <Field label="目标">
                          <NumInput value={target} intOnly onCommit={(n) => setTask(k, { target: n, enabled })} />
                        </Field>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" disabled={saving != null} onClick={() => setTask(k, { target: target ?? 1, enabled: true })}
                          className={`h-9 rounded-full px-3 text-[13px] ${enabled ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>开</button>
                        <button type="button" disabled={saving != null} onClick={() => setTask(k, { target: target ?? 1, enabled: false })}
                          className={`h-9 rounded-full px-3 text-[13px] ${!enabled ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>关</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
          <PrimaryButton type="button" disabled={!sectionDirty("series_event_tasks") || saving != null} onClick={() => void saveTasks()}>
            {saving === "series_event_tasks" ? "正在保存…" : "保存"}
          </PrimaryButton>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      {busy && !config && <Card><p className="text-[13px] leading-5 text-muted">正在加载…</p></Card>}
      {err && (
        <Card>
          <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>
          <PrimaryButton type="button" onClick={() => void load()}>重新加载</PrimaryButton>
        </Card>
      )}
      {config && draft && (
        <>
          <Card>
            <div className="flex flex-wrap gap-2">
              {CONFIG_SECTIONS.map((s) => (
                <button key={s.id} type="button" aria-pressed={section === s.id} onClick={() => setSection(s.id)}
                  className={`h-9 rounded-full px-3 text-[13px] ${section === s.id ? "bg-primary text-on-primary" : "bg-subtle text-fg"}`}>
                  {s.label}{sectionDirty(s.id) ? " •" : ""}
                </button>
              ))}
            </div>
          </Card>
          {saved && <p className="text-[13px] leading-5 text-muted">{saved}</p>}
          {renderSection()}
        </>
      )}
    </div>
  );
}

/** 档位对象 JSON 编辑：解析成功才写回草稿。 */
function TierJsonEditor({ label, value, onCommit }: { label: string; value: unknown; onCommit: (v: unknown) => void }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    try {
      if (JSON.stringify(JSON.parse(text)) !== JSON.stringify(value)) setText(JSON.stringify(value, null, 2));
    } catch {
      // 正在输入的非法 JSON 不重置
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Card>
      <Field label={label}>
        <textarea className={`${inputClass} min-h-40 font-mono text-[12px] leading-5`} value={text} spellCheck={false}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            try {
              onCommit(JSON.parse(raw));
              setBad(false);
            } catch {
              setBad(true);
            }
          }} />
      </Field>
      {bad && <p className="text-[13px] leading-5 text-danger">JSON 格式不正确</p>}
    </Card>
  );
}

/** 数据看板（契约 #44）：玩家 / 在线 / 流水 / 轮次 / 各榜前 5。 */
function DashboardTab() {
  const [period, setPeriod] = useState("today");
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (p: string) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameDashboard", { query: { period: p }, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    setData(rec(r.json));
  };

  useEffect(() => {
    void load(period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  const players = rec(data?.players);
  const online = rec(data?.online);
  const economy = rec(data?.economy);
  const rounds = rec(data?.rounds);
  const active = rec(rounds?.active);
  const lastSettled = rec(rounds?.last_settled);
  const board = rec(data?.leaderboard);

  const topList = (key: string, label: string) => {
    const rows = board && Array.isArray(board[key]) ? board[key] : [];
    return (
      <Card>
        <p className="mb-2 text-[15px] font-medium">{label}前 5</p>
        {rows.length === 0 && <p className="text-[13px] leading-5 text-muted">暂无</p>}
        {rows.map((item, i) => {
          const it = rec(item);
          return (
            <div key={i} className="flex items-center justify-between py-2">
              <span className="text-[15px]">{i + 1}．{it ? str(it.nickname) ?? `用户${num(it.user_id) ?? ""}` : "—"}</span>
              <span className="text-[13px] text-muted">{fmtNum(it ? num(it.value) : null)}</span>
            </div>
          );
        })}
      </Card>
    );
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Seg value={period} options={DASHBOARD_PERIODS.map((p) => ({ id: p.id, label: p.label }))} onChange={(id) => setPeriod(id)} />
      {busy && !data && <Card><p className="text-[13px] leading-5 text-muted">正在加载…</p></Card>}
      {err && (
        <Card>
          <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>
          <PrimaryButton type="button" onClick={() => void load(period)}>重新加载</PrimaryButton>
        </Card>
      )}
      {data && (
        <>
          <Card>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">玩家总数</span>
              <span className="text-[15px] font-semibold">{fmtNum(players ? num(players.total) : null)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">期间新增</span>
              <span className="text-[15px] font-semibold">{fmtNum(players ? num(players.new_in_period) : null)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">在线（15 分钟内）</span>
              <span className="text-[15px] font-semibold">{fmtNum(online ? num(online.count) : null)}</span>
            </div>
          </Card>
          <Card>
            <p className="mb-2 text-[15px] font-medium">流水</p>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">钞票流入 / 流出</span>
              <span className="text-[13px] text-muted">{fmtNum(economy ? num(economy.cash_in) : null)} / {fmtNum(economy ? num(economy.cash_out) : null)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">钻石流入 / 流出</span>
              <span className="text-[13px] text-muted">{fmtNum(economy ? num(economy.diamond_in) : null)} / {fmtNum(economy ? num(economy.diamond_out) : null)}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[15px]">VB 流入 / 流出</span>
              <span className="text-[13px] text-muted">{fmtNum(economy ? num(economy.vb_in) : null)} / {fmtNum(economy ? num(economy.vb_out) : null)}</span>
            </div>
          </Card>
          <Card>
            <p className="mb-2 text-[15px] font-medium">轮次</p>
            <p className="text-[13px] leading-5 text-muted">
              进行中：{active ? `第 ${num(active.id) ?? ""} 轮，${fmtTime(num(active.ends_at))} 结束` : "无"}
            </p>
            <p className="text-[13px] leading-5 text-muted">
              上次结算：{lastSettled ? `第 ${num(lastSettled.id) ?? ""} 轮，${fmtTime(num(lastSettled.settled_at))}，邮件 ${fmtNum(num(lastSettled.mails_issued))} 封` : "无"}
            </p>
          </Card>
          {topList("mall", "商场榜")}
          {topList("popularity", "人气榜")}
          {topList("income", "收益榜")}
        </>
      )}
    </div>
  );
}

type RoundRow = {
  id: number;
  boards: unknown;
  startsAt: number | null;
  endsAt: number | null;
  status: string | null;
  settledAt: number | null;
};

/** 轮次详情（契约 #35）+ 手动结算（#36）。 */
function RoundDetail({ id, onBack, onSettled }: { id: number; onBack: () => void; onSettled: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [settleResult, setSettleResult] = useState<{ mails: number | null } | null>(null);

  const load = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameLeaderboardRoundsDetail", { params: { id: String(id) }, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    setDetail(rec(r.json));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const doSettle = async () => {
    setBusy(true);
    const r = await apiRequest("adminGameLeaderboardRoundsSettle", {
      params: { id: String(id) },
      method: "POST",
      body: { idem_key: newIdemKey() },
      timeoutMs: 30000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "结算失败")); return; }
    const body = rec(r.json);
    setSettleResult({ mails: body ? num(body.mails_issued) : null });
    setConfirm(false);
    flash("已结算");
    onSettled();
    void load();
  };

  const round = rec(detail?.round);
  const snapshot = rec(round?.rewards_snapshot);
  const settlement = rec(detail?.settlement);
  const snapCount = (v: unknown): number | null => (Array.isArray(v) ? v.length : null);
  const snapMall = snapCount(snapshot?.mall ?? snapshot?.public);
  const snapPopularity = snapCount(snapshot?.popularity ?? snapshot?.public);
  const snapIncome = snapCount(snapshot?.income ?? snapshot?.public);
  const snapFriends = snapCount(snapshot?.friends);
  const beyond = rec(snapshot?.beyond);
  const beyondNum = (v: unknown): number | null => { const b = rec(v); return b ? num(b.cash) : null; };
  const beyondMall = beyondNum(beyond?.mall) ?? beyondNum(beyond?.public);
  const beyondPopularity = beyondNum(beyond?.popularity) ?? beyondNum(beyond?.public);
  const beyondIncome = beyondNum(beyond?.income) ?? beyondNum(beyond?.public);
  const beyondFriends = beyondNum(beyond?.friends);
  const perBoard = settlement && Array.isArray(settlement.per_board) ? settlement.per_board : [];

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <button type="button" className="h-11 rounded-full bg-subtle px-4 text-[15px] font-semibold" onClick={onBack}>返回列表</button>
      {busy && !detail && <Card><p className="text-[13px] leading-5 text-muted">正在加载…</p></Card>}
      {err && (
        <Card>
          <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>
          <PrimaryButton type="button" onClick={() => void load()}>重新加载</PrimaryButton>
        </Card>
      )}
      {round && (
        <>
          <Card>
            <p className="mb-2 text-[15px] font-medium">第 {num(round.id) ?? ""} 轮</p>
            <p className="text-[13px] leading-5 text-muted">榜单：{fmtBoardList(round.boards)}</p>
            <p className="text-[13px] leading-5 text-muted">开始：{fmtTime(num(round.starts_at))}</p>
            <p className="text-[13px] leading-5 text-muted">结束：{fmtTime(num(round.ends_at))}</p>
            <p className="text-[13px] leading-5 text-muted">状态：{roundStatusLabel(str(round.status))}</p>
            <p className="text-[13px] leading-5 text-muted">创建：{fmtTime(num(round.created_at))}</p>
            {num(round.settled_at) != null && <p className="text-[13px] leading-5 text-muted">结算：{fmtTime(num(round.settled_at))}</p>}
          </Card>
          <Card>
            <p className="mb-2 text-[15px] font-medium">开轮时档位快照</p>
            <p className="text-[13px] leading-5 text-muted">
              商场榜 {snapMall ?? "—"} 档 / 人气榜 {snapPopularity ?? "—"} 档 / 收益榜 {snapIncome ?? "—"} 档 / 好友榜 {snapFriends ?? "—"} 档
            </p>
            <p className="text-[13px] leading-5 text-muted">
              1000 名外钞票：商场 {fmtNum(beyondMall)} / 人气 {fmtNum(beyondPopularity)} / 收益 {fmtNum(beyondIncome)} / 好友 {fmtNum(beyondFriends)}
            </p>
          </Card>
          {settlement && (
            <Card>
              <p className="mb-2 text-[15px] font-medium">结算结果</p>
              <p className="text-[13px] leading-5 text-muted">结算时间：{fmtTime(num(settlement.settled_at))}</p>
              <p className="text-[13px] leading-5 text-muted">奖励邮件：{fmtNum(num(settlement.mails_issued))} 封</p>
              {perBoard.map((item, i) => {
                const it = rec(item);
                return (
                  <p key={i} className="text-[13px] leading-5 text-muted">
                    {BOARDS.find((b) => b.id === (it ? str(it.board) : null))?.label ?? (it ? str(it.board) : "—")}：
                    上榜 {fmtNum(it ? num(it.ranked_users) : null)} 人，邮件 {fmtNum(it ? num(it.mails_issued) : null)} 封
                  </p>
                );
              })}
            </Card>
          )}
          {str(round.status) === "active" && !confirm && (
            <PrimaryButton type="button" disabled={busy} onClick={() => setConfirm(true)}>手动结算</PrimaryButton>
          )}
          {confirm && (
            <Card>
              <p className="mb-2 text-[15px] font-medium">确认手动结算？</p>
              <p className="text-[13px] leading-5 text-muted">按当前名次发奖励邮件，未到期也可以结算，结算后不能改。</p>
              <div className="mt-3 flex gap-2">
                <PrimaryButton type="button" disabled={busy} onClick={() => void doSettle()}>{busy ? "正在结算…" : "确认结算"}</PrimaryButton>
                <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(false)}>取消</button>
              </div>
            </Card>
          )}
          {settleResult && (
            <Card>
              <p className="text-[15px] font-medium">已结算，发出奖励邮件 {fmtNum(settleResult.mails)} 封</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** 轮次列表（契约 #34）。 */
function RoundList() {
  const [status, setStatus] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<RoundRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [listKey, setListKey] = useState(0);

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameLeaderboardRoundsList", {
      query: { status: applied, limit: ROUND_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.rounds) ? body.rounds : [];
    const mapped = list.map((item) => {
      const it = rec(item);
      return {
        id: it ? num(it.id) ?? 0 : 0,
        boards: it?.boards ?? null,
        startsAt: it ? num(it.starts_at) : null,
        endsAt: it ? num(it.ends_at) : null,
        status: it ? str(it.status) : null,
        settledAt: it ? num(it.settled_at) : null,
      };
    }).filter((row) => row.id !== 0);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset, listKey]);

  if (selectedId != null) {
    return <RoundDetail id={selectedId} onBack={() => setSelectedId(null)} onSettled={() => setListKey((k) => k + 1)} />;
  }

  return (
    <Card>
      <p className="mb-2 text-[15px] font-medium">轮次列表</p>
      <Seg value={status} options={ROUND_STATUS.map((s) => ({ id: s.id, label: s.label }))}
        onChange={(id) => { setStatus(id); setApplied(id); setOffset(0); }} />
      {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
      {rows.length === 0 && !busy && <p className="mt-2 text-[13px] leading-5 text-muted">暂无轮次</p>}
      <div className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <button key={row.id} type="button" className="block w-full py-2.5 text-left" onClick={() => setSelectedId(row.id)}>
            <span className="text-[15px]">第 {row.id} 轮 · {roundStatusLabel(row.status)}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-muted">{fmtBoardList(row.boards)}</span>
            <span className="block text-[13px] leading-5 text-muted">{fmtTime(row.startsAt)} 至 {fmtTime(row.endsAt)}</span>
          </button>
        ))}
      </div>
      {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 轮</p>}
      {total != null && rows.length < total && (
        <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
          onClick={() => setOffset((o) => o + ROUND_PAGE_LIMIT)}>
          {busy ? "正在加载…" : "加载更多"}
        </button>
      )}
    </Card>
  );
}

type PlayerRow = {
  id: number;
  nickname: string;
  level: number | null;
  status: string | null;
  createdAt: number | null;
  lastSeenAt: number | null;
};

/** 玩家详情（契约 #55）+ 封禁（#56）/ 解封（#57）。 */
function PlayerDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("");
  const [banConfirm, setBanConfirm] = useState<{ reason: string; days: number | null } | null>(null);
  const [unbanConfirm, setUnbanConfirm] = useState(false);
  const [banResult, setBanResult] = useState<string>("");

  const load = async () => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGamePlayerDetail", { params: { id: String(id) }, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "加载失败")); return; }
    setDetail(rec(r.json));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const submitBan = () => {
    if (!reason.trim()) { setErr("封禁原因必填"); return; }
    if (days.trim() !== "" && (!/^\d+$/.test(days.trim()) || Number(days) < 1 || Number(days) > 36500)) {
      setErr("封禁天数须为 1–36500 的整数，不填为永久封禁");
      return;
    }
    setErr("");
    setBanConfirm({ reason: reason.trim(), days: days.trim() === "" ? null : Number(days) });
  };

  const doBan = async () => {
    if (!banConfirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { reason: banConfirm.reason, idem_key: newIdemKey() };
    if (banConfirm.days != null) body.duration_days = banConfirm.days;
    const r = await apiRequest("adminGamePlayerBan", { params: { id: String(id) }, method: "POST", body, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "封禁失败")); return; }
    const b = rec(r.json);
    setBanResult(num(b?.banned_until) == null ? "已封禁（永久）" : `已封禁，到 ${fmtTime(num(b?.banned_until))} 为止`);
    setBanConfirm(null);
    setReason("");
    setDays("");
    flash("已封禁");
    void load();
  };

  const doUnban = async () => {
    setBusy(true);
    const r = await apiRequest("adminGamePlayerUnban", { params: { id: String(id) }, method: "POST", body: { idem_key: newIdemKey() }, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "解封失败")); return; }
    setBanResult("已解封");
    setUnbanConfirm(false);
    flash("已解封");
    void load();
  };

  const banned = rec(detail?.banned);

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <button type="button" className="h-11 rounded-full bg-subtle px-4 text-[15px] font-semibold" onClick={onBack}>返回列表</button>
      {busy && !detail && <Card><p className="text-[13px] leading-5 text-muted">正在加载…</p></Card>}
      {err && (
        <Card>
          <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>
          <PrimaryButton type="button" onClick={() => void load()}>重新加载</PrimaryButton>
        </Card>
      )}
      {detail && (
        <>
          <Card>
            <p className="mb-2 text-[15px] font-medium">{str(detail.nickname) ?? `用户 ${num(detail.user_id) ?? ""}`}</p>
            <p className="text-[13px] leading-5 text-muted">用户 ID：{fmtNum(num(detail.user_id))}</p>
            <p className="text-[13px] leading-5 text-muted">身份等级：{fmtNum(num(detail.level))}；商场等级：{fmtNum(num(detail.mall_level))}</p>
            <p className="text-[13px] leading-5 text-muted">钞票：{fmtNum(num(detail.cash))}；钻石：{fmtNum(num(detail.diamond))}；VB：{fmtNum(num(detail.vb))}</p>
            <p className="text-[13px] leading-5 text-muted">累计收益：{fmtNum(num(detail.total_earned))}</p>
            <p className="text-[13px] leading-5 text-muted">店铺 {fmtNum(num(detail.shops_count))} 家；人才 {fmtNum(num(detail.staff_count))} 名；艺人 {fmtNum(num(detail.artists_count))} 名</p>
            <p className="text-[13px] leading-5 text-muted">注册：{fmtTime(num(detail.created_at))}；最近登录：{fmtTime(num(detail.last_seen_at))}</p>
            <p className="text-[13px] leading-5 text-muted">
              状态：{banned ? `已封禁（${str(banned.reason) ?? ""}，${num(banned.banned_until) == null ? "永久" : `到 ${fmtTime(num(banned.banned_until))}`})` : "正常"}
            </p>
          </Card>
          {!banned && !banConfirm && (
            <Card>
              <p className="mb-2 text-[15px] font-medium">封禁</p>
              <Field label="封禁原因（必填）">
                <input className={inputClass} type="text" value={reason} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="封禁原因" onChange={(e) => { setReason(e.target.value); setErr(""); }} />
              </Field>
              <Field label="封禁天数（不填为永久封禁）">
                <input className={inputClass} type="text" inputMode="numeric" value={days} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  placeholder="天数" onChange={(e) => { setDays(e.target.value); setErr(""); }} />
              </Field>
              <PrimaryButton type="button" disabled={busy} onClick={submitBan}>下一步：核对</PrimaryButton>
            </Card>
          )}
          {banConfirm && (
            <Card>
              <p className="mb-2 text-[15px] font-medium">核对封禁</p>
              <p className="text-[13px] leading-5 text-muted">原因：{banConfirm.reason}</p>
              <p className="text-[13px] leading-5 text-muted">时长：{banConfirm.days == null ? "永久封禁" : `${banConfirm.days} 天`}</p>
              <p className="text-[13px] leading-5 text-muted">封禁后该玩家调任何游戏接口都返回账号已封禁，VEXO 登录本身不受影响。</p>
              <div className="mt-3 flex gap-2">
                <PrimaryButton type="button" disabled={busy} onClick={() => void doBan()}>{busy ? "正在封禁…" : "确认封禁"}</PrimaryButton>
                <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setBanConfirm(null)}>返回修改</button>
              </div>
            </Card>
          )}
          {banned && !unbanConfirm && (
            <PrimaryButton type="button" disabled={busy} onClick={() => setUnbanConfirm(true)}>解封</PrimaryButton>
          )}
          {unbanConfirm && (
            <Card>
              <p className="mb-2 text-[15px] font-medium">确认解封？</p>
              <p className="text-[13px] leading-5 text-muted">解封后该玩家可以继续玩游戏。</p>
              <div className="mt-3 flex gap-2">
                <PrimaryButton type="button" disabled={busy} onClick={() => void doUnban()}>{busy ? "正在解封…" : "确认解封"}</PrimaryButton>
                <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setUnbanConfirm(false)}>取消</button>
              </div>
            </Card>
          )}
          {banResult && (
            <Card>
              <p className="text-[15px] font-medium">{banResult}</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** 玩家列表（契约 #54）。 */
function PlayersList({ onSelect }: { onSelect: (id: number) => void }) {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState({ status: "", q: "" });
  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGamePlayersList", {
      query: { status: applied.status, q: applied.q, limit: PLAYER_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.players) ? body.players : [];
    const mapped = list.map((item) => {
      const it = rec(item);
      return {
        id: it ? num(it.user_id) ?? 0 : 0,
        nickname: it ? str(it.nickname) ?? "" : "",
        level: it ? num(it.level) : null,
        status: it ? str(it.status) : null,
        createdAt: it ? num(it.created_at) : null,
        lastSeenAt: it ? num(it.last_seen_at) : null,
      };
    }).filter((row) => row.id !== 0);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset]);

  const search = () => {
    setApplied({ status, q: q.trim() });
    setOffset(0);
  };

  return (
    <Card>
      <Seg value={status} options={PLAYER_STATUS.map((s) => ({ id: s.id, label: s.label }))}
        onChange={(id) => { setStatus(id); setApplied({ status: id, q: q.trim() }); setOffset(0); }} />
      <div className="mt-3 flex gap-2">
        <input className={`${inputClass} flex-1`} type="text" value={q} autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="昵称或用户 ID" enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }} />
        <button type="button" className="h-11 rounded-full bg-subtle px-4 text-[15px] font-semibold" disabled={busy} onClick={search}>搜索</button>
      </div>
      {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
      {rows.length === 0 && !busy && <p className="mt-2 text-[13px] leading-5 text-muted">暂无玩家</p>}
      <div className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <button key={row.id} type="button" className="block w-full py-2.5 text-left" onClick={() => onSelect(row.id)}>
            <span className="text-[15px]">{row.nickname || `用户 ${row.id}`}{row.status === "banned" ? "（已封禁）" : ""}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-muted">ID {row.id} · 身份 {fmtNum(row.level)} 级 · 最近登录 {fmtTime(row.lastSeenAt)}</span>
          </button>
        ))}
      </div>
      {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 名玩家</p>}
      {total != null && rows.length < total && (
        <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
          onClick={() => setOffset((o) => o + PLAYER_PAGE_LIMIT)}>
          {busy ? "正在加载…" : "加载更多"}
        </button>
      )}
    </Card>
  );
}

/** AI 账号列表（契约 #58，只读，与真实玩家分开看）。 */
function AiAccountsList() {
  const [rows, setRows] = useState<{ id: number; nickname: string; level: number | null; mallLevel: number | null; cash: number | null; diamond: number | null; vb: number | null; lastSeenAt: number | null }[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameAiAccounts", { query: { limit: PLAYER_PAGE_LIMIT, offset: off }, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.accounts) ? body.accounts : [];
    const mapped = list.map((item) => {
      const it = rec(item);
      return {
        id: it ? num(it.user_id) ?? 0 : 0,
        nickname: it ? str(it.nickname) ?? "" : "",
        level: it ? num(it.level) : null,
        mallLevel: it ? num(it.mall_level) : null,
        cash: it ? num(it.cash) : null,
        diamond: it ? num(it.diamond) : null,
        vb: it ? num(it.vb) : null,
        lastSeenAt: it ? num(it.last_seen_at) : null,
      };
    }).filter((row) => row.id !== 0);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset]);

  return (
    <Card>
      <p className="text-[13px] leading-5 text-muted">只列 AI / 内部账号。AI 账号数量在数值配置里改。</p>
      {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
      {rows.length === 0 && !busy && <p className="mt-2 text-[13px] leading-5 text-muted">暂无 AI 账号</p>}
      <div className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <div key={row.id} className="py-2.5">
            <span className="text-[15px]">{row.nickname || `用户 ${row.id}`}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-muted">
              ID {row.id} · 身份 {fmtNum(row.level)} 级 · 商场 {fmtNum(row.mallLevel)} 级
            </span>
            <span className="block text-[13px] leading-5 text-muted">
              钞票 {fmtNum(row.cash)} · 钻石 {fmtNum(row.diamond)} · VB {fmtNum(row.vb)} · 最近登录 {fmtTime(row.lastSeenAt)}
            </span>
          </div>
        ))}
      </div>
      {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 个 AI 账号</p>}
      {total != null && rows.length < total && (
        <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
          onClick={() => setOffset((o) => o + PLAYER_PAGE_LIMIT)}>
          {busy ? "正在加载…" : "加载更多"}
        </button>
      )}
    </Card>
  );
}

/** 玩家管理（契约 #54–#58）。 */
function PlayersTab() {
  const [view, setView] = useState<"players" | "ai">("players");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  if (selectedId != null) {
    return <PlayerDetail id={selectedId} onBack={() => setSelectedId(null)} />;
  }

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Seg value={view} options={[{ id: "players", label: "玩家" }, { id: "ai", label: "AI 账号" }]}
        onChange={(id) => setView(id as "players" | "ai")} />
      {view === "players" ? <PlayersList onSelect={setSelectedId} /> : <AiAccountsList />}
    </div>
  );
}

/** 发放记录（契约 #41）：VB/钻石官方发放 + 给道具/补偿/邮件奖励的流水。 */
function GrantsList() {
  const [currency, setCurrency] = useState("");
  const [reason, setReason] = useState("");
  const [ai, setAi] = useState("");
  const [userId, setUserId] = useState("");
  const [applied, setApplied] = useState({ currency: "", reason: "", ai: "", userId: "" });
  const [rows, setRows] = useState<GrantRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameGrantsList", {
      query: { currency: applied.currency, reason: applied.reason, ai: applied.ai, user_id: applied.userId, limit: 50, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.grants) ? body.grants : [];
    const mapped = list.map((item) => {
      const it = rec(item);
      return {
        id: it ? num(it.id) ?? 0 : 0,
        userId: it ? num(it.user_id) ?? 0 : 0,
        nickname: it ? str(it.nickname) ?? "" : "",
        currency: it ? str(it.currency) : null,
        amount: it ? num(it.amount) : null,
        reason: it ? str(it.reason) : null,
        note: it ? str(it.note) : null,
        grantedBy: it ? num(it.granted_by) : null,
        createdAt: it ? num(it.created_at) : null,
      };
    }).filter((row) => row.id !== 0);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset]);

  const search = () => {
    const uid = userId.trim();
    if (uid !== "" && !/^\d+$/.test(uid)) { setErr("用户 ID 须为数字"); return; }
    setApplied({ currency, reason, ai, userId: uid });
    setOffset(0);
  };

  return (
    <Card>
      <p className="mb-2 text-[15px] font-medium">发放记录</p>
      <Seg value={currency} options={GRANT_CURRENCY.map((c) => ({ id: c.id, label: c.label }))}
        onChange={(id) => { setCurrency(id); setApplied((p) => ({ ...p, currency: id })); setOffset(0); }} />
      <div className="mt-3">
        <Seg value={ai} options={GRANT_AI.map((a) => ({ id: a.id, label: a.label }))}
          onChange={(id) => { setAi(id); setApplied((p) => ({ ...p, ai: id })); setOffset(0); }} />
      </div>
      <Field label="原因">
        <select className={inputClass} value={reason}
          onChange={(e) => { setReason(e.target.value); setApplied((p) => ({ ...p, reason: e.target.value })); setOffset(0); }}>
          {GRANT_REASON.map((g) => (<option key={g.id} value={g.id}>{g.label}</option>))}
        </select>
      </Field>
      <div className="flex gap-2">
        <input className={`${inputClass} flex-1`} type="text" inputMode="numeric" value={userId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="按用户 ID 查" enterKeyHint="search"
          onChange={(e) => setUserId(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }} />
        <button type="button" className="h-11 rounded-full bg-subtle px-4 text-[15px] font-semibold" disabled={busy} onClick={search}>搜索</button>
      </div>
      {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
      {rows.length === 0 && !busy && <p className="mt-2 text-[13px] leading-5 text-muted">暂无发放记录</p>}
      <div className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <div key={row.id} className="py-2.5">
            <span className="text-[15px]">{row.nickname || `用户 ${row.userId}`} · {grantCurrencyLabel(row.currency)} × {fmtNum(row.amount)}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-muted">
              {grantReasonLabel(row.reason)}{row.note ? ` · ${row.note}` : ""}
            </span>
            <span className="block text-[13px] leading-5 text-muted">
              {fmtTime(row.createdAt)}{row.grantedBy != null ? ` · 操作人 ${row.grantedBy}` : ""}
            </span>
          </div>
        ))}
      </div>
      {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 条</p>}
      {total != null && rows.length < total && (
        <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
          onClick={() => setOffset((o) => o + 50)}>
          {busy ? "正在加载…" : "加载更多"}
        </button>
      )}
    </Card>
  );
}

type GrantRow = {
  id: number;
  userId: number;
  nickname: string;
  currency: string | null;
  amount: number | null;
  reason: string | null;
  note: string | null;
  grantedBy: number | null;
  createdAt: number | null;
};

type ItemRow = { choice: string; custom: string; qty: number };

function itemsMap(rows: ItemRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const key = row.choice === "__custom" ? row.custom.trim() : row.choice;
    if (!key) continue;
    if (!Number.isInteger(row.qty) || row.qty <= 0) continue;
    out[key] = row.qty;
  }
  return out;
}

function itemsSummary(items: Record<string, number>): string {
  return Object.entries(items).map(([k, v]) => `${grantItemLabel(k)} × ${fmtNum(v)}`).join("、") || "—";
}

/** 物品多选：每行一个物品 + 数量。 */
function ItemsPicker({ rows, onChange }: { rows: ItemRow[]; onChange: (rows: ItemRow[]) => void }) {
  const setRow = (i: number, next: Partial<ItemRow>) => {
    onChange(rows.map((r, j) => (j === i ? { ...r, ...next } : r)));
  };
  return (
    <div className="mb-2.5">
      <span className="mb-1 block text-[13px] text-muted">物品与数量</span>
      {rows.map((row, i) => (
        <div key={i} className="mb-2 flex items-end gap-2">
          <div className="flex-1">
            <select className={inputClass} value={row.choice} onChange={(e) => setRow(i, { choice: e.target.value })}>
              <option value="">选择物品</option>
              {GRANT_ITEM_OPTIONS.map((o) => (<option key={o.key} value={o.key}>{o.label}</option>))}
              <option value="__custom">自定义材料键</option>
            </select>
            {row.choice === "__custom" && (
              <input className={`${inputClass} mt-2`} type="text" value={row.custom} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                placeholder="材料键" onChange={(e) => setRow(i, { custom: e.target.value })} />
            )}
          </div>
          <div className="w-24">
            <NumInput value={row.qty} intOnly onCommit={(n) => setRow(i, { qty: n })} />
          </div>
          <button type="button" className="h-11 rounded-full bg-subtle px-3 text-[13px] font-semibold"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}>删除</button>
        </div>
      ))}
      <button type="button" className="h-11 w-full rounded-full bg-subtle text-[15px] font-semibold"
        onClick={() => onChange([...rows, { choice: "", custom: "", qty: 0 }])}>加一种</button>
    </div>
  );
}

/** 给道具 / 补偿（契约 #47；补偿复用此口，reason 写 compensation:事由）。 */
function GrantItemsForm() {
  const flash = useAdmin((s) => s.flash);
  const [kind, setKind] = useState<"grant" | "compensation">("grant");
  const [userId, setUserId] = useState("");
  const [rows, setRows] = useState<ItemRow[]>([{ choice: "", custom: "", qty: 0 }]);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState<{ userId: number | null; items: Record<string, number>; reason: string; note: string; overLimit: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ granted: number | null; items: Record<string, number> } | null>(null);

  const submit = () => {
    const uid = userId.trim();
    if (uid !== "" && !/^\d+$/.test(uid)) { setErr("用户 ID 须为数字，不填为全服群发"); return; }
    const items = itemsMap(rows);
    if (Object.keys(items).length === 0) { setErr("至少选一种物品，数量大于 0"); return; }
    if (rows.some((r) => Number.isInteger(r.qty) && r.qty < 0)) { setErr("数量须为非负整数"); return; }
    if (!reason.trim()) { setErr(kind === "compensation" ? "补偿事由必填" : "事由必填"); return; }
    if (note.length > 200) { setErr("备注最多 200 字"); return; }
    setErr("");
    setConfirm({
      userId: uid === "" ? null : Number(uid),
      items,
      reason: kind === "compensation" ? `compensation:${reason.trim()}` : reason.trim(),
      note,
      overLimit: (items.diamond ?? 0) > GRANT_ITEM_LIMIT_DIAMOND || (items.vb ?? 0) > GRANT_ITEM_LIMIT_VB,
    });
  };

  const doGrant = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { items: confirm.items, reason: confirm.reason, idem_key: newIdemKey() };
    if (confirm.userId != null) body.user_id = confirm.userId;
    if (confirm.note) body.note = confirm.note;
    if (confirm.overLimit) body.confirm_over_limit = true;
    const r = await apiRequest("adminGameGrantItems", { method: "POST", body, timeoutMs: 30000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "发放失败")); return; }
    const b = rec(r.json);
    setResult({ granted: b ? num(b.granted) : null, items: confirm.items });
    setConfirm(null);
    setRows([{ choice: "", custom: "", qty: 0 }]);
    setReason("");
    setNote("");
    flash("已发放");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">给道具直接进玩家背包 / 余额，同时每人发一封通知邮件。单次单人钻石超过 {GRANT_ITEM_LIMIT_DIAMOND} 或 VB 超过 {GRANT_ITEM_LIMIT_VB} 须二次确认。</p>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Field label="类型">
            <Seg value={kind} options={[{ id: "grant", label: "给道具" }, { id: "compensation", label: "补偿" }]}
              onChange={(id) => setKind(id as "grant" | "compensation")} />
          </Field>
          <Field label="用户 ID（不填为全服群发）">
            <input className={inputClass} type="text" inputMode="numeric" value={userId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="数字用户 ID" onChange={(e) => { setUserId(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <ItemsPicker rows={rows} onChange={(next) => { setRows(next); setErr(""); setResult(null); }} />
          <Field label={kind === "compensation" ? "补偿事由（必填）" : "事由（必填）"}>
            <input className={inputClass} type="text" value={reason} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="发放原因" onChange={(e) => { setReason(e.target.value); setErr(""); }} />
          </Field>
          <Field label="备注（可选，最多 200 字）">
            <input className={inputClass} type="text" value={note} maxLength={200} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="备注" onChange={(e) => { setNote(e.target.value); setErr(""); }} />
          </Field>
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在发放…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对发放内容</p>
          <p className="text-[13px] leading-5 text-muted">目标：{confirm.userId == null ? "全服群发" : `用户 ${confirm.userId}`}</p>
          <p className="text-[13px] leading-5 text-muted">物品：{itemsSummary(confirm.items)}</p>
          <p className="text-[13px] leading-5 text-muted">事由：{confirm.reason}</p>
          {confirm.note && <p className="text-[13px] leading-5 text-muted">备注：{confirm.note}</p>}
          {confirm.overLimit && <p className="mt-1 text-[13px] leading-5 text-danger">单次单人钻石超过 {GRANT_ITEM_LIMIT_DIAMOND} 或 VB 超过 {GRANT_ITEM_LIMIT_VB}，确认后发放。</p>}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doGrant()}>{busy ? "正在发放…" : "确认发放"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">已发放给 {fmtNum(result.granted)} 人</p>
          <p className="mt-1 text-[13px] leading-5 text-muted">{itemsSummary(result.items)}</p>
        </Card>
      )}
    </div>
  );
}

/** 发游戏内邮件（契约 #48）。 */
function MailForm() {
  const flash = useAdmin((s) => s.flash);
  const [userId, setUserId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [rows, setRows] = useState<ItemRow[]>([{ choice: "", custom: "", qty: 0 }]);
  const [confirm, setConfirm] = useState<{ userId: number | null; title: string; body: string; rewards: Record<string, unknown>; overLimit: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ count: number | null } | null>(null);

  const submit = () => {
    const uid = userId.trim();
    if (uid !== "" && !/^\d+$/.test(uid)) { setErr("用户 ID 须为数字，不填为全服群发"); return; }
    if (!title.trim() || title.trim().length > 100) { setErr("标题必填，最多 100 字"); return; }
    if (!body.trim() || body.trim().length > 2000) { setErr("正文必填，最多 2000 字"); return; }
    if (rows.some((r) => Number.isInteger(r.qty) && r.qty < 0)) { setErr("数量须为非负整数"); return; }
    const flat = itemsMap(rows);
    const rewards: Record<string, unknown> = {};
    const materials: Record<string, number> = {};
    for (const [k, v] of Object.entries(flat)) {
      if (k === "cash" || k === "diamond" || k === "vb") rewards[k] = v;
      else materials[k] = v;
    }
    if (Object.keys(materials).length > 0) rewards.materials = materials;
    setErr("");
    setConfirm({
      userId: uid === "" ? null : Number(uid),
      title: title.trim(),
      body: body.trim(),
      rewards,
      overLimit: (flat.diamond ?? 0) > GRANT_ITEM_LIMIT_DIAMOND || (flat.vb ?? 0) > GRANT_ITEM_LIMIT_VB,
    });
  };

  const doSend = async () => {
    if (!confirm) return;
    setBusy(true);
    const body: Record<string, unknown> = { title: confirm.title, body: confirm.body, rewards: confirm.rewards, idem_key: newIdemKey() };
    if (confirm.userId != null) body.user_id = confirm.userId;
    if (confirm.overLimit) body.confirm_over_limit = true;
    const r = await apiRequest("adminGameMailSend", { method: "POST", body, timeoutMs: 30000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "发送失败")); return; }
    const b = rec(r.json);
    setResult({ count: b ? num(b.count) : null });
    setConfirm(null);
    setTitle("");
    setBody("");
    setRows([{ choice: "", custom: "", qty: 0 }]);
    flash("已发送");
  };

  const rewardsSummary = (rewards: Record<string, unknown>) => {
    const parts: string[] = [];
    for (const k of ["cash", "diamond", "vb"]) {
      const v = num(rewards[k]);
      if (v != null && v > 0) parts.push(`${grantItemLabel(k)} × ${fmtNum(v)}`);
    }
    const mats = rec(rewards.materials);
    if (mats) for (const [k, v] of Object.entries(mats)) parts.push(`${grantItemLabel(k)} × ${fmtNum(num(v))}`);
    return parts.join("、") || "无奖励";
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <p className="text-[13px] leading-5 text-muted">邮件发到玩家游戏内邮箱，带奖励的邮件玩家在邮箱里领。单次单人钻石超过 {GRANT_ITEM_LIMIT_DIAMOND} 或 VB 超过 {GRANT_ITEM_LIMIT_VB} 须二次确认。</p>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Field label="用户 ID（不填为全服群发）">
            <input className={inputClass} type="text" inputMode="numeric" value={userId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="数字用户 ID" onChange={(e) => { setUserId(e.target.value); setErr(""); setResult(null); }} />
          </Field>
          <Field label="标题（最多 100 字）">
            <input className={inputClass} type="text" value={title} maxLength={100} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              placeholder="邮件标题" onChange={(e) => { setTitle(e.target.value); setErr(""); }} />
          </Field>
          <Field label="正文（最多 2000 字）">
            <textarea className={`${inputClass} min-h-24 py-2`} value={body} maxLength={2000} spellCheck={false}
              placeholder="邮件正文" onChange={(e) => { setBody(e.target.value); setErr(""); }} />
          </Field>
          <ItemsPicker rows={rows} onChange={(next) => { setRows(next); setErr(""); setResult(null); }} />
          {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
          <PrimaryButton type="submit" disabled={busy}>{busy ? "正在发送…" : "下一步：核对"}</PrimaryButton>
        </form>
      </Card>
      {confirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">核对邮件</p>
          <p className="text-[13px] leading-5 text-muted">收件：{confirm.userId == null ? "全服群发" : `用户 ${confirm.userId}`}</p>
          <p className="text-[13px] leading-5 text-muted">标题：{confirm.title}</p>
          <p className="text-[13px] leading-5 text-muted">正文：{confirm.body}</p>
          <p className="text-[13px] leading-5 text-muted">奖励：{rewardsSummary(confirm.rewards)}</p>
          {confirm.overLimit && <p className="mt-1 text-[13px] leading-5 text-danger">单次单人钻石超过 {GRANT_ITEM_LIMIT_DIAMOND} 或 VB 超过 {GRANT_ITEM_LIMIT_VB}，确认后发送。</p>}
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doSend()}>{busy ? "正在发送…" : "确认发送"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setConfirm(null)}>返回修改</button>
          </div>
        </Card>
      )}
      {result && (
        <Card>
          <p className="text-[15px] font-medium">已发出 {fmtNum(result.count)} 封邮件</p>
        </Card>
      )}
    </div>
  );
}

/** 道具与邮件（契约 #47–#48）。 */
function GrantItemsTab() {
  const [view, setView] = useState<"items" | "mail">("items");
  return (
    <div>
      <Seg value={view} options={[{ id: "items", label: "给道具与补偿" }, { id: "mail", label: "发邮件" }]}
        onChange={(id) => setView(id as "items" | "mail")} />
      {view === "items" ? <GrantItemsForm /> : <MailForm />}
    </div>
  );
}

type AnnounceRow = {
  id: number;
  title: string;
  body: string;
  startsAt: number | null;
  endsAt: number | null;
  popup: boolean;
  status: string | null;
  createdAt: number | null;
  updatedAt: number | null;
};

function announceFromRec(it: Record<string, unknown> | null): AnnounceRow | null {
  if (!it) return null;
  const id = num(it.announcement_id);
  if (id == null) return null;
  return {
    id,
    title: str(it.title) ?? "",
    body: str(it.body) ?? "",
    startsAt: num(it.starts_at),
    endsAt: num(it.ends_at),
    popup: it.popup === true,
    status: str(it.status),
    createdAt: num(it.created_at),
    updatedAt: num(it.updated_at),
  };
}

/** 公告新建 / 编辑表单（#49 新建、#52 修改共用）。 */
function AnnouncementForm({ initial, onSaved }: { initial: AnnounceRow | null; onSaved: (updated?: AnnounceRow) => void }) {
  const flash = useAdmin((s) => s.flash);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [startsAt, setStartsAt] = useState(toLocalInput(initial?.startsAt ?? null));
  const [endsAt, setEndsAt] = useState(toLocalInput(initial?.endsAt ?? null));
  const [popup, setPopup] = useState(initial?.popup ?? false);
  const [status, setStatus] = useState<"draft" | "published">(initial?.status === "draft" ? "draft" : "published");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    if (!title.trim() || title.trim().length > 100) { setErr("标题必填，最多 100 字"); return; }
    if (!body.trim() || body.trim().length > 2000) { setErr("正文必填，最多 2000 字"); return; }
    const s = toMs(startsAt);
    const e = toMs(endsAt);
    if (startsAt && s == null) { setErr("开始时间格式不正确"); return; }
    if (endsAt && e == null) { setErr("结束时间格式不正确"); return; }
    if (s != null && e != null && e <= s) { setErr("结束时间须晚于开始时间"); return; }
    setErr("");
    setBusy(true);
    const payload: Record<string, unknown> = { title: title.trim(), body: body.trim(), popup, status, idem_key: newIdemKey() };
    if (s != null) payload.starts_at = s;
    payload.ends_at = e;
    const r = initial == null
      ? await apiRequest("adminGameAnnouncementCreate", { method: "POST", body: payload, timeoutMs: 15000 })
      : await apiRequest("adminGameAnnouncementUpdate", { params: { id: String(initial.id) }, method: "POST", body: payload, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "保存失败")); return; }
    const updated: AnnounceRow = {
      id: initial?.id ?? num(rec(r.json)?.announcement_id) ?? 0,
      title: title.trim(),
      body: body.trim(),
      startsAt: s ?? initial?.startsAt ?? null,
      endsAt: e,
      popup,
      status,
      createdAt: initial?.createdAt ?? null,
      updatedAt: initial?.updatedAt ?? null,
    };
    if (initial == null) {
      flash(status === "draft" ? "已保存为草稿" : "已发布");
      setTitle("");
      setBody("");
      setStartsAt("");
      setEndsAt("");
      setPopup(false);
      setStatus("published");
      onSaved();
    } else {
      flash("已保存");
      onSaved(updated);
    }
  };

  return (
    <Card>
      <p className="mb-2 text-[15px] font-medium">{initial == null ? "新建公告" : "修改公告"}</p>
      <Field label="标题（最多 100 字）">
        <input className={inputClass} type="text" value={title} maxLength={100} autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="公告标题" onChange={(e) => { setTitle(e.target.value); setErr(""); }} />
      </Field>
      <Field label="正文（最多 2000 字）">
        <textarea className={`${inputClass} min-h-24 py-2`} value={body} maxLength={2000} spellCheck={false}
          placeholder="公告正文" onChange={(e) => { setBody(e.target.value); setErr(""); }} />
      </Field>
      <Field label="开始时间（不填为现在）">
        <input className={inputClass} type="datetime-local" value={startsAt} onChange={(e) => { setStartsAt(e.target.value); setErr(""); }} />
      </Field>
      <Field label="结束时间（不填为永不过期）">
        <input className={inputClass} type="datetime-local" value={endsAt} onChange={(e) => { setEndsAt(e.target.value); setErr(""); }} />
      </Field>
      <Field label="登录弹窗">
        <Seg value={popup ? "on" : "off"} options={[{ id: "on", label: "弹" }, { id: "off", label: "不弹" }]}
          onChange={(id) => setPopup(id === "on")} />
      </Field>
      <Field label="状态">
        <Seg value={status} options={[{ id: "draft", label: "草稿" }, { id: "published", label: "已发布" }]}
          onChange={(id) => setStatus(id as "draft" | "published")} />
      </Field>
      {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
      <PrimaryButton type="button" disabled={busy} onClick={() => void submit()}>
        {busy ? "正在保存…" : initial == null ? "发布公告" : "保存修改"}
      </PrimaryButton>
    </Card>
  );
}

/** 公告详情（#50 撤回 + #52 修改）。 */
function AnnouncementDetail({ row: initialRow, onBack }: { row: AnnounceRow; onBack: () => void }) {
  const flash = useAdmin((s) => s.flash);
  const [row, setRow] = useState(initialRow);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [retractConfirm, setRetractConfirm] = useState(false);

  const doRetract = async () => {
    setBusy(true);
    const r = await apiRequest("adminGameAnnouncementRetract", {
      params: { id: String(row.id) },
      method: "POST",
      body: { idem_key: newIdemKey() },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "撤回失败")); return; }
    setRow((prev) => ({ ...prev, status: "retracted" }));
    setRetractConfirm(false);
    flash("已撤回");
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <button type="button" className="h-11 rounded-full bg-subtle px-4 text-[15px] font-semibold" onClick={onBack}>返回列表</button>
      <Card>
        <p className="mb-2 text-[15px] font-medium">{row.title}</p>
        <p className="text-[13px] leading-5 text-muted">状态：{announceStatusLabel(row)}</p>
        <p className="text-[13px] leading-5 text-muted">生效：{fmtTime(row.startsAt)} 至 {row.endsAt == null ? "永不过期" : fmtTime(row.endsAt)}</p>
        <p className="text-[13px] leading-5 text-muted">登录弹窗：{row.popup ? "弹" : "不弹"}</p>
        <p className="mt-2 text-[15px] leading-6">{row.body}</p>
        <p className="mt-2 text-[13px] leading-5 text-muted">创建：{fmtTime(row.createdAt)}；更新：{fmtTime(row.updatedAt)}</p>
      </Card>
      {err && (
        <Card>
          <p role="alert" className="text-[13px] leading-5 text-danger">{err}</p>
        </Card>
      )}
      {row.status !== "retracted" && !retractConfirm && (
        <PrimaryButton type="button" disabled={busy} onClick={() => setRetractConfirm(true)}>撤回公告</PrimaryButton>
      )}
      {retractConfirm && (
        <Card>
          <p className="mb-2 text-[15px] font-medium">确认撤回？</p>
          <p className="text-[13px] leading-5 text-muted">撤回后玩家端不再显示这条公告。</p>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={busy} onClick={() => void doRetract()}>{busy ? "正在撤回…" : "确认撤回"}</PrimaryButton>
            <button type="button" className="h-11 flex-1 rounded-full bg-subtle text-[15px] font-semibold" disabled={busy} onClick={() => setRetractConfirm(false)}>取消</button>
          </div>
        </Card>
      )}
      <AnnouncementForm initial={row} onSaved={(updated) => { if (updated) setRow(updated); }} />
    </div>
  );
}

/** 公告列表（契约 #51）。 */
function AnnouncementsList({ onSelect }: { onSelect: (row: AnnounceRow) => void }) {
  const [status, setStatus] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<AnnounceRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const r = await apiRequest("adminGameAnnouncementsList", {
      query: { status: applied, limit: ANNOUNCE_PAGE_LIMIT, offset: off },
      timeoutMs: 15000,
    });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.announcements) ? body.announcements : [];
    const mapped = list.map((item) => announceFromRec(rec(item))).filter((x): x is AnnounceRow => x != null);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset]);

  return (
    <Card>
      <p className="mb-2 text-[15px] font-medium">公告列表</p>
      <Seg value={status} options={ANNOUNCE_STATUS.map((s) => ({ id: s.id, label: s.label }))}
        onChange={(id) => { setStatus(id); setApplied(id); setOffset(0); }} />
      {err && <p role="alert" className="mt-2 text-[13px] leading-5 text-danger">{err}</p>}
      {rows.length === 0 && !busy && <p className="mt-2 text-[13px] leading-5 text-muted">暂无公告</p>}
      <div className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <button key={row.id} type="button" className="block w-full py-2.5 text-left" onClick={() => onSelect(row)}>
            <span className="text-[15px]">{row.title} · {announceStatusLabel(row)}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-muted">
              {fmtTime(row.startsAt)} 至 {row.endsAt == null ? "永不过期" : fmtTime(row.endsAt)}{row.popup ? " · 登录弹窗" : ""}
            </span>
          </button>
        ))}
      </div>
      {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 条</p>}
      {total != null && rows.length < total && (
        <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
          onClick={() => setOffset((o) => o + ANNOUNCE_PAGE_LIMIT)}>
          {busy ? "正在加载…" : "加载更多"}
        </button>
      )}
    </Card>
  );
}

/** 公告（契约 #49–#52）。 */
function AnnouncementsTab() {
  const [selected, setSelected] = useState<AnnounceRow | null>(null);
  const [listKey, setListKey] = useState(0);

  if (selected != null) {
    return <AnnouncementDetail row={selected} onBack={() => setSelected(null)} />;
  }

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <AnnouncementForm initial={null} onSaved={() => setListKey((k) => k + 1)} />
      <AnnouncementsList key={listKey} onSelect={setSelected} />
    </div>
  );
}

/** 操作记录（契约 #59）：读 audit_log，游戏管理里的写操作都在这里。 */
function LogsTab() {
  const [adminId, setAdminId] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [applied, setApplied] = useState({ adminId: "", action: "", from: "", to: "" });
  const [rows, setRows] = useState<{ id: number; adminId: number | null; action: string | null; target: string | null; detail: unknown; ip: string | null; createdAt: number | null }[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async (off: number) => {
    setBusy(true);
    setErr("");
    const query: Record<string, string | number | undefined> = {
      admin_id: applied.adminId,
      action: applied.action,
      limit: 50,
      offset: off,
    };
    const f = toMs(applied.from);
    const t = toMs(applied.to);
    if (f != null) query.from = f;
    if (t != null) query.to = t;
    const r = await apiRequest("adminGameLogs", { query, timeoutMs: 15000 });
    setBusy(false);
    if (!r.ok) { setErr(readErrorMessage(r.json, r.error || "查询失败")); return; }
    const body = rec(r.json);
    const list = body && Array.isArray(body.logs) ? body.logs : [];
    const mapped = list.map((item) => {
      const it = rec(item);
      return {
        id: it ? num(it.id) ?? 0 : 0,
        adminId: it ? num(it.admin_id) : null,
        action: it ? str(it.action) : null,
        target: it ? str(it.target) : null,
        detail: it?.detail ?? null,
        ip: it ? str(it.ip) : null,
        createdAt: it ? num(it.created_at) : null,
      };
    }).filter((row) => row.id !== 0);
    setRows((prev) => (off === 0 ? mapped : [...prev, ...mapped]));
    setTotal(body ? num(body.total) : null);
  };

  useEffect(() => {
    void load(offset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, offset]);

  const search = () => {
    const aid = adminId.trim();
    if (aid !== "" && !/^\d+$/.test(aid)) { setErr("管理员 ID 须为数字"); return; }
    if (from && toMs(from) == null) { setErr("开始时间格式不正确"); return; }
    if (to && toMs(to) == null) { setErr("结束时间格式不正确"); return; }
    setApplied({ adminId: aid, action: action.trim(), from, to });
    setOffset(0);
  };

  return (
    <div className="space-y-3 px-4 pb-3 pt-3">
      <Card>
        <Field label="管理员 ID">
          <input className={inputClass} type="text" inputMode="numeric" value={adminId} autoCapitalize="off" autoCorrect="off" spellCheck={false}
            placeholder="数字 ID，不填为全部" onChange={(e) => setAdminId(e.target.value)} />
        </Field>
        <Field label="动作名">
          <input className={inputClass} type="text" value={action} autoCapitalize="off" autoCorrect="off" spellCheck={false}
            placeholder="如 admin.game.config.write，不填为全部" onChange={(e) => setAction(e.target.value)} />
        </Field>
        <Field label="开始时间">
          <input className={inputClass} type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="结束时间">
          <input className={inputClass} type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        {err && <p role="alert" className="mb-2 text-[13px] leading-5 text-danger">{err}</p>}
        <PrimaryButton type="button" disabled={busy} onClick={search}>搜索</PrimaryButton>
      </Card>
      <Card>
        {rows.length === 0 && !busy && <p className="text-[13px] leading-5 text-muted">暂无操作记录</p>}
        <div className="divide-y divide-line">
          {rows.map((row) => (
            <div key={row.id} className="py-2.5">
              <span className="text-[15px]">{row.action ?? "—"}</span>
              <span className="mt-0.5 block text-[13px] leading-5 text-muted">
                {fmtTime(row.createdAt)} · 管理员 {fmtNum(row.adminId)}{row.target ? ` · ${row.target}` : ""}{row.ip ? ` · ${row.ip}` : ""}
              </span>
              {row.detail != null && (
                <span className="mt-0.5 block break-words text-[13px] leading-5 text-muted">
                  {typeof row.detail === "string" ? row.detail : JSON.stringify(row.detail)}
                </span>
              )}
            </div>
          ))}
        </div>
        {total != null && <p className="mt-2 text-[13px] leading-5 text-muted">共 {total} 条</p>}
        {total != null && rows.length < total && (
          <button type="button" className="mt-2 h-11 w-full rounded-full bg-subtle text-[15px] font-semibold" disabled={busy}
            onClick={() => setOffset((o) => o + 50)}>
            {busy ? "正在加载…" : "加载更多"}
          </button>
        )}
      </Card>
    </div>
  );
}

type GameTab = "grant" | "round" | "rewards" | "series" | "gift" | "config" | "dashboard" | "players" | "items" | "announcements" | "logs";

/** 游戏管理页签分组（主聊 2026-12-02 23:29 批）：4 组，每组小标题 + 一行 Seg，组间留白；默认页签仍是“发放”，页签 id 不变，不动功能。 */
const GAME_TAB_GROUPS: { title: string; tabs: { id: GameTab; label: string }[] }[] = [
  {
    title: "奖励与活动",
    tabs: [
      { id: "rewards", label: "奖励档位" },
      { id: "round", label: "排行榜轮次" },
      { id: "series", label: "系列活动" },
      { id: "gift", label: "礼包码" },
    ],
  },
  {
    title: "发放与通知",
    tabs: [
      { id: "grant", label: "发放" },
      { id: "items", label: "道具与邮件" },
      { id: "announcements", label: "公告" },
    ],
  },
  {
    title: "玩家与数据",
    tabs: [
      { id: "players", label: "玩家管理" },
      { id: "dashboard", label: "数据看板" },
    ],
  },
  {
    title: "系统设置",
    tabs: [
      { id: "config", label: "数值配置" },
      { id: "logs", label: "操作记录" },
    ],
  },
];

export function GameScreen() {
  const back = useAdmin((s) => s.back);
  const [tab, setTab] = useState<GameTab>("grant");
  return (
    <Screen title="游戏管理" onBack={back}>
      <div className="space-y-3 pb-1 pt-2">
        {GAME_TAB_GROUPS.map((g) => (
          <div key={g.title}>
            <p className="px-4 pb-1 text-[12px] font-semibold text-muted">{g.title}</p>
            <Seg
              value={tab}
              options={g.tabs}
              onChange={(id) => setTab(id as GameTab)}
            />
          </div>
        ))}
      </div>
      {tab === "grant" && <GrantForm />}
      {tab === "round" && <RoundForm />}
      {tab === "rewards" && <RewardsTab />}
      {tab === "series" && <SeriesForm />}
      {tab === "gift" && <GiftCodeTab />}
      {tab === "config" && <ConfigTab />}
      {tab === "dashboard" && <DashboardTab />}
      {tab === "players" && <PlayersTab />}
      {tab === "items" && <GrantItemsTab />}
      {tab === "announcements" && <AnnouncementsTab />}
      {tab === "logs" && <LogsTab />}
    </Screen>
  );
}
