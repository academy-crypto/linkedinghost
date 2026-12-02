-- ============================================================
-- rls.test.sql — testes pgTAP de isolamento entre contas.
-- Teste positivo: um membro vê os seus dados.
-- Teste negativo: um utilizador de outra workspace NÃO vê os dados alheios.
-- Também testa o invariante RF-03 via trigger content_gate_guard.
-- Corrido por `supabase test db`.
-- ============================================================

begin;

select plan(126);

truncate auth.users cascade;
truncate public.workspaces cascade;

-- Função auxiliar para teste 5 (RF-03): tentar passar para ready em draft sem gate deve falhar.
create or replace function public.try_draft_ready(ws_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.content_items
  set status = 'ready'
  where workspace_id = ws_id;
  return true;
exception
  when others then
    return false;
end;
$$;
grant execute on function public.try_draft_ready(uuid) to anon, authenticated, service_role;

-- ------------------------------------------------------------
-- Setup: alice e bob em workspaces separadas.
-- ------------------------------------------------------------
select tests.create_supabase_user('alice@example.com');
select tests.create_supabase_user('bob@example.com');

select tests.authenticate_as('alice@example.com');
insert into public.workspaces (name, persona, owner_id)
values ('ws-alice', 'P2', auth.uid());
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
insert into public.workspaces (name, persona, owner_id)
values ('ws-bob', 'P3', auth.uid());
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 1) e 2) RLS sobre workspaces: cada um só vê o seu.
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.workspaces),
  1,
  'alice vê apenas 1 workspace (o seu)'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.workspaces),
  1,
  'bob vê apenas 1 workspace (o seu)'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 3) positive e 4) negative: story_bank_items isolado por workspace.
-- ------------------------------------------------------------
-- alice insere uma história no seu workspace (insert validado por RLS).
select tests.authenticate_as('alice@example.com');
insert into public.story_bank_items (workspace_id, title, context, fact, number, categories, sensitive)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'Primeiro cliente',
  'Estava a começar na empresa X.',
  'Consegui um NPS de 85.',
  '+85',
  array['win', 'learning'],
  false
);
select tests.clear_authentication();

-- positivo: alice vê a sua história.
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.story_bank_items),
  1,
  'positivo: alice vê a sua história'
);
select tests.clear_authentication();

-- negativo: bob NÃO vê a história de alice.
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.story_bank_items),
  0,
  'negativo: bob não vê a história de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 5) Invariante RF-03: content_item só sai de draft com gate aprovado.
-- ------------------------------------------------------------
select is(
  (select count(*)::int
   from pg_proc p
   where p.proname = 'content_gate_guard'),
  1,
  'trigger content_gate_guard existe'
);

select tests.authenticate_as('alice@example.com');
-- Insere conteúdo em draft (permitido).
insert into public.content_items (workspace_id, topic, status)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'Liderança em equipas',
  'draft'
);

-- 6) RF-03: sem gate aprovado, a transição para ready é bloqueada.
select is(
  (select public.try_draft_ready((select id from public.workspaces where name = 'ws-alice'))),
  false,
  'RF-03: transição draft->ready bloqueada sem gate aprovado'
);
select tests.clear_authentication();
reset role;
drop function if exists public.try_draft_ready(uuid);

-- ------------------------------------------------------------
-- 7) e 8) calendar_entries isolado por workspace (Jornada 2).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.calendar_entries (workspace_id, scheduled_for, week_key, topic)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  now() + interval '3 days',
  '2026-03-09',
  'Liderança prática'
);
select is(
  (select count(*)::int from public.calendar_entries),
  1,
  'positivo: alice vê a sua entrada de calendário'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.calendar_entries),
  0,
  'negativo: bob não vê a entrada de calendário de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 9) e 10) contacts isolado por workspace (CRM — P1).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.contacts (workspace_id, name, company)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'Ana Martins',
  'Exemplo Lda'
);
select is(
  (select count(*)::int from public.contacts),
  1,
  'positivo: alice vê o seu contacto'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.contacts),
  0,
  'negativo: bob não vê o contacto de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 11) Tabelas novas da Fase 2+Escala Ghost têm RLS ativo.
-- ------------------------------------------------------------
select is(
  (select count(distinct t.tablename)::int
   from pg_tables t
   join pg_policies p on p.tablename = t.tablename and p.schemaname = t.schemaname
   where t.schemaname = 'public'
     and t.tablename in (
       'calendar_entries', 'contacts', 'ai_runs',
       'integration_connections', 'subscriptions', 'audit_events',
       'maturity_snapshots', 'post_engagements'
     )),
  8,
  'todas as tabelas novas da Fase 2+Escala Ghost têm políticas RLS'
);

-- ------------------------------------------------------------
-- 12) ai_runs isolado por workspace (quota/custo por conta).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.ai_runs (workspace_id, operation, model)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'generate_content',
  'gpt-test'
);
select is(
  (select count(*)::int from public.ai_runs),
  1,
  'positivo: alice vê os seus ai_runs'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.ai_runs),
  0,
  'negativo: bob não vê os ai_runs de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 14) Contact priority default é 'medium' (alinha com o domínio — CRM-01).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
select is(
  (select priority from public.contacts where name = 'Ana Martins'),
  'medium',
  'contact priority default é medium'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 15) e 16) maturity_snapshots isolado por workspace.
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.maturity_snapshots (workspace_id, level, checks_json, computed_at)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'topical_authority',
  '[{"key":"audit_completeness_70","passed":true,"message":"Ok"}]',
  now()
);
select is(
  (select count(*)::int from public.maturity_snapshots),
  1,
  'positivo: alice vê o seu snapshot de maturidade'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.maturity_snapshots),
  0,
  'negativo: bob não vê o snapshot de maturidade de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 17) maturity_snapshots está na contagem de RLS (teste 11 acima).
-- ------------------------------------------------------------
select is(
  (select count(*)::int
   from pg_policies p
   where p.tablename = 'maturity_snapshots'
     and p.schemaname = 'public'),
  4,
  'maturity_snapshots tem 4 políticas RLS (select/insert/update/delete)'
);

-- ------------------------------------------------------------
-- 18) e 19) post_engagements isolado por workspace (v0.3).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.post_engagements (workspace_id, content_item_id, likes, comments, recorded_at)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  gen_random_uuid(),
  42, 3, now()
);
select is(
  (select count(*)::int from public.post_engagements),
  1,
  'positivo: alice vê o seu engagement'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.post_engagements),
  0,
  'negativo: bob não vê o engagement de alice'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 20) post_engagements tem 4 políticas RLS.
-- ------------------------------------------------------------
select is(
  (select count(*)::int
   from pg_policies p
   where p.tablename = 'post_engagements'
     and p.schemaname = 'public'),
  4,
  'post_engagements tem 4 políticas RLS (select/insert/update/delete)'
);

-- ------------------------------------------------------------
-- 21) RF-3.1: post_engagements tem as 3 colunas novas (qualidade).
-- ------------------------------------------------------------
select is(
  (select count(*)::int
   from information_schema.columns
   where table_schema = 'public'
     and table_name = 'post_engagements'
     and column_name in ('saves', 'long_comments', 'replied_within_90min')),
  3,
  'post_engagements tem as 3 colunas novas do RF-3.1'
);

-- ------------------------------------------------------------
-- 22) RF-3.1: alice atualiza e lê os novos campos do engagement (positivo).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
update public.post_engagements
set saves = 7, long_comments = 2, replied_within_90min = true
where likes = 42;
select is(
  (select saves from public.post_engagements where likes = 42),
  7,
  'positivo: alice lê o saves atualizado do engagement'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 23) RF-3.1: bob NÃO vê o engagement de alice com os novos campos.
-- ------------------------------------------------------------
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.post_engagements where saves = 7),
  0,
  'negativo: bob não vê o engagement de alice com os novos campos'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 24) RF-4.1: contacts tem as colunas novas (tier, fase, DM, comentários).
