/**
 * Mapa de entidades do outbox → tabelas Supabase e conversão de payloads
 * camelCase (domínio) para colunas snake_case (Postgres) — e o inverso, para a
 * leitura cloud→domínio que a decisão D-01 (cloud-first) passa a exigir.
 *
 * Porque é que isto não é "só um camel→snake": as colunas foram escritas à mão
 * com outra convenção para acrónimos. Verificado contra as migrações:
 *
 *   domínio            camelToSnake         coluna REAL            origem
 *   ---------------    -----------------    ------------------     ------------------------------
 *   lastDMAt           last_d_m_at          last_dm_at             20260831000002: add column last_dm_at
 *   selfReportedSSI    self_reported_s_s_i  self_reported_ssi      20260831000002: self_reported_ssi integer
 *   linkedinSsiRelevance→ linkedin_ssi_relevance ✓ igual           (Ssi tem uma só maiúscula)
 *
 * Hoje isto não rebenta porque `store.ts:1126-1134` escreve as chaves snake_case
 * à mão ("o camelToSnake genérico não trata o acrónimo") e `contacts` não tem
 * push (CRM-01 adiou). Com cloud-first, 15 páginas a ler/escrever entidades vão
 * depender deste mapa — por isso a divergência passa a estar declarada aqui e
 * verificada em `test/columns.test.ts` contra as migrações reais.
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

/**
 * Campos cujo nome de coluna NÃO é o `camelToSnake` do campo. Fonte: as
 * migrações (ver cabeçalho). Cada entrada é provada em `columns.test.ts`.
 */
export const COLUMN_OVERRIDES: Record<string, string> = {
  lastDMAt: "last_dm_at",
  selfReportedSSI: "self_reported_ssi",
};

/** Índice inverso de `COLUMN_OVERRIDES` (coluna → campo de domínio). */
const FIELD_BY_OVERRIDE_COLUMN: Record<string, string> = Object.fromEntries(
  Object.entries(COLUMN_OVERRIDES).map(([field, column]) => [column, field]),
);

export function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

/** Nome de coluna real para um campo de domínio (overrides primeiro). */
export function columnFor(field: string): string {
  return COLUMN_OVERRIDES[field] ?? camelToSnake(field);
}

/**
 * Inverso de `columnFor`. Nota: `camelToSnake` é injectiva para nomes sem
 * underscores, logo o inverso genérico é seguro — o que não é seguro é assumir
 * que o nome genérico *existe* na BD, que é o papel dos overrides acima.
 */
export function snakeToCamel(column: string): string {
  const parts = column.split("_");
  const head = parts[0] ?? "";
  const tail = parts
    .slice(1)
    .map((p) => (p.length > 0 ? p[0]!.toUpperCase() + p.slice(1) : p))
    .join("");
  return head + tail;
}

/** Nome de campo de domínio para uma coluna da BD. */
export function fieldForColumn(column: string): string {
  return FIELD_BY_OVERRIDE_COLUMN[column] ?? snakeToCamel(column);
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
    row[columnFor(key)] = value;
  }
  return row;
}

/**
 * Converte uma linha do PostgREST no payload do domínio. Preserva `null`
 * (no domínio, `null` = "sem valor"; chave ausente = "não sincronizado") e não
 * inventa chaves.
 */
export function fromDbRow(row: Record<string, unknown>): Record<string, unknown> {
  const entity: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(row)) {
    entity[fieldForColumn(column)] = value;
  }
  return entity;
}

/** O caso normal de um `select()` de página. */
export function fromDbRows(
  rows: ReadonlyArray<Record<string, unknown> | null>,
): Record<string, unknown>[] {
  return rows.filter((r): r is Record<string, unknown> => r !== null).map(fromDbRow);
}

/** Resolve a tabela da entidade; lança para entidades desconhecidas. */
export function tableFor(entity: string): string {
  const table = ENTITY_TABLES[entity];
  if (!table) throw new Error(`sync: entidade desconhecida "${entity}"`);
  return table;
}
