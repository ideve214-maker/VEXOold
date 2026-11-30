-- 074 今日统计覆盖索引（fix12：管理端连接不稳定排查）。
-- today()（管理端 AI 总览 / status 每次加载都调）要对 ai_persona_actions 当天
-- 约 11 万行做 GROUP BY kind, ok。旧索引只有 (at)，每行都要回表取 kind/ok/model/tokens，
-- 实测约 72ms，而且是同步调用，直接堵事件循环。覆盖索引让这条查询只扫索引，不回表。
-- 只新增索引，不改已有表和数据；写入时多维护一个索引，单行插入成本可忽略。
CREATE INDEX IF NOT EXISTS idx_aipa_today ON ai_persona_actions(at, kind, ok, model, tokens);