-- ------------------------------------------------------------
select is(
  (select count(*)::int
   from information_schema.columns
   where table_schema = 'public'
     and table_name = 'contacts'
     and column_name in (
       'tier', 'connection_phase', 'last_dm_at', 'comment_activity_started_at'
     )),
  4,
  'contacts tem as 4 colunas novas do RF-4.1'
);

-- ------------------------------------------------------------
-- 25) RF-4.1: defaults de tier=2 e connection_phase=observing.
-- (Ana Martins foi inserida sem estes campos no teste 9.)
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
select is(
  (select tier from public.contacts where name = 'Ana Martins'),
  2,
  'contact tier default é 2'
);
select is(
  (select connection_phase from public.contacts where name = 'Ana Martins'),
  'observing',
  'contact connection_phase default é observing'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 26) RF-4.1: alice atualiza e lê os novos campos do contacto (positivo).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
update public.contacts
set tier = 1,
    connection_phase = 'relationship',
    last_dm_at = now(),
    comment_activity_started_at = now()
where name = 'Ana Martins';
select is(
  (select tier from public.contacts where name = 'Ana Martins'),
  1,
  'positivo: alice lê o tier atualizado do contacto'
);
select is(
  (select connection_phase from public.contacts where name = 'Ana Martins'),
  'relationship',
  'positivo: alice lê a connection_phase atualizada do contacto'
);
select is(
  (select last_dm_at is not null from public.contacts where name = 'Ana Martins'),
  true,
  'positivo: alice lê o last_dm_at do contacto'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 27) RF-4.1: bob NÃO vê o contacto de alice (RLS continua a filtrar).
-- ------------------------------------------------------------
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.contacts where connection_phase = 'relationship'),
  0,
  'negativo: bob não vê o contacto de alice com os novos campos'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 28)-31) MEDIA-07: media_items com RLS positiva E negativa (invariante
-- PLR: toda a tabela com RLS tem teste nos dois sentidos). A coluna
-- local_path depende agora do DEFAULT 'pending' (migração
-- 20260915150000) — o insert sem a coluna tem de funcionar.
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.media_items (workspace_id, kind, mime, original_name, size)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'avatar',
  'image/png',
  'avatar.png',
  69
);
select is(
  (select count(*)::int from public.media_items),
  1,
  'positivo: alice vê o seu próprio item de media'
);
select is(
  (select local_path from public.media_items where original_name = 'avatar.png'),
  'pending',
  'positivo: local_path usa o DEFAULT sem conteúdo de ficheiro (MEDIA-02)'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.media_items),
  0,
  'negativo: bob não vê a media de alice'
);
-- Update/delete alheios não encontram a linha (USING da política filtra-a
-- antes da escrita): a media de alice é intocável por não-membros.
update public.media_items set size = 99999 where original_name = 'avatar.png';
delete from public.media_items where original_name = 'avatar.png';
select tests.clear_authentication();
select is(
  (select size from public.media_items where original_name = 'avatar.png'),
  69,
  'negativo: update/delete de bob não tocaram na media de alice'
);

-- ------------------------------------------------------------
-- 32)-38) Galeria (post_media, migração 20260915170000) + bucket "media"
-- (migração 20260915160000): RLS positiva e negativa na junção, e presença
-- das 5 políticas de storage — incluindo a RESTRICTIVA que fecha a brecha
-- das políticas default owner-based do Supabase. O EFEITO das políticas de
-- storage sobre objetos é provado à parte pelo smoke REST remoto (a bucket
-- real não existe no template local até à migração).
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.post_media (workspace_id, post_id, media_id, position)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  (select id from public.content_items where topic = 'Liderança em equipas'),
  (select id from public.media_items where original_name = 'avatar.png'),
  0
);
select is(
  (select count(*)::int from public.post_media),
  1,
  'positivo: alice anexa imagem à galeria do seu post'
);
select is(
  (select position from public.post_media
   where media_id = (select id from public.media_items where original_name = 'avatar.png')),
  0,
  'positivo: position grava a ordem da galeria'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.post_media),
  0,
  'negativo: bob não vê a galeria de alice'
);
-- Sem linha visível, o UPDATE não apanha nada (mesmo padrão media_items).
update public.post_media set position = 99;
select tests.clear_authentication();
select is(
  (select count(*)::int from public.post_media where position = 99),
  0,
  'negativo: update de bob não reordenou a galeria de alice'
);

select is(
  (select count(*)::int from storage.buckets
   where id = 'media' and public = false and file_size_limit = 10485760),
  1,
  'storage: bucket "media" privada com teto de 10 MiB (decisão 0.3 de 15/09)'
);
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname in ('media_members_select','media_members_insert','media_members_update','media_members_delete')),
  4,
  'storage: 4 políticas permissivas de membros na bucket media'
);
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname = 'media_objects_workspace_scoped' and permissive::text = 'RESTRICTIVE'),
  1,
  'storage: política RESTRICTIVA que restringe a bucket media a membros'
);

-- ------------------------------------------------------------
-- publish_attempts — Fase 1: o registo de auditoria da publicação agendada.
--
-- Porque este bloco existe: a Fase 1 acrescentou uma policy de `service_role`
-- nesta tabela (`20260918130000_publish_attempts_service_role_read.sql`), porque
-- a função agendada escreve e lê a auditoria com service_role e as policies
-- existentes são todas `to authenticated`. A tabela tem RLS activa, logo sem essa
-- policy o serviço não escrevia nada — ficava sem registo de auditoria, que é
-- precisamente o que a fase exige que exista.
--
-- O standard do repositório (`docs/threat-model.md` §5 / SECURITY.md) exige teste
-- positivo E negativo em cada alteração de RLS. O teste negativo que interessa
-- aqui NÃO é "o serviço vê tudo" (isso é o desenho): é "a auditoria de uma
-- workspace continua invisível para quem não é membro". É essa a fronteira que
-- uma policy `using (true)` pode partir se for escrita no papel errado.
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
delete from public.publish_attempts
 where workspace_id = (select id from public.workspaces where name = 'ws-alice');
select tests.clear_authentication();

-- Positivo: o papel de serviço escreve e relê o registo de auditoria com
-- `actor_user_id` nulo — a assinatura de "o sistema publicou sem ninguém a ver".
select tests.authenticate_as_service_role();
insert into public.publish_attempts (
  workspace_id, content_item_id, triggered_by, actor_user_id, idempotency_key, status
) values (
  (select id from public.workspaces where name = 'ws-alice'),
  (select id from public.content_items where topic = 'Liderança em equipas'),
  'scheduled', null, 'rls-sched-alice', 'failed'
);
select is(
  (select count(*)::int from public.publish_attempts
    where workspace_id = (select id from public.workspaces where name = 'ws-alice')
      and triggered_by = 'scheduled' and actor_user_id is null),
  1,
  'positivo: service_role grava e relê a auditoria com actor_user_id nulo (Fase 1)'
);
select tests.clear_authentication();

-- Negativo: a auditoria continua isolada por workspace.
--
-- Nota sobre o que este teste NÃO prova, para não se ler mais do que ele diz: a
-- policy nova é `to service_role`, portanto um membro com JWT continua a ver o
-- registo da SUA workspace (a policy de `authenticated` mantém-se). O que se
-- prova aqui é a fronteira que interessa e que podia ter sido partida: bob, que
-- não é membro de ws-alice, não vê nada — nem sequer o que o serviço escreveu.
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.publish_attempts),
  0,
  'negativo: bob não vê a auditoria de publicação de alice, incluindo a que o serviço registou'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- Fase 2 — camada de personalização: `workspaces.voice` / `workspaces.profile`
