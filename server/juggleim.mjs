// JuggleIM 适配层：把聊天的“发出 / 撤回 / 已读 / 历史查询”一段交给自托管的
// JuggleIM im-server（Go + MySQL），NOVA 的 Node 服务当它的业务服务用。
//
// 原则：
// - 配置只从环境变量读，不硬编码、不进仓库、不进日志、不进状态接口返回值：
//   NOVA_JUGGLEIM（模式：off / pilot / dual / on，默认 off；dual 是 pilot
//     的别名，指双写阶段；on 指读切新路）
//   JIM_API_BASE（默认 http://127.0.0.1:9001）
//   JIM_APP_KEY（默认 nova）
//   JIM_APP_SECRET（必填；未配置时适配器 inert，聊天全部走老路）
//   JIM_WS_URL（默认 wss://47.239.0.90；只发给客户端，不参与签名）
//   JIM_TIMEOUT_MS（默认 5000）
// - 只做 HTTP 调用，永远不抛错、不阻塞业务。JuggleIM 不可用（未配置/超时/
//   断网/返回非 2xx）时只记数，SQLite 老路不受影响。
// - 签名按 JuggleIM 的规则：signature = SHA1(app_secret + nonce + timestamp)，
//   头是 appkey / nonce / timestamp / signature（见 im-server v1.8.17
//   services/apigateway/apis/signature.go）。
// - E2EE 密文只做原串透传：密文进 content 原样放，不解析、不改写、不解密。
//   敏感词过滤是 JuggleIM 服务端的开关（OpenSensitive，默认 false），本适配
//   器永远不打开它；requiredServerSettings() 会把它列为部署必填项。
// - 消息 id 映射：NOVA 的 mg_… id 是 21 字符，JuggleIM 的 msg_id 上限 20 字
//   符，装不下——映射关系记在 SQLite 的 jim_conv_map / jim_msg_map（迁移
//   073_jim_map.sql），由本模块读写；表不存在时映射函数返回 null（不抛错）。

import {createHash, randomBytes} from 'node:crypto';

const DEFAULT_API_BASE = 'http://127.0.0.1:9001';
const DEFAULT_APP_KEY = 'nova';
const DEFAULT_WS_URL = 'wss://47.239.0.90'; // 裸 host：SDK 会自己在后面拼 /im 和 /health，带 /im 后缀会连到 /im/im
const DEFAULT_TIMEOUT_MS = 5000;
const TEXT_TYPE = 'jg:text';
const RECALL_MS = 2 * 60 * 1000; // 撤回时间窗：2 分钟，和 chats.mjs 的 RECALL_MS 一致
const CT_MAX = 32 * 1024; // E2EE 密文上限，和 e2ee.mjs 的 CT_MAX 一致

// 由 NOVA 消息 id 派生的 JuggleIM msg_id（18 字符，在 20 上限内；确定性，
// 重复跑得到同一个 id）。发消息时先传给 JuggleIM（SendMsgReq.msg_id），
// 服务端收到后就能立刻把 jimMsgId 写进响应和 SSE 事件，客户端靠它去重；
// 如果 JuggleIM 返回了另一个 id，sendMessage 会用返回的 id 更新映射。
export function derivedJimMsgId(novaMsgId) {
  return 'im' + createHash('sha1').update(String(novaMsgId), 'utf8').digest('hex').slice(0, 16);
}

// JuggleIM 服务端必须保持的设置（部署期核对；本适配器不改这些值）。
export const REQUIRED_SERVER_SETTINGS = Object.freeze([
  {key: 'OpenSensitive', want: false, why: '敏感词过滤开启后会改写 jg:text 内容，密文会被破坏'},
  {key: 'HisMsgSaveDay', want: 0, why: '默认 180 天会删旧消息；设为 0 才不清理'},
  {key: 'adminPassword', want: 'changed', why: '管理后台默认密码 admin/123456 必须在部署当天改掉'},
]);

export function normalizeMode(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'on') return 'on';
  if (s === 'pilot' || s === 'dual' || s === '1' || s === 'true' || s === 'yes') return 'pilot';
  return 'off';
}

