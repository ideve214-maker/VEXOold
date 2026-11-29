/**
 * 管理端 2.0.9：AI 内部账号（设计文档 §8.1）+ 数据调整新返回体（§8.2）。
 * 这里只放类型、纯函数和接口封装（makePersonasApi 接收 call，便于用假后端测试）。
 * 不依赖 React / 浏览器，node --test 可以直接跑。
 */
import { readPostMeta, type PostMeta } from "./post-category.ts";

export type PersonaDefaults = {
  postIntervalMinutes: number; actionIntervalMinutes: number;
  likeRate: number; favoriteRate: number; repostRate: number; commentRate: number; replyToUsersRate: number;
  groupJoinPerDay: number; groupPostPerDay: number;
  /** R2-9：每账号两次转帖最小间隔（分钟，默认 60）；旧服务端没有这个字段 */
  repostIntervalMinutes?: number;
  /** fix11：投票概率（0–1，默认 0.3）；投票/参加活动不调 AI，走快速通道，旧服务端没有这个字段 */
  voteRate?: number;
  /** fix11：每账号每天投票/参加上限（默认 5，0–50）；旧服务端没有这个字段 */
  maxVotesPerDay?: number;
  /** R2-11：评论/回复单独间隔（分钟，默认 5）。评论/回复要调 AI；旧服务端没有这个字段 */
  commentIntervalMinutes?: number;
  /** R3：优先关注官方账号（默认 true）；旧服务端没有这个字段 */
  followOfficialFirst?: boolean;
};
export type PersonaSettings = {
  enabled: boolean; targetCount: number; model: string;
  activeHours: { quietStart: number; quietEnd: number; quietFactor: number };
  defaults: PersonaDefaults;
  categories: string[];
  limits: { maxActionsPerTick: number; aiConcurrency: number; maxAiCommentsPerPost: number; /** R2-9：每账号每天转帖上限（默认 3）；旧服务端没有 */ maxRepostsPerDay?: number; /** R2-11：评论/回复单独的 LLM 并发（默认 3，走 bot_comment 接口）；旧服务端没有 */ commentConcurrency?: number; /** R2-11：评论轮每轮最多做几条评论/回复（默认 20）；旧服务端没有 */ maxCommentsPerTick?: number; /** R3：每账号每天关注上限（默认 5，0 = 关掉 AI 关注）；旧服务端没有 */ maxFollowsPerDay?: number };
  avatarStyles: string[];
  notifyOnLike: boolean;
  /** 快速通道：每 fastIntervalSeconds 秒一轮，每轮最多 fastBatch 个账号（按 user_id 轮换，账号总数按「账号数量」目标数来） */
  fastIntervalSeconds: number; fastBatch: number;
};
/** 两条通道（服务端 2.1.4 status().pipelines）：AI 通道按频率跑，快速通道持续跑；旧服务端没有这个字段 */
export type PersonaPipelines = {
  ai: { running: boolean; intervalMs: number; concurrency: number; postIntervalMinutes: number; actionIntervalMinutes: number; lastTickAt: number | null;
    /** R2-11：评论/回复单独间隔（分钟）、单独并发、每轮上限；旧服务端没有 */
    commentIntervalMinutes?: number; commentConcurrency?: number; maxCommentsPerTick?: number;
    /** R2-11：今天评论+回复了几条（旧服务端没有） */ commentsToday?: number };
  fast: { running: boolean; intervalSeconds: number; batch: number; workers: number; lastFastAt: number | null; continuous: boolean; /** R2-9：快速通道今天已转帖几条（服务端本轮新增；旧服务端没有） */ repostsToday?: number };
};
export type PersonaStatus = {
  envEnabled: boolean; running: boolean; lastTickAt: number | null;
  accounts: { active: number; paused: number; retired: number; creating: number };
  model: string; modelSource: "personas" | "admin" | "default" | string; aiReady: boolean; lastError: string | null;
  pipelines?: PersonaPipelines;
};
export type PersonaToday = Partial<Record<
  "browse" | "like" | "favorite" | "repost" | "comment" | "reply" | "post" | "join_group" | "group_post" | "vote" | "join_activity" | "aiCalls" | "aiTokens" | "aiFailures",
  number
