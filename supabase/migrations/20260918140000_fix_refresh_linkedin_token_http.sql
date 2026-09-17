-- ============================================================
-- 20260918140000_fix_refresh_linkedin_token_http.sql
-- Correção da assinatura de `extensions.http_post` na Fase 1.
--
-- A versão do `refresh_linkedin_token` escrita em
-- `20260918120000_publish_cron_scheduling.sql` chamava
-- `extensions.http_post(url := ..., headers := ..., content_type := ...)`.
-- Essa forma NÃO EXISTE nesta versão da extensão. As assinaturas reais, lidas do
-- catálogo depois de a extensão ser instalada, são:
--
--   http_post(character varying, jsonb)
--   http_post(character varying, character varying, character varying)
--
-- Ou seja: não há parâmetro de headers. O bloco `begin ... exception when others`
-- à volta da chamada apanhou a falha como erro de execução em vez de a deixar
-- rebentar na compilação, e o desfecho era um `refresh_linkedin_token` que
-- devolvia "pedido de refresh falhou: function extensions.http_post(...) does not
-- exist" — fail closed, portanto nunca publicava nada errado, mas também nunca
-- renovava nada. Vale a pena escrever isto porque o sintoma (fail closed) era
-- indistinguível de "os segredos estão mal".
--
-- Nota de método: a versão anterior tinha sido aplicada sem nunca se ter
-- exercitado o caminho que faz o POST. O que se segue é o mesmo código com a
-- assinatura correcta; a diferença é que agora se PROVA que o caminho corre.
-- ============================================================

create or replace function public.refresh_linkedin_token(
  p_workspace_id uuid,
  p_min_valid_minutes integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, vault, net, pg_temp
as $$
declare
  v_client_id text;
  v_client_secret text;
  v_refresh text;
  v_expires_at timestamptz;
  v_status text;
  v_resp extensions.http_response;
  v_payload jsonb;
  v_new_access text;
  v_new_refresh text;
  v_expires_in integer;
  v_new_expires_at timestamptz;
begin
  v_client_id := public.get_vault_secret('LINKEDIN_CLIENT_ID');
  v_client_secret := public.get_vault_secret('LINKEDIN_CLIENT_SECRET');
  if v_client_id is null or v_client_secret is null then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', 'credenciais do LinkedIn não configuradas no Vault'
    );
  end if;

  -- O lock por workspace envolve TUDO o que se segue, incluindo o POST.
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));

  select ic.status, ic.expires_at
    into v_status, v_expires_at
    from public.integration_connections ic
   where ic.workspace_id = p_workspace_id
     and ic.provider = 'linkedin';

  if not found then
    return jsonb_build_object(
      'ok', false, 'refreshed', false, 'error', 'sem ligação LinkedIn para este workspace'
    );
  end if;

  if v_status is distinct from 'connected' then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', format('ligação LinkedIn em estado "%s" — reconectar', coalesce(v_status, 'desconhecido'))
    );
  end if;

  -- Re-verificação DEPOIS do lock: é esta linha que cumpre "nunca renovação em
  -- dois sítios" na prática. Quem chega segundo entra com o `expires_at` já
  -- actualizado pelo primeiro e sai sem consumir o refresh_token outra vez.
  if v_expires_at is not null
     and v_expires_at > now() + make_interval(mins => p_min_valid_minutes) then
    return jsonb_build_object(
      'ok', true, 'refreshed', false, 'expires_at', v_expires_at,
      'token', public.get_vault_secret('linkedin_token_' || p_workspace_id::text)
    );
  end if;

  v_refresh := public.get_vault_secret('linkedin_refresh_token_' || p_workspace_id::text);
  if v_refresh is null or v_refresh = '' then
    return jsonb_build_object(
      'ok', false, 'refreshed', false, 'error', 'sem refresh token no Vault — reconectar'
    );
  end if;

  perform set_config('http.timeout_milliseconds', '30000', true);

  begin
    -- Assinatura real: (uri, content, content_type). Sem headers. O LinkedIn
    -- exige exactamente um header neste endpoint — Content-Type:
    -- application/x-www-form-urlencoded — e é o terceiro argumento que o define,
    -- logo a ausência de parâmetro de headers não é limitante aqui. Se algum dia
    -- for preciso um header que a extensão não exponha, esta chamada tem de mudar
    -- de forma; fica escrito em vez de se assumir que a extensão faz tudo.
    v_resp := extensions.http_post(
      uri := 'https://www.linkedin.com/oauth/v2/accessToken',
      content := 'grant_type=refresh_token'
        || '&refresh_token=' || extensions.urlencode(v_refresh)
        || '&client_id='     || extensions.urlencode(v_client_id)
        || '&client_secret=' || extensions.urlencode(v_client_secret),
      content_type := 'application/x-www-form-urlencoded'
    );
  exception when others then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', format('pedido de refresh falhou: %s', sqlerrm)
    );
  end;

  if v_resp.status is null or v_resp.status <> 200 then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', format(
        'LinkedIn recusou o refresh (HTTP %s): %s',
        coalesce(v_resp.status::text, 'sem resposta'),
        left(coalesce(v_resp.content, ''), 300)
      )
    );
  end if;

  begin
    v_payload := v_resp.content::jsonb;
  exception when others then
    return jsonb_build_object(
      'ok', false, 'refreshed', false, 'error', 'resposta do refresh não é JSON válido'
    );
  end;

  v_new_access := v_payload ->> 'access_token';
  if v_new_access is null or v_new_access = '' then
    return jsonb_build_object(
      'ok', false, 'refreshed', false, 'error', 'resposta do refresh sem access_token'
    );
  end if;

  v_new_refresh := v_payload ->> 'refresh_token';
  v_expires_in  := coalesce((v_payload ->> 'expires_in')::integer, 86400);
  v_new_expires_at := now() + make_interval(secs => v_expires_in);

  perform public.vault_upsert_secret('linkedin_token_' || p_workspace_id::text, v_new_access);
  if v_new_refresh is not null and v_new_refresh <> '' then
    perform public.vault_upsert_secret('linkedin_refresh_token_' || p_workspace_id::text, v_new_refresh);
  end if;

  update public.integration_connections
     set expires_at = v_new_expires_at,
         status = 'connected',
         updated_at = now()
   where workspace_id = p_workspace_id
     and provider = 'linkedin';

  return jsonb_build_object(
    'ok', true, 'refreshed', true, 'token', v_new_access, 'expires_at', v_new_expires_at
  );
end;
$$;

comment on function public.refresh_linkedin_token(uuid, integer) is
  'Fase 1: único ponto de renovação de token do LinkedIn. Serializado por pg_advisory_xact_lock por workspace, com o POST ao LinkedIn DENTRO do lock — o LinkedIn rotaciona refresh tokens, logo dois consumos concorrentes queimariam a ligação do utilizador. Devolve jsonb {ok, refreshed, token, expires_at, error}. Exclusivo de service_role.';
