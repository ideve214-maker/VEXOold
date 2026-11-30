// JuggleIM 迁移 / 对账 / 回导脚本。部署期在服务器上跑，不参与热更新。
//
// 用法（在 /opt/nova/app 下）：
//   node server/scripts/migrate-chat-to-jim.mjs migrate [--db <路径>] [--dry-run]
//   node server/scripts/migrate-chat-to-jim.mjs reconcile [--db <路径>] [--dry-run]
//   node server/scripts/migrate-chat-to-jim.mjs rollback [--db <路径>] [--dry-run]
//
// 配置只从环境变量读（和适配器一致）：NOVA_JUGGLEIM、JIM_API_BASE、
// JIM_APP_KEY、JIM_APP_SECRET、JIM_TIMEOUT_MS。数据库默认 NOVA_DB 或 ./nova.db。
//
// migrate：
//   1. 每个会话在 jim_conv_map 建映射行（单聊 dm:<lo>:<hi>；群聊先在
//      JuggleIM 建群，group_id 就是 NOVA 会话 id）。
//   2. 每条消息调 /hismsgs/import 导入（msg_id 传一个由 NOVA 消息 id
//      派生的 18 字符短 id；JuggleIM 不认就忽略，不影响导入）。
//   3. 导入完按会话查一次历史，用 (msg_time, sender_id, 内容) 对上
//      JuggleIM 的 msg_id，再写 jim_msg_map——不假设导入接受了自带 id。
// reconcile：只对已有映射行的会话重做第 3 步，补齐漏掉的映射。
// rollback：
//   把 JuggleIM 里有、SQLite 里没有的消息导回 SQLite（按 msg_time +
//   sender_id + 内容去重；密文原串写回 ciphertext，不解密）。本实现里
//   SQLite 永远先写，所以正常情况下回导是空操作；它存在是为了 stage 4
//   之后万一 SQLite 缺消息时有路可退。回退本身只是把 NOVA_JUGGLEIM 设
//   回 off 并重启，聊天立刻走回 SQLite。
import {createHash} from 'node:crypto';
import {readFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {DatabaseSync as Database} from 'node:sqlite';
import {createJuggleimAdapter, encodeContent, decodeContent, derivedJimMsgId} from '../juggleim.mjs';
import {parseCiphertext} from '../e2ee.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATION_073 = join(HERE, '..', 'migrations', '073_jim_map.sql');

// derivedJimMsgId 从 juggleim.mjs 导入（发消息也用同一个派生 id）。
export {derivedJimMsgId};

function ensureTables(db) {
  try {
    if (existsSync(MIGRATION_073)) db.exec(readFileSync(MIGRATION_073, 'utf8'));
  } catch { /* 表已存在时忽略 */ }
}

function listConversations(db) {
  try {
    return db.prepare("SELECT * FROM conversations WHERE deleted_at IS NULL ORDER BY created_at, id").all();
  } catch { return []; }
}

function listMessages(db, convId) {
  try {
    return db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at, id').all(convId);
  } catch { return []; }
}

function msgContentOf(row) {
  // 加密消息：密文原串进 content；明文：text + 媒体/贴纸等放 extra。
  if (row.encrypted) return encodeContent(String(row.ciphertext || ''));
  const extra = {};
  if (row.media_id) extra.mediaId = row.media_id;
  if (row.sticker) { try { extra.sticker = JSON.parse(row.sticker); } catch {} }
  if (row.reply_to_id) extra.replyToId = row.reply_to_id;
  if (row.client_id) extra.clientId = row.client_id;
  return encodeContent(String(row.text || ''), Object.keys(extra).length ? extra : null);
}

function keyOf(jm) {
  return String(jm.msg_time || 0) + '|' + String(jm.sender_id) + '|' + String(jm.msg_content || '');
}

// 用历史查询结果给一批 NOVA 消息找 JuggleIM 的 msg_id。
function matchHistory(novaRows, jimMsgs) {
  const byKey = new Map();
  for (const jm of jimMsgs || []) {
    const k = keyOf(jm);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(jm);
  }
  const out = new Map(); // novaMsgId -> jimMsgId
  for (const row of novaRows) {
    const content = msgContentOf(row);
    const k = String(row.created_at) + '|' + String(row.author_id) + '|' + content;
    const cands = byKey.get(k) || [];
    if (cands.length) out.set(row.id, String(cands.shift().msg_id));
  }
  return out;
}

export async function runMigration({db, adapter, mode = 'migrate', dryRun = false, now = Date.now} = {}) {
  if (!db) throw new Error('db required');
  if (!adapter) throw new Error('adapter required');
  ensureTables(db);
  const report = {mode, dryRun: !!dryRun, conversations: 0, messages: 0, imported: 0, mapped: 0, unmapped: 0, groupsCreated: 0, reimported: 0, errors: []};
  const convs = listConversations(db);

  if (mode === 'rollback') {
    // 回导：JuggleIM 有、SQLite 没有的消息写回 SQLite。
    for (const cv of convs) {
      const map = adapter.getConvMap ? adapter.getConvMap(cv.id) : null;
      if (!map || Number(map.enabled) !== 1) continue;
      const channelType = cv.kind === 'group' ? 2 : 1;
      let fromId, targetId;
      if (cv.kind === 'group') { fromId = targetId = map.jim_group_id || cv.id; }
      else {
        const ms = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id=? AND left_at IS NULL').all(cv.id);
        if (ms.length < 2) continue;
        fromId = String(ms[0].user_id);
        targetId = String(ms[1].user_id);
      }
      const r = await adapter.queryHistory({fromId, targetId, channelType, start: 0, count: 50, order: 0});
      if (!r.ok) { report.errors.push({conv: cv.id, error: r.error || 'query failed'}); continue; }
      const local = new Set(listMessages(db, cv.id).map((m) => String(m.created_at) + '|' + String(m.author_id) + '|' + msgContentOf(m)));
      const ins = db.prepare('INSERT OR IGNORE INTO messages(id,conversation_id,author_id,kind,text,created_at,client_id,encrypted,ciphertext) VALUES(?,?,?,?,?,?,?,?,?)');
      for (const jm of r.msgs || []) {
        const k = keyOf(jm);
        if (local.has(k)) continue;
        const dec = decodeContent(jm.msg_content || '');
        let enc = false;
        if (dec.content) { try { parseCiphertext(dec.content); enc = true; } catch {} }
        const nid = 'mg_' + createHash('sha1').update(String(jm.msg_id), 'utf8').digest('hex').slice(0, 16);
        if (dryRun) { report.reimported += 1; continue; }
        try {
          ins.run(nid, cv.id, Number(jm.sender_id) || 0, 'text', enc ? '' : dec.content, Number(jm.msg_time) || now(), null, enc ? 1 : 0, enc ? dec.content : null);
          report.reimported += 1;
        } catch (e) { report.errors.push({conv: cv.id, msg: String(jm.msg_id), error: String((e && e.message) || e)}); }
      }
    }
    return report;
  }

  // migrate / reconcile
  for (const cv of convs) {
    report.conversations += 1;
    const msgs = listMessages(db, cv.id);
    report.messages += msgs.length;
    const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id=? AND left_at IS NULL').all(cv.id).map((m) => Number(m.user_id));
    const e2ee = msgs.some((m) => Number(m.encrypted) === 1) ? 1 : 0;
    let map = adapter.getConvMap ? adapter.getConvMap(cv.id) : null;
    if (mode === 'migrate' && !map) {
      if (cv.kind === 'group') {
        if (dryRun) { report.groupsCreated += 1; }
        else {
          const r = await adapter.createGroup({groupId: cv.id, groupName: cv.name || '', memberIds: members});
          if (!r.ok) { report.errors.push({conv: cv.id, error: r.error || 'create group failed'}); continue; }
          report.groupsCreated += 1;
        }
      }
      if (!dryRun) {
        adapter.setConvMap({
          novaConvId: cv.id,
          jimConverId: cv.kind === 'group' ? cv.id : `dm:${cv.dm_lo}:${cv.dm_hi}`,
          jimGroupId: cv.kind === 'group' ? cv.id : null,
          kind: cv.kind, e2ee, enabled: 1,
        });
        map = adapter.getConvMap(cv.id);
      } else {
        map = {jim_conver_id: cv.kind === 'group' ? cv.id : `dm:${cv.dm_lo}:${cv.dm_hi}`, jim_group_id: cv.kind === 'group' ? cv.id : null};
      }
    }
    if (!map) { report.errors.push({conv: cv.id, error: 'no map row'}); continue; }
    const channelType = cv.kind === 'group' ? 2 : 1;
    // 单聊的 target 是发消息那人的对方（不是固定 members[1]）：消息 2
    // 由 u2 发出时对方是 u1，target 错了就会导进错的会话。
    const targetIdFor = (m) => cv.kind === 'group'
      ? (map.jim_group_id || cv.id)
      : String(members.find((u) => u !== Number(m.author_id)) ?? members[0] ?? '');
    const targetId = targetIdFor({author_id: members[0]});
    if (mode === 'migrate') {
      for (const m of msgs) {
        if (adapter.getMsgMap && adapter.getMsgMap(m.id)) continue; // 已导过
        if (dryRun) { report.imported += 1; continue; }
        const tid = targetIdFor(m);
        const r = await adapter.importHisMsg({
          senderId: String(m.author_id), targetId: tid, receiverId: tid,
          channelType, msgTime: Number(m.created_at), msgType: 'jg:text',
          msgContent: msgContentOf(m), msgId: derivedJimMsgId(m.id),
        });
        if (r.ok) report.imported += 1;
        else report.errors.push({conv: cv.id, msg: m.id, error: r.error || 'import failed'});
      }
    }
    // 对账：查历史，用 (时间, 发送者, 内容) 找 JuggleIM 的 msg_id，写映射。
    const fromId = cv.kind === 'group' ? String(members[0] ?? '') : String(members[0] ?? '');
    const q = await adapter.queryHistory({fromId, targetId, channelType, start: 0, count: 50, order: 0});
    if (!q.ok) { report.errors.push({conv: cv.id, error: q.error || 'query failed'}); continue; }
    const matched = matchHistory(msgs, q.msgs);
    for (const m of msgs) {
      const jimId = matched.get(m.id);
      if (!jimId) { report.unmapped += 1; continue; }
      // setMsgMap 失败时不能算已映射（SQLite 忙时写会丢）：记下来，别静默吞掉。
      if (!dryRun && adapter.setMsgMap && !adapter.setMsgMap(m.id, jimId, cv.id)) {
        report.unmapped += 1;
        report.errors.push({conv: cv.id, msg: m.id, error: 'setMsgMap failed'});
        continue;
      }
      report.mapped += 1;
    }
  }
  return report;
}

function parseArgs(argv) {
  const out = {mode: argv[2] || 'migrate', dryRun: false, db: null};
  for (let i = 3; i < argv.length; i++) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--db') out.db = argv[++i];
  }
  return out;
}

async function main() {
  const {mode, dryRun, db: dbPath} = parseArgs(process.argv);
  if (!['migrate', 'reconcile', 'rollback'].includes(mode)) {
    console.error('用法：migrate-chat-to-jim.mjs <migrate|reconcile|rollback> [--db <路径>] [--dry-run]');
    process.exit(2);
  }
  const path = dbPath || process.env.NOVA_DB || './nova.db';
  const db = new Database(path);
  // nova 正在跑、会并发写库：写映射行撞上锁时等一等再试，别直接丢。
  try { db.exec('PRAGMA busy_timeout = 10000'); } catch {}
  const adapter = createJuggleimAdapter({env: process.env, db});
  if (!adapter.configured) {
    console.error('JuggleIM 未配置：请设置 JIM_APP_SECRET（以及 JIM_API_BASE / JIM_APP_KEY）。');
    process.exit(2);
  }
  const report = await runMigration({db, adapter, mode, dryRun});
  console.log(JSON.stringify(report, null, 2));
  db.close();
  if (report.errors.length) process.exit(1);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