export function signRequest(appSecret, nonce, timestamp) {
  return createHash('sha1').update(String(appSecret) + String(nonce) + String(timestamp), 'utf8').digest('hex');
}

// 内容编码：{"content": "...", "extra": "..."}。extra 是 JSON 字符串。
// 明文和密文都走同一个编码；密文是原串，编解码不碰它的字节。
export function encodeContent(text, extra) {
  const content = String(text ?? '');
  const ex = extra == null ? '' : (typeof extra === 'string' ? extra : JSON.stringify(extra));
  return JSON.stringify({content, extra: ex});
}

export function decodeContent(raw) {
  const s = String(raw ?? '');
  try {
    const o = JSON.parse(s);
    if (o && typeof o === 'object' && typeof o.content === 'string') {
      let extra = null;
      if (typeof o.extra === 'string' && o.extra) { try { extra = JSON.parse(o.extra); } catch { extra = o.extra; } }
      else if (o.extra != null && o.extra !== '') extra = o.extra;
      return {content: o.content, extra};
    }
  } catch {}
  return {content: s, extra: null};
}

// 发消息接口的 data 是数组（每接收方一条：[{target_id, msg_id}]），不是对象；
// 其他接口的 data 是对象。统一取第一条（对象时原样返回）。
export function firstDataRow(data) {
  if (Array.isArray(data)) return data[0] || {};
  return data || {};
}

// 撤回时间窗判断（和 chats.mjs 的 recall() 同一条规则）。
export function recallAllowed(createdAt, nowMs = Date.now()) {
  return Number(nowMs) - Number(createdAt) <= RECALL_MS;
}

function cleanBase(raw) {
  return String(raw || '').trim().replace(/\/+$/, '') || null;
}

function parseTimeout(raw) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_TIMEOUT_MS;
}