>>;
export type PersonasOverview = {
  settings: PersonaSettings; status: PersonaStatus; today: PersonaToday;
  sources: { enabled: number; failing: number; unusedItems: number };
};
export type PersonaAccount = {
  userId: number; username: string; displayName: string;
  avatar: PersonaAvatar | null; style: string;
  status: "active" | "paused" | "retired" | "creating" | string; interests: string[];
  overrides: Partial<PersonaDefaults> | null; lastActionAt: number | null; nextAt: number | null;
  /** R2-11：下次可评论/回复的时间（旧服务端没有） */ nextCommentAt?: number | null;
  counts: { posts?: number; comments?: number; likes?: number };
};
/** 和 2.1.0 外部帖头像同格式：path = 站内相对地址（要管理员令牌），fallback = 字母头像（data URI / 文字 / {letter,color}）。 */
export type PersonaAvatar = {
  kind?: string; path?: string; url?: string; image?: string;
  fallback?: string | { letter?: string; color?: string; url?: string } | null;
  color?: string; letter?: string;
};
export type ResolvedPersonaAvatar = {
  /** 需要带令牌拉取的站内相对路径 */
  path: string;
  /** 可以直接显示的地址（http(s) 或 data:image），按顺序尝试 */
  direct: string[];
  letter: string; color: string;
};
const isHttp = (v: unknown): v is string => typeof v === "string" && /^https?:\/\/\S+$/i.test(v.trim());
const isDataImg = (v: unknown): v is string => typeof v === "string" && /^data:image\//i.test(v.trim());
const isRel = (v: unknown): v is string => typeof v === "string" && /^\/(?![/\\])[^\s\\]*$/.test(v);
/** 头像顺序：path（带令牌）→ url → fallback 图 → 字母（fallback.letter / 昵称首字）。 */
export function resolvePersonaAvatar(a: PersonaAvatar | null | undefined, name: string): ResolvedPersonaAvatar {
  const out: ResolvedPersonaAvatar = { path: "", direct: [], letter: "", color: "" };
  const first = (s: unknown) => (typeof s === "string" ? Array.from(s.trim())[0] || "" : "");
  if (a && typeof a === "object") {
    if (isRel(a.path)) out.path = a.path;
    else if (isHttp(a.path)) out.direct.push(String(a.path).trim());
    if (isHttp(a.url)) out.direct.push(a.url.trim());
    else if (!out.path && isRel(a.url)) out.path = a.url;
    if (isHttp(a.image) || isDataImg(a.image)) out.direct.push(a.image.trim());
    const fb = a.fallback;
    if (typeof fb === "string") {
      if (isHttp(fb) || isDataImg(fb)) out.direct.push(fb.trim());
      else out.letter = first(fb);
    } else if (fb && typeof fb === "object") {
      if (isHttp(fb.url) || isDataImg(fb.url)) out.direct.push(String(fb.url).trim());
      out.letter = first(fb.letter);
      if (typeof fb.color === "string") out.color = fb.color;
    }
    if (!out.letter) out.letter = first(a.letter);
    if (!out.color && typeof a.color === "string") out.color = a.color;
  }
  if (!out.letter) out.letter = first(name) || "?";
  out.direct = [...new Set(out.direct)];
  return out;
}

export type PersonaSource = {
  id: number; name: string; url: string; category: string; lang: string; enabled: boolean;
  lastOkAt: number | null; lastError: string | null; itemCount: number;
};
export type PersonaLogRow = {
  id: number; at: number; userId: number | null; displayName: string | null; kind: string; target: string | null;
  refId: string | null; ok: boolean; error: string | null; model: string | null; tokens: number | null;
};
export type AvatarStyle = { key: string; label: string; license: string; licenseUrl: string; preview: string };
export type RunKind = "post" | "comment" | "browse" | "ai" | "fast" | null;
export type RunAction = { userId: number; kind: string; refId?: string | null; ok: boolean; error?: string | null };

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "news", label: "新闻" }, { id: "politics", label: "政治" }, { id: "sports", label: "体育" }, { id: "economy", label: "经济" },
];
export const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label || id;

