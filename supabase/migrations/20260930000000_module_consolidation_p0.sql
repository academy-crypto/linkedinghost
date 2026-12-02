-- ============================================================
-- 20260930000000_module_consolidation_p0.sql
-- Consolidação Rede & Pipeline + Hardening P0/RBAC:
--   1. Adiciona leads.contact_id (FK para public.contacts) + índice + backfill
--      determinístico por LinkedIn URL ou email dentro do mesmo workspace.
--   2. Alinha public.contacts.tier para 1..3 (correspondendo ao domínio ContactSchema).
--   3. Restringe DELETE permanente em contacts, leads, story_bank_items,
--      media_items e bucket storage 'media' a owner/admin.
-- ============================================================

-- 1. Vínculo canónico Lead -> Contact
alter table public.leads
  add column if not exists contact_id uuid references public.contacts (id) on delete set null;

create index if not exists idx_leads_workspace_contact
  on public.leads (workspace_id, contact_id);

-- Backfill determinístico: associa leads existentes a contactos do mesmo workspace
-- exclusivamente por correspondência exata de linkedin_url ou email normalizado.
update public.leads l
set contact_id = match.contact_id
from (
  select
    l2.id as lead_id,
    (
      select c.id
      from public.contacts c
      where c.workspace_id = l2.workspace_id
        and (
          (
            nullif(btrim(l2.linkedin_url), '') is not null
            and nullif(btrim(c.linkedin_url), '') is not null
            and lower(btrim(c.linkedin_url)) = lower(btrim(l2.linkedin_url))
          )
          or (
            nullif(btrim(l2.email), '') is not null
            and nullif(btrim(c.email), '') is not null
            and lower(btrim(c.email)) = lower(btrim(l2.email))
          )
        )
      order by
        case
          when nullif(btrim(l2.linkedin_url), '') is not null
           and lower(btrim(c.linkedin_url)) = lower(btrim(l2.linkedin_url))
          then 0
          else 1
        end,
        c.created_at asc,
        c.id asc
      limit 1
    ) as contact_id
  from public.leads l2
  where l2.contact_id is null
) as match
where l.id = match.lead_id
  and match.contact_id is not null;

-- 2. Alinhar contacts.tier CHECK (1..3) com o domínio
update public.contacts
set tier = 3
where tier > 3;

update public.contacts
set tier = 1
where tier < 1;

alter table public.contacts drop constraint if exists contacts_tier_check;
alter table public.contacts add constraint contacts_tier_check
  check (tier between 1 and 3);

-- 3. Restringir DELETE permanente a owner/admin (mantém SELECT/INSERT/UPDATE para membros)
drop policy if exists "contacts_delete" on public.contacts;
create policy "contacts_delete"
  on public.contacts
  for delete
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

drop policy if exists "leads_delete" on public.leads;
create policy "leads_delete"
  on public.leads
  for delete
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

drop policy if exists "story_bank_delete" on public.story_bank_items;
create policy "story_bank_delete"
  on public.story_bank_items
  for delete
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

drop policy if exists "media_items_delete" on public.media_items;
create policy "media_items_delete"
  on public.media_items
  for delete
  to authenticated
  using (public.is_workspace_owner_or_admin(workspace_id));

drop policy if exists "media_members_delete" on storage.objects;
create policy "media_members_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_owner_or_admin(public.media_workspace_id(name))
  );
