// 管理端「编辑 AI 接口」：对话模型下拉框的模型列表。
//
// 用该服务商自己的 key 调它 base_url 的 OpenAI 兼容 GET /models 拉取；
// 密钥只在服务端用，绝不出现在返回、错误或日志里。
// 拉不到 / 接口不支持时：智谱返回服务端规范清单（ZHIPU_MODEL_PRESETS）作兜底，
// 其他服务商返回空列表，前端降级为手动输入，不报错卡住。
//
// 注意：免费判断复用 ai-quota.mjs 的 isZhipuFreeModel（定价见 bigmodel.cn 定价页“免费模型”，
// 2026-11-25 多家核对一致：glm-4.7-flash、glm-4-flash-250414、glm-z1-flash 等免费；
// glm-5.3-flash 收费 0.8/2.8 元每百万 token，绝不能标免费）。
// 为避免和 ai-quota.mjs 循环引用，免费判断由调用方以 isFree 回调传进来。
import {ZHIPU_MODEL_PRESETS} from './ai-model.mjs';

const MODELS_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 60e3;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._\-/:]{0,79}$/;
const banned = s => /deepseek/i.test(String(s || ''));

/** 是不是智谱的接口地址（open.bigmodel.cn / z.ai 一系）。 */
export function isZhipuBase(base) {
  let h = '';
  try { h = new URL(String(base || '')).hostname.toLowerCase(); } catch { return false; }
  return h === 'bigmodel.cn' || h.endsWith('.bigmodel.cn') || h === 'z.ai' || h.endsWith('.z.ai');
}

/** OpenAI 兼容 /models 返回的几种形状都认：
 *  data[].id（OpenAI 标准）、data[].slug / models[].slug（智谱 Responses 端点那一路）、字符串数组。
 *  非法 id（空、带控制字符、超长、deepseek）直接丢掉，去重。 */
export function parseModelList(j) {
  const rows = [];
  const push = arr => {
    if (!Array.isArray(arr)) return;
    for (const x of arr) {
      const id = typeof x === 'string' ? x : (x && typeof x === 'object' ? (x.id || x.slug || x.name || '') : '');
      const s = String(id || '').trim();
      if (s && SAFE_ID.test(s) && !banned(s)) rows.push(s);
    }
  };
  if (j && typeof j === 'object') {
    push(j.data);
    push(j.models);
    if (j.data && typeof j.data === 'object' && !Array.isArray(j.data)) push(j.data.models);
  }
  return [...new Set(rows)];
}

/** 服务端规范清单兜底（智谱）：和「AI 模型」设置页同一份 ZHIPU_MODEL_PRESETS。 */
const fallbackModels = current =>
  ZHIPU_MODEL_PRESETS.map(p => ({id: p.model, free: !!p.free, current: p.model === current}));

// 进程内缓存：同一家 60 秒内不重复拉；?refresh=1 绕过。key 里带 base + 密钥打码，换 key / 换地址自动失效。
const cache = new Map();
const cacheKey = p => p.id + '|' + p.base + '|' + (p.keyHint || '');
export function clearModelsCache() { cache.clear(); }

/** 拉取某服务商的模型列表。失败也不抛错：
 *  - 有 key 且拉到：{source: 'provider', models: [...]}，每项 {id, free, current}
 *  - 智谱但拉不到：{source: 'fallback', models: 规范清单 4 项, error: '拉不到模型列表，已显示常用模型'}
 *  - 其他服务商拉不到：{source: 'none', models: [], error: '这个接口没有返回模型列表，请手动填写模型名'}
 *  - 没配密钥：{source: 'none', models: [], error: '还没有配置密钥'}（密钥损坏时提示重填）
 *  isFree(modelId) 由调用方传（ai-quota.mjs 的 isZhipuFreeModel + 智谱地址判断）。 */
export async function listProviderModels(p, {fetchImpl, now = Date.now, refresh = false, isFree} = {}) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const current = String((p && p.model) || '');
  const freeOf = typeof isFree === 'function' ? isFree : () => false;
  if (!p) return {providerId: null, models: [], source: 'none', fetchedAt: null, error: '没有找到这个服务商'};
  if (!p.key) return {providerId: p.id, models: [], source: 'none', fetchedAt: null, error: p.keyBroken ? '密钥无法解密，请重新填写' : '还没有配置密钥'};
  const key = cacheKey(p);
  const hit = cache.get(key);
  if (!refresh && hit && now() - hit.at < CACHE_TTL_MS) return {...hit.value, cached: true};
  let models = [], source = 'none', error = null, fetchedAt = null;
  try {
    const res = await doFetch(String(p.base).replace(/\/+$/, '') + '/models', {method: 'GET',
      headers: {Authorization: 'Bearer ' + p.key, Accept: 'application/json'}, signal: AbortSignal.timeout(MODELS_TIMEOUT_MS)});
    const j = await res.json().catch(() => null);
    const ids = res.ok ? parseModelList(j) : [];
    if (ids.length) {
      models = ids.map(id => ({id, free: freeOf(id), current: id === current}));
      source = 'provider';
      fetchedAt = now();
    }
  } catch { /* 网络失败 / 超时都走兜底，不抛错 */ }
  if (!models.length) {
    if (isZhipuBase(p.base)) {
      models = fallbackModels(current);
      source = 'fallback';
      error = '拉不到模型列表，已显示常用模型';
    } else {
      error = '这个接口没有返回模型列表，请手动填写模型名';
    }
    fetchedAt = now();
  }
  const out = {providerId: p.id, models, source, fetchedAt, error};
  cache.set(key, {at: now(), value: out});
  return out;
}