-- (migração 20260919100000) e `workspace_evidence` (20260919110000).
--
-- porque este bloco existe: a Fase 2 tirou a voz do localStorage do cliente e
-- passou-a a dado do workspace, lido SERVER-SIDE pelo ai-gateway, e criou a
-- tabela do banco de evidências que o gate usa para recusar números sem fonte.
-- Ambos são dados por workspace, portanto ambos precisam do mesmo isolamento
-- que o resto: teste positivo (o membro vê e escreve os seus) e negativo (um
-- não-membro não vê nada, nem escreve).
--
-- Nota sobre `voice`/`profile`: as colunas herdam as policies de `workspaces`,
-- que já são testadas acima. O que se verifica aqui é o que a migração
-- acrescentou — o DEFAULT da coluna `voice` está na forma que o Zod do domínio
-- espera, e um UPDATE de voz por um não-dono não passa (a policy de update de
-- `workspaces` exige `owner_id = auth.uid()`).
-- ------------------------------------------------------------

-- 44) Positivo: uma workspace criada antes da Fase 2 recebe a voz por omissão
--     na forma esperada (é o que o ai-gateway vai ler e injetar no prompt).
select is(
  (select jsonb_typeof(voice -> 'tone') = 'string'
      and jsonb_typeof(voice -> 'offLimitsTopics') = 'array'
      and voice ->> 'language' = 'pt-PT'
     from public.workspaces where name = 'ws-alice'),
  true,
  'positivo: voice tem a forma por omissão esperada pelo domínio (Fase 2)'
);

-- 45) Positivo: alice escreve a voz e o perfil editorial no seu workspace.
select tests.authenticate_as('alice@example.com');
update public.workspaces
   set voice = jsonb_set(voice, '{tone}', '"autoridade calma, com dados"'),
       profile = jsonb_build_object('niche', 'segurança corporativa')
 where name = 'ws-alice';
select is(
  (select (voice ->> 'tone') || ' / ' || (profile ->> 'niche')
     from public.workspaces where name = 'ws-alice'),
  'autoridade calma, com dados / segurança corporativa',
  'positivo: alice grava voz e nicho no seu workspace (Fase 2)'
);

-- 46) Positivo: alice insere e relê uma evidência com número e fonte.
insert into public.workspace_evidence (workspace_id, claim, number, source, occurred_on)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'reduzi o onboarding de 3 semanas para 5 dias',
  '+35%',
  'relatório interno Q1',
  '2026-03-31'
);
select is(
  (select number || ' @ ' || source from public.workspace_evidence
    where claim = 'reduzi o onboarding de 3 semanas para 5 dias'),
  '+35% @ relatório interno Q1',
  'positivo: alice lê a sua evidência com número e fonte (Fase 2)'
);

-- 47) Positivo: alice atualiza a evidência (a policy de update funciona).
update public.workspace_evidence set number = '+38%' where claim like 'reduzi o onboarding%';
select is(
  (select number from public.workspace_evidence where claim like 'reduzi o onboarding%'),
  '+38%',
  'positivo: alice atualiza o número da sua evidência'
);
select tests.clear_authentication();

-- 48) Negativo: bob não vê as evidências de alice.
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.workspace_evidence),
  0,
  'negativo: bob não vê o banco de evidências de alice (Fase 2)'
);

-- 49) Negativo: bob não insere evidência no workspace de alice. O INSERT é
--     recusado pela policy (`with check is_workspace_member`) — a mesma defesa
--     em profundidade que o resto do schema usa, e a razão pela qual o
--     ai-gateway lê as evidências com o JWT do utilizador em vez de
--     service_role: a RLS é a primeira linha, não a segunda.
do $$
begin
  insert into public.workspace_evidence (workspace_id, claim, source, occurred_on)
  values (
    (select id from public.workspaces where name = 'ws-alice'),
    'evidência forjada por não-membro',
    'fonte inventada',
    '2026-01-01'
  );
  raise exception 'o INSERT de um não-membro devia ter sido recusado pela RLS';
exception
  when insufficient_privilege then
    null; -- comportamento correcto: a RLS recusou a escrita
end;
$$;
select is(
  (select count(*)::int from public.workspace_evidence
    where claim = 'evidência forjada por não-membro'),
  0,
  'negativo: bob não escreve evidência no workspace de alice (RLS recusa o INSERT)'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- 50) a 57) `profiles` (DATA-LOSS-01) — RLS testada com a forma EXACTA do
-- upsert que `SyncEngine` emite (INSERT ... ON CONFLICT (workspace_id) DO
-- UPDATE), não um INSERT directo. É a forma exacta que expôs o bug de
-- `workspaces` (owner_id em falta no payload proposto ao WITH CHECK); aqui
-- confirma-se que a mesma forma passa, porque a policy usa
-- is_workspace_member(workspace_id), que não depende de nenhum valor do
-- payload de `profiles` em si.
-- ------------------------------------------------------------

-- 50) positivo: alice grava o seu perfil com o upsert do SyncEngine.
select tests.authenticate_as('alice@example.com');
insert into public.profiles (id, workspace_id, full_name, headline, summary, industry, location, profile_data_source, profile_imported_at)
values (
  gen_random_uuid(),
  (select id from public.workspaces where name = 'ws-alice'),
  'Ana Silva',
  'Chief Technology Officer @ Nexus',
  'Líder tecnológica com 15 anos de experiência.',
  'Computer Software',
  'Lisbon, Portugal',
  'csv_import',
  now()
)
on conflict (workspace_id) do update set
  full_name = excluded.full_name,
  headline = excluded.headline,
  summary = excluded.summary,
  industry = excluded.industry,
  location = excluded.location,
  profile_data_source = excluded.profile_data_source,
  profile_imported_at = excluded.profile_imported_at,
  updated_at = now();
select is(
  (select count(*)::int from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  1,
  'positivo: alice grava o seu perfil via upsert (forma exacta do SyncEngine)'
);
select tests.clear_authentication();

-- 51) positivo: alice vê o seu perfil.
select tests.authenticate_as('alice@example.com');
select is(
  (select headline from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  'Chief Technology Officer @ Nexus',
  'positivo: alice lê o headline que gravou'
);
select tests.clear_authentication();

-- 52) e 53) o UPSERT é mesmo upsert: uma segunda gravação, com um `id` NOVO
-- (o domínio regenera o id a cada saveProfile), actualiza a MESMA linha em
-- vez de criar uma segunda — é o que on conflict (workspace_id) garante e
-- por que a unique constraint não é em `id`.
select tests.authenticate_as('alice@example.com');
insert into public.profiles (id, workspace_id, full_name, headline)
values (
  gen_random_uuid(), -- id diferente da gravação anterior, de propósito
  (select id from public.workspaces where name = 'ws-alice'),
  'Ana Silva',
  'CTO Sénior @ Nexus'
)
on conflict (workspace_id) do update set
  full_name = excluded.full_name,
  headline = excluded.headline,
  updated_at = now();
select is(
  (select count(*)::int from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  1,
  'positivo: um id novo no upsert continua a resultar numa única linha por workspace'
);
select tests.clear_authentication();

select tests.authenticate_as('alice@example.com');
select is(
  (select headline from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  'CTO Sénior @ Nexus',
  'positivo: a segunda gravação actualizou o headline (upsert, não insert duplicado)'
);
select tests.clear_authentication();

-- 54) negativo: bob NÃO vê o perfil de alice.
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  0,
  'negativo: bob não vê o perfil de alice'
);
select tests.clear_authentication();

-- 55) negativo: bob tenta o MESMO upsert visando o workspace de alice — a
-- forma exacta do SyncEngine, com o WITH CHECK de INSERT a recusar por bob
-- não ser membro do workspace de alice. `is_workspace_member` é o que
-- protege aqui, não uma coincidência de payload.
do $$
begin
  insert into public.profiles (id, workspace_id, full_name, headline)
  values (
    gen_random_uuid(),
    (select id from public.workspaces where name = 'ws-alice'),
    'Bob Forjado',
    'Perfil forjado'
  )
  on conflict (workspace_id) do update set
    full_name = excluded.full_name,
    headline = excluded.headline,
    updated_at = now();
  raise exception 'o upsert de um não-membro devia ter sido recusado pela RLS';
exception
  when insufficient_privilege then
    null; -- comportamento correcto: a RLS recusou a escrita
