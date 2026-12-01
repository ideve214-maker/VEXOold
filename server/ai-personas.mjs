// AI 官方内部账号（Cc）：一批公开标明身份的内部账号在社区里活动——浏览、点赞、收藏、转帖、评论、回复真人评论、
// 读新闻写自己的看法发帖、加入公开小组并在小组里聊天。
//
// ideve 定下的规则（全部在这里执行）：
// - 身份：users.badge='internal' 是唯一标记（简介不再写「官方内部账号」，不从简介暴露身份；
//   线上有 5 个 AI 账号的 badge 被改成了 authorized 或空，认身份要同时查 ai_personas 表）；头像是 DiceBear CC0 插画（AI 角标由用户端叠加）。
// - 不私聊任何人、不进群聊（conversations 表完全不碰）、不创建小组；只加入 visibility='public' 的小组，私密小组一律跳过。
// - 计数：AI 的浏览 / 点赞 / 收藏 / 转帖写进和真人一样的表，用户端显示 = 真人 + 数据调整 + AI。
//   AI 浏览按真实用户算，会消耗推流曝光（ideve 确认）；保留开关 countAiViewsForBoost（默认 true）。
// - 通知：AI 对真人做的每个动作（点赞、收藏、转帖、评论、回复）都按正常方式推送通知；浏览不推（真人浏览也不推）。
// - 模型：默认 glm-4.7-flash（免费）；设置里 model 留空 = 跟全站 /api/admin/ai/model。浏览 / 点赞 / 收藏 / 转帖 / 入组 / 投票 / 参加活动不调用 AI。
// - AI 内容只过屏蔽词，不走 AI 审查。
// - 账号数量不设上限；每轮最多处理 maxActionsPerTick 个账号，只是控制服务器负担，可在管理端调大。
//   账号总数以管理端「账号数量」（目标数）为准，不写死、不假设总数。
// - 两条通道（2.1.4）：AI 通道只做要调 AI 的动作（发帖 / 评论 / 回复 / 小组发言），按频率设置跑；
//   其中发帖慢（发帖间隔）、评论 / 回复快（自己的评论间隔 + 评论并发，走评论专用接口 bot_comment）；
//   快速通道只做不调 AI 的动作（浏览 / 点赞 / 收藏 / 转帖 / 入组 / 关注 / 投票 / 参加活动），每 fastIntervalSeconds 秒一轮持续跑，
//   两条通道各有自己的定时器、互不等待，AI 慢了 / 失败重试时快速通道照常跑。手动「跑一轮」只是测试触发。
// 对现有代码的所有调用都经过 ai-personas-adapter.mjs。
import {readFileSync} from 'node:fs';
import {ApiError} from './errors.mjs';
import {letterAvatarData, letterOf, colorOf} from './import-feed.mjs';
import {createPersonaAdapter} from './ai-personas-adapter.mjs';
import {createPersonaFeeds, PERSONA_CATEGORIES, CATEGORY_LABEL, postCategoryOf, postMessages, commentMessages, groupMessages,
  parseAiText, scrubAiText, overlapRatio, MAX_OVERLAP, composePost, COMMENT_MAX} from './ai-personas-feeds.mjs';
import {avatarJpeg, avatarStylesWithPreview, isAvatarStyle, DEFAULT_AVATAR_STYLES} from './ai-personas-avatar.mjs';
import {uniqueDisplayName, assertDisplayNameAvailable, personaBio} from './ai-personas-names.mjs';
import {temperatureFor} from './ai-model.mjs';

export const PERSONA_BADGE = 'internal';
export const PERSONA_MODEL = 'glm-4.7-flash';
export const SETTINGS_KEY = 'personas.settings';
export const CREATE_BATCH = 20;
// fix12：候选帖抽样上限。browseCand / actCand 先随机抽这么多个候选 id，再只对
// 它们做 NOT EXISTS 查重（旧写法对 48 小时内全部候选帖逐条查重再全量排序，
// 冷缓存时单次调用约 0.6s，快速通道每 5 秒 50 个账号轮着调，直接堵死事件循环）。
// fix14：抽样本来也用 ORDER BY RANDOM() LIMIT 200——要对 48 小时内全部候选帖
// （~2.4 万条）逐条算随机数再全量排序，每动作一次，磁盘直接打满（98% 利用率，
// 登录排队 10 秒以上超时）；现改成 rowid 探针抽样（见 samplePostIds），只读命中的行。
export const CAND_SAMPLE = 200;
export const AVATAR_ROUTE_RE = /^\/api\/admin\/ai\/personas\/accounts\/(\d+)\/avatar$/;
export const avatarPathOf = userId => `/api/admin/ai/personas/accounts/${userId}/avatar`;
const KINDS = ['browse', 'like', 'favorite', 'repost', 'vote', 'join_activity', 'comment', 'reply', 'post', 'join_group', 'group_post', 'follow'];
const ONCE_KINDS = new Set(['browse', 'like', 'favorite', 'repost', 'join_group']);

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: false,
  targetCount: 0,
  model: PERSONA_MODEL,
  activeHours: {quietStart: 1, quietEnd: 7, quietFactor: 0.1},
  defaults: {postIntervalMinutes: 480, actionIntervalMinutes: 15, likeRate: 0.35, favoriteRate: 0.08, repostRate: 0.02,
    commentRate: 0.06, replyToUsersRate: 0.7, groupJoinPerDay: 1, groupPostPerDay: 2, repostIntervalMinutes: 60, commentIntervalMinutes: 5, followOfficialFirst: true,
    voteRate: 0.3, maxVotesPerDay: 5},
  categories: ['news', 'politics', 'sports', 'economy'],
  limits: {maxActionsPerTick: 60, aiConcurrency: 2, maxAiCommentsPerPost: 3, maxRepostsPerDay: 3, maxFollowsPerDay: 5,
    commentConcurrency: 3, maxCommentsPerTick: 20},
  avatarStyles: [...DEFAULT_AVATAR_STYLES],
  countAiViewsForBoost: true,
  feedRefreshMinutes: 5,
  // 快速通道：每 fastIntervalSeconds 秒一轮，每轮最多 fastBatch 个账号（按 user_id 轮换，账号总数按管理端目标数来，不写死）
  fastIntervalSeconds: 5, fastBatch: 50,
});
const RATE_KEYS = ['likeRate', 'favoriteRate', 'repostRate', 'commentRate', 'replyToUsersRate', 'voteRate'];
const NUM_KEYS = ['postIntervalMinutes', 'actionIntervalMinutes', 'groupJoinPerDay', 'groupPostPerDay'];

/** Bug 8（2.1.3）：频率与上限的硬范围。以前超出范围的值被悄悄截断（例如发帖间隔
 *  填 999999999，服务端默默存成 43200），管理员根本不知道没生效。
 *  现超出范围直接 400 + 中文原因，管理端在保存前先拦截。
 *  注意：只校验这次提交的字段；已存的老值（如默认发帖间隔 480 分钟、每轮 60 个）
 *  超出新上限时继续沿用，直到管理员下次改它——不悄悄改现有行为。 */
export const PERSONA_SETTING_LIMITS = Object.freeze({
  postIntervalMinutes: {min: 5, max: 120, label: '发帖间隔'},
  actionIntervalMinutes: {min: 1, max: 60, label: '动作间隔'},
  repostIntervalMinutes: {min: 5, max: 1440, label: '转帖间隔'},
  groupJoinPerDay: {min: 0, max: 100, label: '每天加入小组'},
  groupPostPerDay: {min: 0, max: 500, label: '每天小组发言'},
  maxActionsPerTick: {min: 1, max: 50, label: '每轮动作'},
  aiConcurrency: {min: 1, max: 2, label: 'AI 并发'},
  maxAiCommentsPerPost: {min: 0, max: 5, label: '每帖 AI 评论'},
  maxRepostsPerDay: {min: 0, max: 100, label: '每天转帖上限'},
  commentIntervalMinutes: {min: 1, max: 60, label: '评论间隔'},
  commentConcurrency: {min: 1, max: 10, label: '评论并发'},
  maxCommentsPerTick: {min: 1, max: 100, label: '每轮评论'},
  maxFollowsPerDay: {min: 0, max: 50, label: '每天关注上限'},
  maxVotesPerDay: {min: 0, max: 50, label: '每天投票上限'},
  fastIntervalSeconds: {min: 1, max: 300, label: '快速通道间隔'},
  fastBatch: {min: 1, max: 1000, label: '快速通道每轮账号'},
  quietStart: {min: 0, max: 23, label: '安静开始时间'},
  quietEnd: {min: 0, max: 24, label: '安静结束时间'},
});
const RATE_LABELS = {likeRate: '点赞概率', favoriteRate: '收藏概率', repostRate: '转帖概率', commentRate: '评论概率', replyToUsersRate: '回复真人概率', voteRate: '投票概率', quietFactor: '安静时段活跃度'};
/** 整数设置：非整数或超出范围直接 400（不截断）。 */
export function checkPersonaIntSetting(key, v) {
  const lim = PERSONA_SETTING_LIMITS[key];
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new ApiError(400, 'BAD_SETTING', lim.label + '请填整数', {field: key});
  if (n < lim.min || n > lim.max) throw new ApiError(400, 'BAD_SETTING', `${lim.label}请填 ${lim.min} 到 ${lim.max} 之间`, {field: key});
  return n;
}
/** 0–1 概率：超出范围直接 400（不截断）。 */
export function checkPersonaRateSetting(key, v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new ApiError(400, 'BAD_SETTING', (RATE_LABELS[key] || '概率') + '请填 0% 到 100% 之间', {field: key});
  return n;
}

// 昵称：本地词库随机组合 + 查库查重（ai-personas-names.mjs），不调 AI。
const TONES = ['理性克制，喜欢摆事实', '轻松幽默，偶尔自嘲', '热情直接，爱提问题', '温和友善，喜欢鼓励别人', '冷静简洁，一针见血', '好奇心强，喜欢追问细节'];

const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const uniq = a => [...new Set(a)];

