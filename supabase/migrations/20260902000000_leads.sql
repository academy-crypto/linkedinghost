-- ============================================================
-- 20260902000000_leads.sql
-- Lead Magnet — funil de captação de leads (adaptado de sindicate_Linkedin).
-- Entidade distinta do Contact (CRM de networking): o lead é uma oportunidade
-- de negócio em estágios de conversão (new→contacted→qualified→nurturing→
-- converted/lost), com tier de prioridade e origem de captação.
--
-- Segue o mesmo padrão de RLS das restantes tabelas: isolamento por
-- workspace_id via is_workspace_member (security definer).
-- ============================================================

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  email text check (email is null or char_length(email) <= 320),
  linkedin_url text check (linkedin_url is null or char_length(linkedin_url) <= 500),
  company text check (company is null or char_length(company) <= 200),
  position text check (position is null or char_length(position) <= 200),
  status text not null default 'new'
    check (status in ('new', 'contacted', 'qualified', 'nurturing', 'converted', 'lost')),
  tier integer not null default 2 check (tier between 1 and 3),
  source text not null default 'manual'
    check (source in ('post_comment', 'dm_inbound', 'connection_request', 'manual', 'campaign')),
  notes text check (notes is null or char_length(notes) <= 5000),
  last_contact_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index leads_workspace_idx on public.leads (workspace_id);
create index leads_status_idx on public.leads (status);

alter table public.leads enable row level security;

create policy "leads_select"
  on public.leads for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "leads_insert"
  on public.leads for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "leads_update"
  on public.leads for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "leads_delete"
  on public.leads for delete to authenticated
  using (public.is_workspace_member(workspace_id));
