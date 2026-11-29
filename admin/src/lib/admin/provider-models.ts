/** 对话模型下拉框的选项合并逻辑（纯函数，可单测）。
 *
 * 拉到的列表优先；当前选中的模型不在列表里时补到最前面（保证选中值不丢）；
 * 拉不到时用兜底清单（服务端规范清单 / 本地硬编码）；都没有时返回空数组，调用方改用手动输入。
 */
import type { AiProviderModel } from "./ai-api";

export type ModelOption = { id: string; free: boolean };

/** 下拉框显示文字：免费的后面标“（免费）”。 */
export const modelOptionLabel = (m: ModelOption) => m.id + (m.free ? "（免费）" : "");

export function mergeModelOptions(
  fetched: AiProviderModel[] | null,
  current: string,
  fallback: ModelOption[],
): ModelOption[] {
  const list = (Array.isArray(fetched) && fetched.length ? fetched : fallback).map((m) => ({ id: m.id, free: !!m.free }));
  const seen = new Set(list.map((m) => m.id));
  const cur = String(current || "").trim();
  if (cur && !seen.has(cur)) list.unshift({ id: cur, free: false });
  return list;
}

/** 没有可用选项时改用手动输入。 */
export const needsManualModelInput = (options: ModelOption[]) => options.length === 0;
