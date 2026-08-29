-- ============================================================
-- 20260105000000_reference_documents.sql
-- Entidade nova: ReferenceDocument — guia carregado pelo utilizador
-- (branding, SEO, indústria, voz) que o motor consulta antes de escrever.
-- ============================================================

create table public.reference_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text check (description is null or char_length(description) <= 1000),
  content_type text not null default 'industry'
    check (content_type in ('branding', 'seo', 'industry', 'voice')),
  file_url text not null check (file_url similar to 'https?://%'),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index reference_documents_workspace_idx on public.reference_documents (workspace_id);

alter table public.reference_documents enable row level security;

create policy "reference_documents_select"
  on public.reference_documents
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "reference_documents_insert"
  on public.reference_documents
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "reference_documents_update"
  on public.reference_documents
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "reference_documents_delete"
  on public.reference_documents
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));