-- ============================================================
-- Limpeza do fixture da prova da Fase 1.
--
-- Apaga o workspace marcado, os segredos que o fixture criou e o utilizador de
-- fixture. A tentativa registada em `publish_attempts` vai com o workspace (a FK
-- é `on delete cascade`), e as entradas do calendário e os conteúdos também.
--
-- A ordem não é indiferente: os segredos do Vault são apagados pelo nome
-- convencionado, que inclui o id do workspace, portanto têm de sair antes de o
-- workspace desaparecer (depois já não há como reconstruir o nome).
-- ============================================================
delete from vault.secrets
 where name in (
   'linkedin_token_5f1e0000-0000-4000-8000-0000000000f1',
   'linkedin_refresh_token_5f1e0000-0000-4000-8000-0000000000f1'
 );

delete from public.workspaces where id = '5f1e0000-0000-4000-8000-0000000000f1';

delete from auth.users where email = 'fixture-fase1@example.com';

drop function if exists public.prova_fase1_observar(uuid);

select
  (select count(*) from public.workspaces where id = '5f1e0000-0000-4000-8000-0000000000f1') as workspaces_restantes,
  (select count(*) from public.calendar_entries where workspace_id = '5f1e0000-0000-4000-8000-0000000000f1') as entradas_restantes,
  (select count(*) from public.publish_attempts where workspace_id = '5f1e0000-0000-4000-8000-0000000000f1') as tentativas_restantes,
  (select count(*) from auth.users where email = 'fixture-fase1@example.com') as utilizadores_restantes,
  (select count(*) from vault.secrets where name like '%5f1e0000-0000-4000-8000-0000000000f1%') as segredos_restantes;