end;
$$;
select is(
  (select headline from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  'CTO Sénior @ Nexus',
  'negativo: o perfil de alice não foi alterado pela tentativa de bob'
);
select tests.clear_authentication();

-- 56) bob grava o SEU PRÓPRIO perfil sem problema — a policy é por
-- workspace_id, não uma proibição geral de escrever em `profiles`.
select tests.authenticate_as('bob@example.com');
insert into public.profiles (id, workspace_id, full_name)
values (gen_random_uuid(), (select id from public.workspaces where name = 'ws-bob'), 'Bob Costa')
on conflict (workspace_id) do update set full_name = excluded.full_name, updated_at = now();
select is(
  (select count(*)::int from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-bob')),
  1,
  'positivo: bob grava o seu próprio perfil no seu próprio workspace'
);
select tests.clear_authentication();

-- 57) e alice continua sem ver o perfil de bob — isolamento nos dois sentidos.
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.profiles where workspace_id = (select id from public.workspaces where name = 'ws-bob')),
  0,
  'negativo: alice não vê o perfil de bob'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- CRM-09: leads isolado por workspace (invariante PLR: teste positivo
-- E negativo). A tabela tinha 4 policies definidas mas NENHUMA testada —
-- padrão idêntico ao MEDIA-07. Segue a estrutura dos testes 9/10 de contacts.
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.leads (workspace_id, name, status, tier)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'Lead Executivo',
  'new',
  1
);
select is(
  (select count(*)::int from public.leads),
  1,
  'positivo: alice vê o seu lead'
);
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.leads),
  0,
  'negativo: bob não vê o lead de alice'
);
-- Sem linha visível, UPDATE/DELETE não apanham nada (USING da policy filtra-a):
-- o lead de alice é intocável por não-membros.
update public.leads set tier = 3 where name = 'Lead Executivo';
delete from public.leads where name = 'Lead Executivo';
select tests.clear_authentication();
select is(
  (select tier from public.leads where name = 'Lead Executivo'),
  1,
  'negativo: update/delete de bob não tocaram no lead de alice'
);

select is(
  (select count(*)::int
   from pg_policies p
   where p.tablename = 'leads'
     and p.schemaname = 'public'),
  4,
  'leads tem 4 políticas RLS (select/insert/update/delete)'
);

-- A policy é por workspace_id, não uma proibição geral de escrever: bob grava
-- no SEU workspace sem problema (a mesma verificação feita para profiles).
select tests.authenticate_as('bob@example.com');
insert into public.leads (workspace_id, name)
values (
  (select id from public.workspaces where name = 'ws-bob'),
  'Lead do Bob'
);
select is(
  (select count(*)::int from public.leads
    where workspace_id = (select id from public.workspaces where name = 'ws-bob')),
  1,
  'positivo: bob grava o seu próprio lead no seu workspace'
);
select tests.clear_authentication();

-- E alice continua sem ver o lead de bob — isolamento nos dois sentidos.
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.leads
    where workspace_id = (select id from public.workspaces where name = 'ws-bob')),
  0,
  'negativo: alice não vê o lead de bob'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- RBAC Granular: Restrição da Secção Administração a owner
-- ------------------------------------------------------------
select tests.create_supabase_user('carol@example.com');
-- Carol é membro comum no workspace de Alice (não owner)
insert into public.workspace_members (workspace_id, user_id, role)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  tests.get_supabase_uid('carol@example.com'),
  'member'
);

-- Inserir dados administrativos em ws-alice
insert into public.billing_requests (workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'silver',
  'monthly',
  'multicaixa_express',
  'REF-TEST-01',
  50000,
  'pending'
);

insert into public.subscriptions (workspace_id, plan, status)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'pro',
  'active'
);

insert into public.credit_transactions (workspace_id, amount, balance_after, reason)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  100,
  100,
  'initial_grant'
);

insert into public.audit_events (workspace_id, actor_id, action, resource_type)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  tests.get_supabase_uid('alice@example.com'),
  'admin.test',
  'admin'
);

-- Negativo: Carol (member) não vê tabelas administrativas
select tests.authenticate_as('carol@example.com');
select is(
  (select count(*)::int from public.billing_requests),
  0,
  'negativo: membro comum (não-owner) não vê billing_requests'
);
select is(
  (select count(*)::int from public.subscriptions),
  0,
  'negativo: membro comum (não-owner) não vê subscriptions'
);
select is(
  (select count(*)::int from public.credit_transactions),
  0,
  'negativo: membro comum (não-owner) não vê credit_transactions'
);
select is(
  (select count(*)::int from public.audit_events),
  0,
  'negativo: membro comum (não-owner) não vê audit_events'
);
select is(
  (select count(*)::int from public.workspace_members),
  1,
  'positivo: membro comum vê apenas a sua própria linha em workspace_members'
);
select tests.clear_authentication();

-- Positivo: Alice (owner) vê todos os dados administrativos
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.billing_requests),
  1,
  'positivo: owner vê billing_requests'
);
select is(
  (select count(*)::int from public.workspace_members where workspace_id = (select id from public.workspaces where name = 'ws-alice')),
  2,
  'positivo: owner vê todos os membros do seu workspace'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- PLANO E (Fase 1): platform admin decide pedidos de workspaces de clientes
-- (billing_requests UPDATE). Sem a policy extra (20260921010000), o
-- approve/reject da consola de Administração era silenciosamente recusado
-- pela RLS — o admin via "Pedido aprovado com sucesso" e a decisão perdia-se.
-- ------------------------------------------------------------
select tests.create_supabase_user('plataforma@example.com');
insert into public.platform_admins (user_id)
values (tests.get_supabase_uid('plataforma@example.com'));

-- Pedido pendente no workspace da Alice (cliente)
insert into public.billing_requests (workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status)
values (
  (select id from public.workspaces where name = 'ws-alice'),
  'gold',
  'annual',
  'unitel_money',
  'REF-TEST-PLANO-E',
  19900,
  'pending'
);

-- Negativo: Bob (owner de workspace alheio) NÃO decide o pedido da Alice
select tests.authenticate_as('bob@example.com');
update public.billing_requests
  set status = 'rejected'
  where payment_ref = 'REF-TEST-PLANO-E';
select is(
  (select count(*)::int from public.billing_requests where payment_ref = 'REF-TEST-PLANO-E' and status = 'pending'),
  1,
  'negativo: owner de workspace alheio não decide pedido (mantém-se pendente)'
);
select tests.clear_authentication();

-- Positivo: platform admin (aal2) aprova o pedido do workspace do cliente
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
update public.billing_requests
  set status = 'approved'
  where payment_ref = 'REF-TEST-PLANO-E';
select is(
  (select count(*)::int from public.billing_requests where payment_ref = 'REF-TEST-PLANO-E' and status = 'approved'),
  1,
  'positivo: platform admin aprova pedido de workspace alheio (PLANO E)'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P0-1 & P1-5 (RPC): credit_transactions & deduct_workspace_credits
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
select set_config(
  'tests.ws_alice_id',
  (select id::text from public.workspaces where name = 'ws-alice'),
  true
);
select set_config('tests.credit_op_id', gen_random_uuid()::text, true);

-- 73) Negativo (P0-1): membro/owner não pode inserir diretamente em credit_transactions.
do $$
declare
  v_denied boolean := false;
begin
  begin
    insert into public.credit_transactions (workspace_id, amount, balance_after, reason)
    values (current_setting('tests.ws_alice_id')::uuid, 1000000, 1000000, 'forged-direct-insert');
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select count(*)::int from public.credit_transactions where reason = 'forged-direct-insert') = 0,
  true,
  'negativo (P0-1): owner não pode inserir diretamente em credit_transactions'
);

-- 74) Negativo (P0-1): owner não pode atualizar diretamente credit_transactions.
update public.credit_transactions
   set amount = 999999, balance_after = 999999
 where reason = 'initial_grant';
select is(
  (select amount from public.credit_transactions where reason = 'initial_grant'),
  100,
  'negativo (P0-1): update direto em credit_transactions é recusado pela RLS'
);
select tests.clear_authentication();

