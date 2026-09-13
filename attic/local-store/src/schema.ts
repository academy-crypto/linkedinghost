/**
 * Schema SQLite local do Ghost Profile.
 * Alinhado com o domínio (@ghost/domain) e com as migrations Supabase
 * (mesmos nomes, snake_case). Colunas assinaladas como [cifrada] contêm um
 * payload `v1:...` produzido pelo módulo crypto — nunca plaintext.
 *
 * A implementação de referência usa `node:sqlite`; o Tauri fará o mesmo
 * schema via rusqlite (mesmo DDL) quando houver Rust na build.
 */

export const SCHEMA_VERSION = 12;

export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  persona TEXT NOT NULL,
  voice_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS story_bank_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,             -- [cifrada]
  context TEXT NOT NULL,           -- [cifrada]
  fact TEXT NOT NULL,              -- [cifrada]
  number TEXT,
  categories_json TEXT NOT NULL,
  reuse_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  sensitive INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_story_ws ON story_bank_items(workspace_id);

CREATE TABLE IF NOT EXISTS story_suggestions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  story_bank_item_id TEXT NOT NULL REFERENCES story_bank_items(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  suggested_at TEXT NOT NULL,
  UNIQUE (workspace_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS redaction_rules (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  forbidden_term TEXT NOT NULL,     -- [cifrada]
  substitute_term TEXT NOT NULL,    -- [cifrada]
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_redaction_ws ON redaction_rules(workspace_id);

CREATE TABLE IF NOT EXISTS keyword_profiles (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  priority_json TEXT NOT NULL,
  differentiation_json TEXT NOT NULL,
  preset TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kw_ws ON keyword_profiles(workspace_id);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  topic TEXT NOT NULL,              -- [cifrada]
  structure_json TEXT,
  body TEXT NOT NULL DEFAULT '',    -- [cifrada]
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  cta TEXT,                         -- [cifrada]
  keywords_json TEXT NOT NULL DEFAULT '[]',
  story_bank_item_id TEXT,
  source TEXT NOT NULL,
  ai_run_id TEXT,
  last_gate_result_id TEXT,
  scheduled_for TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_ws ON content_items(workspace_id);
CREATE INDEX IF NOT EXISTS idx_content_status ON content_items(status);

CREATE TABLE IF NOT EXISTS content_gate_results (
  id TEXT PRIMARY KEY,
  content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  checks_json TEXT NOT NULL,
  failed_reasons_json TEXT NOT NULL DEFAULT '[]',
  gate_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gate_item ON content_gate_results(content_item_id);

CREATE TABLE IF NOT EXISTS calendar_entries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  scheduled_for TEXT NOT NULL,
  week_key TEXT NOT NULL,
  topic TEXT,                       -- [cifrada]
  status TEXT NOT NULL,
  content_item_id TEXT,
  published_at TEXT,
  publish_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_ws ON calendar_entries(workspace_id);
CREATE INDEX IF NOT EXISTS idx_calendar_status ON calendar_entries(status, scheduled_for);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,               -- [cifrada]
  company TEXT,                     -- [cifrada]
  role TEXT,                        -- [cifrada]
  linkedin_url TEXT,                -- [cifrada]
  email TEXT,                       -- [cifrada]
  tags_json TEXT NOT NULL DEFAULT '[]',
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('high', 'medium', 'low')),
  -- RF-4.1 — extensão do Contact (motor ghost).
  tier INTEGER NOT NULL DEFAULT 2,
  connection_phase TEXT NOT NULL DEFAULT 'observing',
  last_dm_at TEXT,
  comment_activity_started_at TEXT,
  -- R14 — relevância no SSI (Social Selling Index) do LinkedIn, 0-100.
  linkedin_ssi_relevance INTEGER
    CHECK (linkedin_ssi_relevance IS NULL OR (linkedin_ssi_relevance BETWEEN 0 AND 100)),
  notes TEXT,                       -- [cifrada]
  last_interaction_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_ws ON contacts(workspace_id);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,               -- [cifrada]
  email TEXT,                       -- [cifrada]
  linkedin_url TEXT,                -- [cifrada]
  company TEXT,                     -- [cifrada]
  position TEXT,                    -- [cifrada]
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'qualified', 'nurturing', 'converted', 'lost')),
  tier INTEGER NOT NULL DEFAULT 2
    CHECK (tier BETWEEN 1 AND 3),
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,                       -- [cifrada]
  last_contact_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leads_ws ON leads(workspace_id);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  operation TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload TEXT NOT NULL,            -- [cifrada] (JSON da operação)
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox(status);

-- Quota mensal de IA por conta (PLR §4: quota antes do primeiro token).
CREATE TABLE IF NOT EXISTS workspace_quotas (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  monthly_tokens INTEGER NOT NULL DEFAULT 0,
  used_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Registo de execuções de IA (AiRun) com idempotência persistida (PLR §4).
CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  idempotency_key TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_runs_ws ON ai_runs(workspace_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_runs_idem ON ai_runs(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- Interações manuais por post publicado (v0.3: input manual de engagement).
CREATE TABLE IF NOT EXISTS post_engagements (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  content_item_id TEXT NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  -- RF-3.1 — qualidade do engagement (score ponderado + matriz de diagnóstico).
  saves INTEGER NOT NULL DEFAULT 0,
  long_comments INTEGER NOT NULL DEFAULT 0,
  replied_within_90min INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engagement_ws ON post_engagements(workspace_id);
CREATE INDEX IF NOT EXISTS idx_engagement_item ON post_engagements(content_item_id);

-- Pedidos de upgrade/billing (Fase upgrade — planos KZ + admin).
CREATE TABLE IF NOT EXISTS billing_requests (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK (plan IN ('free','bronze','silver','gold','platinum')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  payment_method TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  amount_kz INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  receipt_url TEXT,
  receipt_storage_path TEXT,
  notes TEXT,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_ws ON billing_requests(workspace_id);
CREATE INDEX IF NOT EXISTS idx_billing_status ON billing_requests(status);

-- Ledger de transações de crédito (auditoria + deductCredits transacional).
CREATE TABLE IF NOT EXISTS credit_transactions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_tx_ws ON credit_transactions(workspace_id);


-- Media upload (avatar/comprovativos/imagens de post).
CREATE TABLE IF NOT EXISTS media_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'other',
  mime TEXT NOT NULL,
  original_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  local_path TEXT NOT NULL,
  remote_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_ws ON media_items(workspace_id);
`;

/**
 * Migrações incrementais para bases criadas com versões anteriores.
 * O DDL usa CREATE TABLE IF NOT EXISTS, que NÃO altera tabelas existentes,
 * por isso as colunas novas são adicionadas via ALTER TABLE.
 *
 * Cada bloco é idempotente: se a coluna já existir, o SQLite lança
 * "duplicate column name" e o erro é ignorado. Numa base nova as colunas já
 * vêm no CREATE TABLE, pelo que o ALTER TABLE é inócuo.
 */
const CONTACT_V5_MIGRATIONS: string[] = [
  `ALTER TABLE contacts ADD COLUMN tier INTEGER NOT NULL DEFAULT 2`,
  `ALTER TABLE contacts ADD COLUMN connection_phase TEXT NOT NULL DEFAULT 'observing'`,
  `ALTER TABLE contacts ADD COLUMN last_dm_at TEXT`,
  `ALTER TABLE contacts ADD COLUMN comment_activity_started_at TEXT`,
];

/** RF-3.1 — extensão do post_engagements (score ponderado e diagnóstico). */
const POST_ENGAGEMENT_V6_MIGRATIONS: string[] = [
  `ALTER TABLE post_engagements ADD COLUMN saves INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE post_engagements ADD COLUMN long_comments INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE post_engagements ADD COLUMN replied_within_90min INTEGER NOT NULL DEFAULT 0`,
];

/** V9 — scheduled publishing: regista a publicação e erros de tentativa. */
const CALENDAR_V9_MIGRATIONS: string[] = [
  `ALTER TABLE calendar_entries ADD COLUMN published_at TEXT`,
  `ALTER TABLE calendar_entries ADD COLUMN publish_error TEXT`,
];

/** V10 — media_items (nova tabela); as bases novas já a têm no DDL. */
const MEDIA_V10_MIGRATIONS: string[] = [];

/** V11 — R14: relevância SSI do contacto (0-100). */
const CONTACT_V11_MIGRATIONS: string[] = [
  `ALTER TABLE contacts ADD COLUMN linkedin_ssi_relevance INTEGER CHECK (linkedin_ssi_relevance IS NULL OR (linkedin_ssi_relevance BETWEEN 0 AND 100))`,
];

/** V12 — Billing: colunas de comprovativo + ledger de créditos. */
const BILLING_V12_MIGRATIONS: string[] = [
  `ALTER TABLE billing_requests ADD COLUMN receipt_url TEXT`,
  `ALTER TABLE billing_requests ADD COLUMN receipt_storage_path TEXT`,
  `CREATE TABLE IF NOT EXISTS credit_transactions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_credit_tx_ws ON credit_transactions(workspace_id)`,
];

const INCREMENTAL_MIGRATIONS: string[] = [
  ...CONTACT_V5_MIGRATIONS,
  ...POST_ENGAGEMENT_V6_MIGRATIONS,
  ...CALENDAR_V9_MIGRATIONS,
  ...MEDIA_V10_MIGRATIONS,
  ...CONTACT_V11_MIGRATIONS,
  ...BILLING_V12_MIGRATIONS,
];

/** Aplica o schema e regista a versão. Chamado na abertura da base de dados. */
export function applySchema(exec: (sql: string) => void): void {
  exec(SCHEMA_DDL);
  for (const migration of INCREMENTAL_MIGRATIONS) {
    try {
      exec(migration);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Coluna já presente (base nova ou migração reaplicada) → inócuo.
      if (!/duplicate column name/i.test(message)) throw err;
    }
  }
  exec(
    `INSERT INTO meta (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
}
