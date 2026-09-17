-- ============================================================
-- 20260918120000_publish_cron_scheduling.sql
-- Fase 1 (plano de correção) — o agendamento sai do cliente.
--
-- Problema que resolve: hoje o ciclo de publicação corre em
-- `setInterval(60_000)` no renderer (`apps/desktop/src/App.tsx:229`). Publicar
-- depende de a aplicação desktop estar aberta — se o utilizador fechar a app, um
-- post agendado para as 09:00 não sai às 09:00. O critério de aceite da Fase 1
-- ("com a app fechada, um post agendado publica na hora certa") é impossível de
-- cumprir com o ciclo no cliente, por muito bom que seja o lock.
--
-- Decisão de arquitectura (fechada, não reabrir): a peça agendada corre
-- server-side, por relógio, autenticada por um segredo interno próprio
-- (`PUBLISH_CRON_SECRET`), e NUNCA aceita JWT de utilizador. O modelo de
-- autorização da cron não é o do caminho interactivo nem em forma nem em
-- natureza: a cron não tem utilizador nenhum, varre todos os workspaces activos,
-- e o tenant de cada publicação vem do DADO (o `workspace_id` da entrada
-- reclamada), nunca do pedido. Misturar os dois modelos no mesmo endpoint é o que
-- esta fase evita.
--
-- O que esta migration acrescenta:
--   1-3. `pg_cron` (o relógio), `pg_net` (como o relógio chama a função) e
--        `http` (porque o refresh do token tem de acontecer DENTRO da transacção
--        que segura o advisory lock — ver bloco 6, é o ponto mais delicado).
--   4.   O URL base do projeto no Vault. NÃO se usa
--        `app.settings.supabase_url`: foi verificado no remoto e está NULL
--        (`select current_setting('app.settings.supabase_url', true) -> NULL`).
--        Confiar nele daria um cron que nunca dispara e nenhum erro visível.
--   5.   O nome do segredo da cron no Vault.
--   6.   `refresh_linkedin_token(workspace_id)` — o ÚNICO sítio do sistema que
--        renova um refresh_token do LinkedIn.
--   7.   `claim_due_calendar_entries_cron(limit)` — o passo 1 da Fase 0.3 (a
--        reivindicação), reutilizado pela cron em vez de reescrito.
--   8.   `trigger_scheduled_publish()` — o trabalho do cron, lido do Vault para o
--        segredo nunca aparecer em `cron.job`.
--   9.   Policy de `service_role` em `publish_attempts` — o registo de auditoria
--        da cron é escrito com service_role, e sem policy explícita a RLS (activa
--        na tabela) recusaria a escrita.
-- ============================================================

-- ------------------------------------------------------------
-- 1-3) Extensões.
--
-- Disponibilidade verificada no remoto ANTES de escrever isto:
--   `select name, default_version, installed_version from pg_available_extensions`
-- devolveu pg_cron 1.6.4, pg_net 0.20.4 e http 1.6, todas com installed_version
-- NULL — disponíveis, nenhuma instalada. A verificação foi feita em vez de
-- assumida, como o plano exige.
--
-- `http` fica no schema `extensions`, consistente com as outras extensões do
-- projeto (pgcrypto, uuid-ossp). É uma extensão de terceiros, com acesso de rede
-- de saída, e a sua execução é trancada no bloco 6.
-- ------------------------------------------------------------
create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    execute 'create extension pg_net with schema extensions';
  else
    execute 'create extension pg_net';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'http') then
    return;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'extensions') then
    execute 'create extension http with schema extensions';
  else
    execute 'create extension http';
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 3b) Tentativa de trancar a extensão `http`, e o resultado honesto dela.
--
-- A intenção era revogar a execução de `http_post` a `anon`/`authenticated`,
-- deixando-a acessível só através de `refresh_linkedin_token` (bloco 6). Foi
-- TENTADO e NÃO FUNCIONA neste projeto, e a razão fica escrita porque é fácil
-- acreditar que funciona:
--
--   * a extensão e as suas funções pertencem a `supabase_admin`
--     (`select pg_get_userbyid(proowner)` devolve supabase_admin), e as
--     migrations correm como `postgres`, que NÃO é superuser neste projeto
--     (`select rolsuper from pg_roles where rolname = current_user` -> false);
--   * um `revoke` sobre um objecto que não se possui falha, e o privilégio
--     mantém-se: verificado com
--     `revoke all on function extensions.http_post(...) from public, anon, authenticated`
--     seguido de `has_function_privilege('authenticated', ..., 'execute')`, que
--     continuou a devolver `true`.
--
-- Ou seja: revogar aqui não é uma mitigação, é decoração. A contenção real —
-- essa sim verificada — é outra: o schema `extensions` não está exposto pelo
-- PostgREST (o projeto expõe `public` e `graphql_public`, ver `[api] schemas` em
-- `supabase/config.toml`), e um POST a `/rest/v1/rpc/http_post` responde
-- PGRST202 / "Could not find the function public.http_post in the schema cache".
-- A chave anónima não tem caminho HTTP para esta função.
--
-- O bloco abaixo mantém-se para o caso de a extensão passar a ser propriedade de
-- um papel que as migrations consigam gerir, mas deixou de engolir a falha: era
-- isso que tornava este ponto perigoso. Um `when others` silencioso aqui
-- transformava um "não consegui proteger isto" num "está protegido", que é
-- exactamente o tipo de mentira que esta fase existe para eliminar.
-- ------------------------------------------------------------
do $$
declare
  v_schema text;
  v_oid oid;