-- 75) Negativo (P0-1): anon não tem EXECUTE em deduct_workspace_credits.
select is(
  has_function_privilege('anon', 'public.deduct_workspace_credits(uuid, integer, text, uuid, uuid)', 'execute'),
  false,
  'negativo (P0-1): anon não tem execute em deduct_workspace_credits'
);

-- 76) Positivo (P0-1 / P1-5): membro deduz via RPC e p_user_id é forçado a auth.uid().
select tests.authenticate_as('alice@example.com');
select set_config(
  'tests.rpc_tx_user',
  (
    select (public.deduct_workspace_credits(
      current_setting('tests.ws_alice_id')::uuid,
      5,
      'test_rpc_deduct',
      current_setting('tests.credit_op_id')::uuid,
      tests.get_supabase_uid('bob@example.com')
    )).user_id::text
  ),
  true
);
select is(
  current_setting('tests.rpc_tx_user')::uuid = tests.get_supabase_uid('alice@example.com')
    and (select amount from public.credit_transactions where client_operation_id = current_setting('tests.credit_op_id')::uuid) = -5,
  true,
  'positivo (P0-1/P1-5): deduct_workspace_credits força user_id = auth.uid() e debita -5'
);

-- 77) Positivo (P1-5): idempotência por (workspace_id, client_operation_id) no mesmo workspace.
select is(
  (select (public.deduct_workspace_credits(
    current_setting('tests.ws_alice_id')::uuid,
    5,
    'test_rpc_deduct',
    current_setting('tests.credit_op_id')::uuid
  )).amount) = -5
    and (select count(*)::int from public.credit_transactions where client_operation_id = current_setting('tests.credit_op_id')::uuid) = 1,
  true,
  'positivo (P1-5): retry com mesmo client_operation_id no mesmo workspace é idempotente'
);
select tests.clear_authentication();

-- 78) Negativo (P1-5): reutilizar client_operation_id de outro workspace não devolve nem duplica a transação.
select tests.authenticate_as('bob@example.com');
select set_config(
  'tests.ws_bob_id',
  (select id::text from public.workspaces where name = 'ws-bob'),
  true
);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.deduct_workspace_credits(
      current_setting('tests.ws_bob_id')::uuid,
      1,
      'cross_tenant_op',
      current_setting('tests.credit_op_id')::uuid
    );
  exception
    when unique_violation then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select count(*)::int from public.credit_transactions where workspace_id = current_setting('tests.ws_bob_id')::uuid) = 0,
  true,
  'negativo (P1-5): client_operation_id de ws-alice não é devolvido a ws-bob'
);

-- 79) Negativo (P0-1): não-membro (bob) não pode deduzir créditos de ws-alice.
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.deduct_workspace_credits(
      current_setting('tests.ws_alice_id')::uuid,
      1,
      'cross_tenant_steal'
    );
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-1): não-membro é bloqueado em deduct_workspace_credits'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P0-2: billing_requests (insert pending + update só platform_admin) & workspaces
-- ------------------------------------------------------------
select tests.authenticate_as('carol@example.com');

-- 80) Negativo (P0-2): membro não pode inserir billing_request já 'approved'.
do $$
declare
  v_denied boolean := false;
begin
  begin
    insert into public.billing_requests (
      workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status
    ) values (
      current_setting('tests.ws_alice_id')::uuid,
      'platinum', 'monthly', 'transferencia', 'REF-FORGED-APPROVED', 0, 'approved'
    );
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-2): membro não pode inserir billing_request já aprovado'
);

-- 81) Negativo (P0-2): membro não pode inserir billing_request com decided_by preenchido.
do $$
declare
  v_denied boolean := false;
begin
  begin
    insert into public.billing_requests (
      workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status, decided_by, decided_at
    ) values (
      current_setting('tests.ws_alice_id')::uuid,
      'platinum', 'monthly', 'transferencia', 'REF-FORGED-DECIDED', 0, 'pending', auth.uid(), now()
    );
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-2): membro não pode inserir billing_request com decided_by/decided_at'
);

-- 82) Positivo (P0-2): membro pode submeter billing_request 'pending' sem decisão.
insert into public.billing_requests (
  workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status
) values (
  current_setting('tests.ws_alice_id')::uuid,
  'bronze', 'monthly', 'multicaixa_express', 'REF-CAROL-PENDING', 15000, 'pending'
);
select tests.clear_authentication();

select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.billing_requests where payment_ref = 'REF-CAROL-PENDING' and status = 'pending'),
  1,
  'positivo (P0-2): membro insere billing_request pending com sucesso'
);

-- 83) Negativo (P0-2): owner do próprio workspace não pode aprovar o próprio billing_request.
update public.billing_requests
   set status = 'approved'
 where payment_ref = 'REF-CAROL-PENDING';
select is(
  (select status from public.billing_requests where payment_ref = 'REF-CAROL-PENDING'),
  'pending',
  'negativo (P0-2): owner do workspace não pode auto-aprovar billing_request'
);

-- Promover Carol a admin para testar proteção de owner_id em workspaces.
update public.workspace_members
   set role = 'admin'
 where workspace_id = current_setting('tests.ws_alice_id')::uuid
   and user_id = tests.get_supabase_uid('carol@example.com');
select tests.clear_authentication();

-- 84) Negativo (P0-2): admin do workspace não pode tomar posse alterando workspaces.owner_id.
select tests.authenticate_as('carol@example.com');
do $$
declare
  v_denied boolean := false;
begin
  begin
    update public.workspaces
       set owner_id = auth.uid()
     where id = current_setting('tests.ws_alice_id')::uuid;
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select owner_id from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid) = tests.get_supabase_uid('alice@example.com'),
  true,
  'negativo (P0-2): admin não pode alterar workspaces.owner_id'
);
select tests.clear_authentication();

-- 85) Negativo (P0-2): owner não pode alterar ai_quota_monthly_tokens nem ai_quota_used_tokens.
select tests.authenticate_as('alice@example.com');
do $$
declare
  v_denied_monthly boolean := false;
  v_denied_used boolean := false;
begin
  begin
    update public.workspaces
       set ai_quota_monthly_tokens = 9999999
     where id = current_setting('tests.ws_alice_id')::uuid;
  exception
    when insufficient_privilege then
      v_denied_monthly := true;
  end;
  begin
    update public.workspaces
       set ai_quota_used_tokens = 0
     where id = current_setting('tests.ws_alice_id')::uuid;
  exception
    when insufficient_privilege then
      v_denied_used := true;
  end;
  perform set_config('tests.last_denied', (v_denied_monthly and v_denied_used)::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select ai_quota_monthly_tokens from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid) = 100000,
  true,
  'negativo (P0-2): owner não pode alterar ai_quota_monthly_tokens nem ai_quota_used_tokens'
);
select tests.clear_authentication();

-- 86) Positivo (P0-2): service_role pode atualizar ai_quota_used_tokens.
select tests.authenticate_as_service_role();
update public.workspaces
   set ai_quota_used_tokens = 42
 where id = current_setting('tests.ws_alice_id')::uuid;
select is(
  (select ai_quota_used_tokens from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid),
  42,
  'positivo (P0-2): service_role atualiza ai_quota_used_tokens'
);
select tests.clear_authentication();

-- 87) Positivo (P0-2): owner continua a poder atualizar campos não protegidos do workspace.
select tests.authenticate_as('alice@example.com');
update public.workspaces
   set persona = 'P2'
 where id = current_setting('tests.ws_alice_id')::uuid;
select is(
  (select persona from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid),
  'P2',
  'positivo (P0-2): owner atualiza colunas normais do workspace sem bloqueio'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P0-3: RPCs SECURITY DEFINER do calendário (REVOKE anon + fail-closed)
-- ------------------------------------------------------------
-- 88)-90) Negativo (P0-3): anon não tem EXECUTE nas 3 RPCs do calendário.
select is(
  has_function_privilege('anon', 'public.claim_due_calendar_entry(uuid, interval, integer)', 'execute'),
  false,
  'negativo (P0-3): anon não tem execute em claim_due_calendar_entry'
);
select is(
  has_function_privilege('anon', 'public.finish_calendar_publish(uuid, uuid, boolean, text)', 'execute'),
  false,
  'negativo (P0-3): anon não tem execute em finish_calendar_publish'
);
select is(
  has_function_privilege('anon', 'public.reopen_calendar_entry(uuid)', 'execute'),
  false,
  'negativo (P0-3): anon não tem execute em reopen_calendar_entry'
);

