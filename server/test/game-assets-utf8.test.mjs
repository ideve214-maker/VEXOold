// /assets/ 中文名放行（主聊 2026-12-03 03:40 派单，肖像核查定性后）：
// server/index.mjs 的 /assets/ 校验从 ASCII-only 正则放宽到 UTF-8（Unicode 字母/数字），
// 中文名文件 200；防目录穿越原样保留（`..`、开头的 `/`、空段、`//` 仍 400；畸形 % 编码 400，不打死进程）。
// 跑法：NODE_TEST_CONTEXT=1 node server/test/game-assets-utf8.test.mjs（:memory: 库，不碰线上）
// 覆盖：①中文名 200 + 字节对 + image/png；②中文目录 200；③ASCII 仍 200；④不存在的中文名 404
//       （不是 400，证明校验已过）；⑤穿越仍挡（%2E%2E、%2F 开头、`//`、尾斜杠）；⑥畸形 % 编码 400
//       且进程没死（之后 ASCII 照常 200）。
// 注意：createApp 的 assetRoot 是仓库根的 assets/（本地本来没有）；本文件在 before 里建临时夹具，
// after 里删干净（先清残留再建），不留文件进仓库。
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from '../index.mjs';

const ASSET_ROOT = fileURLToPath(new URL('../../assets/', import.meta.url));
const FIXTURE_DIR = join(ASSET_ROOT, 'games', 'art', 'partner-portraits');
const CN_DIR = join(ASSET_ROOT, 'games', '中文目录');
// 1×1 透明 PNG（固定字节，供比对）
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

let srv, base;
test.before(async () => {
  rmSync(join(ASSET_ROOT, 'games'), {recursive: true, force: true});
  mkdirSync(FIXTURE_DIR, {recursive: true});
  mkdirSync(CN_DIR, {recursive: true});
  writeFileSync(join(FIXTURE_DIR, 'portrait_苏棠.png'), PNG_1X1);
  writeFileSync(join(FIXTURE_DIR, 'ascii_test.png'), PNG_1X1);
  writeFileSync(join(CN_DIR, '图.png'), PNG_1X1);
  srv = createApp({});
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + srv.address().port;
});
test.after(() => {
  srv.close();
  rmSync(join(ASSET_ROOT, 'games'), {recursive: true, force: true});
});
const get = async (p) => {
  const r = await fetch(base + p);
  return {s: r.status, ct: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()), text: ''};
};
const getJson = async (p) => {
  const r = await fetch(base + p);
  return {s: r.status, j: await r.json().catch(() => null)};
};

test('① 中文名 200 + 字节对 + image/png', async () => {
  const r = await get('/assets/games/art/partner-portraits/portrait_%E8%8B%8F%E6%A3%A0.png');
  assert.equal(r.s, 200, 'portrait_苏棠.png 应 200');
  assert.equal(r.ct, 'image/png');
  assert.ok(r.body.equals(PNG_1X1), '字节与夹具一致');
});

test('② 中文目录 200', async () => {
  const r = await get('/assets/games/%E4%B8%AD%E6%96%87%E7%9B%AE%E5%BD%95/%E5%9B%BE.png');
  assert.equal(r.s, 200, '中文目录下的图应 200');
  assert.ok(r.body.equals(PNG_1X1));
});

test('③ ASCII 仍 200', async () => {
  const r = await get('/assets/games/art/partner-portraits/ascii_test.png');
  assert.equal(r.s, 200);
  assert.equal(r.ct, 'image/png');
  assert.ok(r.body.equals(PNG_1X1));
});

test('④ 不存在的中文名 404（不是 400）', async () => {
  const r = await getJson('/assets/games/art/partner-portraits/portrait_%E4%B8%8D%E5%AD%98%E5%9C%A8.png');
  assert.equal(r.s, 404);
  assert.equal(r.j.error.code, 'NOT_FOUND');
});

test('⑤ 穿越仍挡：到处理器的返 400 BAD_PATH；被 URL 解析先行归一化的返 400 或 404（都不给文件）', async () => {
  // 到达 /assets/ 处理器的：%2F 开头（解码后是绝对路径）、//（空段）、尾斜杠、%2E%2E%2F（解码后是 ..）
  for (const p of ['/assets/%2Fetc%2Fpasswd', '/assets/games//ascii_test.png', '/assets/games/', '/assets/%2E%2E%2Fetc%2Fpasswd']) {
    const r = await getJson(p);
    assert.equal(r.s, 400, `${p} 应 400，实际 ${r.s}`);
    assert.equal(r.j.error.code, 'BAD_PATH');
  }
  // WHATWG URL 解析会先把 %2E%2E 当 .. 段归一化掉，请求到不了 /assets/ 处理器，直接落到路由的 404
  // （接口不存在）——同样没给文件，是安全的；只断言没 200、没文件内容。
  for (const p of ['/assets/%2E%2E/%2E%2E/etc/passwd', '/assets/games/%2E%2E/%2E%2E/etc/passwd']) {
    const r = await fetch(base + p);
    assert.ok(r.status === 400 || r.status === 404, `${p} 应 400 或 404，实际 ${r.status}`);
    const body = await r.text();
    assert.ok(!body.includes('root:'), `${p} 绝不能吐出文件内容`);
  }
});

test('⑥ 畸形 % 编码 400 且进程没死', async () => {
  for (const p of ['/assets/%ZZ', '/assets/%', '/assets/games/%E8%8B']) {
    const r = await getJson(p);
    assert.equal(r.s, 400, `${p} 应 400，实际 ${r.s}`);
    assert.equal(r.j.error.code, 'BAD_PATH');
  }
  const ok = await get('/assets/games/art/partner-portraits/ascii_test.png');
  assert.equal(ok.s, 200, '畸形请求后服务器照常服务，进程没死');
});
