-- ============================================================
-- 20260901000000_security_hardening.sql
-- Correcções de segurança da auditoria 2026-09-01:
--   DB-01: subscriptions — impedir auto-atribuição de plano por membro.
--   DB-02: audit_events — impedir falsificação da trilha por membro.
--   IA-09: ai_runs.operation — CHECK atualizado com as 6 operações novas.
--   S-09/DB-03: funções Vault versionadas + revogar execute para anon/authenticated.
--   DB-06: contacts.tier — CHECK de intervalo (1..5).
-- Reversível: cada alteração é independente; sem dados destruídos.
-- ============================================================

-- ------------------------------------------------------------
-- DB-01 — subscriptions: só o service_role (server-side) insere/altera.
-- O billing não está implementado (Fase 5 adiada); a app nunca escreve
-- subscriptions. Remover insert/update autenticado impede um utilizador de
-- se auto-declarar pro/concierge. SELECT de membros mantém-se.
-- ------------------------------------------------------------
drop policy if exists "subscriptions_insert" on public.subscriptions;
drop policy if exists "subscriptions_update" on public.subscriptions;

-- ------------------------------------------------------------
-- DB-02 — audit_events: trilha de auditoria não pode ser forjada por membro.
-- SELECT mantém-se (a UI lê o próprio rasto); insert só via service_role.
-- ------------------------------------------------------------
drop policy if exists "audit_events_insert" on public.audit_events;

-- ------------------------------------------------------------
-- IA-09 — ai_runs.operation: adicionar as operações da Fase B (networking)
-- e maturity_coaching, já existentes no domínio (AiOperationSchema).
-- ------------------------------------------------------------
alter table public.ai_runs drop constraint if exists ai_runs_operation_check;
alter table public.ai_runs add constraint ai_runs_operation_check
  check (operation in (
    'audit_profile', 'generate_content', 'suggest_story',
    'generate_calendar', 'concierge_package',
    'maturity_coaching',
    'generate_cold_connection', 'generate_follow_up',
    'generate_post_connect_dm', 'generate_dm_conversion',
    'generate_strategic_comment'
  ));

-- ------------------------------------------------------------
-- S-09/DB-03 — funções de acesso ao Vault versionadas e restritas.
-- As Edge Functions chamam get_vault_secret / vault_create_secret via RPC.
-- Antes não estavam versionadas; agora ficam definidas com security definer,
-- search_path fixo e execute revogado para anon/authenticated (só service_role
-- e as Edge Functions com o seu token as podem chamar).
-- ------------------------------------------------------------
create or replace function public.get_vault_secret(secret_name text)
returns text
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  secret_value text;
begin
  select decrypted_secret into secret_value
  from vault.decrypted_secrets
  where name = secret_name
  limit 1;
  return secret_value;
end;
$$;

revoke execute on function public.get_vault_secret(text) from anon, authenticated;
revoke execute on function public.get_vault_secret(text) from public;
grant execute on function public.get_vault_secret(text) to service_role;

create or replace function public.vault_create_secret(name text, secret text)
returns uuid
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  new_id uuid;
begin
  new_id := vault.create_secret(secret, name);
  return new_id;
end;
$$;

revoke execute on function public.vault_create_secret(text, text) from anon, authenticated;
revoke execute on function public.vault_create_secret(text, text) from public;
grant execute on function public.vault_create_secret(text, text) to service_role;

-- ------------------------------------------------------------
-- DB-06 — contacts.tier: CHECK de intervalo 1..5 (domínio Contact valida 1..5).
-- ------------------------------------------------------------
alter table public.contacts drop constraint if exists contacts_tier_check;
alter table public.contacts add constraint contacts_tier_check
  check (tier between 1 and 5);
