-- ============================================================
-- SMOKE RLS REMOTO da stack Media (Bloco 2) — projeto real.
--
-- Porquê: supabase/tests/database/rls.test.sql NÃO pode correr num projeto
-- partilhado (faz `truncate auth.users cascade`). Este ficheiro prova o
-- EFEITO das políticas dos media na base real (media_items, post_media,
-- bucket/políticas de storage) sem deixar rasto: tudo vive dentro de um
-- BEGIN que termina em ROLLBACK — utilizadores/fixtures/linhas desaparecem
-- com a transação.
--
-- Mecanismo: impersonação via `set local role authenticated` +
-- `set local request.jwt.claims` (mesmo par POSTgREST usa); resultados
-- acumulados num GUC custom (tabelas temp teriam problemas de permissão
-- entre roles) e impressos no fim.
--
-- Execução (CLI autenticado; corre como superuser):
--   supabase db query --linked --file supabase/tests/manual/rls-smoke-remote.sql \
--     --project-ref <ref>
-- Saída esperada: linhas "smoke_<nome>=OK"; QUALQUER "=FAIL" é um problema.
-- ============================================================

begin;

create or replace function pg_temp.smoke_note(p_name text, p_ok boolean, p_detail text default '')
returns void language sql as $$
  select set_config(
    'smoke.results',
    coalesce(current_setting('smoke.results', true), '')
      || 'smoke_' || p_name || '=' || case when p_ok then 'OK' else 'FAIL' end
      || case when p_detail = '' then '' else ' (' || p_detail || ')' end || ' | ',
    false
  )
$$;

-- ---- 0) Sanity da impersonação (auth.uid() lê as claims)
do $do$
declare u uuid;
begin
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0a0a-4000-8000-00000000aaaa","role":"authenticated"}';
  u := auth.uid();
  perform pg_temp.smoke_note('setup_claims', u = '00000000-0a0a-4000-8000-00000000aaaa'::uuid, 'uid=' || u);
  reset role;
end
$do$;

-- ---- 1) Fixtures: 2 utilizadores de teste
insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('00000000-0a0a-4000-8000-00000000aaaa','authenticated','authenticated','smoke-media-a@ghost.local','!smoke-nunca-um-hash!',now(),now(),now()),
  ('00000000-0b0b-4000-8000-00000000bbbb','authenticated','authenticated','smoke-media-b@ghost.local','!smoke-nunca-um-hash!',now(),now(),now());

-- ---- 2) Alice: fluxo completo (workspace → media → post → galeria → objeto)
do $do$
declare n int;
begin
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0a0a-4000-8000-00000000aaaa","role":"authenticated","email":"smoke-media-a@ghost.local"}';

  insert into public.workspaces (id, name, persona, owner_id)
  values ('00000000-0a0a-4000-8000-000000000a01', 'smoke-ws-a', 'P1', auth.uid());

  insert into public.media_items (workspace_id, kind, mime, original_name, size, remote_url)
  values ('00000000-0a0a-4000-8000-000000000a01', 'post_image', 'image/png', 'smoke.png', 69,
          '00000000-0a0a-4000-8000-000000000a01/smoke.png');

  insert into public.content_items (workspace_id, topic, status)
  values ('00000000-0a0a-4000-8000-000000000a01', 'smoke-post', 'draft');

  insert into public.post_media (workspace_id, post_id, media_id, position)
  values (
    '00000000-0a0a-4000-8000-000000000a01',
    (select id from public.content_items where topic = 'smoke-post'),
    (select id from public.media_items where original_name = 'smoke.png'),
    0
  );

  n := (select count(*) from public.post_media);
  perform pg_temp.smoke_note('alice_escreve_galeria', n = 1, 'n=' || n);

  n := (select count(*)::int from public.media_items where local_path = 'pending');
  perform pg_temp.smoke_note('alice_default_pending', n = 1, 'n=' || n);

  insert into storage.objects (bucket_id, name, owner)
  values ('media', '00000000-0a0a-4000-8000-000000000a01/smoke.png', auth.uid());
  n := (select count(*) from storage.objects where bucket_id = 'media');
  perform pg_temp.smoke_note('alice_upload_e_ve_objeto', n = 1, 'n=' || n);

  reset role;
