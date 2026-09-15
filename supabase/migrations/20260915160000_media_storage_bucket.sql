-- ============================================================
-- MEDIA-01 / Bloco 2 (decisão 0.1 de 15/09): bucket real de media no
-- Supabase Storage. Upload do desktop → storage → `remote_url` do
-- media_item. Convenção de caminho: <workspace_id>/<media_item_id>.<ext>
-- — o 1º segmento define o escopo de RLS (workspace, não "pasta do
-- utilizador": a media é do workspace).
--
-- 1) Função auxiliar: workspace embutido no caminho (NULL se não for
--    uuid válido — protege o cast em caminhos alheios).
-- 2) Bucket privada, 10 MiB, só os MIME da decisão 0.3.
-- 3) Políticas:
--    - permissivas (4): membros do workspace da pasta podem ler/gravar/
--      substituir/apagar. Isto ALARGA o acesso a objetos de outros
--      membros (galeria partilhada) — propósito do produto.
--    - RESTRICTIVA (1): para bucket 'media', só um membro da workspace do
--      1º segmento faz qualquer coisa. Sem esta, as políticas default do
--      Supabase (owner = auth.uid(), permissivas, OR) deixariam um
--      não-membro INSERIR lixo dentro da pasta de outra workspace.
--      Para bucket <> 'media' a expressão é true → zero impacto no resto.
--    service_role tem BYPASSRLS — Edge Functions/integridade não afetadas.
-- ============================================================

create or replace function public.media_workspace_id(object_name text)
returns uuid
language sql
immutable
as $$
  select case
    when (storage.foldername(object_name))[1]
         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(object_name))[1])::uuid
    else null
  end
$$;

-- 1) Bucket (privada). Idempotente: update in-place se já existir.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  false,
  10485760, -- 10 MiB — decisão 0.3 de 15/09
  array['image/png','image/jpeg','image/webp','image/gif','application/pdf']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) Permissivas: membros da workspace da pasta.
drop policy if exists "media_members_select" on storage.objects;
create policy "media_members_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_member(public.media_workspace_id(name))
  );

drop policy if exists "media_members_insert" on storage.objects;
create policy "media_members_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_member(public.media_workspace_id(name))
  );

drop policy if exists "media_members_update" on storage.objects;
create policy "media_members_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_member(public.media_workspace_id(name))
  )
  with check (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_member(public.media_workspace_id(name))
  );

drop policy if exists "media_members_delete" on storage.objects;
create policy "media_members_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'media'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_member(public.media_workspace_id(name))
  );

-- 3) RESTRICTIVA global: fecha a brecha das políticas default owner-based
--    para a bucket 'media' (e só para ela).
drop policy if exists "media_objects_workspace_scoped" on storage.objects;
create policy "media_objects_workspace_scoped"
  on storage.objects as restrictive
  for all
  to authenticated
  using (
    bucket_id <> 'media'
    or (
      public.media_workspace_id(name) is not null
      and public.is_workspace_member(public.media_workspace_id(name))
    )
  )
  with check (
    bucket_id <> 'media'
    or (
      public.media_workspace_id(name) is not null
      and public.is_workspace_member(public.media_workspace_id(name))
    )
  );

comment on function public.media_workspace_id(text) is
  'MEDIA-01: workspace extraída do 1º segmento do caminho de storage ("media/<ws>/<item>.<ext>").';