export function createJuggleimAdapter({env = process.env, fetchImpl = globalThis.fetch, now = Date.now, db = null} = {}) {
  const rawMode = String(env.NOVA_JUGGLEIM ?? '').trim();
  const mode = normalizeMode(env.NOVA_JUGGLEIM ?? 'off');
  const apiBase = cleanBase(env.JIM_API_BASE || DEFAULT_API_BASE) || DEFAULT_API_BASE;
  const appKey = String(env.JIM_APP_KEY || DEFAULT_APP_KEY).trim() || DEFAULT_APP_KEY;
  const appSecret = String(env.JIM_APP_SECRET || '').trim();
  const wsUrl = String(env.JIM_WS_URL || DEFAULT_WS_URL).trim() || DEFAULT_WS_URL;
  const timeoutMs = parseTimeout(env.JIM_TIMEOUT_MS);
  const configured = Boolean(apiBase && appKey && appSecret);

  let sent = 0;
  let failed = 0;
  let lastError = null;
  let lastOkAt = null;
  let imported = 0;
  let recalled = 0;
  let markedRead = 0;

  // ---- 映射表（迁移 073；表不存在时全部静默返回 null/false） ----
  const hasMapTables = (() => {
    if (!db) return false;
    try { db.prepare('SELECT 1 FROM jim_conv_map LIMIT 1').get(); db.prepare('SELECT 1 FROM jim_msg_map LIMIT 1').get(); return true; } catch { return false; }
  })();

  const mapStmts = {};
  function stmt(name, sql) {
    if (!hasMapTables) return null;
    try { return (mapStmts[name] ||= db.prepare(sql)); } catch { return null; }
  }
  function getConvMap(novaConvId) {
    const s = stmt('getConv', 'SELECT * FROM jim_conv_map WHERE nova_conv_id=?');
    if (!s) return null;
    try { return s.get(String(novaConvId)) || null; } catch { return null; }
  }
  function setConvMap({novaConvId, jimConverId, jimGroupId = null, kind, e2ee = 0, enabled = 1}) {
    const s = stmt('setConv', `INSERT INTO jim_conv_map(nova_conv_id,jim_conver_id,jim_group_id,kind,e2ee,enabled,migrated_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(nova_conv_id) DO UPDATE SET jim_conver_id=excluded.jim_conver_id, jim_group_id=excluded.jim_group_id,
      kind=excluded.kind, e2ee=excluded.e2ee, enabled=excluded.enabled, migrated_at=excluded.migrated_at`);
    if (!s) return false;
    try { s.run(String(novaConvId), String(jimConverId), jimGroupId ? String(jimGroupId) : null, String(kind), e2ee ? 1 : 0, enabled ? 1 : 0, now()); return true; } catch { return false; }
  }
  function setConvEnabled(novaConvId, on) {
    const s = stmt('setConvEnabled', 'UPDATE jim_conv_map SET enabled=? WHERE nova_conv_id=?');
    if (!s) return false;
    try { return s.run(on ? 1 : 0, String(novaConvId)).changes > 0; } catch { return false; }
  }
  function listConvMaps() {
    const s = stmt('listConv', 'SELECT * FROM jim_conv_map ORDER BY migrated_at, nova_conv_id');
    if (!s) return [];
    try { return s.all(); } catch { return []; }
  }
  function getMsgMap(novaMsgId) {
    const s = stmt('getMsg', 'SELECT * FROM jim_msg_map WHERE nova_msg_id=?');
    if (!s) return null;
    try { return s.get(String(novaMsgId)) || null; } catch { return null; }
  }
  function getMsgMapByJim(jimMsgId) {
    const s = stmt('getMsgByJim', 'SELECT * FROM jim_msg_map WHERE jim_msg_id=?');
    if (!s) return null;
    try { return s.get(String(jimMsgId)) || null; } catch { return null; }
  }
  function setMsgMap(novaMsgId, jimMsgId, novaConvId) {
    const s = stmt('setMsg', `INSERT INTO jim_msg_map(nova_msg_id,jim_msg_id,nova_conv_id,migrated_at) VALUES(?,?,?,?)
      ON CONFLICT(nova_msg_id) DO UPDATE SET jim_msg_id=excluded.jim_msg_id, nova_conv_id=excluded.nova_conv_id, migrated_at=excluded.migrated_at`);
    if (!s) return false;
    try { s.run(String(novaMsgId), String(jimMsgId), String(novaConvId), now()); return true; } catch { return false; }
  }
  // 删掉预记的映射行：扇出失败（超时/断网）时调用，免得留一条没发出去的 id。
  function delMsgMap(novaMsgId) {
    const s = stmt('delMsg', 'DELETE FROM jim_msg_map WHERE nova_msg_id=?');
    if (!s) return false;
    try { return s.run(String(novaMsgId)).changes > 0; } catch { return false; }
  }
  function countMsgMaps() {
    const s = stmt('countMsg', 'SELECT COUNT(*) AS n FROM jim_msg_map');
    if (!s) return 0;
    try { return s.get().n || 0; } catch { return 0; }
  }

  // ---- 路由判断 ----
  // pilot/dual：只有映射表里有记录且 enabled=1 的会话走 JuggleIM（其余走老路）。
  // on：所有会话都走 JuggleIM（读也切过去；只在映射表有记录的会话上读切才生效）。
  function shouldSendToJim(novaConvId) {
    if (!configured) return false;
    if (mode === 'on') return true;
    if (mode !== 'pilot') return false;
    const m = getConvMap(novaConvId);
    return !!(m && Number(m.enabled) === 1);
  }
  function shouldReadFromJim(novaConvId) {
    if (!configured || mode !== 'on') return false;
    const m = getConvMap(novaConvId);
    return !!(m && Number(m.enabled) === 1);
  }

  // ---- HTTP ----
  function headers(extra = {}) {
    const nonce = randomBytes(8).toString('hex');
    const timestamp = String(now());
    return {
      'Content-Type': 'application/json',
      appkey: appKey,
      nonce,
      timestamp,
      signature: signRequest(appSecret, nonce, timestamp),
      ...extra,
    };
  }

  async function call(path, {method = 'GET', body, timeout = timeoutMs} = {}) {
    if (!configured) return {ok: false, status: 0, error: 'unconfigured'};
    const ctrl = new AbortController();
    let timer;
    const timeoutP = new Promise((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(Object.assign(new Error('timeout'), {name: 'AbortError'}));
      }, timeout);
    });
    try {
      const res = await Promise.race([fetchImpl(apiBase + path, {
        method,
        headers: headers(),
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      }), timeoutP]);
      const text = await res.text().catch(() => '');
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      // 成功包络：{code:0, msg:"success", data:{...}}；失败：{code, msg}。
      if (!res.ok) return {ok: false, status: res.status, error: (json && (json.msg || json.message || json.error)) || ('http ' + res.status), json};
      if (json && typeof json.code === 'number' && json.code !== 0) {
        return {ok: false, status: res.status, error: json.msg || ('jim code ' + json.code), json};
      }
      return {ok: true, status: res.status, data: json && 'data' in json ? json.data : json, json};
    } catch (e) {
      const msg = e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e);
      return {ok: false, status: 0, error: msg};
    } finally {
      clearTimeout(timer);
    }
  }

  function noteSend(r) {
    if (r.ok) { sent += 1; lastOkAt = now(); } else { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  // ---- 用户 / token ----
  // 注册返回 {user_id, token}；重复注册返回同一用户的新 token（幂等）。
  async function registerUser({userId, nickname = '', portrait = ''} = {}) {
    const uid = String(userId ?? '').trim();
    if (!uid) return {ok: false, error: 'bad-user'};
    const r = await call('/apigateway/users/register', {
      method: 'POST',
      body: {user_id: uid, nickname: String(nickname || ''), user_portrait: String(portrait || '')},
    });
    if (!r.ok) { failed += 1; lastError = r.error || 'unknown'; return {ok: false, error: r.error, status: r.status}; }
    const token = r.data && r.data.token;
    if (!token) { failed += 1; lastError = 'no-token'; return {ok: false, error: 'no-token'}; }
    return {ok: true, userId: uid, token};
  }

  // 给客户端的接入口令：注册（拿 token）+ appKey + ws 地址。
  async function getToken({userId, nickname = '', portrait = ''} = {}) {
    const r = await registerUser({userId, nickname, portrait});
    if (!r.ok) return r;
    return {ok: true, appKey, userId: r.userId, token: r.token, wsUrl};
  }

  // ---- 发消息 ----
  // msgContent 是 encodeContent() 的产物（{"content","extra"}）。密文原串
  // 直接放 content，不解析。返回 {ok, msgId, msgTime, msgSeq}。
  // msgId 是调用方给的派生 id（SendMsgReq.msg_id）；JuggleIM 不认就忽略，
  // 返回自己的 id——调用方以返回的为准。
  async function sendPrivate({senderId, targetId, msgType = TEXT_TYPE, msgContent, referMsg = null, mentionInfo = null, msgId = null} = {}) {
    const r = await call('/apigateway/messages/private/send', {
      method: 'POST',
      body: {sender_id: String(senderId), target_id: String(targetId), msg_type: msgType, msg_content: String(msgContent ?? ''), refer_msg: referMsg || undefined, mention_info: mentionInfo || undefined, msg_id: msgId || undefined},
    });
    if (!r.ok) return noteSend({ok: false, error: r.error, status: r.status});
    const d = firstDataRow(r.data);
    return noteSend({ok: true, msgId: d.msg_id || null, msgTime: d.msg_time || null, msgSeq: d.msg_seq || null});
  }

  async function sendGroup({senderId, groupId, msgType = TEXT_TYPE, msgContent, referMsg = null, mentionInfo = null, msgId = null} = {}) {
    const r = await call('/apigateway/messages/group/send', {
      method: 'POST',
      body: {sender_id: String(senderId), target_id: String(groupId), msg_type: msgType, msg_content: String(msgContent ?? ''), refer_msg: referMsg || undefined, mention_info: mentionInfo || undefined, msg_id: msgId || undefined},
    });
    if (!r.ok) return noteSend({ok: false, error: r.error, status: r.status});
    const d = firstDataRow(r.data);
    return noteSend({ok: true, msgId: d.msg_id || null, msgTime: d.msg_time || null, msgSeq: d.msg_seq || null});
  }

  async function sendSystem({senderId, targetId, msgType = TEXT_TYPE, msgContent, msgId = null} = {}) {
    const r = await call('/apigateway/messages/system/send', {
      method: 'POST',
      body: {sender_id: String(senderId), target_id: String(targetId), msg_type: msgType, msg_content: String(msgContent ?? ''), msg_id: msgId || undefined},
    });
    if (!r.ok) return noteSend({ok: false, error: r.error, status: r.status});
    const d = firstDataRow(r.data);
    return noteSend({ok: true, msgId: d.msg_id || null, msgTime: d.msg_time || null, msgSeq: d.msg_seq || null});
  }

  // 发一条消息并记映射：novaMsgId（mg_…）↔ JuggleIM 的 msg_id。
  // 失败时只记数、不抛错；调用方（chats.mjs）永远先写了 SQLite。
  // msgId 是预记的派生 id：成功且 JuggleIM 返回了另一个 id 时更新映射；
  // 失败时删掉预记的行，免得留一条没发出去的 id。
  async function sendMessage({novaConvId, novaMsgId, kind, senderId, targetId, groupId, msgType, msgContent, referMsg, mentionInfo, msgId = null} = {}) {
    if (!configured) return {ok: false, skipped: 'unconfigured'};
    if (mode === 'off') return {ok: false, skipped: 'disabled'};
    const r = kind === 'group'
      ? await sendGroup({senderId, groupId: groupId || targetId, msgType, msgContent, referMsg, mentionInfo, msgId})
      : kind === 'system'
        ? await sendSystem({senderId, targetId, msgType, msgContent, msgId})
        : await sendPrivate({senderId, targetId, msgType, msgContent, referMsg, mentionInfo, msgId});
    if (r.ok && novaMsgId) {
      if (r.msgId && r.msgId !== msgId) setMsgMap(novaMsgId, r.msgId, novaConvId);
      else if (r.msgId && !msgId) setMsgMap(novaMsgId, r.msgId, novaConvId);
    } else if (!r.ok && novaMsgId && msgId) delMsgMap(novaMsgId);
    return r;
  }

  // ---- 已读 / 撤回 ----
  async function markRead({userId, targetId, channelType, msgIds = []} = {}) {
    const r = await call('/apigateway/messages/markread', {
      method: 'POST',
      body: {user_id: String(userId), target_id: String(targetId), channel_type: Number(channelType) || 1, msg_ids: (msgIds || []).map(String)},
    });
    if (r.ok) markedRead += 1; else { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  async function recall({fromId, targetId, channelType, msgId, msgTime} = {}) {
    const r = await call('/apigateway/hismsgs/recall', {
      method: 'POST',
      body: {from_id: String(fromId), target_id: String(targetId), channel_type: Number(channelType) || 1, msg_id: String(msgId), msg_time: Number(msgTime) || 0},
    });
    if (r.ok) recalled += 1; else { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  // ---- 历史查询 / 导入 ----
  // im-server 的 hismsgs/query 只返回 sender_id == target_id 的消息（单向）。
  // 单聊必须查两个方向再合并，否则只能看到对方的消息、看不到自己发的。
  // 群聊（channel_type=2）target 是群 id，不存在方向问题，只查一次。
  async function queryHistoryOne({fromId, targetId, channelType, start = 0, count = 20, order = 0} = {}) {
    const q = new URLSearchParams({
      channel_type: String(Number(channelType) || 1),
      from_id: String(fromId),
      target_id: String(targetId),
      start: String(Number(start) || 0),
      count: String(Math.max(1, Math.min(50, Number(count) || 20))),
      order: String(order ? 1 : 0),
    });
    const r = await call('/apigateway/hismsgs/query?' + q.toString());
    if (!r.ok) return {ok: false, error: r.error, status: r.status, msgs: [], isFinished: true};
    const d = firstDataRow(r.data);
    return {ok: true, msgs: Array.isArray(d.msgs) ? d.msgs : [], isFinished: !!d.is_finished};
  }

  async function queryHistory({fromId, targetId, channelType, start = 0, count = 20, order = 0} = {}) {
    const ct = Number(channelType) || 1;
    if (ct !== 1) return queryHistoryOne({fromId, targetId, channelType: ct, start, count, order});
    const [a, b] = await Promise.all([
      queryHistoryOne({fromId, targetId, channelType: ct, start, count, order}),
      queryHistoryOne({fromId: targetId, targetId: fromId, channelType: ct, start, count, order}),
    ]);
    if (!a.ok) return a;
    if (!b.ok) return b;
    const seen = new Set();
    const merged = [];
    for (const m of [...(a.msgs || []), ...(b.msgs || [])]) {
      const id = String(m && m.msg_id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      merged.push(m);
    }
    // order=1：时间升序（最旧在前）；order=0：时间降序（最新在前）。
    merged.sort((x, y) => (Number(x.msg_time || 0) - Number(y.msg_time || 0)) * (order ? 1 : -1));
    return {ok: true, msgs: merged, isFinished: !!(a.isFinished && b.isFinished)};
  }

  async function importHisMsg({senderId, targetId, receiverId, channelType, msgTime, msgType = TEXT_TYPE, msgContent, msgId = null} = {}) {
    const body = {
      sender_id: String(senderId),
      target_id: String(targetId),
      receiver_id: String(receiverId || targetId),
      channel_type: Number(channelType) || 1,
      msg_time: Number(msgTime) || 0,
      msg_type: msgType,
      msg_content: String(msgContent ?? ''),
    };
    if (msgId) body.msg_id = String(msgId);
    const r = await call('/apigateway/hismsgs/import', {method: 'POST', body});
    if (r.ok) imported += 1; else { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  // ---- 群 ----
  async function createGroup({groupId, groupName = '', memberIds = [], portrait = ''} = {}) {
    const r = await call('/apigateway/groups/add', {
      method: 'POST',
      body: {group_id: String(groupId), group_name: String(groupName || ''), group_portrait: String(portrait || ''), member_ids: (memberIds || []).map(String)},
    });
    if (!r.ok) { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  async function addGroupMembers({groupId, memberIds = []} = {}) {
    const r = await call('/apigateway/groups/members/add', {
      method: 'POST',
      body: {group_id: String(groupId), member_ids: (memberIds || []).map(String)},
    });
    if (!r.ok) { failed += 1; lastError = r.error || 'unknown'; }
    return r;
  }

  // ---- 探查 / 状态 ----
  async function check() {
    if (!configured) return {ok: false, error: 'unconfigured'};
    const r = await call('/');
    return r.ok ? {ok: true, status: r.status} : {ok: false, status: r.status, error: r.error};
  }

  function status() {
    return {
      configured,
      mode,
      rawMode: rawMode || null,
      appKey,
      wsUrl,
      apiBase,
      mapsReady: hasMapTables,
      mappedConversations: hasMapTables ? listConvMaps().length : 0,
      mappedMessages: countMsgMaps(),
      sent,
      failed,
      imported,
      recalled,
      markedRead,
      lastError,
      lastOkAt,
    };
  }

  async function snapshot() {
    const base = status();
    if (!base.configured) return {...base, reachable: null, healthError: null, conversations: []};
    const health = await check();
    return {
      ...base,
      reachable: health.ok,
      healthError: health.ok ? null : (health.error || 'unknown'),
      conversations: listConvMaps().map((m) => ({
        novaConvId: m.nova_conv_id,
        jimConverId: m.jim_conver_id,
        jimGroupId: m.jim_group_id || null,
        kind: m.kind,
        e2ee: Number(m.e2ee) === 1,
        enabled: Number(m.enabled) === 1,
        migratedAt: m.migrated_at,
      })),
    };
  }

  return {
    configured, mode, rawMode, appKey, wsUrl, apiBase, mapsReady: hasMapTables,
    registerUser, getToken, sendPrivate, sendGroup, sendSystem, sendMessage,
    markRead, recall, queryHistory, importHisMsg, createGroup, addGroupMembers,
    check, status, snapshot,
    getConvMap, setConvMap, setConvEnabled, listConvMaps,
    getMsgMap, getMsgMapByJim, setMsgMap, delMsgMap, countMsgMaps,
    shouldSendToJim, shouldReadFromJim,
    requiredServerSettings: () => REQUIRED_SERVER_SETTINGS.map((s) => ({...s})),
  };
}

export {TEXT_TYPE, RECALL_MS, CT_MAX};