begin
  select n.nspname into v_schema
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'http';

  if v_schema is null then
    raise exception 'extensão http não instalada — refresh_linkedin_token não pode existir sem ela';
  end if;

  for v_oid in
    select p.oid from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = v_schema
       and p.proname in ('http_post', 'http_get', 'http_put', 'http_delete', 'http_patch', 'http_head')
  loop
    begin
      execute format('revoke all on function %s from public, anon, authenticated', v_oid::regprocedure);
    exception when insufficient_privilege then
      raise warning 'não foi possível revogar % (propriedade de outro papel): a contenção depende de o schema % não estar exposto pelo PostgREST',
        v_oid::regprocedure, v_schema;
    end;
  end loop;
end;
$$;

-- ------------------------------------------------------------
-- 4) O URL base do projeto, no Vault.
--
-- A função agendada é chamada por HTTP e o cron tem de saber para onde. O sítio
-- natural seria `app.settings.supabase_url`, mas essa configuração está NULL
-- neste projeto (verificado). Em vez de deixar o cron dependente de uma setting
-- que não existe — e que falharia em silêncio — o URL fica guardado aqui, onde é
-- verificável com um `select`. O valor não é secreto (é o URL público do
-- projeto); está no Vault por conveniência de leitura uniforme, não por sigilo.
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'publish_cron_function_url') then
    perform vault.create_secret(
      'https://grpxjyubijnueirmoinp.supabase.co',
      'publish_cron_function_url'
    );
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 5) O nome do segredo da cron.
--
-- Porque no Vault e não só nos secrets da Edge Function: o cron do Postgres
-- também precisa do valor, para o enviar no header. Tê-lo num sítio lido pelos
-- dois lados mantém um único local de verdade, em vez de o duplicar em texto
-- simples na tabela `cron.job` — legível por qualquer consulta ao catálogo e
-- visível em qualquer dump.
--
-- Esta migration NÃO escreve o valor: se o escrevesse, o segredo ficava no
-- histórico do git, que é exactamente o que não pode acontecer. Escreve o
-- placeholder e o procedimento. Enquanto o placeholder lá estiver, o cron falha
-- fechado (bloco 8) — nenhum pedido sai sem segredo.
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'publish_cron_secret') then
    perform vault.create_secret(
      'PREENCHER: gerado e escrito pelo operador. O mesmo valor tem de estar no secret '
      || 'PUBLISH_CRON_SECRET da Edge Function (supabase secrets set) e aqui '
      || '(select vault_upsert_secret(''publish_cron_secret'', ''<valor>'')).',
      'publish_cron_secret'
    );
  end if;
end;
$$;

