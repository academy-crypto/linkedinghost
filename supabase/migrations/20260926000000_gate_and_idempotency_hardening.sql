-- ============================================================
-- 20260926000000_gate_and_idempotency_hardening.sql
-- Hardening P2-4 e P3-4 (idempotente):
--   1. content_gate_guard (P2-4):
--      - Exige que new.last_gate_result_id esteja preenchido e aponte
--        para um registo em public.content_gate_results do próprio item
--        (content_item_id = new.id) com status = 'approved', fechando o
--        bypass que aceitava qualquer aprovação histórica obsoleta.
--      - Quando o body de um item já pronto/aprovado/agendado é alterado
--        sem fornecer um novo last_gate_result_id, repõe automaticamente
--        status = 'draft' e last_gate_result_id = null (sem bloquear
--        transições válidas nem re-aprovações no mesmo upsert).
--   2. ai_runs_idempotency_idx (P2-4):
--      - Substitui o índice não-único por um índice UNIQUE parcial em
--        public.ai_runs (workspace_id, idempotency_key)
--        WHERE idempotency_key IS NOT NULL, com deduplicação defensiva
--        prévia (sem apagar histórico).
--   3. support_requests (P3-4):
--      - Ativa a policy SELECT admin_can_view_all_requests para
--        public.is_platform_admin() (TO authenticated).
-- ============================================================

-- ------------------------------------------------------------
-- 1. P2-4: Hardening do trigger content_gate_guard
-- ------------------------------------------------------------
create or replace function public.content_gate_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  has_approved boolean;
begin
  -- Se o corpo mudar num item já pronto/aprovado/agendado sem um novo
  -- last_gate_result_id, invalida a aprovação anterior e regressa a draft.
  if tg_op = 'UPDATE'
     and new.body is distinct from old.body
     and old.status in ('ready', 'approved', 'scheduled')
     and new.last_gate_result_id is not distinct from old.last_gate_result_id then
    new.status := 'draft';
    new.last_gate_result_id := null;
  end if;

  if new.status in ('ready', 'approved', 'scheduled', 'published') then
    if new.last_gate_result_id is null then
      raise exception 'content_items: cannot leave draft without an approved last_gate_result_id (RF-03)';
    end if;

    select exists (
      select 1
      from public.content_gate_results r
      where r.id = new.last_gate_result_id
        and r.content_item_id = new.id
        and r.status = 'approved'
    ) into has_approved;

    if not has_approved then
      raise exception 'content_items: last_gate_result_id must reference an approved gate result for this item (RF-03)';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

comment on function public.content_gate_guard() is
  'Garante RF-03: transições para ready/approved/scheduled/published exigem last_gate_result_id aprovado do próprio item, e alterações ao body num item pronto/aprovado/agendado sem novo gate result repõem status=draft e last_gate_result_id=null.';

drop trigger if exists trg_content_gate_guard on public.content_items;
create trigger trg_content_gate_guard
  before insert or update on public.content_items
  for each row
  execute function public.content_gate_guard();

-- ------------------------------------------------------------
-- 2. P2-4: Índice UNIQUE parcial em ai_runs (workspace_id, idempotency_key)
-- ------------------------------------------------------------
-- Deduplicação defensiva: preserva a execução mais relevante (succeeded
-- primeiro, depois mais recente) e limpa idempotency_key nos duplicados
-- históricos para nunca perder registos de auditoria/consumo de tokens.
with ranked as (
  select
    id,
    row_number() over (
      partition by workspace_id, idempotency_key
      order by
        case status when 'succeeded' then 0 else 1 end,
        created_at desc,
        id desc
    ) as rn
  from public.ai_runs
  where idempotency_key is not null
)
update public.ai_runs r
   set idempotency_key = null
  from ranked
 where r.id = ranked.id
   and ranked.rn > 1;

drop index if exists public.ai_runs_idempotency_idx;
create unique index ai_runs_idempotency_idx
  on public.ai_runs (workspace_id, idempotency_key)
  where idempotency_key is not null;

-- ------------------------------------------------------------
-- 3. P3-4: Policy de leitura para platform admins em support_requests
-- ------------------------------------------------------------
drop policy if exists "admin_can_view_all_requests" on public.support_requests;
create policy "admin_can_view_all_requests"
  on public.support_requests
  for select
  to authenticated
  using (public.is_platform_admin());
