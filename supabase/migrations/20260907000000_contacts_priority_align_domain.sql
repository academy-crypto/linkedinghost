-- ============================================================
-- 20260907000000_contacts_priority_align_domain.sql
-- CRM-01: alinhar o vocabulário de `contacts.priority` da DB ao DOMÍNIO.
--
-- Domínio (packages/domain/src/entities/contact.ts):
--   ContactPrioritySchema = {high, medium, low}, default "medium".
-- A DB (20260906500000_contacts_priority.sql, renomeado — ver SCHEMA-01) tinha:
--   check (priority in ('standard','high','critical')), default 'standard'.
-- Só "high" sobrepunha → o upsert de um contacto com priority "medium"/"low"
-- rebentava o check no Supabase, o que bloqueava a sincronização de contactos
-- (adiada em SYNC-02 por esta razão).
--
-- Este ciclo NÃO reescreve a migração aplicada (princípio do loop): adiciona
-- uma nova que migra os dados e troca o constraint.
-- ============================================================

-- 1) Mapear valores existentes para o novo vocabulário (idempotente).
--    'standard' -> 'medium'  (o default antigo equivalia ao meio da escala)
--    'critical' -> 'high'    (o topo da escala antiga)
--    'high' mantém-se; 'medium'/'low' já são válidos no novo check.
update public.contacts set priority = 'medium' where priority = 'standard';
update public.contacts set priority = 'high'   where priority = 'critical';

-- 2) Trocar o check auto-nomeado pela nova escala do domínio.
alter table public.contacts drop constraint if exists contacts_priority_check;
alter table public.contacts
  add constraint contacts_priority_check
  check (priority in ('high', 'medium', 'low'));

-- 3) Alinhar o default ao domínio ("medium").
alter table public.contacts alter column priority set default 'medium';

-- Nota: o RLS da tabela contacts (isolamento por workspace_id) mantém-se
-- inalterado. A sincronização do contacto para a cloud continua a exigir uma
-- decisão separada sobre cifra client-side dos dados de CRM (sensíveis) —
-- não é assumida aqui; CRM-01 trata apenas da coerência do enum.