export const KIND_LABEL: Record<string, string> = {
  browse: "浏览", like: "点赞", favorite: "收藏", repost: "转帖", comment: "评论", reply: "回复",
  post: "发帖", join_group: "加入小组", group_post: "小组发言", vote: "投票", join_activity: "参加活动", create: "创建账号", retire: "停用", avatar: "换头像",
  ai: "AI 通道", fast: "快速通道",
};
export const kindLabel = (k: string) => KIND_LABEL[k] || k;
export const STATUS_LABEL: Record<string, string> = { active: "活跃", paused: "已暂停", retired: "已停用", creating: "创建中" };
export const MODEL_SOURCE_LABEL: Record<string, string> = { personas: "本页设置", admin: "跟全站设置", default: "服务器默认" };
/** 设计文档 §9-4：AI 账号建议默认用免费的 glm-4.7-flash */
export const SUGGESTED_PERSONA_MODEL = "glm-4.7-flash";

/** 数值型默认字段（followOfficialFirst 是布尔开关，不进频率数字表）。 */
export type PersonaDefaultNumberKey = Exclude<keyof PersonaDefaults, "followOfficialFirst">;

/** 频率字段：key、标签、是否为 0–1 概率（界面按 % 显示） */
export const DEFAULT_FIELDS: { key: PersonaDefaultNumberKey; label: string; rate?: boolean }[] = [
  { key: "postIntervalMinutes", label: "发帖间隔（分钟）" },
  { key: "actionIntervalMinutes", label: "动作间隔（分钟）" },
  { key: "commentIntervalMinutes", label: "评论间隔（分钟）" },
  { key: "likeRate", label: "点赞概率 %", rate: true },
  { key: "favoriteRate", label: "收藏概率 %", rate: true },
  { key: "repostRate", label: "转帖概率 %", rate: true },
  { key: "commentRate", label: "评论概率 %", rate: true },
  { key: "replyToUsersRate", label: "回复真人概率 %", rate: true },
  { key: "voteRate", label: "投票概率 %", rate: true },
  { key: "maxVotesPerDay", label: "每天投票/参加上限" },
  { key: "groupJoinPerDay", label: "每天加入小组" },
  { key: "groupPostPerDay", label: "每天小组发言" },
  { key: "repostIntervalMinutes", label: "转帖间隔（分钟）" },
];

/** 0–1 概率 → 输入框里的百分数文字（最多 1 位小数） */
export function rateToPct(r: number | null | undefined): string {
  const n = Number(r);
  if (!Number.isFinite(n)) return "";
  return String(Math.round(n * 1000) / 10);
}
/** 百分数文字 → 0–1 概率；非法返回 null */
export function pctToRate(s: string): number | null {
  const t = String(s).trim().replace(/[，,。]/g, ".");
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t);
  if (n < 0 || n > 100) return null;
  return Math.round(n * 100) / 10000;
}
/** 非负整数（不设上限）；非法返回 null */
export function parseCount(s: string): number | null {
  const t = String(s).trim();
  if (!/^\d{1,9}$/.test(t)) return null;
  return Number(t);
}

// ---- Bug 8：频率与上限的硬范围（与服务端 ai-personas.mjs PERSONA_SETTING_LIMITS 一致）。
// 以前 parseCount 不设上限（999999999 也能通过），服务端再悄悄截断，管理员根本不知道
// 没生效。现客户端按这里拦截、服务端按同样范围拒绝（400 + 中文原因）。
// 注意：账号数量 targetCount 仍不设上限，不在这里。
export const PERSONA_SETTING_LIMITS: Record<string, { min: number; max: number; label: string }> = {
  postIntervalMinutes: { min: 5, max: 120, label: "发帖间隔" },
  actionIntervalMinutes: { min: 1, max: 60, label: "动作间隔" },
  groupJoinPerDay: { min: 0, max: 100, label: "每天加入小组" },
  groupPostPerDay: { min: 0, max: 500, label: "每天小组发言" },
  maxActionsPerTick: { min: 1, max: 50, label: "每轮动作" },
  aiConcurrency: { min: 1, max: 2, label: "AI 并发" },
  maxAiCommentsPerPost: { min: 0, max: 5, label: "每帖 AI 评论" },
  quietStart: { min: 0, max: 23, label: "安静开始时间" },
  quietEnd: { min: 0, max: 24, label: "安静结束时间" },
  // R2-9：转帖速率（服务端需用同一范围，否则客户端拦得住、服务端也 400，两边说法一致）。
  repostIntervalMinutes: { min: 5, max: 1440, label: "转帖间隔" },
  maxRepostsPerDay: { min: 0, max: 100, label: "每天转帖上限" },
  // R2-11：评论/回复单独排期（服务端 ai-personas.mjs PERSONA_SETTING_LIMITS 同一范围）。
  commentIntervalMinutes: { min: 1, max: 60, label: "评论间隔" },
  commentConcurrency: { min: 1, max: 10, label: "评论并发" },
  maxCommentsPerTick: { min: 1, max: 100, label: "每轮评论" },
  // R3：每天关注上限（服务端字段 limits.maxFollowsPerDay，0 = 关掉 AI 关注）。
  maxFollowsPerDay: { min: 0, max: 50, label: "每天关注上限" },
  // fix11：每天投票/参加上限（服务端字段 defaults.maxVotesPerDay，0–50）。
  maxVotesPerDay: { min: 0, max: 50, label: "每天投票/参加上限" },
};
/** 有界整数：超出范围返回 null（配合 validatePersonaSettings 给中文原因）。 */
export function parseBoundedCount(s: string, min: number, max: number): number | null {
  const v = parseCount(s);
  if (v === null || v < min || v > max) return null;
  return v;
}

