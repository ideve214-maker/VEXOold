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
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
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
