-- ============================================================
-- rls.test.sql — testes pgTAP de isolamento entre contas.
-- Teste positivo: um membro vê os seus dados.
-- Teste negativo: um utilizador de outra workspace NÃO vê os dados alheios.
-- Também testa o invariante RF-03 via trigger content_gate_guard.
-- Corrido por `supabase test db`.
-- ============================================================

begin;

select plan(70);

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

-- Positivo: platform admin aprova o pedido do workspace do cliente
select tests.authenticate_as('plataforma@example.com');
update public.billing_requests
  set status = 'approved'
  where payment_ref = 'REF-TEST-PLANO-E';
select is(
  (select count(*)::int from public.billing_requests where payment_ref = 'REF-TEST-PLANO-E' and status = 'approved'),
  1,
  'positivo: platform admin aprova pedido de workspace alheio (PLANO E)'
);
select tests.clear_authentication();

select * from finish();
rollback;