/** 频率预设：一句话说清快慢，不用再猜 12 个数字是什么意思。 */
export type FrequencyPresetId = "slow" | "standard" | "fast";
export const FREQUENCY_PRESETS: {
  id: FrequencyPresetId; label: string; desc: string;
  defaults: PersonaDefaults; limits: PersonaSettings["limits"];
}[] = [
  {
    id: "slow", label: "慢",
    desc: "最省 AI 调用：每账号约 2 小时发 1 条、约 1 小时动一次，评论约半小时一次，最不容易被限流。",
    defaults: { postIntervalMinutes: 120, actionIntervalMinutes: 60, likeRate: 0.2, favoriteRate: 0.05, repostRate: 0.02, commentRate: 0.03, replyToUsersRate: 0.5, voteRate: 0.1, maxVotesPerDay: 1, groupJoinPerDay: 0, groupPostPerDay: 1, repostIntervalMinutes: 120, commentIntervalMinutes: 30 },
    limits: { maxActionsPerTick: 20, aiConcurrency: 1, maxAiCommentsPerPost: 2, maxRepostsPerDay: 1, commentConcurrency: 1, maxCommentsPerTick: 5 },
  },
  {
    id: "standard", label: "标准",
    desc: "日常推荐：每账号约 1 小时发 1 条、约 20 分钟动一次，评论约 10 分钟一次。",
    defaults: { postIntervalMinutes: 60, actionIntervalMinutes: 20, likeRate: 0.35, favoriteRate: 0.08, repostRate: 0.03, commentRate: 0.06, replyToUsersRate: 0.7, voteRate: 0.3, maxVotesPerDay: 5, groupJoinPerDay: 1, groupPostPerDay: 2, repostIntervalMinutes: 60, commentIntervalMinutes: 10 },
    limits: { maxActionsPerTick: 30, aiConcurrency: 1, maxAiCommentsPerPost: 3, maxRepostsPerDay: 3, commentConcurrency: 2, maxCommentsPerTick: 10 },
  },
  {
    id: "fast", label: "快",
    desc: "最活跃：每账号约半小时发 1 条、约 10 分钟动一次，评论约 5 分钟一次，AI 调用最多，容易触发限流。",
    defaults: { postIntervalMinutes: 30, actionIntervalMinutes: 10, likeRate: 0.5, favoriteRate: 0.1, repostRate: 0.05, commentRate: 0.1, replyToUsersRate: 0.8, voteRate: 0.5, maxVotesPerDay: 10, groupJoinPerDay: 2, groupPostPerDay: 4, repostIntervalMinutes: 30, commentIntervalMinutes: 5 },
    limits: { maxActionsPerTick: 50, aiConcurrency: 2, maxAiCommentsPerPost: 5, maxRepostsPerDay: 5, commentConcurrency: 3, maxCommentsPerTick: 20 },
  },
];
/** 当前设置对应哪个预设；改过任何一个数就是“自定义”。
 *  只比预设里列出的键，且老服务端没返回的键（undefined）不参与比较——
 *  这样旧设置不会因为缺新字段就误判为自定义；而新服务端返回了、又被改过的数一定会判自定义。 */
