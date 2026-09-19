-- ============================================================
-- 20260919000000_fix_refresh_token_open_permissions.sql
--
-- Contexto (setembro de 2026):
--   A investigação directa da API do LinkedIn confirmou que apps self-serve
--   (Open Permissions, sem aprovação de Partner) NÃO recebem refresh_token na
--   resposta do endpoint de token. O access_token tem duração de 60 dias e ao
--   fim desse período o utilizador tem obrigatoriamente de se reautenticar.
--
-- Problema com a versão anterior:
--   Quando não existe 'linkedin_refresh_token_<workspace_id>' no Vault (o caso
--   normal para todos os utilizadores em Open Permissions), a função devolvia
--   {'ok': false, 'error': 'sem refresh token no Vault — reconectar'}.
--   Este erro era indistinguível de "o segredo foi corrompido" do lado de
--   _shared/publish.ts, que o tratava com a mensagem genérica
--   "não foi possível confirmar o token".
--
-- O que esta migration faz:
--   1. Distingue "sem refresh_token em Open Permissions" de outros erros,
--      devolvendo um código de erro estruturado: error = 'reauth_required'.
--   2. Documenta explicitamente na função que o caminho de refresh é preservado
--      para compatibilidade futura (caso o app obtenha acesso Partner), mas que
--      em Open Permissions nunca é exercido.
--   3. Não altera nenhuma outra lógica — o caminho "token ainda válido"
--      (linhas 83-88 da versão anterior) mantém-se inalterado.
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
  -- Mesmo em Open Permissions (sem refresh) o lock previne corridas de leitura.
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
      'error', 'reauth_required',
      'detail', format('ligação LinkedIn em estado "%s" — reconectar', coalesce(v_status, 'desconhecido'))
    );
  end if;

  -- CAMINHO FELIZ (Open Permissions + Partner): token ainda válido.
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

  -- OPEN PERMISSIONS: se chegamos aqui, o token expirou.
  -- Verificar se existe refresh_token (só disponível em acesso Partner).
  -- Em Open Permissions, 'linkedin_refresh_token_<workspace_id>' nunca existe
  -- no Vault porque o LinkedIn não o inclui na resposta de token neste tier.
  v_refresh := public.get_vault_secret('linkedin_refresh_token_' || p_workspace_id::text);
  if v_refresh is null or v_refresh = '' then
    -- Código estruturado 'reauth_required': distingue "precisa de reconectar"
    -- de erros internos (credenciais em falta, falha de rede, etc.).
    -- _shared/publish.ts trata este código com mensagem clara ao utilizador.
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', 'reauth_required',
      'detail', 'O token LinkedIn expirou (duração de 60 dias). Em Open Permissions não existe renovação automática — o utilizador tem de reconectar a conta.'
    );
  end if;

  -- CAMINHO PARTNER (futuro): refresh_token existe — tentar renovação.
  -- Este bloco só corre se o app obtiver acesso Partner e o LinkedIn começar
  -- a fornecer refresh_token. Em Open Permissions nunca é executado.
  perform set_config('http.timeout_milliseconds', '30000', true);

  begin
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
  'Único ponto de renovação de token do LinkedIn. Serializado por pg_advisory_xact_lock por workspace.
   Em Open Permissions (self-serve): sem refresh_token → devolve {ok:false, error:"reauth_required"} quando o token de 60 dias expira.
   Em acesso Partner (futuro): se refresh_token existir no Vault, renova sob lock evitando consumo concorrente.
   Devolve jsonb {ok, refreshed, token?, expires_at?, error?, detail?}. Exclusivo de service_role.';
