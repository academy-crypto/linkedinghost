/**
 * Mapa de entidades do outbox → tabelas Supabase e conversão de payloads
 * camelCase (domínio) para colunas snake_case (Postgres).
 */

export const ENTITY_TABLES: Record<string, string> = {
  workspace: "workspaces", // SYNC: workspace e configurações de voz/conta
  story_bank_item: "story_bank_items", // SYNC: histórias do banco de histórias
  story_suggestion: "story_suggestions", // LOCAL-BY-DESIGN: sugestão descartável da IA antes de virar rascunho de verdade; perder e regenerar custa um clique, não dado
  redaction_rule: "redaction_rules", // SYNC: regras de redação e termos confidenciais
  keyword_profile: "keyword_profiles", // SYNC: perfil de palavras-chave da persona (F4: pull corrigido no hydrateFromCloud)
  content_item: "content_items", // SYNC: posts e rascunhos de conteúdo
  content_gate_result: "content_gate_results", // LOCAL-BY-DESIGN: resultado de cálculo determinístico (RF-03) sobre content_item; recalcula-se a qualquer momento, guardar é cache e não fonte de verdade
  calendar_entry: "calendar_entries", // SYNC: entradas do calendário editorial
  maturity_snapshot: "maturity_snapshots", // SYNC: snapshots de maturidade calculados
  contact: "contacts", // SYNC: CRM de contactos de networking
  lead: "leads", // SYNC: leads de captação
  ai_run: "ai_runs", // SYNC: registo e quotas de execuções de IA
  integration_connection: "integration_connections", // FORA DO OUTBOX GENÉRICO (POR DESENHO): lê ao vivo do servidor; escrita ocorre via fluxo OAuth (linkedinConnect.ts) com proteção CSRF/replay própria
  subscription: "subscriptions", // SYNC: estado do plano contratado (evita que F5 faça utilizador parecer sem plano ativo)
  billing_request: "billing_requests", // SYNC: histórico de pedidos de mudança de plano (evita que F5 faça utilizador perder comprovativo)
  media_item: "media_items", // SYNC: metadados de assets (imagens/vídeos/comprovativos) anexados
  post_media: "post_media", // SYNC: linhas de junção post↔media (galeria/carrossel; posição = ordem de apresentação)
  audit_event: "audit_events", // SYNC: log de auditoria de segurança (existe justamente para não desaparecer)
  // IDEMPOTÊNCIA MITIGADA (WP-02): credit_transaction é ledger de créditos (dinheiro).
  // Mitigada via client_operation_id (UUID gerado na criação com constraint UNIQUE no banco)
  // e upsert com onConflict em "client_operation_id" no SyncEngine, impedindo duplicações em retry.
  credit_transaction: "credit_transactions", // SYNC: ledger de créditos de IA (idempotente via client_operation_id)
  post_engagement: "post_engagements", // SYNC: métricas manuais autorreportadas de engajamento em posts
  reference_document: "reference_documents", // SYNC: documentos de referência de contexto/voz para geração de IA
  // Fase 2: banco de evidências (claim + número + fonte + data). Sincroniza
  // porque é a fonte de verdade que o ai-gateway lê para injetar no prompt e
  // contra a qual o gate recusa números sem fonte — se vivesse só no browser,
  // o servidor não teria como saber o que o utilizador pode afirmar.
  workspace_evidence: "workspace_evidence",
  // Auditorias do perfil (ProfileAudit): pontuação, forças, fraquezas e recomendações.
  profile_audit: "profile_audits",
  // AUDITORIA 2026-09-20 — RLS-03/DATA-LOSS-01: o Profile do domínio (headline,
  // about, experiência, proveniência do import) nunca teve tabela nem entrada
  // aqui. `store.saveProfile` só escrevia num Map em memória — o perfil inteiro,
  // CSV importado e redigido incluído, desaparecia no primeiro F5. Ver
  // `20260920200000_profiles.sql` e `sync.ts` (onConflict por workspace_id, não
  // por id: um perfil é 1:1 com o workspace, e o `id` do domínio é regenerado a
  // cada `saveProfile`).
  profile: "profiles",
};

/**
 * AUDITORIA 2026-09-20 — OUTBOX-02, fecho definitivo.
 *
 * `workspace_member` / convites NÃO estão em `ENTITY_TABLES`, e não é
 * omissão — é a mesma exclusão deliberada que `integration_connection` já
 * tem (ver o comentário inline acima), pela mesma razão de fundo: o cliente
 * não pode ser a fonte de verdade de uma identidade.
 *
 * A versão anterior desta função enfileirava `workspace_member` com um
 * `userId: crypto.randomUUID()` inventado, porque o browser não tem, e nunca
 * pode ter com segurança, forma de saber qual é o `user_id` de `auth.users`
 * correspondente a um email. Mapear a entidade correctamente (tabela certa,
 * colunas certas) teria resolvido dois dos três problemas dessa versão e
 * deixado o terceiro — o mais grave — intacto: continuaria a inventar
 * identidade no cliente.
 *
 * Convites passam agora por `invite_workspace_member` / `accept_workspace_invitation`
 * / `revoke_workspace_invitation` (20260920300000_workspace_invitations.sql),
 * funções `security definer` chamadas via `.rpc(...)`, nunca por upsert
 * genérico. `store.inviteMember`/`removeMember` chamam-nas directamente.
 */

export function camelToSnake(key: string): string {
  if (key === "lastDMAt") return "last_dm_at";
  if (key === "linkedinSsiRelevance") return "linkedin_ssi_relevance";
  if (key === "repliedWithin90min") return "replied_within_90min";
  return key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
}

export function snakeToCamel(key: string): string {
  if (key === "last_dm_at") return "lastDMAt";
  if (key === "linkedin_ssi_relevance") return "linkedinSsiRelevance";
  if (key === "replied_within_90min") return "repliedWithin90min";
  return key.replace(/_([a-z0-9])/g, (_, m) => m.toUpperCase());
}

/**
 * Converte um payload camelCase do domínio em linha snake_case.
 * Valores null/undefined são omitidos para não sobrescrever colunas na cloud
 * com NULL indevido (upsert parcial).
 */
export function toDbRow(
  payload: Record<string, unknown>,
  options: { preserveNulls?: boolean } = {},
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (value === null && !options.preserveNulls) continue;
    row[camelToSnake(key)] = value;
  }
  return row;
}

/**
 * Converte uma linha snake_case do Postgres em payload camelCase do domínio.
 */
export function fromDbRow(row: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined) continue;
    result[snakeToCamel(key)] = value;
  }
  return result;
}

/** Resolve a tabela da entidade; lança para entidades desconhecidas. */
export function tableFor(entity: string): string {
  const table = ENTITY_TABLES[entity];
  if (!table) throw new Error(`sync: entidade desconhecida "${entity}"`);
  return table;
}