-- Setup: Alice cria entrada agendada vencida em ws-alice.
select tests.authenticate_as('alice@example.com');
with ins as (
  insert into public.calendar_entries (workspace_id, content_item_id, scheduled_for, week_key, topic, status)
  values (
    current_setting('tests.ws_alice_id')::uuid,
    (select id from public.content_items where topic = 'Liderança em equipas'),
    now() - interval '1 hour',
    '2026-03-16',
    'Post Agendado P0-3',
    'scheduled'
  )
  returning id
)
select set_config('tests.alice_entry_id', (select id::text from ins), true);
select tests.clear_authentication();

-- 91)-93) Negativo (P0-3): utilizador autenticado de outro workspace (bob) recebe forbidden nas 3 RPCs.
select tests.authenticate_as('bob@example.com');
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.claim_due_calendar_entry(current_setting('tests.alice_entry_id')::uuid);
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-3): bob recebe forbidden ao chamar claim_due_calendar_entry de alice'
);

do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.finish_calendar_publish(current_setting('tests.alice_entry_id')::uuid, gen_random_uuid(), true, null);
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-3): bob recebe forbidden ao chamar finish_calendar_publish de alice'
);

do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.reopen_calendar_entry(current_setting('tests.alice_entry_id')::uuid);
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P0-3): bob recebe forbidden ao chamar reopen_calendar_entry de alice'
);
select tests.clear_authentication();

-- 94)-95) Positivo (P0-3): membro do workspace (alice) consegue reclamar, fechar com erro e reabrir.
select tests.authenticate_as('alice@example.com');
select set_config(
  'tests.alice_claim_id',
  public.claim_due_calendar_entry(current_setting('tests.alice_entry_id')::uuid)::text,
  true
);
select is(
  nullif(current_setting('tests.alice_claim_id', true), '') is not null
    and public.finish_calendar_publish(
      current_setting('tests.alice_entry_id')::uuid,
      current_setting('tests.alice_claim_id')::uuid,
      false,
      'erro simulado'
    ),
  true,
  'positivo (P0-3): membro reclama entrada e fecha publicação com erro via RPC'
);

select is(
  public.reopen_calendar_entry(current_setting('tests.alice_entry_id')::uuid)
    and (select publish_attempt_count = 0 and publish_error is null from public.calendar_entries where id = current_setting('tests.alice_entry_id')::uuid),
  true,
  'positivo (P0-3): membro reabre entrada de calendário via reopen_calendar_entry'
);
select tests.clear_authentication();

-- 96) Positivo (P0-3): service_role consegue reclamar e finalizar publicação com sucesso.
select tests.authenticate_as_service_role();
select set_config(
  'tests.service_claim_id',
  public.claim_due_calendar_entry(current_setting('tests.alice_entry_id')::uuid)::text,
  true
);
select is(
  nullif(current_setting('tests.service_claim_id', true), '') is not null
    and public.finish_calendar_publish(
      current_setting('tests.alice_entry_id')::uuid,
      current_setting('tests.service_claim_id')::uuid,
      true,
      null
    )
    and (select status = 'published' from public.calendar_entries where id = current_setting('tests.alice_entry_id')::uuid),
  true,
  'positivo (P0-3): service_role reclama e finaliza publicação no calendário'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P2-4: content_gate_guard (last_gate_result_id rigoroso + reset ao editar body)
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
with ins_a as (
  insert into public.content_items (workspace_id, topic, body, status)
  values (
    current_setting('tests.ws_alice_id')::uuid,
    'Gate Hardening Item A',
    'Corpo inicial validado.',
    'draft'
  )
  returning id
),
ins_b as (
  insert into public.content_items (workspace_id, topic, body, status)
  values (
    current_setting('tests.ws_alice_id')::uuid,
    'Gate Hardening Item B',
    'Corpo do item B.',
    'draft'
  )
  returning id
),
gate_a_ok as (
  insert into public.content_gate_results (content_item_id, status, checks)
  select id, 'approved', '[]'::jsonb from ins_a
  returning id
),
gate_a_fail as (
  insert into public.content_gate_results (content_item_id, status, checks, failed_reasons)
  select id, 'failed', '[]'::jsonb, array['hook_missing'] from ins_a
  returning id
),
gate_b_ok as (
  insert into public.content_gate_results (content_item_id, status, checks)
  select id, 'approved', '[]'::jsonb from ins_b
  returning id
)
select
  set_config('tests.gate_item_a', (select id::text from ins_a), true),
  set_config('tests.gate_item_b', (select id::text from ins_b), true),
  set_config('tests.gate_a_ok', (select id::text from gate_a_ok), true),
  set_config('tests.gate_a_fail', (select id::text from gate_a_fail), true),
  set_config('tests.gate_b_ok', (select id::text from gate_b_ok), true);

-- 97) Negativo (P2-4): mesmo existindo aprovação histórica, status != draft exige last_gate_result_id preenchido.
do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.content_items
       set status = 'ready',
           last_gate_result_id = null
     where id = current_setting('tests.gate_item_a')::uuid;
  exception
    when raise_exception then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P2-4): transição sem last_gate_result_id é bloqueada mesmo havendo aprovação histórica'
);

-- 98) Negativo (P2-4): last_gate_result_id apontando para resultado failed é rejeitado.
do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.content_items
       set status = 'approved',
           last_gate_result_id = current_setting('tests.gate_a_fail')::uuid
     where id = current_setting('tests.gate_item_a')::uuid;
  exception
    when raise_exception then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P2-4): last_gate_result_id com status failed é rejeitado'
);

-- 99) Negativo (P2-4): last_gate_result_id aprovado de OUTRO content_item é rejeitado.
do $$
declare
  v_rejected boolean := false;
begin
  begin
    update public.content_items
       set status = 'approved',
           last_gate_result_id = current_setting('tests.gate_b_ok')::uuid
     where id = current_setting('tests.gate_item_a')::uuid;
  exception
    when raise_exception then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P2-4): last_gate_result_id de outro content_item é rejeitado'
);

-- 100) Positivo (P2-4): transição válida com last_gate_result_id aprovado do próprio item (approved -> scheduled).
update public.content_items
   set status = 'approved',
       last_gate_result_id = current_setting('tests.gate_a_ok')::uuid
 where id = current_setting('tests.gate_item_a')::uuid;

update public.content_items
   set status = 'scheduled'
 where id = current_setting('tests.gate_item_a')::uuid;

select is(
  (select status = 'scheduled' and last_gate_result_id = current_setting('tests.gate_a_ok')::uuid
     from public.content_items
    where id = current_setting('tests.gate_item_a')::uuid),
  true,
  'positivo (P2-4): transições válidas approved->scheduled funcionam com last_gate_result_id aprovado'
);

-- 101) Positivo (P2-4): alterar o body num item scheduled sem novo gate result repõe status=draft e last_gate_result_id=null.
update public.content_items
   set body = 'Corpo editado após agendamento.'
 where id = current_setting('tests.gate_item_a')::uuid;

select is(
  (select status = 'draft' and last_gate_result_id is null
     from public.content_items
    where id = current_setting('tests.gate_item_a')::uuid),
  true,
  'positivo (P2-4): editar body em item agendado repõe status=draft e last_gate_result_id=null'
);

