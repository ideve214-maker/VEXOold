// notifkit 适配层：把站内通知的“发出”一段交给自托管的 notifkit 服务。
// 收件箱仍在 NOVA（notifkit 没有站内收件箱，本模块不碰收件箱）。
//
// 原则：
// - 只做 HTTP 调用，永远不抛错、不阻塞业务。notifkit 不可用（未配置/超时/
//   断网/返回非 2xx）时只记数，收件箱不受影响。
// - 配置只从环境变量读，不硬编码、不进仓库、不进日志、不进状态接口返回值：
//   NOTIFKIT_URL（notifkit 服务地址，如 http://127.0.0.1:3000）
//   NOTIFKIT_API_KEY（项目密钥，admin 角色；或管理员密钥 + NOTIFKIT_PROJECT_ID）
//   NOTIFKIT_PROJECT_ID（使用管理员密钥时必填）
//   NOTIFKIT_TEMPLATE（默认 nova-notification）
//   NOTIFKIT_CHANNELS（逗号分隔，默认 push；FCM 接好后仍是 push）
//   NOTIFKIT_TIMEOUT_MS（默认 5000）
//   NOTIFKIT_ENABLED（默认开；设为 0 时整个适配器停用）
// - 总开关在 app_flags（notifkit），由 notifications.mjs 的 notifkitEnabled
//   回调传入；开关关掉时 send() 不发请求。

const DEFAULT_TEMPLATE = 'nova-notification';
const DEFAULT_TIMEOUT_MS = 5000;

function cleanUrl(raw) {
  const u = String(raw || '').trim().replace(/\/+$/, '');
  return u || null;
}

function parseChannels(raw) {
  const list = String(raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.length ? [...new Set(list)] : ['push'];
}

function parseTimeout(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_TIMEOUT_MS;
}

export function createNotifkitAdapter({env = process.env, fetchImpl = globalThis.fetch, now = Date.now} = {}) {
  const url = cleanUrl(env.NOTIFKIT_URL || '');
  const apiKey = String(env.NOTIFKIT_API_KEY || '').trim();
  const projectId = String(env.NOTIFKIT_PROJECT_ID || '').trim();
  const template = String(env.NOTIFKIT_TEMPLATE || DEFAULT_TEMPLATE).trim() || DEFAULT_TEMPLATE;
  const channels = parseChannels(env.NOTIFKIT_CHANNELS);
  const timeoutMs = parseTimeout(env.NOTIFKIT_TIMEOUT_MS);
  const envEnabled = String(env.NOTIFKIT_ENABLED ?? '1').trim().toLowerCase() !== '0';
  const configured = Boolean(url && apiKey);

  let sent = 0;
  let failed = 0;
  let lastError = null;
  let lastOkAt = null;

  function headers(extra = {}) {
    const h = {'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey, ...extra};
    if (projectId) h['x-project-id'] = projectId;
    return h;
  }

  // 统一走这个调用：任何异常都收敛成 {ok:false, error}，绝不抛错。
  async function call(path, {method = 'GET', body, extraHeaders = {}, timeout = timeoutMs} = {}) {
    if (!configured) return {ok: false, status: 0, error: 'unconfigured'};
    const ctrl = new AbortController();
    let timer;
    // 双保险：AbortController 让真 fetch 断开连接；Promise.race 保证即使
    // fetch 实现忽略 signal 也不会无限等下去。
    const timeoutP = new Promise((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(Object.assign(new Error('timeout'), {name: 'AbortError'}));
      }, timeout);
    });
    try {
      const res = await Promise.race([fetchImpl(url + path, {
        method,
        headers: headers(extraHeaders),
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      }), timeoutP]);
      const text = await res.text().catch(() => '');
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      if (!res.ok) return {ok: false, status: res.status, error: (json && (json.message || json.error)) || ('http ' + res.status), json};
      return {ok: true, status: res.status, json, text};
    } catch (e) {
      const msg = e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e);
      return {ok: false, status: 0, error: msg};
    } finally {
      clearTimeout(timer);
    }
  }

  // 发一条通知。幂等键用收件箱的 dedupeKey（有）或 nova:<通知 id>（无），
  // notifkit 24 小时内丢弃重复键，重复投递不会重复发。
  async function send({userId, email, kind, title, body, refType, refId, dedupeKey, notificationId} = {}) {
    if (!configured) return {ok: false, skipped: 'unconfigured'};
    if (!envEnabled) return {ok: false, skipped: 'disabled'};
    const uid = Number(userId);
    if (!Number.isFinite(uid)) return {ok: false, skipped: 'bad-user'};
    const user = email ? {id: 'nova-' + uid, email} : 'nova-' + uid;
    const key = dedupeKey || (notificationId ? 'nova:' + notificationId : null);
    const r = await call('/v1/notify', {
      method: 'POST',
      extraHeaders: key ? {'x-idempotency-key': key} : {},
      body: {
        user,
        template,
        channels,
        data: {title: title || '', body: body || '', kind: kind || '', refType: refType || '', refId: refId || ''},
      },
    });
    if (r.ok) {
      sent += 1;
      lastOkAt = now();
      return {ok: true, status: r.status, json: r.json};
    }
    failed += 1;
    lastError = r.error || 'unknown';
    return {ok: false, error: r.error, status: r.status};
  }

  // 读端三个接口只做探查，全部 best-effort；返回原样，供管理端状态页展示。
  async function check() {
    if (!configured) return {ok: false, error: 'unconfigured'};
    const r = await call('/v1/system/health');
    return r.ok ? {ok: true, status: r.status, body: r.json} : {ok: false, status: r.status, error: r.error};
  }

  async function metrics() {
    if (!configured) return {ok: false, error: 'unconfigured'};
    const r = await call('/v1/system/metrics');
    return r.ok ? {ok: true, status: r.status, body: r.json} : {ok: false, status: r.status, error: r.error};
  }

  async function logs(limit = 20) {
    if (!configured) return {ok: false, error: 'unconfigured', rows: []};
    const n = Math.max(1, Math.min(100, Number(limit) || 20));
    const r = await call('/v1/notifications/logs?limit=' + n);
    if (!r.ok) return {ok: false, status: r.status, error: r.error, rows: []};
    const body = r.json;
    const rows = Array.isArray(body) ? body : (body && (body.logs || body.data || body.items)) || [];
    return {ok: true, status: r.status, rows: Array.isArray(rows) ? rows : []};
  }

  function status(flagOn) {
    const flag = flagOn !== false;
    return {
      configured,
      envEnabled,
      flagOn: flag,
      enabled: configured && envEnabled && flag,
      url: url || null,
      template,
      channels: [...channels],
      sent,
      failed,
      lastError,
      lastOkAt,
    };
  }

  async function snapshot(flagOn) {
    const base = status(flagOn);
    if (!base.configured) return {...base, health: null, metrics: null, logs: null};
    const [health, m, l] = await Promise.all([check(), metrics(), logs(20)]);
    return {...base, health, metrics: m, logs: l};
  }

  return {configured, envEnabled, template, channels: [...channels], send, check, metrics, logs, status, snapshot};
}