function sameSubset(preset: Record<string, unknown>, actual: Record<string, unknown>): boolean {
  return Object.keys(preset).every((k) => actual[k] === undefined || JSON.stringify(preset[k]) === JSON.stringify(actual[k]));
}
export function presetIdOf(s: PersonaSettings): FrequencyPresetId | "custom" {
  for (const p of FREQUENCY_PRESETS) {
    if (sameSubset(p.defaults as unknown as Record<string, unknown>, s.defaults as unknown as Record<string, unknown>)
      && sameSubset(p.limits as unknown as Record<string, unknown>, s.limits as unknown as Record<string, unknown>)) return p.id;
  }
  return "custom";
}
/** 把预设的频率 + 上限写进设置（其他项不动）。
 *  R3：用合并而不是整体替换——预设里没有的键（如关注设置）要保留下来，
 *  否则一切预设就会把每天关注上限 / 优先关注官方账号悄悄清掉。 */
export function applyFrequencyPreset(s: PersonaSettings, id: FrequencyPresetId): PersonaSettings {
  const p = FREQUENCY_PRESETS.find((x) => x.id === id);
  if (!p) return s;
  return { ...s, defaults: { ...s.defaults, ...p.defaults }, limits: { ...s.limits, ...p.limits } };
}

/** 间隔的实际随机范围：服务端 jitter 是平均值 ×(0.5–1.5)，即 ±50%。没填（老服务端没给）时返回空。 */
export function intervalRangeText(minutes: number | null | undefined): string {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "";
  return `${m} 分钟 → 实际 ${Math.round(m * 0.5)}–${Math.round(m * 1.5)} 分钟随机`;
}
/** 按当前设置估算每天的量：发帖数 ≈ 1440 / 发帖间隔，评论数 ≈ 1440 / 评论间隔，动作数 ≈ 1440 / 动作间隔
 *  （安静时段会更少；浏览/点赞/收藏/转帖/投票/参加活动不调 AI，只有发帖/评论/回复会调 AI）。
 *  老服务端没给评论间隔时不显示评论数，文案和以前一样。 */
export function dailyBudgetText(s: PersonaSettings): string {
  const posts = s.defaults.postIntervalMinutes > 0 ? Math.round(1440 / s.defaults.postIntervalMinutes) : 0;
  const acts = s.defaults.actionIntervalMinutes > 0 ? Math.round(1440 / s.defaults.actionIntervalMinutes) : 0;
  const n = Math.max(0, Math.round(s.targetCount) || 0);
  const comments = s.defaults.commentIntervalMinutes ? Math.round(1440 / s.defaults.commentIntervalMinutes) : 0;
  const commentPart = comments > 0 ? `、评论约 ${comments} 条` : "";
  return `约每天每账号发 ${posts} 条${commentPart}、做 ${acts} 次动作；${n} 个账号合计约每天 ${posts * n} 条帖子`;
}

const RATE_LIMIT_LABEL: [PersonaDefaultNumberKey, string][] = [
  ["likeRate", "点赞概率"], ["favoriteRate", "收藏概率"], ["repostRate", "转帖概率"],
  ["commentRate", "评论概率"], ["replyToUsersRate", "回复真人概率"], ["voteRate", "投票概率"],
];
/** 校验整份设置，返回中文原因列表（空 = 通过）。
 *  传 orig 时，只校验相对 orig 改过的字段——已存的老值（如默认发帖间隔 480 分钟）
 *  超出新上限时不拦着，只改别的项也能保存。 */
