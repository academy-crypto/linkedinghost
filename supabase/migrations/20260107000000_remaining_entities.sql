-- ============================================================
-- 20260107000000_remaining_entities.sql
-- Fase 2 — Conta e cloud: tabelas em falta do domínio.
-- CalendarEntry, Contact, AiRun, IntegrationConnection,
-- Subscription, AuditEvent.
-- Todas com RLS + workspace_id, seguindo o padrão das Fase 0.
-- ============================================================

-- ------------------------------------------------------------
-- calendar_entries — calendário editorial (Jornada 2).
-- ------------------------------------------------------------
create table public.calendar_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  scheduled_for timestamptz not null,
  week_key text not null,
  topic text check (topic is null or char_length(topic) between 1 and 300),
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'published', 'skipped')),
  content_item_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index calendar_entries_workspace_idx on public.calendar_entries (workspace_id);
create index calendar_entries_week_key_idx on public.calendar_entries (week_key);

alter table public.calendar_entries enable row level security;

create policy "calendar_entries_select"
  on public.calendar_entries for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "calendar_entries_insert"
  on public.calendar_entries for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "calendar_entries_update"
  on public.calendar_entries for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "calendar_entries_delete"
  on public.calendar_entries for delete to authenticated
  using (public.is_workspace_member(workspace_id));

-- ------------------------------------------------------------
-- contacts — CRM de contactos (PRD P1).
-- ------------------------------------------------------------
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  company text check (company is null or char_length(company) <= 200),
  role text check (role is null or char_length(role) <= 200),
  linkedin_url text check (linkedin_url is null or char_length(linkedin_url) <= 500),
  email text check (email is null or char_length(email) <= 320),
  tags text[] not null default '{}',
  notes text check (notes is null or char_length(notes) <= 5000),
  last_interaction_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contacts_workspace_idx on public.contacts (workspace_id);

alter table public.contacts enable row level security;

create policy "contacts_select"
  on public.contacts for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "contacts_insert"
  on public.contacts for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "contacts_update"
  on public.contacts for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "contacts_delete"
  on public.contacts for delete to authenticated
  using (public.is_workspace_member(workspace_id));

-- ------------------------------------------------------------
-- ai_runs — registo de execução de IA com quota e custo.
-- ------------------------------------------------------------
create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  operation text not null check (operation in (
    'audit_profile', 'generate_content', 'suggest_story',
    'generate_calendar', 'concierge_package'
  )),
  model text not null check (char_length(model) between 1 and 120),
  prompt_version text not null default '1.0.0',
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed')),
  error text check (error is null or char_length(error) <= 2000),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) <= 100),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index ai_runs_workspace_idx on public.ai_runs (workspace_id);
create index ai_runs_idempotency_idx on public.ai_runs (workspace_id, idempotency_key)
  where idempotency_key is not null;

alter table public.ai_runs enable row level security;

create policy "ai_runs_select"
  on public.ai_runs for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "ai_runs_insert"
  on public.ai_runs for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "ai_runs_update"
  on public.ai_runs for update to authenticated
  using (public.is_workspace_member(workspace_id));

-- ------------------------------------------------------------
-- integration_connections — ligações a APIs autorizadas (LinkedIn, Fase 4).
-- ADR-004: sem scraping, sem automação de browser.
-- ------------------------------------------------------------
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider = 'linkedin'),
  status text not null default 'connected'
    check (status in ('connected', 'revoked', 'expired', 'error')),
  scopes text[] not null default '{}',
  token_ref text check (token_ref is null or char_length(token_ref) <= 300),
  connected_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index integration_connections_workspace_idx
  on public.integration_connections (workspace_id);

alter table public.integration_connections enable row level security;

create policy "integration_connections_select"
  on public.integration_connections for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "integration_connections_insert"
  on public.integration_connections for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "integration_connections_update"
  on public.integration_connections for update to authenticated
  using (public.is_workspace_member(workspace_id));

-- ------------------------------------------------------------
-- subscriptions — billing (Fase 5, modo concierge para P4).
-- ------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'concierge')),
  status text not null default 'active'
    check (status in ('trialing', 'active', 'past_due', 'canceled')),
  provider_ref text check (provider_ref is null or char_length(provider_ref) <= 300),
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index subscriptions_workspace_idx on public.subscriptions (workspace_id);

alter table public.subscriptions enable row level security;

create policy "subscriptions_select"
  on public.subscriptions for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "subscriptions_insert"
  on public.subscriptions for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "subscriptions_update"
  on public.subscriptions for update to authenticated
  using (public.is_workspace_member(workspace_id));

-- ------------------------------------------------------------
-- audit_events — rasto de segurança (quem fez o quê, quando).
-- ------------------------------------------------------------
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 200),
  resource_type text check (resource_type is null or char_length(resource_type) <= 100),
  resource_id uuid,
  metadata jsonb not null default '{}',
  ip_address text check (ip_address is null or char_length(ip_address) <= 100),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  created_at timestamptz not null default now()
);

create index audit_events_workspace_idx on public.audit_events (workspace_id);
create index audit_events_actor_idx on public.audit_events (actor_id);

alter table public.audit_events enable row level security;

create policy "audit_events_select"
  on public.audit_events for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "audit_events_insert"
  on public.audit_events for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

-- Só o sistema insere; a UI pode ler o próprio rasto.