-- Fase 2 (P2): Expiração configurável em chaves API/MCP + eliminação controlada de workspace pelo proprietário

-- 1) Expiração em workspace_api_keys
alter table public.workspace_api_keys
  add column if not exists expires_at timestamptz;

create index if not exists workspace_api_keys_expires_idx
  on public.workspace_api_keys (workspace_id, expires_at)
  where revoked_at is null and expires_at is not null;

-- 2) Política RLS de eliminação de workspace reservada a proprietários (owners)
drop policy if exists "workspaces_delete_owner" on public.workspaces;
create policy "workspaces_delete_owner"
  on public.workspaces for delete to authenticated
  using (
    exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = id
        and wm.user_id = auth.uid()
        and wm.role = 'owner'
    )
  );
