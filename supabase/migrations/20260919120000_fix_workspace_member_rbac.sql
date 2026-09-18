-- ============================================================
-- 20260919120000_fix_workspace_member_rbac.sql
-- Fix RLS policies to restrict updates to owner/admin only
-- and properly manage member invitations
-- ============================================================

-- Helper function to check if user is owner or admin
create or replace function public.is_workspace_owner_or_admin(ws uuid)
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
      and m.role in ('owner', 'admin')
  );
$$;

-- Update workspace updates: only owner/admin can modify
drop policy if exists "workspace_owner_update" on public.workspaces;
create policy "workspace_owner_update"
  on public.workspaces
  for update
  to authenticated
  using (public.is_workspace_owner_or_admin(id));

-- Update redaction rules: only owner/admin can modify
drop policy if exists "redaction_rules_update" on public.redaction_rules;
create policy "redaction_rules_update"
  on public.redaction_rules
  for update
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

-- Update keyword profiles: only owner/admin can modify
drop policy if exists "keyword_profiles_update" on public.keyword_profiles;
create policy "keyword_profiles_update"
  on public.keyword_profiles
  for update
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

-- Update reference documents: only owner/admin can modify
drop policy if exists "reference_documents_update" on public.reference_documents;
create policy "reference_documents_update"
  on public.reference_documents
  for update
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

-- Add admin role to workspace_members
alter table public.workspace_members
  add constraint workspace_members_role_check
  check (role in ('owner', 'admin', 'member'));

-- Update integration connections: only owner/admin can modify
drop policy if exists "integration_connections_update" on public.integration_connections;
create policy "integration_connections_update"
  on public.integration_connections
  for update
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));
