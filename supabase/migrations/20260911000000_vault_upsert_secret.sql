-- ============================================================
-- 20260911000000_vault_upsert_secret.sql
-- Adiciona RPC vault_upsert_secret para permitir atualização atômica de segredos
-- no Supabase Vault (suporte a refresh tokens do LinkedIn sem duplicar segredos).
-- ============================================================

create or replace function public.vault_upsert_secret(name text, secret text)
returns uuid
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  existing_id uuid;
  res_id uuid;
begin
  select id into existing_id from vault.secrets where vault.secrets.name = vault_upsert_secret.name limit 1;
  if existing_id is not null then
    perform vault.update_secret(existing_id, secret);
    return existing_id;
  else
    res_id := vault.create_secret(secret, name);
    return res_id;
  end if;
end;
$$;

revoke execute on function public.vault_upsert_secret(text, text) from anon, authenticated, public;
grant execute on function public.vault_upsert_secret(text, text) to service_role;