export function validatePersonaSettings(next: PersonaSettings, orig?: PersonaSettings): string[] {
  const errs: string[] = [];
  const changed = (a: unknown, b: unknown) => !orig || JSON.stringify(a) !== JSON.stringify(b);
  const chk = (label: string, v: number, min: number, max: number, was: unknown, now: unknown) => {
    if (!changed(was, now)) return;
    if (!Number.isFinite(v) || !Number.isInteger(v) || v < min || v > max) errs.push(`${label}请填 ${min} 到 ${max} 之间`);
  };
  const d = next.defaults, o = orig?.defaults;
  chk("发帖间隔", d.postIntervalMinutes, 5, 120, o?.postIntervalMinutes, d.postIntervalMinutes);
  chk("动作间隔", d.actionIntervalMinutes, 1, 60, o?.actionIntervalMinutes, d.actionIntervalMinutes);
  chk("每天加入小组", d.groupJoinPerDay, 0, 100, o?.groupJoinPerDay, d.groupJoinPerDay);
  chk("每天小组发言", d.groupPostPerDay, 0, 500, o?.groupPostPerDay, d.groupPostPerDay);
  // R2-9：转帖间隔 / 每天转帖上限只在本次改了、且新服务端给了值时才校验（老服务端没这字段时不拦）。
  if (d.repostIntervalMinutes !== undefined) chk("转帖间隔", d.repostIntervalMinutes, 5, 1440, o?.repostIntervalMinutes, d.repostIntervalMinutes);
  // R2-11：评论间隔同上（老服务端没这字段时不拦）。
  if (d.commentIntervalMinutes !== undefined) chk("评论间隔", d.commentIntervalMinutes, 1, 60, o?.commentIntervalMinutes, d.commentIntervalMinutes);
  // fix11：每天投票/参加上限同上（老服务端没这字段时不拦）。
  if (d.maxVotesPerDay !== undefined) chk("每天投票/参加上限", d.maxVotesPerDay, 0, 50, o?.maxVotesPerDay, d.maxVotesPerDay);
  for (const [k, label] of RATE_LIMIT_LABEL) {
    if (!changed(o?.[k], d[k])) continue;
    const v = d[k];
    if (v === undefined) continue;
    if (!Number.isFinite(v) || v < 0 || v > 1) errs.push(`${label}请填 0% 到 100% 之间`);
  }
  const l = next.limits, lo = orig?.limits;
  chk("每轮动作", l.maxActionsPerTick, 1, 50, lo?.maxActionsPerTick, l.maxActionsPerTick);
  chk("AI 并发", l.aiConcurrency, 1, 2, lo?.aiConcurrency, l.aiConcurrency);
  chk("每帖 AI 评论", l.maxAiCommentsPerPost, 0, 5, lo?.maxAiCommentsPerPost, l.maxAiCommentsPerPost);
  if (l.maxRepostsPerDay !== undefined) chk("每天转帖上限", l.maxRepostsPerDay, 0, 100, lo?.maxRepostsPerDay, l.maxRepostsPerDay);
  // R2-11：评论并发 / 每轮评论上限同上。
  if (l.commentConcurrency !== undefined) chk("评论并发", l.commentConcurrency, 1, 10, lo?.commentConcurrency, l.commentConcurrency);
  if (l.maxCommentsPerTick !== undefined) chk("每轮评论", l.maxCommentsPerTick, 1, 100, lo?.maxCommentsPerTick, l.maxCommentsPerTick);
  // R3：每天关注上限（0 = 关掉 AI 关注）；只在本次改了、且新服务端给了值时才校验。
  if (l.maxFollowsPerDay !== undefined) chk("每天关注上限", l.maxFollowsPerDay, 0, 50, lo?.maxFollowsPerDay, l.maxFollowsPerDay);
  const h = next.activeHours, ho = orig?.activeHours;
  chk("安静开始时间", h.quietStart, 0, 23, ho?.quietStart, h.quietStart);
  chk("安静结束时间", h.quietEnd, 0, 24, ho?.quietEnd, h.quietEnd);
  if (changed(ho?.quietFactor, h.quietFactor) && (!Number.isFinite(h.quietFactor) || h.quietFactor < 0 || h.quietFactor > 1)) {
    errs.push("安静时段活跃度请填 0% 到 100% 之间");
  }
  return errs;
}
/** 某个值是否超出了新上限（老值沿用时给提示用）。 */
export function outOfRangeHint(key: string, v: number): string {
  const lim = PERSONA_SETTING_LIMITS[key];
  if (!lim) return "";
  if (!Number.isFinite(v) || v < lim.min || v > lim.max) return `当前 ${v} 超出新上限（${lim.min}–${lim.max}），下次改频率时请改到范围内；不改也能继续用。`;
  return "";
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 只取改过的字段（§8.1 第 2 条：只传要改的字段）。嵌套对象只传改过的子字段。 */
export function diffSettings(orig: PersonaSettings, next: PersonaSettings): Partial<Record<keyof PersonaSettings, unknown>> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(next) as (keyof PersonaSettings)[]) {
    const a = orig[k] as unknown, b = next[k] as unknown;
    if (same(a, b)) continue;
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      const sub: Record<string, unknown> = {};
      for (const sk of Object.keys(b as object)) {
        const av = (a as Record<string, unknown>)[sk], bv = (b as Record<string, unknown>)[sk];
        if (!same(av, bv)) sub[sk] = bv;
      }
      if (Object.keys(sub).length) out[k] = sub;
    } else out[k] = b;
  }
  return out as Partial<Record<keyof PersonaSettings, unknown>>;
}

