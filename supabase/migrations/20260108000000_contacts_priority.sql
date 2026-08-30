-- ============================================================
-- 20260108000000_contacts_priority.sql
-- Escala Ghost (roadmap de maturidade) — extensão do CRM.
-- Adiciona prioridade ao contacto, para o critério de nível 3
-- "contacto de prioridade alta ativo" (docs/roadmap-maturidade-spec-v0.2.md).
-- ============================================================

alter table public.contacts
  add column priority text not null default 'standard'
  check (priority in ('standard', 'high', 'critical'));

-- A prioridade não é dado sensível (não vai cifrada); o RLS existente da
-- tabela contacts já isola por workspace_id — nada a alterar aqui.