end
$do$;

-- ---- 3) Bob (não-membro): nem lê, nem escreve; políticas default não furam
do $do$
declare n int; wrote boolean;
begin
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0b0b-4000-8000-00000000bbbb","role":"authenticated","email":"smoke-media-b@ghost.local"}';

  n := (select count(*) from public.media_items);
  perform pg_temp.smoke_note('bob_lee_0_media', n = 0, 'n=' || n);
  n := (select count(*) from public.post_media);
  perform pg_temp.smoke_note('bob_lee_0_galeria', n = 0, 'n=' || n);
  n := (select count(*) from storage.objects where bucket_id = 'media');
  perform pg_temp.smoke_note('bob_lee_0_objetos', n = 0, 'n=' || n);

  update public.media_items set size = 99999 where original_name = 'smoke.png';
  n := (select count(*) from public.media_items where size = 99999);
  perform pg_temp.smoke_note('bob_update_silencioso', n = 0, 'tocou=' || n);

  -- INSERT de media na workspace alheia → 42501 esperado (com check literal)
  wrote := false;
  begin
    insert into public.media_items (workspace_id, kind, mime, original_name, size)
    values ('00000000-0a0a-4000-8000-000000000a01', 'post_image', 'image/png', 'ladrao.png', 1);
    wrote := true;
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.smoke_note('bob_insert_media_alheia_bloqueado', not wrote);

  -- O BURACO das políticas default (owner=eu, permissive OR): bob cria objeto
  -- na pasta da workspace de alice. A RESTRICTIVA tem de chumbar.
  wrote := false;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('media', '00000000-0a0a-4000-8000-000000000a01/intruso.png', auth.uid());
    wrote := true;
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.smoke_note('bob_objeto_pasta_alheia_bloqueado', not wrote);

  -- caminho com 1º segmento não-uuid → chumbado sem erro de cast
  wrote := false;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('media', 'nao-uuid/ficheiro.png', auth.uid());
    wrote := true;
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.smoke_note('obj_caminho_invalido_bloqueado', not wrote);

  reset role;
end
$do$;

-- ---- 4) Partilha entre membros: objeto de OUTRO dono na pasta de alice
--         (criado via superuser) — members_select tem de o mostrar a alice.
do $do$
declare n int;
begin
  insert into storage.objects (bucket_id, name, owner)
  values ('media', '00000000-0a0a-4000-8000-000000000a01/de-outro-membro.png', '00000000-0b0b-4000-8000-00000000bbbb');

  set local role authenticated;
  set local request.jwt.claims = '{"sub":"00000000-0a0a-4000-8000-00000000aaaa","role":"authenticated"}';
  n := (select count(*) from storage.objects where bucket_id = 'media');
  perform pg_temp.smoke_note('alice_ve_objeto_de_outro_membro', n = 2, 'n=' || n || ' esperado 2');
  reset role;
end
$do$;

-- ---- 5) Função auxiliar: fora da convenção → NULL; dentro → uuid certo
do $do$
begin
  perform pg_temp.smoke_note(
    'media_workspace_id',
    public.media_workspace_id('lixo/sem-uuid.png') is null
      and public.media_workspace_id('00000000-0a0a-4000-8000-000000000a01/x.png') = '00000000-0a0a-4000-8000-000000000a01'::uuid
  );
end
$do$;

-- ---- 6) Resultado (linhas individuais) + veredicto
select regexp_split_to_table(current_setting('smoke.results', true), ' \| ') as smoke_line;
select
  case when coalesce(current_setting('smoke.results', true), '') like '%FAIL%'
       then 'SMOKERESULT: FAIL — ver linhas acima'
       else 'SMOKERESULT: all OK'
  end as verdicto;

rollback;