-- ------------------------------------------------------------
-- 6) refresh_linkedin_token — o ÚNICO sítio que renova um token do LinkedIn.
--
-- O risco, escrito por extenso porque é subtil: o LinkedIn ROTACIONA refresh
-- tokens — cada renovação devolve um refresh_token novo e invalida o antigo. Se
-- dois processos lerem o mesmo refresh_token antigo e o consumirem em paralelo, o
-- segundo consumo queima a ligação do utilizador e ele tem de reconectar. A
-- janela de perigo vai do `select` do refresh_token até ao `update` do novo — não
-- são milissegundos: inclui um round-trip HTTP ao LinkedIn.
--
-- Porque é que a renovação acontece AQUI, em SQL, e não em TypeScript:
--   * `pg_advisory_xact_lock` só segura o lock enquanto a transacção viver. Se o
--     POST ao LinkedIn fosse feito a partir da Edge Function, o lock teria de ser
--     adquirido numa transacção e libertado no fim dessa transacção — e o HTTP
--     aconteceria fora dele, ou seja, exactamente dentro da janela que se quer
--     fechar. Um lock que não cobre a janela de perigo não é uma mitigação, é a
--     ilusão de uma.
--   * A extensão `http` torna o POST síncrono e disponível em PL/pgSQL, o que
--     permite segurar o lock durante TODO o refresh: ler o refresh_token, falar
--     com o LinkedIn, gravar os tokens novos no Vault e actualizar
--     `integration_connections`, na mesma transacção.
--   * O lock é por workspace (`hashtextextended(workspace_id::text, 0)`), não
--     global: dois workspaces renovam em paralelo, o mesmo workspace nunca.
--
-- Consequência aceite e consciente: um POST ao LinkedIn a partir do Postgres
-- ocupa uma ligação durante a latência do LinkedIn. Daí o
-- `http.timeout_milliseconds` de 30 s — uma execução pendurada tem de FALHAR, não
-- de segurar uma ligação para sempre.
--
-- Devolve jsonb em vez de text porque "renovei" e "o token ainda servia" são
-- desfechos diferentes e quem chama precisa de os distinguir. `error` traz sempre
-- o motivo real; o cliente recebe uma mensagem genérica e o motivo fica no log.
-- ------------------------------------------------------------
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
  -- Fail closed: sem credenciais não há renovação possível, e o caminho de
  -- publicação tem de PARAR, não de publicar às cegas.
  v_client_id := public.get_vault_secret('LINKEDIN_CLIENT_ID');
  v_client_secret := public.get_vault_secret('LINKEDIN_CLIENT_SECRET');
  if v_client_id is null or v_client_secret is null then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', 'credenciais do LinkedIn não configuradas no Vault'
    );
  end if;

  -- O lock por workspace envolve TUDO o que se segue, incluindo o POST. É este
  -- `perform` que serializa cron e caminho interactivo: quem chega segundo fica
  -- bloqueado aqui e, quando entra, já vê os tokens novos e o `expires_at` fresco
  -- — logo sai pela porta "o token ainda serve" sem tocar no refresh_token.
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

  -- Ligação caída, pendente ou revogada não se renova: pedir refresh a um
  -- refresh_token que o utilizador já invalidou só gera ruído e um erro
  -- enganador no log.
  if v_status is distinct from 'connected' then
    return jsonb_build_object(
      'ok', false, 'refreshed', false,
      'error', format('ligação LinkedIn em estado "%s" — reconectar', coalesce(v_status, 'desconhecido'))
    );
  end if;

  -- A re-verificação DEPOIS do lock é o que faz o lock valer a pena: o segundo
  -- processo entra aqui com o `expires_at` já actualizado pelo primeiro e sai sem
  -- consumir o refresh_token outra vez. É esta linha que cumpre "nunca renovação
  -- em dois sítios" na prática, e não apenas na intenção.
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

  -- Tecto de espera: uma latência do LinkedIn não pode segurar a ligação nem o
  -- lock indefinidamente.
  perform set_config('http.timeout_milliseconds', '30000', true);

  begin
    -- Assinatura real desta versão da extensão (verificada no catálogo antes de
    -- escrever isto): `http_post(uri varchar, content varchar, content_type
    -- varchar)`. NÃO existe parâmetro de headers. Isso obrigou a uma decisão:
    --
    -- O LinkedIn exige `Content-Type: application/x-www-form-urlencoded` neste
    -- endpoint, e é o próprio `content_type` que o define — o corpo vai como
    -- string form-encoded em `content`. Não foi preciso header nenhum porque o
    -- header de que o pedido precisa é exactamente o que o terceiro argumento
    -- controla. Se um dia for preciso um header que a extensão não exponha
    -- (ex.: um `Accept` específico), esta chamada tem de mudar de forma — e é por
    -- isso que fica escrito, em vez de se assumir que a extensão faz tudo.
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

  -- Gravação dos tokens e do novo vencimento, tudo dentro do lock: nenhum outro
  -- processo pode ler um estado intermédio (token novo com vencimento velho, ou
  -- o contrário).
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

