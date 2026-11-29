// 2.0.7 管理端 AI 服务商：可以在管理端添加 / 修改 / 删除各家 AI 接口，并选一家作为“当前使用”。
// AI 助手、广告文案、AI 自动发帖都走“当前使用”的这一家；联网搜索只有智谱支持，当前这家不支持时自动改用智谱。
//
// 安全规则：
// 1. 密钥只存在服务端：AES-256-GCM 加密后存 ai_providers.key_enc。加密用的密钥优先取环境变量 ADMIN_AI_KEY_SECRET，
//    没有就在数据库同一目录生成 ai-keys.secret（权限 600）；内存数据库（测试）用进程内随机密钥。
// 2. 任何接口都只返回打码后的密钥（sk-…abcd），永远不返回完整密钥；也不写进日志和审计。
// 3. 服务器 .env 里原来的智谱密钥（AI_API_KEY / ZHIPU_API_KEY + AI_API_BASE）作为固定的“服务器默认”服务商（id = env），
//    不能在管理端删除；没选别家或别家不可用时一律退回它，所以部署后原有功能不受影响。
// 4. 按之前的决定不使用 DeepSeek：类型列表里保留（余额接口已写好），但不能添加或设为当前使用。
// 5. 这里没有任何付款、退款、充值相关能力；这些接口也不允许 AI 助手代调（见 ai-quota.mjs 的路由）。
import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync, chmodSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {ApiError} from './errors.mjs';
import {DEFAULT_AI_MODEL} from './ai-model.mjs';

export const ZHIPU_BASE = 'https://open.bigmodel.cn/api/paas/v4';
export const ENV_ID = 'env';

