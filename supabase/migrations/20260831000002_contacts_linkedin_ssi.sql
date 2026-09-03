-- ============================================================
-- 20260831000002_contacts_linkedin_ssi.sql
-- Fix [C2/LS1/LS3]: o Contact entity tem linkedinSsiRelevance
-- (packages/domain/src/entities/contact.ts) mas nenhuma migration
-- Supabase o criava. Sem coluna, o campo é fantasma (nunca persistido).
-- ============================================================

alter table public.contacts
  add column linkedin_ssi_relevance integer
    check (linkedin_ssi_relevance is null or (linkedin_ssi_relevance between 0 and 100));
