import type { AiProviderPurpose, AiQuotaGroup, AiQuotaOverview, EffectiveModels } from "./ai-api";

/** 额度分组卡（服务端 2.1.0 fix10）：服务端给了 groups 就直接用；旧服务器没有 groups 时每个 key 单独一张卡，行为和原来一样。 */
export function quotaGroups(data: AiQuotaOverview | null): AiQuotaGroup[] {
  if (!data) return [];
  if (data.groups?.length) return data.groups;
  return data.providers.map((q) => ({...q, id: "single-" + q.id, members: [q]}));
}

export type EffectiveModelSummary = {
  covered: string[];
  byProvider: {label: string; model: string; providerName: string}[];
  byActive: {label: string; model: string; providerName: string}[];
  unused: string[];
};

/** 全局模型卡片的动态说明：哪些模块真用全局选择，哪些用自己的接口模型。 */
export function describeEffectiveModels(eff: EffectiveModels | null | undefined, purposes: AiProviderPurpose[]): EffectiveModelSummary {
  const out: EffectiveModelSummary = {covered: [], byProvider: [], byActive: [], unused: []};
  if (!eff) return out;
  for (const pu of purposes) {
    const e = eff.models[pu.id];
    if (!e) continue;
    if (!e.used) { out.unused.push(pu.label); continue; }
    if (e.source === "provider") out.byProvider.push({label: pu.label, model: e.model, providerName: e.providerName || ""});
    else if (e.source === "active") out.byActive.push({label: pu.label, model: e.model, providerName: e.providerName || ""});
    else out.covered.push(pu.label);
  }
  return out;
}