/** 支持的服务商类型。balance = 有没有官方 / 控制台余额接口（见 ai-quota.mjs 的 BALANCE_ADAPTERS）。 */
export const PROVIDER_TYPES = [
  {type: 'zhipu', name: '智谱 AI', base: ZHIPU_BASE, model: DEFAULT_AI_MODEL, search: true, balance: true, currency: 'CNY', note: '支持联网搜索；余额来自智谱控制台接口'},
  {type: 'moonshot', name: 'Kimi（月之暗面）', base: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', search: false, balance: true, currency: 'CNY', note: '官方余额接口'},
  {type: 'siliconflow', name: '硅基流动', base: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', search: false, balance: true, currency: 'CNY', note: '余额接口（官方可能已停用，失败时改为估算）'},
  {type: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', search: false, balance: true, currency: 'USD', note: '官方 Credits / Key 额度接口'},
  {type: 'dashscope', name: '阿里云百炼（通义千问）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-turbo', search: false, balance: false, currency: 'CNY', note: 'API Key 查不到余额，按本地用量估算'},
  {type: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', search: false, balance: false, currency: 'USD', note: 'API Key 查不到余额，按本地用量估算'},
  {type: 'custom', name: '其他 OpenAI 兼容接口', base: '', model: '', search: false, balance: false, currency: 'CNY', note: '按本地用量估算'},
  {type: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-chat', search: false, balance: true, currency: 'CNY', blocked: true, note: '按之前的决定暂不使用 DeepSeek'},
];
const TYPE = new Map(PROVIDER_TYPES.map(t => [t.type, t]));
export const typeInfo = t => TYPE.get(t) || TYPE.get('custom');
const banned = s => /deepseek/i.test(String(s || ''));

/** 2.1.4：一个接口只负责一个模块——加了多个 GLM 密钥也不再只是“备用”，
//  而是各管一摊：GLM #1 管 AI 审帖、#2 管 AI 发帖、#3 管机器人发帖、#4 管机器人评论 / 回复。
//  没指定用途的接口是通用备用：某个用途没人管时才轮到它（先走“当前使用”）。
//  2.1.4（R2-2）：deity 是孤儿键，从没有任何调用方，删掉；真正的审帖走 review，label 叫“AI 审帖”。
//  nickname 也删掉：昵称生成是本地词库（ai-personas.mjs 的 NAME_A/NAME_B），不调 LLM，没有调用路径。 */
export const AI_PROVIDER_PURPOSES = Object.freeze([
  {id: 'posting', label: 'AI 发帖'},
  {id: 'bot_post', label: 'AI 机器人发帖'},
  {id: 'bot_comment', label: 'AI 机器人评论 / 回复'},
  {id: 'review', label: 'AI 审帖'},
  {id: 'assistant', label: 'AI 助手'},
]);
const PURPOSE_IDS = new Set(AI_PROVIDER_PURPOSES.map(p => p.id));
export const purposeLabel = id => AI_PROVIDER_PURPOSES.find(p => p.id === id)?.label || '';

/** 打码：只露前 3 位和后 4 位，例如 sk-…abcd；太短的只显示 ****。 */
export function maskKey(k) {
  const s = String(k || '');
  if (!s) return '';
  if (s.length < 10) return '****';
  return s.slice(0, 3) + '…' + s.slice(-4);
}

/** 加解密：v1:<iv>.<tag>.<密文>（base64url）。 */
export function createKeyBox({secret, dbPath} = {}) {
  let key;
  if (secret) key = createHash('sha256').update(String(secret)).digest();
  else if (dbPath && dbPath !== ':memory:') {
    const f = join(dirname(dbPath), 'ai-keys.secret');
    if (existsSync(f)) key = Buffer.from(readFileSync(f, 'utf8').trim(), 'base64');
    if (!key || key.length !== 32) {
      key = randomBytes(32);
      writeFileSync(f, key.toString('base64') + '\n', {mode: 0o600});
      try { chmodSync(f, 0o600); } catch {}
    }
  } else key = randomBytes(32);
  return {
    seal(plain) {
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
      return 'v1:' + [iv, c.getAuthTag(), ct].map(b => b.toString('base64url')).join('.');
    },
    open(sealed) {
      const m = /^v1:([^.]+)\.([^.]+)\.(.+)$/.exec(String(sealed || ''));
      if (!m) return null;
      try {
        const d = createDecipheriv('aes-256-gcm', key, Buffer.from(m[1], 'base64url'));
        d.setAuthTag(Buffer.from(m[2], 'base64url'));
        return Buffer.concat([d.update(Buffer.from(m[3], 'base64url')), d.final()]).toString('utf8');
      } catch { return null; }
    },
  };
}

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const normBase = s => String(s || '').trim().replace(/\/+$/, '');
function checkBase(raw) {
  let u;
  try { u = new URL(normBase(raw)); } catch { throw new ApiError(400, 'BAD_BASE_URL', '接口地址格式不对，例如 https://api.example.com/v1'); }
  if (u.protocol !== 'https:') throw new ApiError(400, 'BAD_BASE_URL', '接口地址必须是 https:// 开头');
  if (u.username || u.password) throw new ApiError(400, 'BAD_BASE_URL', '接口地址里不能带账号密码');
  if (u.search || u.hash) throw new ApiError(400, 'BAD_BASE_URL', '接口地址里不能带 ? 或 # 参数');
  return normBase(u.href);
}

export function createAiProviders(db, {env = process.env, now = Date.now, dbPath, aiModel = null} = {}) {
  const box = createKeyBox({secret: env.ADMIN_AI_KEY_SECRET, dbPath});
  // 2.1.4（R2-2/R2-1）：deity / nickname 已从用途列表删除，旧数据里残留的这两个用途在补列后立即清掉。
  // 不写成 SQL 迁移：060 建表时没有 purpose 列，旧库的列是这里运行时补的，迁移先于本模块执行，UPDATE 会报“没有这个列”导致启动失败。
  try { if (!db.prepare('PRAGMA table_info(ai_providers)').all().some(c => c.name === 'purpose')) db.exec('ALTER TABLE ai_providers ADD COLUMN purpose TEXT'); } catch {}
  try { db.exec("UPDATE ai_providers SET purpose=NULL WHERE purpose IN ('deity','nickname')"); } catch {}
  const q = {
    all: db.prepare('SELECT * FROM ai_providers ORDER BY created_at, rowid'),
    get: db.prepare('SELECT * FROM ai_providers WHERE id=?'),
    ins: db.prepare('INSERT INTO ai_providers(id,type,name,base_url,key_enc,key_hint,model,search,enabled,created_by,created_at,updated_at,purpose) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)'),
    upd: db.prepare('UPDATE ai_providers SET name=?, base_url=?, key_enc=?, key_hint=?, model=?, search=?, enabled=?, updated_at=?, purpose=? WHERE id=?'),
    del: db.prepare('DELETE FROM ai_providers WHERE id=?'),
    getSet: db.prepare('SELECT value FROM admin_ai_settings WHERE key=?'),
    setSet: db.prepare('INSERT INTO admin_ai_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at'),
    delSet: db.prepare('DELETE FROM admin_ai_settings WHERE key=?'),
  };

  // ---- 服务器默认（.env 里的智谱）
  function envProvider() {
    const key = String(env.AI_API_KEY || env.ZHIPU_API_KEY || '').trim();
    const base = normBase(env.AI_API_BASE || ZHIPU_BASE);
    // 2.1.0：服务器默认（智谱）的模型读管理端「AI 模型」设置；没设置时用 .env 原有变量，再没有用 glm-4.7-flash
    const model = aiModel ? aiModel.model(env.ADMIN_AI_MODEL || env.AI_MODEL) : (String(env.ADMIN_AI_MODEL || env.AI_MODEL || '').trim() || DEFAULT_AI_MODEL);
    // 2.1.4（R2-1a）：env 也可以在管理端指定一个用途（存在 admin_ai_settings 的 ai.envPurpose），不指定就是通用备用。
    let purpose = null;
    try { const r = q.getSet.get('ai.envPurpose'); if (r && PURPOSE_IDS.has(String(r.value))) purpose = String(r.value); } catch {}
    return {id: ENV_ID, type: 'zhipu', name: '智谱（服务器默认）', base, model, key, search: true, enabled: true, builtin: true,
      purpose, usable: !!key && !banned(base) && !banned(model), keyBroken: false};
  }
  function fromRow(r) {
    const key = r.key_enc ? box.open(r.key_enc) : '';
    const t = typeInfo(r.type);
    return {id: r.id, type: r.type, name: r.name, base: r.base_url, model: r.model, key: key || '', search: t.search && !!r.search,
      enabled: !!r.enabled, builtin: false, keyHint: r.key_hint || '', keyBroken: !!r.key_enc && !key,
      purpose: r.purpose || null,
      usable: !!r.enabled && !!key && !t.blocked && !banned(r.base_url) && !banned(r.model), createdAt: r.created_at, updatedAt: r.updated_at};
  }
  /** 全部服务商（含密钥，只给服务端内部用）。 */
  const list = () => [envProvider(), ...q.all.all().map(fromRow)];
  const find = id => (id === ENV_ID ? envProvider() : (r => (r ? fromRow(r) : null))(q.get.get(String(id || ''))));
  const activeId = () => { const r = q.getSet.get('ai.activeProvider'); return r ? r.value : ENV_ID; };

  /** 先后顺序（自动切换用）：排第一的永远是“当前使用”（选中的那家），其余按管理员调整的顺序，没排过的按添加时间排在后面。 */
  function order() {
    let ids = [];
    try { const r = q.getSet.get('ai.providerOrder'); ids = r ? JSON.parse(r.value) : []; } catch { ids = []; }
    const all = list(), known = new Set(all.map(p => p.id));
    return [...new Set([activeId(), ...(Array.isArray(ids) ? ids : []), ...all.map(p => p.id)].map(String).filter(id => known.has(id)))];
  }
  const ordered = () => { const all = new Map(list().map(p => [p.id, p])); return order().map(id => all.get(id)).filter(Boolean); };
  /** 调整顺序：第一个就成为“当前使用”。 */
  function setOrder(ids) {
    const all = new Map(list().map(p => [p.id, p]));
    const seq = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(id => all.has(id));
    if (!seq.length) throw new ApiError(400, 'BAD_ORDER', '顺序不对');
    const first = all.get(seq[0]);
    if (typeInfo(first.type).blocked || !first.usable) throw new ApiError(400, 'NOT_READY', '排第一的接口必须已启用且有可用密钥');
    const before = order();
    q.setSet.run('ai.providerOrder', JSON.stringify(seq), now());
    if (first.id === ENV_ID) q.delSet.run('ai.activeProvider'); else q.setSet.run('ai.activeProvider', first.id, now());
    return {before, after: order()};
  }

  /** 当前使用的服务商：选中的那家不可用时退回服务器默认智谱；都不可用返回 null。 */
  function active() {
    const p = find(activeId());
    if (p && p.usable) return p;
    const e = envProvider();
    return e.usable ? e : null;
  }
  /** 按用途找服务商：先找指定了这个用途、可用、按顺序排最前的；这个用途没人管就退回“当前使用”。
   *  服务器默认（.env 的智谱）没有用途时是通用备用，不会抢指定用途的位置。 */
  function resolveProvider(purpose) {
    if (purpose && PURPOSE_IDS.has(purpose)) {
      const hit = ordered().find(p => p.usable && p.purpose === purpose);
      if (hit) return hit;
    }
    return active();
  }
  /** 只找管这个用途的可用服务商（不回落）：给需要“有专人管才用、没人管就走老路”的调用方用（例如 AI 助手）。
   *  没人管时返回 null，调用方自己决定回落行为。 */
  function providerFor(purpose) {
    if (!purpose || !PURPOSE_IDS.has(purpose)) return null;
    return ordered().find(p => p.usable && p.purpose === purpose) || null;
  }
  /** 某个用途的可用服务商（按顺序）：failover 只在同一个用途里切，额度用完也不会串到别的模块去。
   *  这个用途没人管时只列没指定用途的通用备用（先走“当前使用”），绝不把别的模块的专用接口拉进来。 */
  function providersFor(purpose) {
    const all = ordered().filter(p => p.usable);
    if (!purpose || !PURPOSE_IDS.has(purpose)) return all;
    const mine = all.filter(p => p.purpose === purpose);
    return mine.length ? mine : all.filter(p => !p.purpose);
  }
  /** 联网搜索用的服务商：当前这家支持就用它，否则用服务器默认智谱，再否则用第一家可用的智谱。 */
  function searchProvider() {
    const a = active();
    if (a && a.search) return a;
    const e = envProvider();
    if (e.usable) return e;
    return list().find(p => p.usable && p.search) || null;
  }
  /** 按请求网址找是哪一家（用量统计用）。 */
  function attribute(url) {
    const u = String(url || '');
    let best = null;
    for (const p of list()) if (p.base && u.startsWith(p.base + '/') && (!best || p.base.length > best.base.length || (p.base === best.base && p.id === activeId()))) best = p;
    if (best) return best.id;
    try { return 'host:' + new URL(u).hostname; } catch { return 'unknown'; }
  }

  /** 给前端的公开信息：绝不含完整密钥。 */
  function pub(p) {
    const t = typeInfo(p.type);
    return {id: p.id, type: p.type, typeName: t.name, name: p.name, baseUrl: p.base, model: p.model,
      keyMasked: p.builtin ? (p.key ? maskKey(p.key) : '') : (p.keyHint || ''), hasKey: !!p.key || (!p.builtin && !!p.keyHint),
      keyBroken: !!p.keyBroken, search: !!p.search, searchCapable: !!t.search, enabled: !!p.enabled, builtin: !!p.builtin, usable: !!p.usable,
      purpose: p.purpose || null, purposeLabel: purposeLabel(p.purpose),
      balanceApi: !!t.balance, blocked: !!t.blocked, active: false};
  }
  // 每个模块实际生效的模型（2.1.0 fix10）：有专属接口的模块用专属接口自己的模型，没有专属
  // 的走通用备用（「当前使用」的接口；是服务器默认 env 时就是全局「AI 模型」设置）。
  // 全局「AI 模型」卡片真正控制的是：服务器默认（env）接口的模型 = 没有专属接口的模块的
  // 备用模型 + 用户端 AI 助手/翻译的模型。管理端对话（AI 助手）走「当前使用」的接口模型；
  // 昵称生成目前没有调用方，标 used:false。deity 不在这里单列：它没有调用方，且 fix4 已从
  // AI_PROVIDER_PURPOSES 里删除它（本分支基线里还有，枚举时会自动带一个 used:false 的条目）。
  function effectiveModels() {
    const act = active();
    const globalModel = aiModel ? aiModel.get().model : (String(env.AI_MODEL || '').trim() || '');
    const global = {model: globalModel, source: 'global'};
    const models = {};
    for (const pu of AI_PROVIDER_PURPOSES) {
      const dedicated = ordered().find(p => p.usable && p.purpose === pu.id);
      if (dedicated) { models[pu.id] = {model: dedicated.model, source: 'provider', providerId: dedicated.id, providerName: dedicated.name, used: true}; continue; }
      if (pu.id === 'assistant') {
        // 管理端对话用「当前使用」的接口；用户端助手/翻译始终用全局模型 + 服务器默认密钥。
        models[pu.id] = act ? {model: act.model, source: act.builtin ? 'global' : 'active', providerId: act.id, providerName: act.name, used: true,
          note: '管理端对话用「当前使用」的接口；用户端助手/翻译始终用全局模型'} : {...global, used: true};
        continue;
      }
      if (pu.id === 'nickname' || pu.id === 'deity') { models[pu.id] = {...global, providerId: act ? act.id : null, providerName: act ? act.name : null, used: false, note: '目前没有模块调用'}; continue; }
      // posting / bot_post / bot_comment / review：走通用备用（当前使用的接口）；是 env 时就是全局模型。
      models[pu.id] = act ? {model: act.model, source: act.builtin ? 'global' : 'active', providerId: act.id, providerName: act.name, used: true} : {...global, used: true};
    }
    return {globalModel, models};
  }
  function overview() {
    const a = active(), aid = activeId();
    const s = searchProvider();
    return {
      providers: ordered().map((p, i) => ({...pub(p), active: !!a && a.id === p.id, selected: p.id === aid, priority: i + 1})),
      order: order(),
      effectiveModels: effectiveModels(),
      purposes: AI_PROVIDER_PURPOSES,
      activeId: a ? a.id : null, selectedId: aid, fallback: !!a && a.id !== aid,
      searchProviderId: s ? s.id : null,
      types: PROVIDER_TYPES.map(t => ({type: t.type, name: t.name, baseUrl: t.base, model: t.type === 'zhipu' ? envProvider().model : t.model, searchCapable: t.search, balanceApi: t.balance, blocked: !!t.blocked, note: t.note})),
      keyStorage: env.ADMIN_AI_KEY_SECRET ? 'env_secret' : (dbPath && dbPath !== ':memory:' ? 'secret_file' : 'memory'),
    };
  }

  function save(admin, body = {}, id) {
    const old = id ? q.get.get(String(id)) : null;
    // 2.1.4（R2-1a）：服务器默认（env）的密钥 / 地址 / 模型都在 .env 里，不能在这里改；
    // 但用途可以配：只接受 purpose 字段，其它字段一律按 BUILTIN 拒绝。用途存在 admin_ai_settings 的 ai.envPurpose。
    if (id === ENV_ID) {
      const keys = Object.keys(body || {}).filter(k => k !== 'purpose');
      if (keys.length) throw new ApiError(400, 'BUILTIN', '服务器默认的智谱在服务器 .env 里配置，不能在这里修改（只能改用途）');
      const purpose = body.purpose == null || body.purpose === '' ? null : String(body.purpose).trim();
      if (purpose && !PURPOSE_IDS.has(purpose)) throw new ApiError(400, 'BAD_PURPOSE', '用途不对：可选 ' + AI_PROVIDER_PURPOSES.map(p => p.label).join(' / '));
      const before = envProvider().purpose;
      if (purpose) q.setSet.run('ai.envPurpose', purpose, now()); else q.delSet.run('ai.envPurpose');
      const e = envProvider();
      return {id: ENV_ID, created: false, changed: before !== e.purpose ? ['purpose'] : [],
        detail: {type: e.type, name: e.name, baseUrl: e.base, model: e.model, search: e.search, enabled: e.enabled, purpose: e.purpose, purposeLabel: purposeLabel(e.purpose), keyMasked: e.key ? maskKey(e.key) : ''}};
    }
    if (id && !old) throw new ApiError(404, 'NOT_FOUND', '没有找到这个服务商');
    const type = old ? old.type : String(body.type || '').trim();
    const t = TYPE.get(type);
    if (!t) throw new ApiError(400, 'BAD_TYPE', '请选择服务商类型');
    if (t.blocked) throw new ApiError(400, 'BLOCKED_PROVIDER', '按之前的决定暂不使用 DeepSeek');
    const name = clip(body.name != null ? body.name : (old ? old.name : t.name), 30) || t.name;
    const base = checkBase(body.baseUrl != null && String(body.baseUrl).trim() ? body.baseUrl : (old ? old.base_url : t.base));
    const model = clip(body.model != null && String(body.model).trim() ? body.model : (old ? old.model : t.model), 80);
    if (!model) throw new ApiError(400, 'BAD_MODEL', '请填写模型名');
    if (banned(base) || banned(model)) throw new ApiError(400, 'BLOCKED_PROVIDER', '按之前的决定暂不使用 DeepSeek');
    const rawKey = body.apiKey != null ? String(body.apiKey).trim() : '';
    if (rawKey && (rawKey.length < 8 || rawKey.length > 400 || /\s/.test(rawKey))) throw new ApiError(400, 'BAD_KEY', '密钥格式不对');
    if (!old && !rawKey) throw new ApiError(400, 'BAD_KEY', '请填写 API 密钥');
    const keyEnc = rawKey ? box.seal(rawKey) : old.key_enc;
    const keyHint = rawKey ? maskKey(rawKey) : old.key_hint;
    const search = t.search ? (body.search != null ? (body.search ? 1 : 0) : (old ? old.search : 1)) : 0;
    const enabled = body.enabled != null ? (body.enabled ? 1 : 0) : (old ? old.enabled : 1);
    // 用途：一个接口只负责一个模块；传空字符串 = 不指定（通用备用）。服务器默认（env）不能在管理端改密钥等，没有用途时走 ai.envPurpose。
    const purpose = body.purpose == null || body.purpose === '' ? (old ? (old.purpose || null) : null) : String(body.purpose).trim();
    if (purpose && !PURPOSE_IDS.has(purpose)) throw new ApiError(400, 'BAD_PURPOSE', '用途不对：可选 ' + AI_PROVIDER_PURPOSES.map(p => p.label).join(' / '));
    const ts = now();
    let pid = old ? old.id : '';
    if (old) q.upd.run(name, base, keyEnc, keyHint, model, search, enabled, ts, purpose, old.id);
    else { pid = 'aiprov_' + randomBytes(6).toString('hex'); q.ins.run(pid, type, name, base, keyEnc, keyHint, model, search, enabled, admin ? admin.id : null, ts, ts, purpose); }
    const changed = old ? ['name', 'base', 'model', 'search', 'enabled', 'purpose'].filter((k, i) => [old.name, old.base_url, old.model, old.search, old.enabled, old.purpose || null][i] !== [name, base, model, search, enabled, purpose][i]) : [];
    if (rawKey && old) changed.push('apiKey');
    return {id: pid, created: !old, changed, detail: {type, name, baseUrl: base, model, search: !!search, enabled: !!enabled, purpose, purposeLabel: purposeLabel(purpose), keyMasked: keyHint}};
  }
  function remove(id) {
    if (id === ENV_ID) throw new ApiError(400, 'BUILTIN', '服务器默认的智谱不能删除');
    const r = q.get.get(String(id || ''));
    if (!r) throw new ApiError(404, 'NOT_FOUND', '没有找到这个服务商');
    q.del.run(r.id);
    const wasSelected = activeId() === r.id;
    if (wasSelected) q.delSet.run('ai.activeProvider');
    return {id: r.id, name: r.name, type: r.type, wasSelected};
  }
  function setActive(id) {
    const p = find(id);
    if (!p) throw new ApiError(404, 'NOT_FOUND', '没有找到这个服务商');
    if (typeInfo(p.type).blocked) throw new ApiError(400, 'BLOCKED_PROVIDER', '按之前的决定暂不使用 DeepSeek');
    if (!p.enabled) throw new ApiError(400, 'DISABLED', '这个服务商已停用，先启用再切换');
    if (!p.usable) throw new ApiError(400, 'NOT_READY', p.keyBroken ? '这个服务商的密钥无法解密，请重新填写密钥' : '这个服务商还没有可用的密钥');
    const from = activeId();
    if (p.id === ENV_ID) q.delSet.run('ai.activeProvider'); else q.setSet.run('ai.activeProvider', p.id, now());
    q.setSet.run('ai.providerOrder', JSON.stringify([p.id, ...order().filter(id => id !== p.id)]), now());
    return {from, to: p.id, name: p.name};
  }

  return {list, find, active, activeId, resolveProvider, providerFor, providersFor, searchProvider, attribute, pub, overview, save, remove, setActive, envProvider, order, ordered, setOrder};
}