-- 102) Positivo (P2-4): editar body fornecendo um NOVO last_gate_result_id aprovado no mesmo update funciona sem bloqueio.
with g2 as (
  insert into public.content_gate_results (content_item_id, status, checks)
  values (current_setting('tests.gate_item_a')::uuid, 'approved', '[]'::jsonb)
  returning id
),
g3 as (
  insert into public.content_gate_results (content_item_id, status, checks)
  values (current_setting('tests.gate_item_a')::uuid, 'approved', '[]'::jsonb)
  returning id
)
select
  set_config('tests.gate_a_ok2', (select id::text from g2), true),
  set_config('tests.gate_a_ok3', (select id::text from g3), true);

update public.content_items
   set status = 'approved',
       last_gate_result_id = current_setting('tests.gate_a_ok2')::uuid
 where id = current_setting('tests.gate_item_a')::uuid;

update public.content_items
   set body = 'Corpo revisto já revalidado.',
       status = 'ready',
       last_gate_result_id = current_setting('tests.gate_a_ok3')::uuid
 where id = current_setting('tests.gate_item_a')::uuid;

select is(
  (select status = 'ready' and last_gate_result_id = current_setting('tests.gate_a_ok3')::uuid
     from public.content_items
    where id = current_setting('tests.gate_item_a')::uuid),
  true,
  'positivo (P2-4): editar body com novo last_gate_result_id aprovado mantém transição válida'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P2-4: ai_runs_idempotency_idx — índice UNIQUE parcial por (workspace_id, idempotency_key)
-- ------------------------------------------------------------
-- 103) Metadados: ai_runs_idempotency_idx é um índice UNIQUE parcial em public.ai_runs.
select is(
  (select i.indisunique and i.indpred is not null
     from pg_class c
     join pg_index i on i.indexrelid = c.oid
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'ai_runs_idempotency_idx'),
  true,
  'P2-4: ai_runs_idempotency_idx é índice UNIQUE parcial'
);

-- 104) Negativo (P2-4): duplicar (workspace_id, idempotency_key) em ai_runs falha com unique_violation.
select tests.authenticate_as('alice@example.com');
insert into public.ai_runs (workspace_id, operation, model, idempotency_key)
values (current_setting('tests.ws_alice_id')::uuid, 'generate_content', 'gpt-test', 'idem-p2-4-key');

do $$
declare
  v_rejected boolean := false;
begin
  begin
    insert into public.ai_runs (workspace_id, operation, model, idempotency_key)
    values (current_setting('tests.ws_alice_id')::uuid, 'generate_content', 'gpt-test', 'idem-p2-4-key');
  exception
    when unique_violation then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (P2-4): ai_runs rejeita (workspace_id, idempotency_key) duplicado'
);

-- 105) Positivo (P2-4): múltiplos ai_runs com idempotency_key NULL são permitidos no mesmo workspace.
insert into public.ai_runs (workspace_id, operation, model, idempotency_key)
values
  (current_setting('tests.ws_alice_id')::uuid, 'generate_content', 'gpt-test', null),
  (current_setting('tests.ws_alice_id')::uuid, 'generate_content', 'gpt-test', null);
select is(
  (select count(*)::int from public.ai_runs
    where workspace_id = current_setting('tests.ws_alice_id')::uuid
      and idempotency_key is null) >= 2,
  true,
  'positivo (P2-4): índice parcial permite múltiplos ai_runs com idempotency_key NULL'
);
select tests.clear_authentication();

-- 106) Positivo (P2-4): outro workspace (ws-bob) pode usar a mesma idempotency_key sem colisão.
select tests.authenticate_as('bob@example.com');
insert into public.ai_runs (workspace_id, operation, model, idempotency_key)
values (current_setting('tests.ws_bob_id')::uuid, 'generate_content', 'gpt-test', 'idem-p2-4-key');
select is(
  (select count(*)::int from public.ai_runs
    where workspace_id = current_setting('tests.ws_bob_id')::uuid
      and idempotency_key = 'idem-p2-4-key'),
  1,
  'positivo (P2-4): idempotency_key é isolada por workspace_id'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- P3-4: support_requests — policy admin_can_view_all_requests para is_platform_admin()
-- ------------------------------------------------------------
select tests.authenticate_as('alice@example.com');
insert into public.support_requests (user_id, email, name, type, message)
values (auth.uid(), 'alice@example.com', 'Alice', 'suporte', 'Preciso de ajuda com o agendamento.');

-- 107) Positivo (P3-4): utilizador vê o próprio pedido de suporte.
select is(
  (select count(*)::int from public.support_requests where email = 'alice@example.com'),
  1,
  'positivo (P3-4): utilizador vê o próprio pedido em support_requests'
);
select tests.clear_authentication();

-- 108) Negativo (P3-4): utilizador comum (bob, não platform_admin) não vê pedidos alheios.
select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.support_requests where email = 'alice@example.com'),
  0,
  'negativo (P3-4): utilizador não-admin não vê pedidos de suporte alheios'
);
select tests.clear_authentication();

-- 109) Positivo (P3-4): platform admin (aal2) vê todos os pedidos de suporte via admin_can_view_all_requests.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
select is(
  (select count(*)::int from public.support_requests where email = 'alice@example.com') = 1
    and exists (
      select 1
      from pg_policies p
      where p.schemaname = 'public'
        and p.tablename = 'support_requests'
        and p.policyname = 'admin_can_view_all_requests'
        and 'authenticated' = any(p.roles)
    ),
  true,
  'positivo (P3-4): platform admin lê todos os support_requests via admin_can_view_all_requests'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- Governance Console Hardening (20260927000000):
--   is_platform_admin_aal2(), decide_billing_request,
--   last-owner protection + owner_id sync, platform_settings,
--   e bloqueio de INSERT direto em audit_events.
-- ------------------------------------------------------------

-- 110) Negativo (Governance): utilizador comum com aal2 não satisfaz is_platform_admin_aal2().
select tests.authenticate_as('alice@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
select is(
  public.is_platform_admin_aal2(),
  false,
  'negativo (Governance): utilizador comum com aal2 não satisfaz is_platform_admin_aal2()'
);
select tests.clear_authentication();

-- 111) Negativo (Governance): platform admin sem aal2 (aal1) falha is_platform_admin_aal2() e não lê support_requests.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal1"'::jsonb
  )::text,
  true
);
select is(
  (not public.is_platform_admin_aal2())
    and (select count(*)::int from public.support_requests where email = 'alice@example.com') = 0,
  true,
  'negativo (Governance): platform admin em aal1 não satisfaz is_platform_admin_aal2() nem lê support_requests'
);
select tests.clear_authentication();

-- 112) Positivo (Governance): platform admin com aal2 satisfaz is_platform_admin_aal2().
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
select is(
  public.is_platform_admin_aal2(),
  true,
  'positivo (Governance): platform admin com aal2 satisfaz is_platform_admin_aal2()'
);
select tests.clear_authentication();

-- 113) Negativo (Governance): não-admin é bloqueado ao chamar decide_billing_request.
select tests.authenticate_as('alice@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.decide_billing_request(
      (select id from public.billing_requests where payment_ref = 'REF-CAROL-PENDING'),
      'approved',
      null
    );
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean,
  true,
  'negativo (Governance): não-admin é bloqueado em decide_billing_request'
);
select tests.clear_authentication();

-- 114) Negativo (Governance): decide_billing_request rejeita status 'rejected' sem rejection_reason.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.decide_billing_request(
      (select id from public.billing_requests where payment_ref = 'REF-CAROL-PENDING'),
      'rejected',
      '   '
    );
  exception
    when invalid_parameter_value then
      v_rejected := true;
  end;
  perform set_config('tests.last_denied', v_rejected::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select status from public.billing_requests where payment_ref = 'REF-CAROL-PENDING') = 'pending',
  true,
  'negativo (Governance): decide_billing_request exige rejection_reason não vazio ao rejeitar'
);
select tests.clear_authentication();

-- 115) Positivo (Governance): decide_billing_request approved ativa subscription, soma booster e grava audit_events.
select tests.authenticate_as('alice@example.com');
with req as (
  insert into public.billing_requests (
    workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status, notes
  ) values (
    current_setting('tests.ws_alice_id')::uuid,
    'gold',
    'monthly',
    'multicaixa_express',
    'REF-BOOSTER-25K',
    22400,
    'pending',
    'Booster: Starter (+25.000 tokens, 2.500 Kz)'
  )
  returning id
)
select set_config('tests.booster_req_id', (select id::text from req), true);
select tests.clear_authentication();

