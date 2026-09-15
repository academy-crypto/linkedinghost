-- ============================================================
-- MEDIA-02 (auditoria 2026-09-15): o client deixou de sincronizar
-- `local_path` com conteúdo. Versões até 49d28d2 guardavam nesta coluna
-- o prefixo (200 chars) do data URL do ficheiro — isto é, até ~133 bytes
-- REAIS do ficheiro (IBAN/senhas em comprovativos pequenos, demonstrado
-- em runtime) viajavam para o Postgres como "metadado".
--
-- 1) DEFAULT 'pending': os payloads novos omitem a coluna; o insert tem
--    de a preencher (NOT NULL sem default rebentava com o flush).
-- 2) Limpeza: qualquer linha histórica com prefixo de data URL é um
--    fragmento de conteúdo — apaga-se para o placeholder. Irrecuperável
--    por desenho: o ficheiro completo nunca foi armazenado.
-- ============================================================

alter table public.media_items
  alter column local_path set default 'pending';

update public.media_items
   set local_path = 'pending'
 where local_path like 'data:%';

-- Comentar o estado real da coluna para quem lê o schema:
comment on column public.media_items.local_path is
  'MEDIA-02: placeholder local ("pending"), sem conteúdo de ficheiro. O caminho de verdade do asset é remote_url (MEDIA-01: upload p/ Supabase Storage, decidido 15/09).';
