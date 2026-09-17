-- ============================================================
-- 20260918150000_fix_cron_secret_guard.sql
-- Correção do fail-closed de `trigger_scheduled_publish`.
--
-- A primeira versão da guarda testava apenas o prefixo do placeholder:
--
--   if v_secret is null or v_secret = '' or v_secret like 'PREENCHER%' then
--
-- Isso deixa passar um segredo curto. Não é um caso académico: `cron.schedule`
-- só faz o pedido se a guarda o deixar passar, e a função `publish-scheduled`
-- recusa (correctamente) qualquer segredo com menos de 32 caracteres. O
-- resultado seria um cron a disparar um pedido a cada minuto que recebe 401
-- sempre, com o `cron.job_run_details` cheio de sucessos — porque o POST partiu —
-- e nenhum post publicado. É a pior classe de falha: silenciosa e com aparência
-- de saúde.
--
-- A guarda passa a exigir o mesmo mínimo que a função: 32 caracteres. Os dois
-- lados da fronteira passam a ter a MESMA definição de "configurado".
-- ============================================================

create or replace function public.trigger_scheduled_publish()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault, net, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  v_url := nullif(public.get_vault_secret('publish_cron_function_url'), '');
  if v_url is null then
    v_url := nullif(current_setting('app.settings.supabase_url', true), '');
  end if;
  if v_url is null then
    raise warning 'trigger_scheduled_publish: URL da função não configurado — pedido não enviado';
    return null;
  end if;

  v_secret := public.get_vault_secret('publish_cron_secret');
  if v_secret is null
     or length(v_secret) < 32
     or v_secret like 'PREENCHER%' then
    raise warning 'trigger_scheduled_publish: publish_cron_secret não configurado (ou demasiado curto) no Vault — pedido não enviado';
    return null;
  end if;

  return net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/publish-scheduled',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := jsonb_build_object(
      'requested_by', 'pg_cron',
      'requested_at', now()
    ),
    timeout_milliseconds := 60000
  );
end;
$$;

comment on function public.trigger_scheduled_publish() is
  'Fase 1: dispara a função agendada publish-scheduled por HTTP, com o segredo lido do Vault (nunca gravado em cron.job). Exige um segredo com pelo menos 32 caracteres, o mesmo mínimo da função. Devolve o id do pedido pg_net, ou NULL se a configuração estiver em falta.';
