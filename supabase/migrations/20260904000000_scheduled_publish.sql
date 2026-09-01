-- ============================================================
-- 20260904000000_scheduled_publish.sql
-- Scheduled publishing — colunas de resultado do ciclo automático
-- de publicação nas calendar_entries (sincroniza com schema local v9).
--
-- published_at: preenchido quando a publicação é bem-sucedida.
-- publish_error: mensagem da última tentativa falhada (entrada mantém
--   status 'scheduled' para retry no próximo ciclo).
-- ============================================================

alter table public.calendar_entries
  add column if not exists published_at timestamptz;

alter table public.calendar_entries
  add column if not exists publish_error text
    check (publish_error is null or char_length(publish_error) <= 1000);

create index if not exists calendar_entries_due_idx
  on public.calendar_entries (workspace_id, status, scheduled_for);
