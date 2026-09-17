-- ============================================================
-- 20260918130000_publish_attempts_service_role_read.sql
-- Fase 1 — leitura do registo de auditoria pelo papel de serviço.
--
-- Mesmo problema que a migration anterior resolveu para a escrita, do lado da
-- leitura: as policies de `publish_attempts` são todas `to authenticated`, logo
-- uma consulta com `service_role` não vê linha nenhuma. A função agendada
-- precisa de ler a tentativa anterior de uma entrada para decidir se pode
-- publicar — sem essa leitura, o mecanismo de idempotência só funcionaria no
-- caminho interactivo, que é o caminho onde ele importa menos (aí há um
-- utilizador a olhar).
--
-- Porque não se usa só o `service_role key` e se assume que ignora a RLS: ter o
-- `service_role` no JWT não isenta a tabela da RLS. O que ignoraria a RLS seria
-- o atributo `bypassrls` no PAPEL da base de dados, que é outra coisa e não está
-- garantido neste projeto. Como o comportamento depende de uma configuração que
-- não está provada, escreve-se a policy em vez de se confiar nela — a mesma
-- disciplina de não confiar no framework que a Fase 0.3 já adoptou.
-- ============================================================

drop policy if exists "publish_attempts_service_role_all" on public.publish_attempts;

create policy "publish_attempts_service_role_all"
  on public.publish_attempts for all to service_role
  using (true)
  with check (true);
