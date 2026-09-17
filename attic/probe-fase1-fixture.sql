-- ============================================================
-- Fixture da prova de runtime da Fase 1.
--
-- Cria um workspace marcado, com conteúdo e entradas de calendário vencidas,
-- para que o ciclo agendado tenha trabalho real para fazer. Idempotente: apaga
-- primeiro o que uma execução anterior deixou.
--
-- NOTA: as entradas ficam apontadas para conteúdo que também tem de poder ser
-- publicado. O estado `scheduled` em `content_items` é publicável e NÃO exige um
-- gate aprovado (o `content_gate_guard` só trava a saída de `draft`), logo o
-- fixture não tem de simular o gate.
-- ============================================================
delete from public.workspaces where id = '5f1e0000-0000-4000-8000-0000000000f1';
delete from vault.secrets
 where name in (
   'linkedin_token_5f1e0000-0000-4000-8000-0000000000f1',
   'linkedin_refresh_token_5f1e0000-0000-4000-8000-0000000000f1'
 );

do $$
declare
  v_ws uuid := '5f1e0000-0000-4000-8000-0000000000f1';
  v_owner uuid;
  v_item uuid;
  v_ci uuid;
  i integer;
begin
  select id into v_owner
    from auth.users
   where email = 'fixture-fase1@example.com';

  if v_owner is null then
    v_owner := gen_random_uuid();
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data, is_super_admin
    ) values (
      v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'fixture-fase1@example.com', null,
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"fixture":"fase1"}'::jsonb,
      false
    );
  end if;

  insert into public.workspaces (id, name, persona, owner_id)
  values (v_ws, '[PROVA FASE 1 — APAGAR]', 'P2', v_owner);

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_ws, v_owner, 'owner')
  on conflict do nothing;

  -- Ligação 'connected' com token fresco: a cron não precisa de renovar, o que
  -- mantém o caminho em teste livre do refresh (esse já tem prova própria) e
  -- torna o resultado observável sem depender do LinkedIn.
  insert into public.integration_connections (
    workspace_id, provider, status, token_ref, expires_at
  ) values (
    v_ws, 'linkedin', 'connected', 'linkedin_token_' || v_ws::text, now() + interval '10 days'
  );

  perform public.vault_upsert_secret('linkedin_token_' || v_ws::text, 'token-falso-da-prova-fase1');
  perform public.vault_upsert_secret('linkedin_refresh_token_' || v_ws::text, 'refresh-falso-da-prova-fase1');

  -- 6 entradas vencidas, para que a prova de concorrência tenha matéria-prima
  -- suficiente: 6 instâncias concorrentes têm de produzir exactamente 6 tentativas.
  --
  -- O conteúdo nasce `draft` e só depois passa a `scheduled`, porque o trigger
  -- `content_gate_guard` (20260106000000_content_and_gate.sql:72-95) recusa
  -- QUALQUER transição para 'ready'/'approved'/'scheduled'/'published' sem um
  -- `content_gate_results` com status='approved'. Inserir directamente como
  -- 'scheduled' falha — e foi isso que aconteceu à primeira tentativa deste
  -- fixture, que é a prova de que o gate está a funcionar.
  for i in 1..6 loop
    v_ci := gen_random_uuid();
    insert into public.content_items (
      id, workspace_id, type, status, topic, body, hashtags, keywords_used, source
    ) values (
      v_ci, v_ws, 'post', 'draft',
      'Prova Fase 1 #' || i::text,
      'Corpo de prova da Fase 1, entrada ' || i::text,
      '{}', '{}', 'user_written'
    );

    insert into public.content_gate_results (content_item_id, status, checks, failed_reasons, gate_version)
    values (v_ci, 'approved', '{}'::jsonb, '{}', '1.0.0-prova-fase1');

    update public.content_items set status = 'scheduled' where id = v_ci;

    insert into public.calendar_entries (
      id, workspace_id, scheduled_for, week_key, topic, status, content_item_id
    ) values (
      gen_random_uuid(), v_ws, now() - interval '2 hours', '2026-09-14',
      'Prova Fase 1 #' || i::text, 'scheduled', v_ci
    );
  end loop;
end;
$$;

select
  (select count(*) from public.calendar_entries where workspace_id = '5f1e0000-0000-4000-8000-0000000000f1') as entradas,
  (select count(*) from public.content_items where workspace_id = '5f1e0000-0000-4000-8000-0000000000f1') as conteudos,
  (select count(*) from public.publish_attempts where workspace_id = '5f1e0000-0000-4000-8000-0000000000f1') as tentativas_iniciais;
