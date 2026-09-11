/**
 * Mapa de entidades do outbox → tabelas Supabase e conversão de payloads
 * camelCase (domínio) para colunas snake_case (Postgres).
 */

export const ENTITY_TABLES: Record<string, string> = {
  workspace: "workspaces",
  story_bank_item: "story_bank_items",
  story_suggestion: "story_suggestions",
  redaction_rule: "redaction_rules",
  keyword_profile: "keyword_profiles",
  content_item: "content_items",
  content_gate_result: "content_gate_results",
  calendar_entry: "calendar_entries",
  maturity_snapshot: "maturity_snapshots",
  contact: "contacts",
  lead: "leads",
  ai_run: "ai_runs",
  integration_connection: "integration_connections",
  subscription: "subscriptions",
  billing_request: "billing_requests",
  media_item: "media_items",
  audit_event: "audit_events",
};

export function camelToSnake(key: string): string {
  if (key === "lastDMAt") return "last_dm_at";
  if (key === "linkedinSsiRelevance") return "linkedin_ssi_relevance";
  return key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

/**
 * Converte um payload camelCase do domínio em linha snake_case.
 * Valores null/undefined são omitidos para não sobrescrever colunas na cloud
 * com NULL indevido (upsert parcial).
 */
export function toDbRow(payload: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || value === null) continue;
    row[camelToSnake(key)] = value;
  }
  return row;
}

/** Resolve a tabela da entidade; lança para entidades desconhecidas. */
export function tableFor(entity: string): string {
  const table = ENTITY_TABLES[entity];
  if (!table) throw new Error(`sync: entidade desconhecida "${entity}"`);
  return table;
}
