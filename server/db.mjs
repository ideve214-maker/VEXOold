// 数据库：node:sqlite + 顺序迁移文件。迁移只增不改。
import {DatabaseSync} from 'node:sqlite';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, dirname} from 'node:path';
const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
export function openDb(path = ':memory:', {migrationsDir} = {}) {
  const db = new DatabaseSync(path);
  // 写锁容忍（主聊 2026-12-03 07:16 授权，仅此一行）：node:sqlite 默认 busy_timeout=0，
  // 并发写请求/外部 sqlite3 进程一撞就 "database is locked" 500（06:55–07:05 43 条、06:00–07:20 99 条
  // internal_error 全是它，用户真机 06:59/07:01 两张“服务器开小差了”截图即此波）。5 秒容忍后写锁
  // （应用内同步写只占毫秒级）基本不会再撞上；WAL 下读不阻塞写。
  // 2026-12-04 01:19 故障复核（后端一号）：5 秒不够——01:19 前后锁报错成串（01:20:18 /api/posts、
  // 01:20:29 /api/e2ee/keys，之后 01:33–01:36、04:03–04:22 又各 ~20 条），12-03 20:00 起累计 59 条，
  // 占锁一次超过 5 秒是常态（备份/检查类长操作 + 慢盘），5 秒容忍照样 500。提到 30 秒：短于
  // nginx/客户端超时，不会把请求拖死；长占锁超过 30 秒仍会 500，届时靠 touchOnline 等热路径
  // best-effort 兜底 + 另查长占锁的源头（见 game.mjs touchOnline 注释）。只改这一行数值。
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=30000;');
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, at INTEGER)');
  const done = new Set(db.prepare('SELECT name FROM schema_migrations').all().map(r => r.name));
  const migDir = migrationsDir || dir;
  for (const f of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    db.exec('BEGIN');
    try { db.exec(readFileSync(join(migDir, f), 'utf8')); db.prepare('INSERT INTO schema_migrations VALUES(?,?)').run(f, Date.now()); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw new Error('迁移失败 ' + f + ': ' + e.message); }
  }
  return db;
}