export function createAiPersonas(db, deps = {}) {
  const {now = Date.now, env = process.env, random = Math.random, sleep: sleepImpl = ms => new Promise(r => setTimeout(r, ms))} = deps;
  const adapter = deps.adapter || createPersonaAdapter({...deps, db, now});
  const feeds = deps.feeds || createPersonaFeeds(db, {now, random, fetchImpl: deps.feedFetch || globalThis.fetch});
  feeds.seed();
  const avatarGen = deps.avatarJpeg || avatarJpeg;

  const q = {
    getSet: db.prepare('SELECT value FROM admin_ai_settings WHERE key=?'),
    setSet: db.prepare(`INSERT INTO admin_ai_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`),
    persona: db.prepare('SELECT * FROM ai_personas WHERE user_id=?'),
    insP: db.prepare('INSERT INTO ai_personas(user_id,status,persona,avatar_style,avatar_seed,next_at,next_post_at,next_comment_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)'),
    countBy: db.prepare('SELECT status, COUNT(*) n FROM ai_personas GROUP BY status'),
    live: db.prepare("SELECT * FROM ai_personas WHERE status IN ('active','paused') ORDER BY created_at DESC, user_id DESC"),
    due: db.prepare("SELECT * FROM ai_personas WHERE status='active' AND next_at<=? ORDER BY next_at LIMIT ?"),
    setNext: db.prepare('UPDATE ai_personas SET next_at=?, last_action_at=? WHERE user_id=?'),
    setNextPost: db.prepare('UPDATE ai_personas SET next_post_at=? WHERE user_id=?'),
    // 评论/回复单独排期（R2-11）：按 next_comment_at 取到期的账号；成功失败都往后推一个评论间隔
    dueComments: db.prepare("SELECT * FROM ai_personas WHERE status='active' AND next_comment_at<=? ORDER BY next_comment_at LIMIT ?"),
    setNextComment: db.prepare('UPDATE ai_personas SET next_comment_at=? WHERE user_id=?'),
    setReplied: db.prepare('UPDATE ai_personas SET replied_until=? WHERE user_id=?'),
    setStatus: db.prepare('UPDATE ai_personas SET status=?, retired_at=? WHERE user_id=?'),
    setPersona: db.prepare('UPDATE ai_personas SET persona=?, overrides=? WHERE user_id=?'),
    setAvatar: db.prepare('UPDATE ai_personas SET avatar_style=?, avatar_seed=? WHERE user_id=?'),
    pauseAll: db.prepare("UPDATE ai_personas SET status='paused' WHERE status='active'"),
    retiredList: db.prepare("SELECT * FROM ai_personas WHERE status='retired' ORDER BY retired_at DESC, user_id DESC"),
    allIds: db.prepare('SELECT user_id FROM ai_personas'),
    // 快速通道轮换用：全部活跃账号的 id（按 user_id 排，账号总数按管理端目标数来，不写死）
    activeIds: db.prepare("SELECT user_id FROM ai_personas WHERE status='active' ORDER BY user_id"),
    insAct: db.prepare('INSERT OR IGNORE INTO ai_persona_actions(user_id,kind,target,ref_id,ok,error,model,tokens,at) VALUES(?,?,?,?,?,?,?,?,?)'),
    didOnce: db.prepare('SELECT 1 FROM ai_persona_actions WHERE user_id=? AND kind=? AND target=? AND ok=1'),
    todayKinds: db.prepare('SELECT kind, ok, COUNT(*) n, SUM(CASE WHEN model IS NOT NULL THEN 1 ELSE 0 END) ai, COALESCE(SUM(tokens),0) tk FROM ai_persona_actions WHERE at>=? GROUP BY kind, ok'),
    userCounts: db.prepare("SELECT kind, COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND ok=1 GROUP BY kind"),
    profileOf: db.prepare('SELECT p.display_name, p.bio, p.avatar_image, u.username FROM users u LEFT JOIN profiles p ON p.user_id=u.id WHERE u.id=?'),
    // 浏览候选：48 小时内、公开、未删未隐藏、不是自己发的、自己还没看过；真人发的优先。
    // fix14：候选 id 改由 samplePostIds 用 rowid 探针抽（见下），外层查重与
    // 真人优先的排序保持不变；抽不到（已看完）本轮返回空，下轮重新抽。
    // rowid 上下界（posts 是 rowid 表，id 是 TEXT 主键，rowid 仍连续递增）：
    postRowidRange: db.prepare('SELECT MIN(rowid) AS lo, MAX(rowid) AS hi FROM posts'),
    // 探针：从随机起点往后取最多 16 行（只有 rowid 条件，必走 rowid 索引，不扫表；
    // 注意：探针里不能带 deleted_at / created_at 等过滤条件，否则优化器会改走
    // idx_posts_feed 全窗口扫描再临时排序——线上实测验证过。过滤条件在 JS 里判，
    // 见 samplePostIds）。一次取 16 行是为摊薄单次调用开销（单行探针每动作
    // 约 800 次调用、20ms，窗口版约 25 次调用、2ms；窗口小，抽样不扎堆）。
    probeWindow: db.prepare('SELECT rowid, id, deleted_at, admin_hidden, audience, created_at, author_id FROM posts WHERE rowid>=? ORDER BY rowid LIMIT 16'),
    // fix14b：查重单点查（pickBrowseCand/pickActCand 逐个候选懒查用，见下）。
    // 不要在外层 SQL 里对 200 个候选逐个做 NOT EXISTS：post_views 160 万行、
    // ai_persona_actions 250 万行，索引都不在缓存里，每动作 200 次点查读盘
    // 约 7MB/s，磁盘打满、健康检查排队 10~19 秒；懒查通常 1~2 次就命中。
    hasViewed: db.prepare('SELECT 1 FROM post_views WHERE post_id=? AND user_id=? LIMIT 1'),
    // fix14c：didOnce 的覆盖 kind 版。原来的 didOnce（user_id + kind + target + ok=1，
    // kind 是参数）优化器不走 idx_aipa_once 点查——因为 kind 是参数，优化器证不出
    // 部分索引的 kind IN (...) 前提，改走 idx_aipa_target (target, kind) 范围扫，
    // 且该索引不含 user_id/ok，每条匹配行还要回表查一次；热门帖 258 个赞时一次
    // didOnce 要 240ms（线上实测）。补上 kind IN (...) 后优化器能证出前提，
    // 走 idx_aipa_once (user_id, kind, target) 点查（覆盖索引，不回表），热门帖
    // 0.006~0.009s。只对部分索引覆盖的 kind 用（见 DID_ONCE_COVERED），其余 kind
    // （comment/vote/join_activity 等不在部分索引里）仍用原来的 didOnce。
    didOnceCovered: db.prepare("SELECT 1 FROM ai_persona_actions WHERE user_id=? AND kind=? AND target=? AND ok=1 AND kind IN ('browse','like','favorite','repost','join_group')"),
    aiCommentsOn: db.prepare('SELECT COUNT(*) n FROM post_comments c WHERE c.post_id=? AND c.deleted_at IS NULL AND c.author_id IN (SELECT user_id FROM ai_personas)'),
    commentedAuthor: db.prepare(`SELECT 1 FROM ai_persona_actions a JOIN posts p ON a.target='post:'||p.id
      WHERE a.user_id=? AND a.kind='comment' AND a.ok=1 AND a.at>=? AND p.author_id=? LIMIT 1`),
    recentComments: db.prepare('SELECT text FROM post_comments WHERE post_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 5'),
    // 真人在我的帖子下的新评论（有文字、还没被我回复过）
    pendingReplies: db.prepare(`SELECT c.* FROM post_comments c JOIN posts p ON p.id=c.post_id
      WHERE p.author_id=? AND p.deleted_at IS NULL AND c.deleted_at IS NULL AND c.created_at>?
        AND c.author_id NOT IN (SELECT user_id FROM ai_personas) AND c.source IS NULL AND TRIM(c.text)<>''
        AND NOT EXISTS (SELECT 1 FROM post_comments r WHERE r.parent_id=c.id AND r.author_id=?)
      ORDER BY c.created_at ASC LIMIT 5`),
    postById: db.prepare('SELECT * FROM posts WHERE id=?'),
    joinCand: db.prepare(`SELECT c.* FROM communities c
      WHERE c.visibility='public' AND c.deleted_at IS NULL AND c.taken_down_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM community_members m WHERE m.community_id=c.id AND m.user_id=?)
      ORDER BY RANDOM() LIMIT 1`),
    myGroups: db.prepare(`SELECT c.* FROM communities c JOIN community_members m ON m.community_id=c.id
      WHERE m.user_id=? AND m.status='active' AND c.visibility='public' AND c.deleted_at IS NULL AND c.taken_down_at IS NULL
        AND (m.muted_until IS NULL OR m.muted_until<=?)
      ORDER BY RANDOM() LIMIT 1`),
    textChannel: db.prepare("SELECT * FROM community_channels WHERE community_id=? AND kind='text' AND deleted_at IS NULL ORDER BY is_default DESC, RANDOM() LIMIT 1"),
    channelRecent: db.prepare('SELECT author_id, text FROM community_messages WHERE channel_id=? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 10'),
    // 管理端指定动作（如「手动点赞」）时：看过的帖子也可以，只排除已经做过这个动作的。
    // fix14：和 browseCand 一样，候选 id 由 samplePostIds 用 rowid 探针抽（见下）。
    myPosts: db.prepare('SELECT id FROM posts WHERE author_id=? AND deleted_at IS NULL'),
    // 转帖节流（R2-9a）：上次转帖时间、今天已转帖条数（ai_persona_actions 日志）。
    lastRepostAt: db.prepare("SELECT MAX(at) m FROM ai_persona_actions WHERE user_id=? AND kind='repost' AND ok=1"),
    repostsTodayCount: db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='repost' AND ok=1 AND at>=?"),
    // 投票 / 参加活动（fix11）：帖子上的投票与活动按 post_id 现查；两个动作共用一个每天上限
    // （votesToday 同时数 vote 和 join_activity，管理端只设 maxVotesPerDay 一个数）。
    // pollByPost 多取 author_id / community_id，供 followers / community 权限预检用；
    // activityByPost 的「未取消」即 deleted_at IS NULL（activities 表没有单独的取消列）。
    pollByPost: db.prepare('SELECT id, question, allow_multiple, vote_perm, closes_at, author_id, community_id FROM polls WHERE post_id=? AND deleted_at IS NULL ORDER BY created_at LIMIT 1'),
    pollOpts: db.prepare('SELECT id FROM poll_options WHERE poll_id=? ORDER BY position, id'),
    alreadyVoted: db.prepare('SELECT 1 FROM poll_votes WHERE poll_id=? AND user_id=? LIMIT 1'),
    activityByPost: db.prepare('SELECT id, cap, starts_at, ends_at FROM activities WHERE post_id=? AND deleted_at IS NULL ORDER BY created_at LIMIT 1'),
    alreadyJoined: db.prepare('SELECT 1 FROM activity_signups WHERE activity_id=? AND user_id=? AND cancelled_at IS NULL LIMIT 1'),
    activityCount: db.prepare('SELECT COUNT(*) n FROM activity_signups WHERE activity_id=? AND cancelled_at IS NULL'),
    votesToday: db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind IN ('vote','join_activity') AND ok=1 AND at>=?"),
    isCommunityMember: db.prepare(`SELECT 1 FROM community_members m JOIN communities c ON c.id=m.community_id AND c.deleted_at IS NULL AND c.taken_down_at IS NULL
      WHERE m.community_id=? AND m.user_id=? AND m.status='active' LIMIT 1`),
    // 关注（fix5）：今天已关注条数；是否已关注；关注候选——官方账号优先（badge='official' 的真人账号），
    // 再是其他 AI 账号；都排除自己、已关注的、已停用的账号。
    followsTodayCount: db.prepare("SELECT COUNT(*) n FROM ai_persona_actions WHERE user_id=? AND kind='follow' AND ok=1 AND at>=?"),
    hasFollow: db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=?'),
    officialCand: db.prepare(`SELECT u.id FROM users u
      WHERE u.badge='official' AND u.status='active' AND u.deleted_at IS NULL AND u.id<>?
        AND NOT EXISTS (SELECT 1 FROM ai_personas a WHERE a.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followee_id=u.id)
      ORDER BY RANDOM() LIMIT 1`),
    aiCand: db.prepare(`SELECT a.user_id AS id FROM ai_personas a JOIN users u ON u.id=a.user_id
      WHERE a.status='active' AND u.status='active' AND u.deleted_at IS NULL AND a.user_id<>?
        AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followee_id=a.user_id)
      ORDER BY RANDOM() LIMIT 1`),
  };
  const hasMuted = (() => { try { db.prepare('SELECT muted_until FROM community_members LIMIT 1').get(); return true; } catch { return false; } })();
  if (!hasMuted) q.myGroups = db.prepare(`SELECT c.* FROM communities c JOIN community_members m ON m.community_id=c.id
      WHERE m.user_id=? AND m.status='active' AND c.visibility='public' AND c.deleted_at IS NULL AND c.taken_down_at IS NULL AND ?>=0 ORDER BY RANDOM() LIMIT 1`);

  // fix14：候选帖随机抽样（rowid 探针，替代 ORDER BY RANDOM() 全表扫）。
  // 旧写法每动作都要对 48 小时窗口（~2.4 万条帖）逐条算随机数再全量排序，
  // 快速通道每 5 秒 50 个账号轮着调，2GB 机器磁盘直接打满（98% 利用率，登录超时）。
  // 新写法：先取 rowid 上下界（O(1)，走 rowid 索引），再随机取起点、往后取一小窗
  // （16 行）帖子，过滤后去重收集；探针数与总行读取数都有界（见下），
  // 去重后最多 CAND_SAMPLE 个。
  // 采样是近似均匀（起点均匀、行后空洞越大权重略高，帖子 rowid 连续时可忽略），
  // 对“随机挑一篇帖子浏览/点赞”这个用途足够；过滤条件与旧写法完全一致。
  // 探针 SQL 里故意不带过滤条件：线上实测，带上 deleted_at / created_at 后优化器
  // 会改走 idx_posts_feed 全窗口扫描再临时排序（和旧写法一样慢）；只有纯 rowid
  // 查询才稳定走 INTEGER PRIMARY KEY。过滤改在 JS 里判（下面循环内）。
  // 一次取 16 行是为摊薄单次调用开销（单行探针每动作约 800 次调用、20ms，
  // 窗口版约 25 次调用、2ms；窗口小，抽样不扎堆）。
  // 注意抽样用 Math.random() 而不用注入的 random()：测试里 random 被 stub 成常量，
  // 探针会坍缩到同一点；抽样本来就要真随机，和原来 SQL 的 RANDOM() 一个性质。
  // （文件里其余 ORDER BY RANDOM() 都已过一遍：外层挑 1 条只对 ≤200 个候选排序；
  // joinCand 扫 5 个小组、myGroups 是本人的组、textChannel ≤13 个频道、
  // officialCand 只有 2 个官方号、aiCand 虽扫 1 万个 AI 账号但关注有 5 次/天上限
  // 且 25% 概率门，频率很低——都不在热路径上，保持原样。）
  function samplePostIds(since, excludeAuthor, limit = CAND_SAMPLE) {
    const range = q.postRowidRange.get();
    if (!range || range.lo == null || range.hi == null) return [];
    const span = range.hi - range.lo + 1;
    const ids = new Set();
    // 总行读取预算：窗口稀疏时探针会读很多行，预算封顶避免逐行扫全表。
    let budget = limit * 10;
    const maxProbes = limit * 3;
    for (let i = 0; i < maxProbes && ids.size < limit && budget > 0; i++) {
      const start = range.lo + Math.floor(Math.random() * span);
      const rows = q.probeWindow.all(start);
      for (const row of rows) {
        if (budget-- <= 0) break;
        if (row.deleted_at != null) continue;
        if (row.admin_hidden) continue;
        if ((row.audience ?? 'public') !== 'public') continue;
        if (row.created_at < since) continue;
        if (row.author_id === excludeAuthor) continue;
        ids.add(row.id);
        if (ids.size >= limit) break;
      }
    }
    return [...ids];
  }

  // fix14c：单次动作去重查。idx_aipa_once 是部分唯一索引
  // (user_id, kind, target) WHERE kind IN ('browse','like','favorite','repost','join_group') AND ok=1，
  // 覆盖的 kind 走它点查（见 q.didOnceCovered），其余 kind（comment/vote/join_activity…）
  // 不在部分索引里，仍走原来的 didOnce（idx_aipa_target 范围扫）——不能对它们用
  // didOnceCovered，否则查不到已做过的动作，会重复做。
  const DID_ONCE_COVERED = new Set(['browse', 'like', 'favorite', 'repost', 'join_group']);
  function didOnce(userId, kind, target) {
    return !!(DID_ONCE_COVERED.has(kind) ? q.didOnceCovered.get(userId, kind, target) : q.didOnce.get(userId, kind, target));
  }

  // 浏览候选：从抽样里挑一篇自己还没看过的，真人发的优先。
  // fix14b：先在 SQL 里只排好序（真人优先、组内随机），再逐个懒查是否看过——
  // 不要在 SQL 里对 200 个候选逐个做 NOT EXISTS：post_views 160 万行，
  // 索引不在 2GB 机器的缓存里，每动作 200 次点查读盘约 7MB/s，磁盘打满、
  // 健康检查排队 10~19 秒（fix14 只修了内层抽样，外层查重仍是瓶颈）。
  // 账号一般只看过 48 小时内帖子的一小部分，第 1~2 个候选通常就是没看过的，
  // 懒查只需 1~2 次点查；最坏（全看过）才查满 200 次，和原来一样，语义不变。
  function pickBrowseCand(since, userId) {
    const ids = samplePostIds(since, userId);
    if (!ids.length) return undefined;
    const placeholders = ids.map(() => '?').join(',');
    const ordered = db.prepare(`SELECT p.id FROM posts p
      WHERE p.id IN (${placeholders})
      ORDER BY (p.author_id IN (SELECT user_id FROM ai_personas)) ASC, RANDOM()`).all(...ids);
    for (const row of ordered) {
      if (!q.hasViewed.get(row.id, userId)) return q.postById.get(row.id);
    }
    return undefined;
  }

  // 指定动作候选：从抽样里挑一篇自己还没做过这个动作的，真人发的优先。
  // fix14b：同 pickBrowseCand，查重改懒查（didOnce 就是原来的 NOT EXISTS 条件，
  // user_id + kind + target='post:'+id + ok=1，走 idx_aipa_once 点查）。
  function pickActCand(since, userId, kind) {
    const ids = samplePostIds(since, userId);
    if (!ids.length) return undefined;
    const placeholders = ids.map(() => '?').join(',');
    const ordered = db.prepare(`SELECT p.id FROM posts p
      WHERE p.id IN (${placeholders})
      ORDER BY (p.author_id IN (SELECT user_id FROM ai_personas)) ASC, RANDOM()`).all(...ids);
    for (const row of ordered) {
      if (!didOnce(userId, kind, 'post:' + row.id)) return q.postById.get(row.id);
    }
    return undefined;
  }

  // ---------- 设置 ----------
  function settings() {
    let saved = {};
    try { const r = q.getSet.get(SETTINGS_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch { saved = {}; }
    const d = DEFAULT_SETTINGS;
    return {
      ...d, ...saved,
      activeHours: {...d.activeHours, ...(saved.activeHours || {})},
      defaults: {...d.defaults, ...(saved.defaults || {})},
      limits: {...d.limits, ...(saved.limits || {})},
      categories: Array.isArray(saved.categories) && saved.categories.length ? saved.categories : [...d.categories],
      avatarStyles: Array.isArray(saved.avatarStyles) && saved.avatarStyles.length ? saved.avatarStyles : [...d.avatarStyles],
    };
  }
  // 频率：只校验提交的字段，超出范围直接报错（不再悄悄截断）。
  // 账号单独频率（updateAccount 的 overrides）也走这里，同样校验。
  function cleanFreq(src, cur) {
    const out = {...cur};
    for (const k of RATE_KEYS) if (src[k] != null) out[k] = checkPersonaRateSetting(k, src[k]);
    if (src.postIntervalMinutes != null) out.postIntervalMinutes = checkPersonaIntSetting('postIntervalMinutes', src.postIntervalMinutes);
    if (src.actionIntervalMinutes != null) out.actionIntervalMinutes = checkPersonaIntSetting('actionIntervalMinutes', src.actionIntervalMinutes);
    if (src.repostIntervalMinutes != null) out.repostIntervalMinutes = checkPersonaIntSetting('repostIntervalMinutes', src.repostIntervalMinutes);
    if (src.commentIntervalMinutes != null) out.commentIntervalMinutes = checkPersonaIntSetting('commentIntervalMinutes', src.commentIntervalMinutes);
    if (src.groupJoinPerDay != null) out.groupJoinPerDay = checkPersonaIntSetting('groupJoinPerDay', src.groupJoinPerDay);
    if (src.groupPostPerDay != null) out.groupPostPerDay = checkPersonaIntSetting('groupPostPerDay', src.groupPostPerDay);
    if (src.maxVotesPerDay != null) out.maxVotesPerDay = checkPersonaIntSetting('maxVotesPerDay', src.maxVotesPerDay);
    return out;
  }
  function saveSettings(admin, body = {}, ip) {
    const cur = settings(), next = {...cur};
    if (body.enabled != null) next.enabled = !!body.enabled;
    if (body.targetCount != null) {
      const n = Number(body.targetCount);
      if (!Number.isSafeInteger(n) || n < 0) throw new ApiError(400, 'BAD_COUNT', '账号数量请填 0 或正整数');
      next.targetCount = n;   // 不设上限（ideve）
    }
    if (body.model != null) {
      const m = String(body.model).trim();
      if (m && (!/^[A-Za-z0-9][A-Za-z0-9._:/\-[\]]{0,79}$/.test(m) || /deepseek/i.test(m))) throw new ApiError(400, 'BAD_MODEL', '模型编码不正确');
      next.model = m;
    }
    if (body.activeHours) {
      const a = body.activeHours;
      next.activeHours = {
        quietStart: a.quietStart != null ? checkPersonaIntSetting('quietStart', a.quietStart) : cur.activeHours.quietStart,
        quietEnd: a.quietEnd != null ? checkPersonaIntSetting('quietEnd', a.quietEnd) : cur.activeHours.quietEnd,
        quietFactor: a.quietFactor != null ? checkPersonaRateSetting('quietFactor', a.quietFactor) : cur.activeHours.quietFactor,
      };
    }
    if (body.defaults) {
      next.defaults = cleanFreq(body.defaults, cur.defaults);
      if (body.defaults.followOfficialFirst != null) next.defaults.followOfficialFirst = !!body.defaults.followOfficialFirst;
    }
    if (body.categories != null) {
      const c = uniq((Array.isArray(body.categories) ? body.categories : []).map(String)).filter(x => PERSONA_CATEGORIES.includes(x));
      if (!c.length) throw new ApiError(400, 'BAD_CATEGORY', '至少选一个分类');
      next.categories = c;
    }
    if (body.limits) {
      const l = body.limits;
      next.limits = {
        maxActionsPerTick: l.maxActionsPerTick != null ? checkPersonaIntSetting('maxActionsPerTick', l.maxActionsPerTick) : cur.limits.maxActionsPerTick,
        aiConcurrency: l.aiConcurrency != null ? checkPersonaIntSetting('aiConcurrency', l.aiConcurrency) : cur.limits.aiConcurrency,
        maxAiCommentsPerPost: l.maxAiCommentsPerPost != null ? checkPersonaIntSetting('maxAiCommentsPerPost', l.maxAiCommentsPerPost) : cur.limits.maxAiCommentsPerPost,
        maxRepostsPerDay: l.maxRepostsPerDay != null ? checkPersonaIntSetting('maxRepostsPerDay', l.maxRepostsPerDay) : cur.limits.maxRepostsPerDay,
        commentConcurrency: l.commentConcurrency != null ? checkPersonaIntSetting('commentConcurrency', l.commentConcurrency) : cur.limits.commentConcurrency,
        maxCommentsPerTick: l.maxCommentsPerTick != null ? checkPersonaIntSetting('maxCommentsPerTick', l.maxCommentsPerTick) : cur.limits.maxCommentsPerTick,
        maxFollowsPerDay: l.maxFollowsPerDay != null ? checkPersonaIntSetting('maxFollowsPerDay', l.maxFollowsPerDay) : cur.limits.maxFollowsPerDay,
      };
    }
    if (body.avatarStyles != null) {
      const s = uniq((Array.isArray(body.avatarStyles) ? body.avatarStyles : []).map(String)).filter(isAvatarStyle);
      if (!s.length) throw new ApiError(400, 'BAD_STYLE', '至少选一种头像风格');
      next.avatarStyles = s;
    }
    if (body.countAiViewsForBoost != null) next.countAiViewsForBoost = !!body.countAiViewsForBoost;
    if (body.feedRefreshMinutes != null) next.feedRefreshMinutes = Math.round(clampNum(body.feedRefreshMinutes, 5, 1440, cur.feedRefreshMinutes));
    // 2.1.4（R2-9b）：快速通道间隔 / 每轮账号超范围直接 400，不再悄悄截断（与 Bug 8 一致）。
    if (body.fastIntervalSeconds != null) next.fastIntervalSeconds = checkPersonaIntSetting('fastIntervalSeconds', body.fastIntervalSeconds);
    if (body.fastBatch != null) next.fastBatch = checkPersonaIntSetting('fastBatch', body.fastBatch);
    q.setSet.run(SETTINGS_KEY, JSON.stringify(next), now());
    if (admin) adapter.audit(admin.id, 'admin.ai.personas.settings', 'personas', {changed: Object.keys(body)});
    // 2.1.4（R2-9b）：快速通道间隔改了立即生效，不用重启 nova：正在跑的快速定时器按新间隔重建。
    if (body.fastIntervalSeconds != null && timer && fastTimer) scheduleFastTimer();
    return overview();
  }

  // ---------- 账号 ----------
  const pick = a => a[Math.floor(random() * a.length)];
  const personaOf = row => { try { return JSON.parse(row.persona || '{}') || {}; } catch { return {}; } };
  const overridesOf = row => { try { return row.overrides ? JSON.parse(row.overrides) : null; } catch { return null; } };
  const freqOf = (row, s) => ({...s.defaults, ...(overridesOf(row) || {})});
  const jitter = mins => Math.max(30e3, mins * 60e3 * (0.5 + random()));

  function counts() {
    const out = {active: 0, paused: 0, retired: 0};
    for (const r of q.countBy.all()) out[r.status] = r.n;
    return out;
  }
  let creating = false, lastCreateError = null;
  async function createOne(s) {
    let user = null;
    for (let i = 0; i < 5 && !user; i++) {
      const username = 'vx_in_' + Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0');
      try { user = adapter.createUser({username, email: username + '@ai.vexo.invalid'}); } catch (e) { if (!/UNIQUE/i.test(String(e.message))) throw e; }
    }
    if (!user) throw new Error('生成用户名失败');
    const interests = uniq([pick(s.categories), pick(s.categories)]);
    // 取名：本地大词库 + 查库查重，一号一名；简介不再写「官方内部账号」，不暴露身份。
    const displayName = uniqueDisplayName(db, {random});
    const persona = {interests, tone: pick(TONES), displayName};
    const style = pick(s.avatarStyles), seed = 'vexo-ai-' + user.id + '-' + Math.floor(random() * 1e6);
    const t = now(), f = s.defaults;
    db.exec('BEGIN');
    try {
      adapter.setBadge(user.id, PERSONA_BADGE);
      q.insP.run(user.id, 'active', JSON.stringify(persona), style, seed, t + Math.floor(random() * f.actionIntervalMinutes * 60e3), t + Math.floor(random() * f.postIntervalMinutes * 60e3), t + Math.floor(random() * f.commentIntervalMinutes * 60e3), t);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    const fresh = adapter.getUser(user.id);
    adapter.saveProfile(fresh, {displayName, bio: personaBio(interests.map(c => CATEGORY_LABEL[c] || c), random)});
    try { adapter.closeRequests(fresh); } catch { /* 隐私表在旧库可能没有 */ }
    // 头像：先试抽到的风格，失败按顺序试设置里的其他风格，成功就把实际生效的风格写回 ai_personas；
    // 全部失败才记 lastCreateError，账号继续用字母头像（不阻塞建号）。
    let avatarOk = false, usedStyle = style;
    for (const st of uniq([style, ...s.avatarStyles])) {
      try { await adapter.setAvatar(fresh, await avatarGen(st, seed)); if (st !== style) q.setAvatar.run(st, seed, user.id); avatarOk = true; usedStyle = st; break; }
      catch (e) { lastCreateError = '头像生成失败：' + String(e.message || e).slice(0, 120); }
    }
    if (!avatarOk && !lastCreateError) lastCreateError = '头像生成失败';
    adapter.audit(null, 'ai.personas.create', 'user:' + user.id, {style: usedStyle});
    return user.id;
  }
  /** 补齐 / 减少账号。每次最多新建 CREATE_BATCH 个（数量不设上限，分批创建）。
   *  2.1.3 修：调小目标数时只「暂停」多出来的账号，不再「停用」（停用以前是单向的，账号就再也回不来了）；
   *  调大目标数时先恢复已停用的账号（内容还在），不够再新建。 */
  async function ensureCount(s = settings()) {
    if (creating) return {created: 0, retired: 0, paused: 0, restored: 0};
    creating = true;
    try {
      const live = q.live.all();
      let created = 0, paused = 0, restored = 0;
      if (live.length > s.targetCount) {
        for (const r of live.slice(0, live.length - s.targetCount)) {
          if (r.status === 'active') { q.setStatus.run('paused', null, r.user_id); paused++; }
        }
      } else {
        let need = Math.min(CREATE_BATCH, s.targetCount - live.length);
        for (const r of q.retiredList.all()) {
          if (need <= 0) break;
          const f = freqOf(r, s);
          q.setStatus.run('active', null, r.user_id);
          q.setNext.run(now() + jitter(f.actionIntervalMinutes), now(), r.user_id);
          q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), r.user_id);
          restored++; need--;
        }
        for (let i = 0; i < need; i++) {
          try { await createOne(s); created++; } catch (e) { lastCreateError = String(e.message || e).slice(0, 200); break; }
        }
      }
      return {created, retired: 0, paused, restored};
    } finally { creating = false; }
  }

  function pubAccount(row) {
    const p = personaOf(row), pr = q.profileOf.get(row.user_id) || {};
    const name = pr.display_name || p.displayName || pr.username || '';
    const c = {};
    for (const r of q.userCounts.all(row.user_id)) c[r.kind] = r.n;
    return {
      userId: row.user_id, username: pr.username || null, displayName: name, bio: pr.bio || '',
      // 形状同 2.1.0 外部帖头像 {kind,image,path,fallback,color,letter}：path 是相对地址，管理端带管理员令牌（请求头）取图；
      // 没有头像时 path 也照样可取（服务端回字母 SVG），fallback 是字母头像 data URL。mediaId 只供排查。
      avatar: {kind: pr.avatar_image ? 'image' : 'letter', image: pr.avatar_image ? avatarPathOf(row.user_id) : letterAvatarData(name), path: avatarPathOf(row.user_id),
        fallback: letterAvatarData(name), color: colorOf(name), letter: letterOf(name), mediaId: pr.avatar_image || null},
      style: row.avatar_style, status: row.status, interests: p.interests || [], tone: p.tone || '',
      overrides: overridesOf(row), lastActionAt: row.last_action_at, nextAt: row.next_at, nextPostAt: row.next_post_at,
      nextCommentAt: row.next_comment_at ?? null, createdAt: row.created_at,
      counts: {posts: c.post || 0, comments: (c.comment || 0) + (c.reply || 0), likes: c.like || 0, favorites: c.favorite || 0, reposts: c.repost || 0, views: c.browse || 0, groupPosts: c.group_post || 0},
    };
  }
  function listAccounts(query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    const st = ['active', 'paused', 'retired'].includes(query.status) ? query.status : null;
    const kw = String(query.q || '').trim().replace(/[%_]/g, '');
    const cursor = query.cursor != null && query.cursor !== '' ? Number(query.cursor) : null;
    const rows = db.prepare(`SELECT a.* FROM ai_personas a JOIN users u ON u.id=a.user_id LEFT JOIN profiles p ON p.user_id=a.user_id
      WHERE (? IS NULL OR a.status=?) AND (?='' OR u.username LIKE ? OR IFNULL(p.display_name,'') LIKE ?) AND (? IS NULL OR a.user_id<?)
      ORDER BY a.user_id DESC LIMIT ?`).all(st, st, kw, '%' + kw + '%', '%' + kw + '%', cursor, cursor, limit + 1);
    const more = rows.length > limit, page = rows.slice(0, limit);
    return {accounts: page.map(pubAccount), nextCursor: more ? page[page.length - 1].user_id : null};
  }
  function needPersona(userId) {
    const row = q.persona.get(Number(userId));
    if (!row) throw new ApiError(404, 'NOT_FOUND', '内部账号不存在');
    return row;
  }
  async function updateAccount(admin, userId, body = {}, ip) {
    const row = needPersona(userId);
    const p = personaOf(row);
    let ov = overridesOf(row);
    if (body.status != null) {
      if (!['active', 'paused'].includes(body.status)) throw new ApiError(400, 'BAD_STATUS', '状态只能是 active 或 paused（停用请用 retire）');
      if (row.status === 'retired' && body.status !== 'active') throw new ApiError(400, 'BAD_STATUS', '已停用的账号只能恢复为 active');
      q.setStatus.run(body.status, null, row.user_id);
      if (row.status === 'retired') {   // 恢复：重新排期，让账号尽快回到待处理队列
        const f = freqOf(row, settings());
        q.setNext.run(now() + jitter(f.actionIntervalMinutes), now(), row.user_id);
        q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id);
      }
    }
    const user = adapter.getUser(row.user_id);
    if (body.displayName != null) {
      const n = String(body.displayName).trim();
      if (![...n].length || [...n].length > 20) throw new ApiError(400, 'BAD_DISPLAY_NAME', '显示名需要 1 到 20 个字');
      assertDisplayNameAvailable(db, n, row.user_id);
      p.displayName = n;
      adapter.saveProfile(user, {displayName: n});
    }
    if (body.interests != null) {
      const c = uniq((Array.isArray(body.interests) ? body.interests : []).map(String)).filter(x => PERSONA_CATEGORIES.includes(x));
      if (!c.length) throw new ApiError(400, 'BAD_CATEGORY', '至少选一个分类');
      p.interests = c;
      adapter.saveProfile(adapter.getUser(row.user_id), {bio: personaBio(c.map(x => CATEGORY_LABEL[x] || x), random)});
    }
    if (body.overrides !== undefined) ov = body.overrides ? cleanFreq(body.overrides, {}) : null;
    q.setPersona.run(JSON.stringify(p), ov && Object.keys(ov).length ? JSON.stringify(ov) : null, row.user_id);
    if (body.regenerateAvatar) {
      const s = settings(), style = isAvatarStyle(body.avatarStyle) ? body.avatarStyle : pick(s.avatarStyles);
      const seed = 'vexo-ai-' + row.user_id + '-' + Math.floor(random() * 1e6);
      try { await adapter.setAvatar(adapter.getUser(row.user_id), await avatarGen(style, seed)); q.setAvatar.run(style, seed, row.user_id); }
      catch (e) { throw new ApiError(503, 'AVATAR_FAILED', '头像生成失败：' + String(e.message || e).slice(0, 120)); }
    }
    adapter.audit(admin && admin.id, 'admin.ai.personas.update', 'user:' + row.user_id, {fields: Object.keys(body)});
    return {account: pubAccount(q.persona.get(row.user_id))};
  }
  function hidePostsOf(userId) {
    const user = adapter.getUser(userId);
    let n = 0;
    for (const r of q.myPosts.all(userId)) { try { adapter.removePost(user, r.id); n++; } catch { /* ignore */ } }
    return n;
  }
  function retireAccount(admin, userId, body = {}, ip) {
    const row = needPersona(userId);
    q.setStatus.run('retired', now(), row.user_id);
    const hiddenPosts = body.hideContent ? hidePostsOf(row.user_id) : 0;
    adapter.audit(admin && admin.id, 'admin.ai.personas.retire', 'user:' + row.user_id, {hiddenPosts});
    return {account: pubAccount(q.persona.get(row.user_id)), hiddenPosts};
  }
  /** 恢复已停用的账号：状态回到 active，清除停用时间，重新排期（2.1.3 新增；以前停用是单向的）。 */
  function restoreAccount(admin, userId, body = {}, ip) {
    const row = needPersona(userId);
    if (row.status !== 'retired') throw new ApiError(400, 'BAD_STATUS', '只有已停用的账号可以恢复');
    const s = settings(), f = freqOf(row, s);
    q.setStatus.run('active', null, row.user_id);
    q.setNext.run(now() + jitter(f.actionIntervalMinutes), now(), row.user_id);
    q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id);
    adapter.audit(admin && admin.id, 'admin.ai.personas.restore', 'user:' + row.user_id, {});
    return {account: pubAccount(q.persona.get(row.user_id))};
  }
  function stopAll(admin, body = {}, ip) {
    const s = settings();
    q.setSet.run(SETTINGS_KEY, JSON.stringify({...s, enabled: false}), now());
    const paused = Number(q.pauseAll.run().changes || 0);
    let hiddenPosts = 0, removedInteractions = 0;
    const ids = q.allIds.all().map(r => r.user_id);
    if (body.hideContent) for (const id of ids) hiddenPosts += hidePostsOf(id);
    if (body.undoInteractions && ids.length) {
      const js = JSON.stringify(ids);
      for (const sql of ["DELETE FROM post_reactions WHERE user_id IN (SELECT value FROM json_each(?))",
        "DELETE FROM saved_items WHERE kind='post' AND user_id IN (SELECT value FROM json_each(?))",
        "DELETE FROM post_views WHERE user_id IN (SELECT value FROM json_each(?))"]) removedInteractions += Number(db.prepare(sql).run(js).changes || 0);
    }
    adapter.audit(admin && admin.id, 'admin.ai.personas.stop_all', 'personas', {paused, hiddenPosts, removedInteractions});
    return {paused, hiddenPosts, removedInteractions, ...overview()};
  }

  // ---------- 动作 ----------
  function log(userId, kind, target, {refId = null, ok = true, error = null, model = null, tokens = null} = {}) {
    q.insAct.run(userId, kind, target, refId, ok ? 1 : 0, error ? String(error).slice(0, 300) : null, model, tokens, now());
  }
  const did = (userId, kind, target) => didOnce(userId, kind, target);
  const modelOf = s => (s.model ? s.model : undefined);   // 空 = 跟全站设置

  // 手动跑一轮的两种模式（管理端「手动跑一轮」下拉框）：ai = 只做要调 AI 的动作；fast = 不调 AI，只做浏览 / 点赞 / 收藏 / 转帖 / 入组 / 投票 / 参加活动。
  // follow 不进手动跑：它是快速通道里的持续动作，按每天上限自动跑，不用手动触发。
  const MANUAL_KINDS = [...KINDS.filter(k => k !== 'follow'), 'ai', 'fast'];
  const MANUAL_RUN_MAX = 10;   // 手动跑一轮一次最多 10 个账号：60 个一起冲会把 AI 额度瞬间打爆，剩下的下一轮再跑
  // AI 调用失败里哪些值得重试：限速 / 超时 / 网络抖动 / 服务端 5xx；400 这类参数错重试也没用
  const isTransientAiError = e => /rate_limited|429|timeout|network|http_5|ECONN|ETIMEDOUT|AI_ALL_EXHAUSTED|AI_UNAVAILABLE/i.test(String((e && (e.message || e.code)) || e || ''));
  const retryAfterMs = e => { const m = /retry[-_ ]?after[:\s]*(\d+)/i.exec(String((e && e.message) || '')); return m ? Math.min(Number(m[1]) * 1000, 60000) : 0; };

  // AI 并发闸门
  let aiRunning = 0; const aiWaiters = [];
  async function withAi(fn, s) {
    const max = s.limits.aiConcurrency;
    if (aiRunning >= max) await new Promise(r => aiWaiters.push(r));
    aiRunning++;
    try { return await fn(); } finally { aiRunning--; const w = aiWaiters.shift(); if (w) w(); }
  }
  // 评论/回复单独的并发闸门（R2-11）：评论走用户单独配的接口（bot_comment），有自己的密钥 / 额度 / 限流，
  // 不跟发帖共用 aiConcurrency；发帖 / 小组发言仍走主闸门。
  let commentAiRunning = 0; const commentAiWaiters = [];
  async function withAiComment(fn, s) {
    const max = s.limits.commentConcurrency;
    if (commentAiRunning >= max) await new Promise(r => commentAiWaiters.push(r));
    commentAiRunning++;
    try { return await fn(); } finally { commentAiRunning--; const w = commentAiWaiters.shift(); if (w) w(); }
  }
  async function gen(messages, s, maxTokens, purpose = null) {
    // 按模块选接口：这个用途指定了哪家就用那家的模型（只对智谱有效；备用服务商用它自己的模型），
    // 用途通过 adapter → admin-ai → router 一路传下去，额度用完也只在同用途里切。没指定就跟原来的设置。
    // 2.1.4（R2-4c）：唯一优先级——模块设置（personas.settings.model）> 用途接口自带的模型 > 全站模型。
    const prov = purpose && deps.providers && typeof deps.providers.resolveProvider === 'function' ? deps.providers.resolveProvider(purpose) : null;
    const model = modelOf(s) || (prov ? prov.model : undefined);
    // 评论/回复（bot_comment）走自己的并发闸门，不跟发帖抢 aiConcurrency
    const gate = purpose === 'bot_comment' ? withAiComment : withAi;
    return gate(async () => {
      const r = await adapter.llm(messages, {model, json: true, maxTokens, temperature: temperatureFor(model, 0.8), purpose});
      return {text: scrubAiText(parseAiText(r.content)), model: r.model || model || 'default', tokens: r.tokens, providerId: prov ? prov.id : null};
    }, s);
  }
  /** AI 生成带重试：限速 / 超时 / 网络抖动最多试 3 次（5 秒 / 15 秒 / 45 秒，服务商说了等多久就等多久），
   *  3 次都失败才认输；参数错这类重试也没用的错误直接抛。 */
  async function genRetry(messages, s, maxTokens, purpose = null) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { return await gen(messages, s, maxTokens, purpose); }
      catch (e) {
        lastErr = e;
        if (attempt >= 3 || !isTransientAiError(e)) throw e;
        await sleepImpl(retryAfterMs(e) || [5000, 15000, 45000][attempt - 1]);
      }
    }
    throw lastErr;
  }

  async function doPost(row, user, s) {
    const p = personaOf(row);
    const interests = (p.interests && p.interests.length ? p.interests : s.categories).filter(c => s.categories.includes(c));
    const item = feeds.pickItem(interests.length ? interests : s.categories);
    if (!item) { log(row.user_id, 'post', null, {ok: false, error: 'no_items'}); return {kind: 'post', ok: false, reason: 'no_items'}; }
    let g;
    try { g = await genRetry(postMessages({persona: {displayName: p.displayName, interestLabels: interests.map(c => CATEGORY_LABEL[c]).join('、'), tone: p.tone}, item}), s, 300, 'posting'); }
    catch (e) {
      // AI 调了 3 次还是失败：这条来源留着别烧（下次还能用），下次发帖时间往后推，免得下一轮马上又冲一次
      q.setNextPost.run(now() + jitter(freqOf(row, s).postIntervalMinutes), row.user_id);
      log(row.user_id, 'post', 'feed:' + item.id, {ok: false, error: 'ai: ' + e.message}); return {kind: 'post', ok: false, reason: 'ai_error'};
    }
    const ratio = overlapRatio(g.text, item.title + ' ' + (item.summary || ''));
    if ([...g.text].length < 20 || ratio > MAX_OVERLAP) {
      feeds.burn(item.id);
      log(row.user_id, 'post', 'feed:' + item.id, {ok: false, error: [...g.text].length < 20 ? 'too_short' : 'verbatim ' + ratio.toFixed(2), model: g.model});
      return {kind: 'post', ok: false, reason: 'rejected'};
    }
    const text = composePost(g.text, item.url);
    if (!text) { feeds.burn(item.id); log(row.user_id, 'post', 'feed:' + item.id, {ok: false, error: 'url_too_long', model: g.model}); return {kind: 'post', ok: false, reason: 'rejected'}; }
    try {
      const post = adapter.createPost(user, {text, category: postCategoryOf(item.category)});
      feeds.markUsed(item.id, post.id, row.user_id);
      q.setNextPost.run(now() + jitter(freqOf(row, s).postIntervalMinutes), row.user_id);
      log(row.user_id, 'post', 'feed:' + item.id, {refId: post.id, model: g.model, tokens: g.tokens});
      return {kind: 'post', ok: true, refId: post.id};
    } catch (e) {
      // 发帖本身失败：限速 / 超时这类 transient 错误不烧来源、往后推迟再试；只有确定发不出去的（分类不对、屏蔽词）才烧掉
      if (isTransientAiError(e)) {
        q.setNextPost.run(now() + jitter(freqOf(row, s).postIntervalMinutes), row.user_id);
        log(row.user_id, 'post', 'feed:' + item.id, {ok: false, error: e.code || e.message, model: g.model});
        return {kind: 'post', ok: false, reason: 'ai_error'};
      }
      feeds.burn(item.id);
      log(row.user_id, 'post', 'feed:' + item.id, {ok: false, error: e.code || e.message, model: g.model});
      return {kind: 'post', ok: false, reason: e.code || 'error'};
    }
  }

  async function doReply(row, user, s, comment) {
    const p = personaOf(row);
    const post = q.postById.get(comment.post_id);
    let g;
    try { g = await genRetry(commentMessages({persona: p, post, replyTo: comment}), s, 120, 'bot_comment'); }
    catch (e) { log(row.user_id, 'reply', 'comment:' + comment.id, {ok: false, error: 'ai: ' + e.message}); return {kind: 'reply', ok: false}; }
    const text = [...g.text].slice(0, COMMENT_MAX).join('');
    if ([...text].length < 2) { log(row.user_id, 'reply', 'comment:' + comment.id, {ok: false, error: 'empty', model: g.model}); return {kind: 'reply', ok: false}; }
    try {
      const c = adapter.comment(user, comment.post_id, {text, parentId: comment.id});
      log(row.user_id, 'reply', 'comment:' + comment.id, {refId: c.id, model: g.model, tokens: g.tokens});
      return {kind: 'reply', ok: true, refId: c.id};
    } catch (e) { log(row.user_id, 'reply', 'comment:' + comment.id, {ok: false, error: e.code || e.message, model: g.model}); return {kind: 'reply', ok: false}; }
  }

  async function doComment(row, user, s, post) {
    const target = 'post:' + post.id;
    const plain = String(post.text || '').replace(/https?:\/\/\S+/g, '').trim();
    if ([...plain].length < 10) return null;
    if (q.aiCommentsOn.get(post.id).n >= s.limits.maxAiCommentsPerPost) return null;
    if (q.commentedAuthor.get(row.user_id, now() - 86400e3, post.author_id)) return null;
    const p = personaOf(row);
    let g;
    try { g = await genRetry(commentMessages({persona: p, post, comments: q.recentComments.all(post.id)}), s, 120, 'bot_comment'); }
    catch (e) { log(row.user_id, 'comment', target, {ok: false, error: 'ai: ' + e.message}); return {kind: 'comment', ok: false}; }
    const text = [...g.text].slice(0, COMMENT_MAX).join('');
    if ([...text].length < 2 || overlapRatio(text, post.text) > MAX_OVERLAP) { log(row.user_id, 'comment', target, {ok: false, error: 'rejected', model: g.model}); return {kind: 'comment', ok: false}; }
    try {
      const c = adapter.comment(user, post.id, {text});
      log(row.user_id, 'comment', target, {refId: c.id, model: g.model, tokens: g.tokens});
      return {kind: 'comment', ok: true, refId: c.id};
    } catch (e) { log(row.user_id, 'comment', target, {ok: false, error: e.code || e.message, model: g.model}); return {kind: 'comment', ok: false}; }
  }

  /** 转帖节流（R2-9a）：每账号两次转帖至少隔 repostIntervalMinutes 分钟（默认 60），
   *  每天最多 maxRepostsPerDay 条（默认 3）；超限跳过，不写转帖。返回原因或 null。 */
  function repostBlocked(row, s, f) {
    const cap = s.limits.maxRepostsPerDay;
    if (Number.isFinite(cap) && cap >= 0) {
      const n = q.repostsTodayCount.get(row.user_id, dayStart()).n;
      if (n >= cap) return 'repost_daily_cap';
    }
    const gap = (f.repostIntervalMinutes || 0) * 60e3;
    if (gap > 0) {
      const last = q.lastRepostAt.get(row.user_id).m;
      if (last && now() - last < gap) return 'repost_interval';
    }
    return null;
  }

  /** 投票 / 参加活动共用每天上限（fix11）：maxVotesPerDay 个数同时管 vote 和 join_activity，
   *  0 = 关掉两个动作。不调大模型，全程零 LLM 调用，走快速通道。 */
  function votesCapped(f, userId) {
    const cap = f.maxVotesPerDay;
    if (!Number.isFinite(cap) || cap < 0) return false;
    if (cap === 0) return true;
    return q.votesToday.get(userId, dayStart()).n >= cap;
  }

  /** 给一张帖子上的投票投一票（fix11）：任何人的投票都投，包括 AI 自己发的；followers 权限的
   *  投票须先关注作者、社区投票须是成员，投不上就跳过、不报错；遵守截止时间；单选只投一项；
   *  多选投票也只投 1 项（选项随机均匀选）。同一账号同一投票不重复投：
   *  did('vote') + alreadyVoted + poll_votes 主键三层防重，deps.polls.vote 里的
   *  canVote / ALREADY_VOTED 是第二道防线。403/409 只记 ok=0，不重试、不烧号。
   *  投票本身不发通知。返回 null = 没投（没投票 / 预检没过），对象 = 投过或投失败。 */
  async function doVote(row, user, s, f, post) {
    const target = 'post:' + post.id;
    const poll = q.pollByPost.get(post.id);
    if (!poll) return null;
    if (poll.closes_at && now() >= poll.closes_at) return null;
    if (did(row.user_id, 'vote', target)) return null;
    if (q.alreadyVoted.get(poll.id, row.user_id)) return null;
    if (votesCapped(f, row.user_id)) return null;
    const perm = poll.vote_perm || 'anyone';
    if (perm === 'followers' && Number(poll.author_id) !== Number(row.user_id)
      && !q.hasFollow.get(row.user_id, poll.author_id)) return null;
    if (perm === 'community' && Number(poll.author_id) !== Number(row.user_id)
      && !(poll.community_id && q.isCommunityMember.get(poll.community_id, row.user_id))) return null;
    const opts = q.pollOpts.all(poll.id);
    if (!opts.length) return null;
    const optId = opts[Math.floor(random() * opts.length)].id;
    if (!deps.polls || typeof deps.polls.vote !== 'function') {
      log(row.user_id, 'vote', target, {ok: false, error: 'no_polls_dep'});
      return {kind: 'vote', ok: false};
    }
    try {
      const r = deps.polls.vote(user, poll.id, {optionIds: [optId]});
      if (r && r.already) { log(row.user_id, 'vote', target, {ok: false, error: 'already_voted'}); return {kind: 'vote', ok: false, reason: 'already'}; }
      log(row.user_id, 'vote', target, {refId: poll.id});
      return {kind: 'vote', ok: true, target, refId: poll.id};
    } catch (e) {
      log(row.user_id, 'vote', target, {ok: false, error: e.code || e.message});
      return {kind: 'vote', ok: false};
    }
  }

  /** 参加一张帖子上的活动（fix11）：预检（有活动、未结束、未满、未报名、当天未超上限）→
   *  调 deps.activities.signup(user, act.id, {silent:true})，静默报名不给作者发通知。
   *  满员预判用 activityCount，未报名用 alreadyJoined + did('join_activity')，
   *  signup 内部的 FULL / ended 是第二道防线。返回 null = 没报，对象 = 报过或报失败。 */
  async function doJoinActivity(row, user, s, f, post) {
    const target = 'post:' + post.id;
    const act = q.activityByPost.get(post.id);
    if (!act) return null;
    if (act.ends_at ? now() >= act.ends_at : now() >= act.starts_at + 6 * 3600e3) return null;
    if (did(row.user_id, 'join_activity', target)) return null;
    if (q.alreadyJoined.get(act.id, row.user_id)) return null;
    if (votesCapped(f, row.user_id)) return null;
    if (act.cap && q.activityCount.get(act.id).n >= act.cap) return null;
    if (!deps.activities || typeof deps.activities.signup !== 'function') {
      log(row.user_id, 'join_activity', target, {ok: false, error: 'no_activities_dep'});
      return {kind: 'join_activity', ok: false};
    }
    try {
      const r = deps.activities.signup(user, act.id, {silent: true});
      if (r && r.already) { log(row.user_id, 'join_activity', target, {ok: false, error: 'already_joined'}); return {kind: 'join_activity', ok: false, reason: 'already'}; }
      log(row.user_id, 'join_activity', target, {refId: act.id});
      return {kind: 'join_activity', ok: true, target, refId: act.id};
    } catch (e) {
      log(row.user_id, 'join_activity', target, {ok: false, error: e.code || e.message});
      return {kind: 'join_activity', ok: false};
    }
  }

  /** 浏览一条帖子，然后按概率点赞 / 收藏 / 转帖 / 评论（后三项各自独立判断）。
   *  手动强制指定某个动作时（only 是 like / favorite / repost / comment / vote / join_activity 之一），
   *  这次 view 只是为了找到目标帖子，不是“浏览”这个动作本身：照常记一次阅读（post_views），
   *  但不写 ai_persona_actions、不进结果列表、不计入今日浏览统计，结果里只能有被指定的动作。
   *  only='browse' 时浏览就是被指定的动作，only='fast' / null 时浏览是按概率跑的正经动作，都保持原样。 */
  async function doBrowse(row, user, s, f, only) {
    const since = now() - 48 * 3600e3;
    const post = only ? pickActCand(since, row.user_id, only) : pickBrowseCand(since, row.user_id);
    // 手动强制单动作：view 只用来找目标，不算一次浏览动作
    const targetFinding = !!only && only !== 'fast' && only !== 'browse';
    if (!post) return targetFinding ? [] : [{kind: 'browse', ok: false, reason: 'no_posts'}];
    const target = 'post:' + post.id, out = [];
    if (targetFinding) {
      try { adapter.view(user, post.id, {countForBoost: s.countAiViewsForBoost}); } catch { /* 找目标的阅读失败不阻塞被指定的动作 */ }
    } else {
      try {
        const seen = did(row.user_id, 'browse', target);
        adapter.view(user, post.id, {countForBoost: s.countAiViewsForBoost});
        if (!seen) { log(row.user_id, 'browse', target); out.push({kind: 'browse', ok: true, target}); }
      }
      catch (e) { log(row.user_id, 'browse', target, {ok: false, error: e.code || e.message}); return [{kind: 'browse', ok: false}]; }
    }
    // only='fast'（快速跑）：只做不调 AI 的动作，评论不做；only 指定某个动作时只做那一个；否则按概率
    const want = k => (only === 'fast' ? (k === 'comment' ? false : random() < f[k + 'Rate'])
      : (only ? only === k : random() < f[k + 'Rate']));
    if (want('like') && !did(row.user_id, 'like', target)) {
      try { const r = adapter.like(user, post.id, random() < 0.8 ? 0 : pick([1, 2, 5])); if (!r || !r.already) { log(row.user_id, 'like', target); out.push({kind: 'like', ok: true, target}); } }
      catch (e) { log(row.user_id, 'like', target, {ok: false, error: e.code || e.message}); }
    }
    if (want('favorite') && !did(row.user_id, 'favorite', target)) {
      try { const r = adapter.favorite(user, post.id, {title: String(post.text || '').slice(0, 40), excerpt: String(post.text || '').slice(0, 120)}); if (!r || !r.already) { log(row.user_id, 'favorite', target); out.push({kind: 'favorite', ok: true, target}); } }
      catch (e) { log(row.user_id, 'favorite', target, {ok: false, error: e.code || e.message}); }
    }
    if (want('repost') && !did(row.user_id, 'repost', target) && !post.repost_of) {
      const blocked = repostBlocked(row, s, f);
      if (blocked) log(row.user_id, 'repost', target, {ok: false, error: blocked});
      else {
        try { const r = adapter.repost(user, post.id); log(row.user_id, 'repost', target, {refId: r.id}); out.push({kind: 'repost', ok: true, target, refId: r.id}); }
        catch (e) { log(row.user_id, 'repost', target, {ok: false, error: e.code || e.message}); }
      }
    }
    // 投票 / 参加活动（fix11）：不调 AI，走快速通道。want('vote') 一个门管两个动作——
    // 帖子带投票就投一票，带活动就报个名；两个动作共用 voteRate 概率和 maxVotesPerDay 上限。
    // only='vote' 时只跑投票（want('vote') 为真），only='join_activity' 时同样触发；
    // only='fast' 和 AI 通道里按 voteRate 概率跑。
    if (want('vote') || want('join_activity')) {
      const v = await doVote(row, user, s, f, post); if (v) out.push(v);
      const j = await doJoinActivity(row, user, s, f, post); if (j) out.push(j);
    }
    if (want('comment')) { const r = await doComment(row, user, s, post); if (r) out.push(r); }
    return out;
  }

  function doJoin(row, user) {
    const c = q.joinCand.get(row.user_id);
    if (!c || c.visibility !== 'public') return {kind: 'join_group', ok: false, reason: 'no_groups'};   // 只加公开小组
    const target = 'community:' + c.id;
    try { adapter.joinGroup(user, c.id); log(row.user_id, 'join_group', target); return {kind: 'join_group', ok: true, target}; }
    catch (e) { log(row.user_id, 'join_group', target, {ok: false, error: e.code || e.message}); return {kind: 'join_group', ok: false}; }
  }
  async function doGroupPost(row, user, s) {
    const c = q.myGroups.get(row.user_id, now());
    if (!c) return {kind: 'group_post', ok: false, reason: 'no_groups'};
    const ch = q.textChannel.get(c.id);
    if (!ch) return {kind: 'group_post', ok: false, reason: 'no_channel'};
    const recent = q.channelRecent.all(ch.id);
    if (recent.length && adapter.isAi(recent[0].author_id)) return {kind: 'group_post', ok: false, reason: 'last_is_ai'};   // 不让 AI 之间自说自话
    const target = 'channel:' + ch.id;
    let g;
    try { g = await genRetry(groupMessages({persona: personaOf(row), communityName: c.name, recent: recent.slice().reverse()}), s, 120, 'bot_post'); }
    catch (e) { log(row.user_id, 'group_post', target, {ok: false, error: 'ai: ' + e.message}); return {kind: 'group_post', ok: false}; }
    const text = [...g.text].slice(0, 280).join('');
    if ([...text].length < 2) { log(row.user_id, 'group_post', target, {ok: false, error: 'empty', model: g.model}); return {kind: 'group_post', ok: false}; }
    try { const m = adapter.channelMessage(user, ch.id, text); log(row.user_id, 'group_post', target, {refId: m.id, model: g.model, tokens: g.tokens}); return {kind: 'group_post', ok: true, refId: m.id}; }
    catch (e) { log(row.user_id, 'group_post', target, {ok: false, error: e.code || e.message, model: g.model}); return {kind: 'group_post', ok: false}; }
  }

  /** 一个账号做一步。forced：管理端「手动跑一轮」指定的动作。返回动作结果数组。 */
  async function actOnce(row, s, forced) {
    const user = adapter.getUser(row.user_id);
    if (!user) return [];
    const f = freqOf(row, s);
    const perDay = Math.max(1, 1440 / f.actionIntervalMinutes);
    const res = [];
    const kind = forced || null;
    if (kind === 'ai') {
      // AI 单独跑：只做要调 AI 的动作（发帖 / 小组发言），不做点赞收藏这些；
      // 评论 / 回复不在这里做，改由评论轮（tickComments）按自己的间隔跑，免得跟发帖抢同一个动作间隔。
      if (now() >= row.next_post_at) res.push(await doPost(row, user, s));
      else {
        if (!res.length && random() < f.groupPostPerDay / perDay) res.push(await doGroupPost(row, user, s));
        if (!res.length) res.push(...await doBrowse(row, user, s, f, 'browse'));
      }
    } else if (kind === 'fast') {
      // 快速跑：不调 AI，只做浏览 / 点赞 / 收藏 / 转帖 / 入组
      if (random() < f.groupJoinPerDay / perDay) res.push(doJoin(row, user));
      else res.push(...await doBrowse(row, user, s, f, 'fast'));
    } else if (kind === 'post' || (!kind && now() >= row.next_post_at)) res.push(await doPost(row, user, s));
    else if (kind === 'reply' || !kind) {
      const pending = q.pendingReplies.all(row.user_id, row.replied_until || 0, row.user_id);
      if (pending.length) {
        q.setReplied.run(pending[pending.length - 1].created_at, row.user_id);
        const target = pending.find(() => kind === 'reply' || random() < f.replyToUsersRate);
        if (target) res.push(await doReply(row, user, s, target));
      }
      if (!res.length && kind !== 'reply') {
        if (kind === 'join_group' || (!kind && random() < f.groupJoinPerDay / perDay)) res.push(doJoin(row, user));
        else if (kind === 'group_post' || (!kind && random() < f.groupPostPerDay / perDay)) res.push(await doGroupPost(row, user, s));
        else res.push(...await doBrowse(row, user, s, f, null));
      }
    } else if (kind === 'join_group') res.push(doJoin(row, user));
    else if (kind === 'group_post') res.push(await doGroupPost(row, user, s));
    else res.push(...await doBrowse(row, user, s, f, ['like', 'favorite', 'repost', 'vote', 'join_activity', 'comment'].includes(kind) ? kind : null));
    q.setNext.run(now() + jitter(f.actionIntervalMinutes), now(), row.user_id);
    return res.map(r => ({userId: row.user_id, ...r}));
  }

  function shanghaiHour() { return new Date(now() + 8 * 3600e3).getUTCHours(); }
  function inQuiet(s) {
    const {quietStart: a, quietEnd: b} = s.activeHours, h = shanghaiHour();
    return a === b ? false : a < b ? (h >= a && h < b) : (h >= a || h < b);
  }

  let lastFeedAt = 0, lastTickAt = null, lastError = null, ticking = false;
  /** AI 通道一轮。opts.force：管理端手动跑（开关关着也跑一轮，但不建号）；opts.kind / opts.userId：只做指定动作 / 指定账号。
   *  定时跑（非手动）只走 AI 通道：actOnce(kind='ai') 只做要调 AI 的动作，按发帖间隔 / 动作间隔排期；
   *  评论 / 回复另有自己的轮（tickComments），按评论间隔跑；
   *  不调 AI 的动作由快速通道（tickFast，自己的定时器）持续跑，不在这里做。 */
  async function tick(opts = {}) {
    const s = settings();
    if (!s.enabled && !opts.force) return {skipped: 'disabled', actions: []};
    if (ticking && !opts.force) return {skipped: 'busy', actions: []};
    ticking = true;
    // 定时跑 = AI 通道；手动跑保持调用方指定的 kind（测试触发）
    const effKind = opts.force ? opts.kind : 'ai';
    try {
      lastTickAt = now();
      if (!opts.skipFeeds && now() - lastFeedAt >= s.feedRefreshMinutes * 60e3) { lastFeedAt = now(); try { await feeds.refreshAll(); } catch (e) { lastError = 'RSS: ' + e.message; } }
      const accounts = s.enabled && !opts.force ? await ensureCount(s) : {created: 0, retired: 0};
      let rows, totalDue = 0;
      if (opts.userId) { const r = q.persona.get(Number(opts.userId)); rows = r && r.status !== 'retired' ? [r] : []; }
      else if (opts.force) {
        // 手动跑一轮：一次最多 MANUAL_RUN_MAX 个账号，免得 60 个一起冲把 AI 额度打爆；totalDue 告诉管理端还剩多少没跑
        const all = q.due.all(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
        totalDue = all.length;
        rows = all.slice(0, MANUAL_RUN_MAX);
      }
      else rows = q.due.all(now(), s.limits.maxActionsPerTick);
      const actions = [];
      const quiet = inQuiet(s);
      let i = 0;
      const worker = async () => {
        while (i < rows.length) {
          const row = rows[i++];
          if (!opts.force && !settings().enabled) return;            // 紧急停止：下一个动作前停下
          if (!opts.force && quiet && random() > s.activeHours.quietFactor) { q.setNext.run(now() + jitter(s.defaults.actionIntervalMinutes), row.last_action_at, row.user_id); continue; }
          try { actions.push(...await actOnce(row, s, effKind)); }
          catch (e) { lastError = String(e.message || e).slice(0, 200); q.setNext.run(now() + jitter(s.defaults.actionIntervalMinutes), now(), row.user_id); }
        }
      };
      // 手动快速跑不调 AI、可以多线程并行；AI 通道按 aiConcurrency（LLM 闸门也在）
      const workers = effKind === 'fast' ? Math.min(FAST_WORKERS, Math.max(1, rows.length)) : Math.min(s.limits.aiConcurrency, Math.max(1, rows.length));
      await Promise.all(Array.from({length: workers}, worker));
      // 评论 / 回复单独排期（R2-11）：定时跑才跑；手动跑一轮走原来的 kind，不在这里重复做。
      // 发帖慢、评论快：评论轮不碰 next_at / next_post_at，所以不会推迟发帖排期。
      let commentRan = 0;
      if (!opts.force) {
        const cr = await tickComments(s);
        commentRan = cr.ran;
        actions.push(...cr.actions);
      }
      return {accounts, actions, ran: rows.length, totalDue, commentRan};
    } finally { ticking = false; }
  }

  /** 关注（fix5）：不调 AI，走快速通道。目标策略：followOfficialFirst=true 时先找官方账号
   *  （badge='official' 的真人账号），没有可关注的官方账号再找其他 AI 账号。
   *  上限：每账号每天最多 maxFollowsPerDay 次（默认 5，0 = 关掉 AI 关注），每轮最多 1 次；
   *  已关注的不重复关注（候选 SQL 已排除 + 写前再查一次）。 */
  async function doFollow(row, user, s) {
    const cap = s.limits.maxFollowsPerDay;
    if (!Number.isFinite(cap) || cap <= 0) return {kind: 'follow', ok: false, reason: 'disabled'};
    if (q.followsTodayCount.get(row.user_id, dayStart()).n >= cap) return {kind: 'follow', ok: false, reason: 'daily_cap'};
    const target = (s.defaults.followOfficialFirst !== false ? q.officialCand.get(row.user_id, row.user_id) : null)
      || q.aiCand.get(row.user_id, row.user_id);
    if (!target) return {kind: 'follow', ok: false, reason: 'no_targets'};
    const tid = Number(target.id);
    if (q.hasFollow.get(row.user_id, tid)) return {kind: 'follow', ok: false, reason: 'already'};
    try {
      db.prepare('INSERT OR IGNORE INTO follows(follower_id,followee_id,created_at) VALUES(?,?,?)').run(row.user_id, tid, now());
      log(row.user_id, 'follow', 'user:' + tid);
      return {kind: 'follow', ok: true, target: 'user:' + tid};
    } catch (e) { log(row.user_id, 'follow', 'user:' + tid, {ok: false, error: e.code || e.message}); return {kind: 'follow', ok: false}; }
  }

  /** 一个账号做一次评论 / 回复（评论轮用）：先回真人留在我帖子下的评论（最老的先回），
   *  没有就去评论一篇新帖。成功失败都把 next_comment_at 往后推一个评论间隔，不反复冲同一个目标。 */
  async function commentOnce(row, s, f) {
    const user = adapter.getUser(row.user_id);
    if (!user) { q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id); return []; }
    const pending = q.pendingReplies.all(row.user_id, row.replied_until || 0, row.user_id);
    let res = null;
    if (pending.length) {
      const target = pending[0];
      res = await doReply(row, user, s, target);
      if (res && res.ok) q.setReplied.run(target.created_at, row.user_id);
      // 没回上（AI 失败等）不推进 replied_until，下次还从这条开始
    } else {
      const post = pickActCand(now() - 48 * 3600e3, row.user_id, 'comment');
      if (post) res = await doComment(row, user, s, post);
    }
    q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id);
    return res ? [{userId: row.user_id, ...res}] : [];
  }

  /** 评论 / 回复单独一轮（R2-11）：评论和回复要调 AI，不能进快速通道（快速通道永不调 AI），
   *  但也不该跟发帖共用 60 分钟动作间隔。评论 / 回复有自己的时钟 next_comment_at 和自己的
   *  间隔 commentIntervalMinutes（默认 5 分钟）、并发 commentConcurrency、每轮上限 maxCommentsPerTick，
   *  走用户给评论 / 回复单独配的接口（bot_comment），发帖仍按发帖间隔严格限速。
   *  定时跑才跑；手动跑一轮走原来的 kind（comment / reply / ai），不在这里重复做。 */
  async function tickComments(s) {
    const rows = q.dueComments.all(now(), s.limits.maxCommentsPerTick);
    if (!rows.length) return {ran: 0, actions: []};
    const actions = [];
    const quiet = inQuiet(s);
    let i = 0;
    const worker = async () => {
      while (i < rows.length) {
        const row = rows[i++];
        if (!settings().enabled) return;   // 紧急停止：下一个动作前停下
        const f = freqOf(row, s);
        if (quiet && random() > s.activeHours.quietFactor) { q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id); continue; }
        try { actions.push(...await commentOnce(row, s, f)); }
        catch (e) { lastError = String(e.message || e).slice(0, 200); q.setNextComment.run(now() + jitter(f.commentIntervalMinutes), row.user_id); }
      }
    };
    await Promise.all(Array.from({length: Math.min(s.limits.commentConcurrency, Math.max(1, rows.length))}, worker));
    return {ran: rows.length, actions};
  }

  // ---------- 快速通道 ----------
  const FAST_WORKERS = 10;   // 快速通道不调 AI，并行度可以高；AI 通道仍按 aiConcurrency 走 LLM 闸门
  let lastFastAt = null, fastTicking = false, fastIdx = 0;
  /** 快速通道的一步：只做不调 AI 的动作（浏览 / 点赞 / 收藏 / 转帖 / 入组 / 关注 / 投票 / 参加活动）。
   *  绝不碰 next_at / next_post_at，所以不会推迟 AI 通道的排期；也不走安静时段，设计上就是持续跑。 */
  async function actFast(row, s) {
    const user = adapter.getUser(row.user_id);
    if (!user) return [];
    const f = freqOf(row, s);
    const perDay = Math.max(1, 1440 / f.actionIntervalMinutes);
    // 关注：每轮先以 25% 概率试一次（每天有上限，到上限自动停）；关注成了这轮就只做关注，
    // 没成（关掉了 / 到上限 / 没目标）继续做浏览等动作，不空手而归。
    if (random() < 0.25) {
      const fr = await doFollow(row, user, s);
      if (fr.ok) return [{userId: row.user_id, ...fr}];
    }
    if (random() < f.groupJoinPerDay / perDay) return [{userId: row.user_id, ...doJoin(row, user)}];
    return (await doBrowse(row, user, s, f, 'fast')).map(r => ({userId: row.user_id, ...r}));
  }
  /** 快速通道一轮：按 user_id 轮换取 fastBatch 个活跃账号（账号总数按管理端「账号数量」目标数来，
   *  不写死、不假设总数），FAST_WORKERS 个 worker 并行，只做不调 AI 的动作（浏览 / 点赞 / 收藏 / 转帖 / 入组 / 关注 / 投票 / 参加活动）。
   *  和 AI 通道各自独立的定时器、各自的 ticking 标志：AI 在调 LLM 或失败重试时，快速通道不等它，照常跑。 */
  async function tickFast(opts = {}) {
    const s = settings();
    if (!s.enabled && !opts.force) return {skipped: 'disabled', actions: []};
    if (fastTicking) return {skipped: 'busy', actions: []};
    fastTicking = true;
    try {
      lastFastAt = now();
      const ids = q.activeIds.all().map(r => r.user_id);
      if (!ids.length) return {actions: [], ran: 0, totalActive: 0};
      const batch = Math.min(s.fastBatch, ids.length);
      const picked = [];
      for (let i = 0; i < batch; i++) picked.push(ids[(fastIdx + i) % ids.length]);
      fastIdx = (fastIdx + batch) % ids.length;
      const actions = [];
      let i = 0;
      const worker = async () => {
        while (i < picked.length) {
          if (!opts.force && !settings().enabled) return;            // 紧急停止：下一个动作前停下
          const id = picked[i++];
          const row = q.persona.get(id);
          if (!row || row.status !== 'active') continue;
          try { actions.push(...await actFast(row, s)); }
          catch (e) { lastError = String(e.message || e).slice(0, 200); }
        }
      };
      await Promise.all(Array.from({length: Math.min(FAST_WORKERS, picked.length)}, worker));
      return {actions, ran: picked.length, totalActive: ids.length};
    } finally { fastTicking = false; }
  }

  // ---------- 总览 / 日志 ----------
  function dayStart() { const t = now() + 8 * 3600e3; return t - (t % 86400e3) - 8 * 3600e3; }
  function today() {
    const out = Object.fromEntries(KINDS.map(k => [k, 0]));
    let aiCalls = 0, aiTokens = 0, aiFailures = 0;
    for (const r of q.todayKinds.all(dayStart())) {
      if (r.ok) out[r.kind] = (out[r.kind] || 0) + r.n; else aiFailures += r.ai;
      aiCalls += r.ai; aiTokens += r.tk;
    }
    return {...out, aiCalls, aiTokens, aiFailures};
  }
  // fix12：today() 是对当天 11 万行日志的 GROUP BY，overview() 原来调两次
  //（status() 里一次、overview() 自己一次）。改成算一次传进去。
  function status(preToday) {
    const s = settings(), c = counts(), t = preToday || today();
    return {envEnabled: env.AI_PERSONAS === '1', running: !!timer, lastTickAt, model: s.model || null, modelSource: s.model ? 'personas' : 'admin',
      accounts: {...c, creating: s.enabled ? Math.max(0, s.targetCount - c.active - c.paused) : 0}, aiReady: !!(deps.llm || (deps.adminAi && deps.adminAi.llm)),
      lastError: lastError || lastCreateError, adapter: {usingDift: adapter.usingDift},
      // 两条通道（管理端「两条通道」卡片用；旧管理端没有这个字段时显示兼容提示）
      pipelines: {
        ai: {running: !!timer, intervalMs: aiIntervalMs, concurrency: s.limits.aiConcurrency,
          postIntervalMinutes: s.defaults.postIntervalMinutes, actionIntervalMinutes: s.defaults.actionIntervalMinutes, lastTickAt,
          commentIntervalMinutes: s.defaults.commentIntervalMinutes, commentConcurrency: s.limits.commentConcurrency,
          maxCommentsPerTick: s.limits.maxCommentsPerTick, commentsToday: (t.comment || 0) + (t.reply || 0)},
        fast: {running: !!fastTimer, intervalSeconds: s.fastIntervalSeconds, batch: s.fastBatch, workers: FAST_WORKERS, lastFastAt, continuous: true, repostsToday: t.repost},
      }};
  }
  function overview() { const t = today(); return {settings: settings(), status: status(t), today: t, sources: feeds.stats()}; }
  function actionLog(query = {}) {
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
    const kind = KINDS.includes(query.kind) ? query.kind : null;
    const uid = query.userId != null && query.userId !== '' ? Number(query.userId) : null;
    const before = query.before != null && query.before !== '' ? Number(query.before) : null;   // 上一页最后一条的 id（和 Agen 约定）
    const rows = db.prepare(`SELECT a.*, p.display_name FROM ai_persona_actions a LEFT JOIN profiles p ON p.user_id=a.user_id
      WHERE (? IS NULL OR a.kind=?) AND (? IS NULL OR a.user_id=?) AND (? IS NULL OR a.id<?) ORDER BY a.id DESC LIMIT ?`)
      .all(kind, kind, uid, uid, before, before, limit + 1);
    const more = rows.length > limit, page = rows.slice(0, limit);
    return {log: page.map(r => ({id: r.id, at: r.at, userId: r.user_id, displayName: r.display_name || null, kind: r.kind, target: r.target, refId: r.ref_id,
      ok: !!r.ok, error: r.error, model: r.model, tokens: r.tokens})), nextBefore: more ? page[page.length - 1].id : null};
  }

  // ---------- 头像文件（管理端用管理员令牌取图） ----------
  function avatarFile(userId) {
    const row = q.persona.get(Number(userId));
    if (!row) return null;
    const pr = q.profileOf.get(row.user_id) || {};
    if (!pr.avatar_image || !deps.media) return null;
    try { return deps.media.fileOf(adapter.getUser(row.user_id), pr.avatar_image); } catch { return null; }
  }
  /** 给 Dift 在 index.mjs 的 http 处理里挂：GET /api/admin/ai/personas/accounts/:userId/avatar（需要管理员令牌）。
   *  用法：const m = AVATAR_ROUTE_RE.exec(path); if (m) return personas.serveAvatar(req, res, m[1], {adminAuth, headers: corsHeaders(req), sendError: e => send(e.s, …)}); */
  function serveAvatar(req, res, userId, {adminAuth, headers = {}, readFile, sendError} = {}) {
    try { adminAuth(req); } catch (e) { if (sendError) return sendError(e); res.writeHead(401, headers); return res.end(); }
    const f = avatarFile(userId);
    const row = q.persona.get(Number(userId));
    if (!f) {
      const name = row ? (q.profileOf.get(row.user_id) || {}).display_name || '' : '';
      const svg = decodeURIComponent(letterAvatarData(name).replace(/^data:image\/svg\+xml;utf8,/, ''));
      res.writeHead(row ? 200 : 404, {...headers, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff'});
      return res.end(row ? svg : '');
    }
    const buf = (readFile || readFileSync)(f.path);
    res.writeHead(200, {...headers, 'Content-Type': f.mime, 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff'});
    return res.end(req.method === 'HEAD' ? undefined : buf);
  }

  // ---------- 管理端路由（交给 Dift 挂：Object.assign(routes, personas.routes({adminAuth, ip}))） ----------
  const feedErr = e => { if (e instanceof ApiError) return e; const code = e.code || 'BAD_REQUEST'; return new ApiError(code === 'NOT_FOUND' ? 404 : code === 'EXISTS' ? 409 : 400, code, e.message); };
  function routes({adminAuth, ip = () => null}) {
    const A = req => adminAuth(req);
    return {
      'GET /api/admin/ai/personas'(req) { A(req); return overview(); },
      'POST /api/admin/ai/personas/settings'(req, b) { const {admin} = A(req); return saveSettings(admin, b || {}, ip(req)); },
      'GET /api/admin/ai/personas/accounts'(req) { A(req); return listAccounts(req.query || {}); },
      async 'POST /api/admin/ai/personas/accounts/:userId'(req, b) { const {admin} = A(req); return updateAccount(admin, req.params.userId, b || {}, ip(req)); },
      'POST /api/admin/ai/personas/accounts/:userId/retire'(req, b) { const {admin} = A(req); return retireAccount(admin, req.params.userId, b || {}, ip(req)); },
      'POST /api/admin/ai/personas/accounts/:userId/restore'(req, b) { const {admin} = A(req); return restoreAccount(admin, req.params.userId, b || {}, ip(req)); },
      'POST /api/admin/ai/personas/stop-all'(req, b) { const {admin} = A(req); return stopAll(admin, b || {}, ip(req)); },
      async 'POST /api/admin/ai/personas/run'(req, b) {
        const {admin} = A(req); const body = b || {};
        if (body.kind != null && !MANUAL_KINDS.includes(body.kind)) throw new ApiError(400, 'BAD_KIND', '动作类型不正确');
        const r = await tick({force: true, kind: body.kind || null, userId: body.userId || null, skipFeeds: !!body.skipFeeds});
        adapter.audit(admin.id, 'admin.ai.personas.run', 'personas', {kind: body.kind || null, actions: r.actions.length});
        return {result: r, ...overview()};
      },
      'GET /api/admin/ai/personas/sources'(req) { A(req); return {sources: feeds.list()}; },
      async 'POST /api/admin/ai/personas/sources'(req, b) { const {admin} = A(req); try { const s = await feeds.add(b || {}); adapter.audit(admin.id, 'admin.ai.personas.source_add', 'source:' + s.id, {url: s.url}); return {source: s}; } catch (e) { throw feedErr(e); } },
      'POST /api/admin/ai/personas/sources/:id'(req, b) { const {admin} = A(req); try { const s = feeds.update(req.params.id, b || {}); adapter.audit(admin.id, 'admin.ai.personas.source_update', 'source:' + s.id, b || {}); return {source: s}; } catch (e) { throw feedErr(e); } },
      'POST /api/admin/ai/personas/sources/:id/delete'(req) { const {admin} = A(req); try { const r = feeds.remove(req.params.id); adapter.audit(admin.id, 'admin.ai.personas.source_delete', 'source:' + r.deleted, null); return r; } catch (e) { throw feedErr(e); } },
      async 'POST /api/admin/ai/personas/sources/:id/test'(req) {
        A(req); const s = feeds.byId(req.params.id);
        if (!s) throw new ApiError(404, 'NOT_FOUND', '来源不存在');
        try { return await feeds.test(s.url, {convert: s.convert}); } catch (e) { return {ok: false, items: [], error: String(e.message || e).slice(0, 200)}; }
      },
      'GET /api/admin/ai/personas/log'(req) { A(req); return actionLog(req.query || {}); },
      async 'GET /api/admin/ai/personas/avatar-styles'(req) { A(req); return {styles: await avatarStylesWithPreview()}; },
    };
  }

  let timer = null, fastTimer = null, aiIntervalMs = 30e3;
  /** 快速通道定时器：按当前设置的 fastIntervalSeconds 建；改设置后调它重建就立即生效，不用重启 nova。 */
  function scheduleFastTimer() {
    if (fastTimer) { clearInterval(fastTimer); fastTimer = null; }
    if (env.AI_PERSONAS !== '1') return false;
    const fastMs = Math.max(1000, (settings().fastIntervalSeconds || 5) * 1000);
    fastTimer = setInterval(() => { tickFast().catch(e => { lastError = String(e.message || e).slice(0, 200); }); }, fastMs);
    if (fastTimer.unref) fastTimer.unref();
    return true;
  }
  /** 两条通道各一个定时器：AI 通道每 intervalMs（默认 30 秒）一轮按频率跑；
   *  快速通道每 fastIntervalSeconds 秒一轮持续跑。环境变量 AI_PERSONAS=1 才启动
   *  （和 ADMIN_AI_AUTO_ADS 一样的保险）；还要管理端开关打开才会真的动。 */
  function start(intervalMs = 30e3) {
    if (timer || env.AI_PERSONAS !== '1') return false;
    aiIntervalMs = intervalMs;
    timer = setInterval(() => { tick().catch(e => { lastError = String(e.message || e).slice(0, 200); }); }, intervalMs);
    if (timer.unref) timer.unref();
    scheduleFastTimer();
    return true;
  }
  function stop() { if (timer) clearInterval(timer); timer = null; if (fastTimer) clearInterval(fastTimer); fastTimer = null; }

  return {settings, saveSettings, ensureCount, listAccounts, updateAccount, retireAccount, restoreAccount, stopAll, tick, tickFast, actOnce, actFast, doFollow, overview, status, today,
    actionLog, avatarFile, serveAvatar, routes, start, stop, feeds, adapter, isPersona: id => !!q.persona.get(Number(id))};
}