select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
select is(
  (select (public.decide_billing_request(current_setting('tests.booster_req_id')::uuid, 'approved', null)).status) = 'approved'
    and (select plan = 'gold' and status = 'active' from public.subscriptions where workspace_id = current_setting('tests.ws_alice_id')::uuid order by updated_at desc limit 1)
    and (select ai_quota_monthly_tokens from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid) = 125000
    and exists (
      select 1 from public.audit_events
      where workspace_id = current_setting('tests.ws_alice_id')::uuid
        and action = 'billing_request.approved'
        and resource_id = current_setting('tests.booster_req_id')::uuid
    ),
  true,
  'positivo (Governance): decide_billing_request approved atualiza billing_requests, subscriptions, quota booster e audit_events'
);

-- 116) Positivo (Governance): decide_billing_request rejected grava rejection_reason e audit_events.
select is(
  (select (public.decide_billing_request(
    (select id from public.billing_requests where payment_ref = 'REF-CAROL-PENDING'),
    'rejected',
    'Comprovativo ilegível'
  )).rejection_reason) = 'Comprovativo ilegível'
    and exists (
      select 1 from public.audit_events
      where workspace_id = current_setting('tests.ws_alice_id')::uuid
        and action = 'billing_request.rejected'
        and resource_id = (select id from public.billing_requests where payment_ref = 'REF-CAROL-PENDING')
    ),
  true,
  'positivo (Governance): decide_billing_request rejected grava rejection_reason e audit_events'
);
select tests.clear_authentication();

-- 117) e 118) Negativo (Governance): last-owner protection impede despromover ou apagar o último owner (errcode 23514).
select tests.authenticate_as('alice@example.com');
do $$
declare
  v_demote_denied boolean := false;
  v_delete_denied boolean := false;
begin
  begin
    update public.workspace_members
       set role = 'admin'
     where workspace_id = current_setting('tests.ws_alice_id')::uuid
       and user_id = tests.get_supabase_uid('alice@example.com');
  exception
    when check_violation then
      v_demote_denied := true;
  end;

  begin
    delete from public.workspace_members
     where workspace_id = current_setting('tests.ws_alice_id')::uuid
       and user_id = tests.get_supabase_uid('alice@example.com');
  exception
    when check_violation then
      v_delete_denied := true;
  end;

  perform set_config('tests.demote_denied', v_demote_denied::text, true);
  perform set_config('tests.delete_denied', v_delete_denied::text, true);
end;
$$;
select is(
  current_setting('tests.demote_denied')::boolean,
  true,
  'negativo (Governance): impedir despromoção do último owner (errcode 23514)'
);
select is(
  current_setting('tests.delete_denied')::boolean,
  true,
  'negativo (Governance): impedir remoção do último owner (errcode 23514)'
);

-- 119) Positivo (Governance): com segundo owner, despromover o primeiro sincroniza workspaces.owner_id.
update public.workspace_members
   set role = 'owner'
 where workspace_id = current_setting('tests.ws_alice_id')::uuid
   and user_id = tests.get_supabase_uid('carol@example.com');

update public.workspace_members
   set role = 'admin'
 where workspace_id = current_setting('tests.ws_alice_id')::uuid
   and user_id = tests.get_supabase_uid('alice@example.com');

select is(
  (select owner_id from public.workspaces where id = current_setting('tests.ws_alice_id')::uuid)
    = tests.get_supabase_uid('carol@example.com'),
  true,
  'positivo (Governance): despromover um owner quando existe outro sincroniza workspaces.owner_id'
);
select tests.clear_authentication();

-- 120) e 121) platform_settings: authenticated lê; não-admin não atualiza.
select tests.authenticate_as('alice@example.com');
select is(
  (select count(*)::int from public.platform_settings where id = 1),
  1,
  'positivo (Governance): utilizador autenticado lê platform_settings'
);

update public.platform_settings
   set annual_discount_pct = 99
 where id = 1;
select is(
  (select annual_discount_pct from public.platform_settings where id = 1),
  20,
  'negativo (Governance): utilizador não-admin não atualiza platform_settings'
);
select tests.clear_authentication();

-- 122) Positivo (Governance): platform admin aal2 atualiza platform_settings e gera audit_event global.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
update public.platform_settings
   set annual_discount_pct = 25,
       updated_by = auth.uid()
 where id = 1;
select is(
  (select annual_discount_pct from public.platform_settings where id = 1) = 25
    and exists (
      select 1 from public.audit_events
      where workspace_id is null
        and action = 'platform_settings.updated'
    ),
  true,
  'positivo (Governance): platform admin aal2 atualiza platform_settings e gera audit_event global'
);
select tests.clear_authentication();

-- 123) Negativo (Governance): utilizador autenticado não pode inserir diretamente em audit_events.
select tests.authenticate_as('alice@example.com');
do $$
declare
  v_denied boolean := false;
begin
  begin
    insert into public.audit_events (workspace_id, actor_id, action, resource_type)
    values (current_setting('tests.ws_alice_id')::uuid, auth.uid(), 'forged.event', 'audit');
  exception
    when insufficient_privilege then
      v_denied := true;
  end;
  perform set_config('tests.last_denied', v_denied::text, true);
end;
$$;
select is(
  current_setting('tests.last_denied')::boolean
    and (select count(*)::int from public.audit_events where action = 'forged.event') = 0,
  true,
  'negativo (Governance): utilizador autenticado não pode inserir diretamente em audit_events'
);
select tests.clear_authentication();

-- ------------------------------------------------------------
-- Support & Privacy Hardening (20261003000000):
--   spoofing block on support_requests + isolated internal notes
-- ------------------------------------------------------------

-- 124) Negativo (Support SEC-02): INSERT direto tentando falsificar email, status e admin_notes é neutralizado pelo trigger.
select tests.authenticate_as('bob@example.com');
insert into public.support_requests (user_id, email, name, type, message, status, admin_notes)
values (auth.uid(), 'vitima@terceiro.com', '  Bob Spoofer  ', 'faturacao', 'Teste anti-spoof.', 'sent', 'forged note');
select is(
  (select count(*)::int
   from public.support_requests
   where user_id = auth.uid()
     and type = 'faturacao'
     and email = 'bob@example.com'
     and status = 'pending'
     and admin_notes is null),
  1,
  'negativo (Support SEC-02): trigger força email da sessão, status=pending e admin_notes=null em INSERT direto'
);
select tests.clear_authentication();

-- 125) Negativo (Support Internal Notes): utilizador comum não consegue ler suporte interno de triagem.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
insert into public.support_request_internal_notes (request_id, notes)
select id, 'Nota confidencial de triagem'
from public.support_requests
where email = 'bob@example.com'
limit 1
on conflict (request_id) do update set notes = excluded.notes;
select tests.clear_authentication();

select tests.authenticate_as('bob@example.com');
select is(
  (select count(*)::int from public.support_request_internal_notes),
  0,
  'negativo (Support Internal Notes): utilizador comum não lê notas internas de triagem'
);
select tests.clear_authentication();

-- 126) Positivo (Support Admin AAL2): admin AAL2 lê e atualiza notas internas via RPC com auditoria.
select tests.authenticate_as('plataforma@example.com');
select set_config(
  'request.jwt.claims',
  jsonb_set(
    coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb,
    '{aal}',
    '"aal2"'::jsonb
  )::text,
  true
);
select is(
  (select count(*)::int from public.support_request_internal_notes) >= 1
    and (select count(*)::int from public.admin_list_support_requests() where email = 'bob@example.com' and admin_notes = 'Nota confidencial de triagem') = 1,
  true,
  'positivo (Support Admin AAL2): platform admin lê support_request_internal_notes via tabela e RPC'
);
select tests.clear_authentication();

select * from finish();
rollback;