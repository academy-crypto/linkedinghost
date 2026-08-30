-- ============================================================
-- 20260830143654_contact_tier_phase.sql
-- RF-4.1 — extensão do Contact (motor ghost de gestão de contactos).
-- Adiciona tier, fase de relação e datas de DM/comment activity.
-- O RLS existente (is_workspace_member) cobre as novas colunas
-- automaticamente — nada a alterar nas policies.
-- ============================================================

alter table public.contacts
  add column tier integer not null default 2,
  add column connection_phase text not null default 'observing'
    check (connection_phase in ('observing', 'commenting', 'connect_requested', 'connected', 'relationship')),
  add column last_dm_at timestamptz,
  add column comment_activity_started_at timestamptz;