/** 账号单独频率：只保留填了的数字字段；全空返回 null（= 用默认） */
export function cleanOverrides(o: Partial<Record<keyof PersonaDefaults, number | boolean | null | undefined>>): Partial<PersonaDefaults> | null {
  const out: Partial<Record<PersonaDefaultNumberKey, number>> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === "number" && Number.isFinite(v)) out[k as PersonaDefaultNumberKey] = v;
  return Object.keys(out).length ? out : null;
}

/** 兴趣 / 分类文字 → 数组（逗号、顿号、空格分隔，去重） */
export function parseTags(s: string): string[] {
  return [...new Set(String(s).split(/[\s,，、;；]+/).map((x) => x.trim()).filter(Boolean))];
}

/** 进度：创建中 */
export function creatingText(st: PersonaStatus, target: number): string {
  const a = st.accounts || { active: 0, paused: 0, retired: 0, creating: 0 };
  const have = (a.active || 0) + (a.paused || 0);
  if (a.creating > 0) return `正在创建 ${a.creating} 个（已有 ${have} / 目标 ${target}）`;
  return have >= target ? `已就绪 ${have} / ${target}` : `${have} / ${target}`;
}

export const BAD_FEED_TEXT = "抓不到这个来源";
export function sourceErrorText(code: string | undefined, msg: string): string {
  if (code === "BAD_FEED") return `${BAD_FEED_TEXT}：${msg || "请检查网址"}`;
  return msg;
}

// ---- 数据调整（§8.2）
export type Quad = { views: number; likes: number; saves: number; reposts: number };
export const STAT_KEYS = ["views", "likes", "saves", "reposts"] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export const STAT_LABEL: Record<StatKey, string> = { views: "阅读", likes: "点赞", saves: "收藏", reposts: "转帖" };
export type StatPostV2 = {
  id: string; text: string; createdAt: number; author: { id: number; username: string; displayName: string } | null;
  real: Quad; ai: Quad; adj: Quad; shown: Quad;
  /** 服务器返回了新结构（有 ai / shown 四项）；false = 旧服务器，按「填显示值」保存 */
  v2: boolean;
} & PostMeta;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const quad = (o: unknown): Quad => {
  const r = (o && typeof o === "object" ? o : {}) as Record<string, unknown>;
  return { views: num(r.views), likes: num(r.likes), saves: num(r.saves), reposts: num(r.reposts) };
};
/** 兼容新旧返回体：旧服务器没有 ai，也没有 reposts。 */
export function normalizeStatPost(raw: Record<string, unknown>): StatPostV2 {
  const v2 = !!raw.ai && typeof raw.ai === "object";
  const real = quad(raw.real), adj = quad(raw.adj), ai = quad(raw.ai);
  const shown = raw.shown ? quad(raw.shown) : { views: real.views + adj.views, likes: real.likes + adj.likes, saves: real.saves + adj.saves, reposts: real.reposts + adj.reposts };
  return {
    id: String(raw.id ?? ""), text: String(raw.text ?? ""), createdAt: num(raw.createdAt),
    author: (raw.author as StatPostV2["author"]) || null, real, ai, adj, shown, v2, ...readPostMeta(raw),
  };
}
/** 调整量输入（允许负数，例如 -5）；非法返回 null */
export function parseAdj(s: string): number | null {
  const t = String(s).trim().replace(/^＋/, "+").replace(/^[－—]/, "-");
  if (t === "" || t === "-" || t === "+") return 0;
  if (!/^[+-]?\d{1,9}$/.test(t)) return null;
  return Number(t);
}
/** 新服务器：保存 {adj:{…}}，只传改过的项。 */
export function adjBody(p: StatPostV2, input: Record<StatKey, string>): { adj: Partial<Quad> } | null {
  const adj: Partial<Quad> = {};
  for (const k of STAT_KEYS) {
    const v = parseAdj(input[k]);
    if (v === null) return null;
    if (v !== p.adj[k]) adj[k] = v;
  }
  return { adj };
}
/** 调整后预览：真人 + AI + 调整（显示值最小 0） */
export const previewShown = (p: StatPostV2, k: StatKey, adjText: string) => Math.max(0, p.real[k] + p.ai[k] + (parseAdj(adjText) ?? p.adj[k]));

