/**
 * 管理端 AI 模型清单 / 用途名 / 生效来源的纯函数（R2-1 / R2-4 / R2-5）。
 * 单独放一个文件：不依赖浏览器、不依赖其他模块，node --test 可以直接跑。
 * ai-api.ts 从这里 re-export，组件继续从 ai-api 导入即可。
 */

/** 服务端 GET /api/admin/ai/model 返回的 presets 是全站唯一清单。
 *  形状可能是字符串数组，也可能是 {id,label} 数组；两种都接受，别的形状忽略。 */
export type AiModelPreset = { id: string; label: string };
export function normalizeModelPresets(presets: unknown): AiModelPreset[] {
  if (!Array.isArray(presets)) return [];
  const out: AiModelPreset[] = [];
  for (const p of presets) {
    if (typeof p === "string" && p.trim()) out.push({ id: p.trim(), label: p.trim() });
    else if (p && typeof p === "object") {
      const r = p as Record<string, unknown>;
      const id = typeof r.id === "string" ? r.id.trim() : typeof r.model === "string" ? r.model.trim() : "";
      if (!id) continue;
      const label = typeof r.label === "string" && r.label.trim() ? r.label.trim() : typeof r.name === "string" && r.name.trim() ? r.name.trim() : id;
      out.push({ id, label });
    }
  }
  // 去重：保留第一次出现的 label（服务端清单在前，重复项忽略）。
  const seen = new Map<string, AiModelPreset>();
  for (const p of out) if (!seen.has(p.id)) seen.set(p.id, p);
  return [...seen.values()];
}

/** R2-2：用途 id → 显示名（与服务端 AI_PROVIDER_PURPOSES 对齐；review 已改名“AI 审帖”，deity 已删）。 */
export const AI_PURPOSE_LABELS: Record<string, string> = {
  posting: "AI 发帖", bot_post: "AI 机器人发帖", bot_comment: "AI 机器人评论 / 回复",
  review: "AI 审帖", assistant: "AI 助手", nickname: "昵称生成",
};

/** R2-4：effectiveSource 的人话（服务端返回的来源键；没见过的原样显示）。 */
export const EFFECTIVE_SOURCE_LABEL: Record<string, string> = {
  provider: "接口行设置", endpoint: "接口行设置", admin: "全站设置", env: "服务器 .env",
  default: "服务器默认", personas: "AI 账号设置", moderation: "AI 审帖设置",
};
export const effectiveSourceLabel = (s: string | null | undefined) => (s ? EFFECTIVE_SOURCE_LABEL[s] || s : "");

/** R2-1：同用途额度用完（AI_ALL_EXHAUSTED，503）时的人话提示。
 *  只说这个模块的接口都用完了；purpose 为空时不编造模块名。 */
export function allExhaustedMessage(purpose?: string | null): string {
  const label = purpose ? AI_PURPOSE_LABELS[purpose] || purpose : "";
  return label
    ? `负责「${label}」的接口额度都用完了`
    : "这个模块的接口额度都用完了";
}
