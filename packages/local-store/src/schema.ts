/**
 * Schema SQLite local do Ghost Profile.
 * Alinhado com o domínio (@ghost/domain) e com as migrations Supabase
 * (mesmos nomes, snake_case). Colunas assinaladas como [cifrada] contêm um
 * payload `v1:...` produzido pelo módulo crypto — nunca plaintext.
 *
 * A implementação de referência usa `node:sqlite`; o Tauri fará o mesmo
 * schema via rusqlite (mesmo DDL) quando houver Rust na build.
 */

export const SCHEMA_VERSION = 1;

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
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_ws ON calendar_entries(workspace_id);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,               -- [cifrada]
  company TEXT,                     -- [cifrada]
  role TEXT,                        -- [cifrada]
  linkedin_url TEXT,                -- [cifrada]
  email TEXT,                       -- [cifrada]
  tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,                       -- [cifrada]
  last_interaction_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_ws ON contacts(workspace_id);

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
`;

/** Aplica o schema e regista a versão. Chamado na abertura da base de dados. */
export function applySchema(exec: (sql: string) => void): void {
  exec(SCHEMA_DDL);
  exec(
    `INSERT INTO meta (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
}