-- Só o papel de serviço. A função faz pedidos de rede de saída e usa segredos do
-- Vault: expô-la a `authenticated` daria a qualquer utilizador autenticado um
-- cliente HTTP a partir da base de dados e a possibilidade de forçar renovações
-- de token de workspaces alheios.
revoke all on function public.refresh_linkedin_token(uuid, integer) from public, anon, authenticated;
grant execute on function public.refresh_linkedin_token(uuid, integer) to service_role;

-- ------------------------------------------------------------
-- 7) claim_due_calendar_entries_cron — o passo 1 da Fase 0.3, reutilizado.
--
-- Porque uma função nova em vez de chamar `claim_due_calendar_entry` num ciclo: a
-- cron tem primeiro de DESCOBRIR que entradas estão vencidas e só depois as pode
-- reclamar. Fazer o `select` e depois N chamadas RPC abre uma janela entre a
-- listagem e a reivindicação. Aqui a decisão e a escrita acontecem na mesma
-- instrução e na mesma transacção, com `for update skip locked` a fazer, para o
-- lote, o mesmo que o `UPDATE` condicional da Fase 0.3 faz para uma entrada:
-- duas instâncias da cron concorrentes partilham o mesmo conjunto de linhas e
-- cada uma leva apenas as que conseguiu trancar. É a MESMA garantia — o mecanismo
-- de exclusão da Fase 0.3 — aplicada ao lote, em vez de reescrita.
--
-- O predicado é deliberadamente idêntico ao de `claim_due_calendar_entry`
-- (status='scheduled', com conteúdo, vencida, tentativas por esgotar, sem claim
-- vivo). A duplicação é escolha: mantê-lo em SQL explícito torna visível, num só
-- sítio, a definição de "entrada publicável pela cron".
--
-- Válvula de segurança: o `exists` sobre o Vault garante que só se reclama de
-- workspaces com token E refresh token. Reclamar uma entrada para a qual não há
-- como publicar gastaria uma das tentativas da entrada
-- (`publish_attempt_count`) e acabaria em falha — o utilizador veria um erro que
-- não é dele.
-- ------------------------------------------------------------
create or replace function public.claim_due_calendar_entries_cron(p_limit integer default 25)
returns table (
  entry_id uuid,
  workspace_id uuid,
  content_item_id uuid,
  scheduled_for timestamptz,
  claim_id uuid,
  access_token text
)
language plpgsql
security definer
set search_path = public, extensions, vault, net, pg_temp
as $$
begin
  -- Fail closed. Sem JWT de utilizador isto é o papel de serviço; com JWT é um
  -- utilizador, e um utilizador não tem nada que varrer o calendário alheio. O
  -- GRANT abaixo só permite service_role, mas a verificação fica explícita no
  -- corpo — a mesma disciplina das funções da Fase 0.3, por não confiar que o
  -- framework faça o que diz.
  if auth.uid() is not null then
    raise exception 'claim_due_calendar_entries_cron é exclusivo do papel de serviço';
  end if;

  return query
  with candidatos as (
    select ce.id
      from public.calendar_entries ce
      join public.integration_connections ic
        on ic.workspace_id = ce.workspace_id
       and ic.provider = 'linkedin'
       and ic.status = 'connected'
     where ce.status = 'scheduled'
       and ce.content_item_id is not null
       and ce.scheduled_for <= now()
       and ce.publish_attempt_count < 5
       and (ce.publish_claim_id is null or ce.publish_claimed_at < now() - interval '10 minutes')
       and exists (
         select 1 from vault.decrypted_secrets vs
          where vs.name = 'linkedin_token_' || ce.workspace_id::text
       )
       and exists (
         select 1 from vault.decrypted_secrets vs
          where vs.name = 'linkedin_refresh_token_' || ce.workspace_id::text
       )
     order by ce.scheduled_for
     limit greatest(coalesce(p_limit, 25), 0)
       for update of ce skip locked
  ),
  reclamadas as (
    update public.calendar_entries ce
       set publish_claim_id = gen_random_uuid(),
           publish_claimed_at = now(),
           publish_attempt_count = ce.publish_attempt_count + 1,
           updated_at = now()
      from candidatos c
     where ce.id = c.id
    returning ce.id, ce.workspace_id, ce.content_item_id, ce.scheduled_for, ce.publish_claim_id
  )
  select r.id,
         r.workspace_id,
         r.content_item_id,
         r.scheduled_for,
         r.publish_claim_id,
         public.get_vault_secret('linkedin_token_' || r.workspace_id::text)
    from reclamadas r;