// ---- 接口封装（§8.1）
type CallOpts = { method?: string; body?: unknown; params?: Record<string, string>; query?: Record<string, string | number | undefined>; timeoutMs?: number };
export type CallResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number; code?: string };
export type CallFn = <T>(name: string, opts?: CallOpts) => Promise<CallResult<T>>;

export function makePersonasApi(call: CallFn) {
  return {
    overview: () => call<PersonasOverview>("adminAiPersonas"),
    saveSettings: (patch: Partial<Record<keyof PersonaSettings, unknown>>) => call<PersonasOverview>("adminAiPersonasSettings", { body: patch }),
    accounts: (q: { status?: string; q?: string; cursor?: string | null; limit?: number }) =>
      call<{ accounts: PersonaAccount[]; nextCursor: string | null }>("adminAiPersonasAccounts", {
        query: { status: q.status || undefined, q: q.q || undefined, cursor: q.cursor || undefined, limit: q.limit ?? 50 },
      }),
    updateAccount: (userId: number, patch: Partial<{ status: string; displayName: string; interests: string[]; overrides: Partial<PersonaDefaults> | null; regenerateAvatar: boolean }>) =>
      call<{ account: PersonaAccount }>("adminAiPersonasAccount", { params: { userId: String(userId) }, body: patch }),
    retireAccount: (userId: number, hideContent: boolean) =>
      call<{ account: PersonaAccount; hiddenPosts: number }>("adminAiPersonasAccountRetire", { params: { userId: String(userId) }, body: { hideContent } }),
    stopAll: (opts: { hideContent: boolean; undoInteractions: boolean }) =>
      call<{ paused: number; hiddenPosts: number; removedInteractions: number }>("adminAiPersonasStopAll", { body: opts, timeoutMs: 60000 }),
    run: (kind: RunKind, userId: number | null = null) =>
      call<PersonasOverview & { result: { actions: RunAction[]; ran?: number; totalDue?: number } }>("adminAiPersonasRun", { body: { kind, userId }, timeoutMs: 120000 }),
    sources: () => call<{ sources: PersonaSource[] }>("adminAiPersonasSources"),
    addSource: (s: { name: string; url: string; category: string; lang: string }) => call<{ source: PersonaSource }>("adminAiPersonasSources", { body: s, timeoutMs: 30000 }),
    updateSource: (id: number, patch: Partial<{ enabled: boolean; name: string; category: string }>) =>
      call<{ source: PersonaSource }>("adminAiPersonasSource", { params: { id: String(id) }, body: patch }),
    deleteSource: (id: number) => call<{ deleted: number }>("adminAiPersonasSourceDelete", { params: { id: String(id) }, body: {} }),
    testSource: (id: number) =>
      call<{ ok: boolean; items: { title: string; url: string; publishedAt: number | null }[]; ms: number }>("adminAiPersonasSourceTest", { params: { id: String(id) }, body: {}, timeoutMs: 30000 }),
    log: (q: { kind?: string; userId?: string; before?: number | null; limit?: number }) =>
      call<{ log: PersonaLogRow[]; nextBefore?: number | null }>("adminAiPersonasLog", {
        query: { kind: q.kind || undefined, userId: q.userId || undefined, before: q.before || undefined, limit: q.limit ?? 100 },
      }),
    avatarStyles: () => call<{ styles: AvatarStyle[] }>("adminAiPersonasAvatarStyles"),
  };
}
export type PersonasApi = ReturnType<typeof makePersonasApi>;

/** 北京时间 MM-DD HH:mm */
export function fmtTime(t: number | null | undefined): string {
  if (!t) return "—";
  const d = new Date(t + 8 * 3600e3);
  return `${d.getUTCMonth() + 1}-${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
