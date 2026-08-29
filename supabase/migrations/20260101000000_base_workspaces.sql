-- ============================================================
-- 20260101000000_base_workspaces.sql
-- Fundação: workspaces, membros e helper RLS.
-- Todas as entidades de dados do utilizador ficam isoladas por
-- workspace_id (RF-02) e protegidas por RLS com teste positivo/negativo.
-- ============================================================

-- Extensões necessárias (gen_random_uuid).
create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- workspaces
-- ------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  persona text not null check (persona in ('P1', 'P2', 'P3', 'P4', 'P5')),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------
-- workspace_members
-- P5 pode precisar de um segundo aprovador (não conta partilhada).
-- ------------------------------------------------------------
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member', 'approver')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- Índice para lookup por utilizador.
create index workspace_members_user_id_idx on public.workspace_members (user_id);

-- ------------------------------------------------------------
-- Helper RLS: o utilizador atual é membro do workspace?
-- security definer para poder ler workspace_members mesmo sob RLS.
-- ------------------------------------------------------------
create or replace function public.is_workspace_member(ws uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = auth.uid()
  );
$$;

-- ------------------------------------------------------------
-- Trigger: ao criar uma workspace, insere o dono como membro owner.
-- ------------------------------------------------------------
create or replace function public.handle_new_workspace_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger trg_workspace_add_owner
  after insert on public.workspaces
  for each row
  execute function public.handle_new_workspace_owner();

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;

-- O dono pode ler os seus workspaces; um membro pode ver os da sua equipa.
create policy "workspace_members_select"
  on public.workspaces
  for select
  to authenticated
  using (public.is_workspace_member(id));

-- Qualquer autenticado pode criar uma workspace própria.
create policy "workspace_owner_insert"
  on public.workspaces
  for insert
  to authenticated
  with check (owner_id = auth.uid());

-- Só o dono edita.
create policy "workspace_owner_update"
  on public.workspaces
  for update
  to authenticated
  using (public.is_workspace_member(id) and owner_id = auth.uid());

-- Membros podem ler a lista de membros.
create policy "members_select"
  on public.workspace_members
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

-- O dono do workspace pode adicionar membros.
create policy "owner_insert_member"
  on public.workspace_members
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.workspaces w
      where w.id = workspace_id and w.owner_id = auth.uid()
    )
  );

-- O dono e cada utilizador podem remover-se.
create policy "owner_or_self_delete_member"
  on public.workspace_members
  for delete
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.workspaces w
      where w.id = workspace_id and w.owner_id = auth.uid()
    )
  );