end;
$$;

comment on function public.claim_due_calendar_entries_cron(integer) is
  'Fase 1: reclama atomicamente um lote de entradas vencidas com token disponível, devolvendo o workspace_id da própria entrada (o tenant vem do dado, nunca do pedido) e o token desse workspace. Exclusivo de service_role; recusa qualquer chamador com JWT.';

revoke all on function public.claim_due_calendar_entries_cron(integer) from public, anon, authenticated;
grant execute on function public.claim_due_calendar_entries_cron(integer) to service_role;

-- ------------------------------------------------------------
-- 8) trigger_scheduled_publish — o trabalho do cron.
--
-- Existe como função em vez de um `select net.http_post(...)` escrito dentro do
-- `cron.schedule` por uma razão concreta: o segredo da cron tem de viajar no
-- header do pedido. Escrito directamente no corpo do cron, ficaria em texto
-- simples em `cron.job.command`, legível por qualquer consulta ao catálogo e
-- visível em qualquer dump. Lido do Vault dentro da função, o segredo nunca
-- aparece numa tabela do sistema.
--
-- O URL vem do Vault (bloco 4) porque `app.settings.supabase_url` está NULL
-- neste projeto — um cron dependente dessa setting não dispararia e não daria
-- erro nenhum, que é a pior falha possível: silenciosa.
--
-- Falha fechado em três pontos: sem URL não há pedido; sem segredo (ou com o
-- placeholder) também não; e a própria função devolve NULL em vez de rebentar,
-- para o cron registar a falha em vez de a esconder num erro de job.
-- ------------------------------------------------------------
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
  -- Fail closed em duas frentes: sem segredo, com o placeholder, ou com um valor
  -- curto demais para ser um segredo. O caso do valor curto não é hipotético — foi
  -- um bug real nesta migration: a primeira versão só verificava o prefixo
  -- 'PREENCHER', e um segredo de 3 caracteres passaria o teste e dispararia um
  -- pedido que a função recusaria (correctamente) com 401 a cada minuto, sem
  -- ninguém perceber porquê.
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
  'Fase 1: dispara a função agendada publish-scheduled por HTTP, com o segredo lido do Vault (nunca gravado em cron.job). Devolve o id do pedido pg_net, ou NULL se a configuração estiver em falta.';

revoke all on function public.trigger_scheduled_publish() from public, anon, authenticated;

-- O agendamento em si. Idempotente: se o job já existir com este nome, é
-- substituído em vez de duplicado — duas entradas com o mesmo nome fariam dois
-- disparos por minuto e o dobro da carga.
do $$
declare
  v_job_id bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron não instalado — o agendamento da Fase 1 não pode ser criado';
  end if;

  select jobid into v_job_id
    from cron.job
   where jobname = 'publish-scheduled-every-minute';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'publish-scheduled-every-minute',
    '* * * * *',
    'select public.trigger_scheduled_publish()'
  );
end;
$$;

-- ------------------------------------------------------------
-- 9) Auditoria da cron: `publish_attempts` com service_role.
--
-- A RLS está activa nesta tabela e as policies existentes são todas `to
-- authenticated`. Com service_role, nenhuma delas se aplica e a escrita seria
-- recusada — a cron ficaria sem registo de auditoria, que é precisamente o que
-- esta fase exige que exista. A policy abaixo é a autorização explícita que
-- falta: o papel de serviço pode registar as tentativas que ele próprio faz.
--
-- `to service_role` é a forma correcta de declarar o papel nesta policy: o papel
-- de serviço não é membro de si mesmo, logo uma policy `to public` com
-- `using (is_workspace_member(...))` continuaria a recusá-lo.
-- ------------------------------------------------------------
drop policy if exists "publish_attempts_service_role_all" on public.publish_attempts;
create policy "publish_attempts_service_role_all"
  on public.publish_attempts for all to service_role
  using (true)
  with check (true);
