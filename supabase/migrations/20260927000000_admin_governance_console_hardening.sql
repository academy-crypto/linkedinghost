-- ============================================================
-- 20260927000000_admin_governance_console_hardening.sql
-- Hardening e governança da Consola de Administração:
--   1. Helper AAL2: public.is_platform_admin_aal2()
--   2. Billing: rejection_reason, requested_by default/trigger,
--      subscriptions.plan check, RLS AAL2, RPC decide_billing_request
--   3. Last-owner protection + sync de workspaces.owner_id
--   4. Cross-workspace RBAC & Invitations com is_platform_admin_aal2()
--   5. RPCs admin_list_workspace_members, admin_list_workspaces_overview,
--      admin_adjust_workspace_quota
--   6. support_requests: colunas admin_notes/resolved_by/resolved_at e RLS AAL2
--   7. platform_settings: tabela singleton + RLS
--   8. Platform admins management RPCs (list/add/remove)
--   9. audit_events: workspace_id nullable, sem INSERT direto por authenticated,
--      select AAL2 e triggers de auditoria em workspace_members e platform_settings
--  10. scheduler_heartbeats: colunas de telemetria e RLS AAL2
-- ============================================================

-- ------------------------------------------------------------
-- 1. Helper AAL2: public.is_platform_admin_aal2()
-- ------------------------------------------------------------
create or replace function public.is_platform_admin_aal2()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.platform_admins
    where user_id = auth.uid()
  )
  and coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal',
    ''
  ) = 'aal2';
$$;

comment on function public.is_platform_admin_aal2() is
  'true apenas para super-admins da plataforma (tabela platform_admins) com sessão MFA verificada (aal2).';

revoke all on function public.is_platform_admin_aal2() from public, anon;
grant execute on function public.is_platform_admin_aal2() to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Billing: billing_requests, subscriptions & decide_billing_request
-- ------------------------------------------------------------
alter table public.billing_requests
  add column if not exists rejection_reason text;

alter table public.billing_requests
  drop constraint if exists billing_requests_rejection_reason_check;
alter table public.billing_requests
  add constraint billing_requests_rejection_reason_check
  check (rejection_reason is null or char_length(rejection_reason) <= 1000);

alter table public.billing_requests
  alter column requested_by set default auth.uid();

create or replace function public.set_billing_request_requested_by()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.requested_by := coalesce(new.requested_by, auth.uid());
  return new;
end;
$$;

drop trigger if exists trg_billing_requests_set_requested_by on public.billing_requests;
create trigger trg_billing_requests_set_requested_by
  before insert on public.billing_requests
  for each row
  execute function public.set_billing_request_requested_by();

-- Expandir CHECK constraint de subscriptions.plan para todos os planos do domínio + legados
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'subscriptions'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\mplan\M'
  loop
    execute format(
      'alter table public.subscriptions drop constraint if exists %I',
      v_conname
    );
  end loop;
end $$;

alter table public.subscriptions
  drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions
  add constraint subscriptions_plan_check
  check (plan in ('free', 'bronze', 'silver', 'gold', 'platinum', 'pro', 'concierge'));

-- Atualizar policies RLS de billing_requests e tabelas financeiras/admin para exigir AAL2
drop policy if exists "billing_requests_select" on public.billing_requests;
create policy "billing_requests_select"
  on public.billing_requests for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin_aal2()
  );

drop policy if exists "billing_requests_update" on public.billing_requests;
create policy "billing_requests_update"
  on public.billing_requests for update to authenticated
  using (public.is_platform_admin_aal2())
  with check (public.is_platform_admin_aal2());

drop policy if exists "subscriptions_select" on public.subscriptions;
create policy "subscriptions_select"
  on public.subscriptions for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin_aal2()
  );

drop policy if exists "credit_transactions_select" on public.credit_transactions;
create policy "credit_transactions_select"
  on public.credit_transactions for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin_aal2()
  );

-- Remover trigger antigo de billing_requests para evitar duplicar audit_events com decide_billing_request
drop trigger if exists trg_audit_billing_request on public.billing_requests;

-- RPC transacional para aprovar/rejeitar billing_requests
create or replace function public.decide_billing_request(
  p_request_id uuid,
  p_status text,
  p_rejection_reason text default null
)
returns public.billing_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.billing_requests;
  v_reason text;
  v_booster_tokens integer := 0;
  v_sub_id uuid;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'invalid decision status: %', coalesce(p_status, '<null>')
      using errcode = '22023';
  end if;

  v_reason := nullif(trim(coalesce(p_rejection_reason, '')), '');
  if p_status = 'rejected' and v_reason is null then
    raise exception 'rejection_reason is required when rejecting a billing request'
      using errcode = '22023';
  end if;

  select * into v_req
  from public.billing_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'billing_request not found'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'billing_request is already %', v_req.status
      using errcode = '22023';
  end if;

  update public.billing_requests
     set status = p_status,
         decided_by = auth.uid(),
         decided_at = now(),
         rejection_reason = case when p_status = 'rejected' then v_reason else null end,
         updated_at = now()
   where id = p_request_id
  returning * into v_req;

  if p_status = 'approved' then
    -- Ativar/atualizar subscrição do workspace
    select id into v_sub_id
    from public.subscriptions
    where workspace_id = v_req.workspace_id
    order by created_at desc
    limit 1;

    if v_sub_id is not null then
      update public.subscriptions
         set plan = v_req.plan,
             status = 'active',
             updated_at = now()
       where id = v_sub_id;
    else
      insert into public.subscriptions (workspace_id, plan, status)
      values (v_req.workspace_id, v_req.plan, 'active');
    end if;

    -- Verificar token booster nas notas (+25.000 / +75.000 / +200.000 tokens)
    v_booster_tokens := case
      when coalesce(v_req.notes, '') ~* '\+200[.,]?000([^0-9]|$)' then 200000
      when coalesce(v_req.notes, '') ~* '\+75[.,]?000([^0-9]|$)' then 75000
      when coalesce(v_req.notes, '') ~* '\+25[.,]?000([^0-9]|$)' then 25000
      else 0
    end;

    if v_booster_tokens > 0 then
      update public.workspaces
         set ai_quota_monthly_tokens = ai_quota_monthly_tokens + v_booster_tokens,
             updated_at = now()
       where id = v_req.workspace_id;
    end if;
  end if;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.workspace_id,
    auth.uid(),
    'billing_request.' || p_status,
    'billing_request',
    v_req.id,
    jsonb_build_object(
      'plan', v_req.plan,
      'billing_cycle', v_req.billing_cycle,
      'amount_kz', v_req.amount_kz,
      'payment_method', v_req.payment_method,
      'payment_ref', v_req.payment_ref,
      'booster_tokens', v_booster_tokens,
      'rejection_reason', v_req.rejection_reason
    )
  );

  return v_req;
end;
$$;

revoke all on function public.decide_billing_request(uuid, text, text) from public, anon;
grant execute on function public.decide_billing_request(uuid, text, text) to authenticated;

-- ------------------------------------------------------------
-- 3. Last-owner protection + sync de workspaces.owner_id
-- ------------------------------------------------------------
create or replace function public.guard_workspace_last_owner()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining_owner uuid;
begin
  -- Só atua quando um owner existente deixa de ser owner deste workspace
  if old.role <> 'owner' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'UPDATE'
     and new.role = 'owner'
     and new.workspace_id = old.workspace_id then
    return new;
  end if;

  -- Se o workspace está a ser apagado (ON DELETE CASCADE), já não existe aqui
  perform 1 from public.workspaces where id = old.workspace_id for update;
  if not found then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  select wm.user_id into v_remaining_owner
  from public.workspace_members wm
  where wm.workspace_id = old.workspace_id
    and wm.role = 'owner'
    and wm.user_id <> old.user_id
  order by wm.created_at asc, wm.user_id asc
  limit 1;

  if v_remaining_owner is null then
    raise exception 'cannot remove or demote the last owner of workspace %', old.workspace_id
      using errcode = '23514';
  end if;

  -- Sincronizar workspaces.owner_id caso o owner removido/despromovido fosse o owner_id
  perform set_config('app.internal_owner_sync', 'on', true);
  update public.workspaces
     set owner_id = v_remaining_owner,
         updated_at = now()
   where id = old.workspace_id
     and owner_id = old.user_id;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists trg_guard_workspace_last_owner on public.workspace_members;
create trigger trg_guard_workspace_last_owner
  before update or delete on public.workspace_members
  for each row
  execute function public.guard_workspace_last_owner();

-- ------------------------------------------------------------
-- 4. Cross-workspace RBAC & Invitations com is_platform_admin_aal2()
-- ------------------------------------------------------------
drop policy if exists "members_select_platform_admin" on public.workspace_members;
create policy "members_select_platform_admin"
  on public.workspace_members for select to authenticated
  using (public.is_platform_admin_aal2());

drop policy if exists "workspace_members_update" on public.workspace_members;
create policy "workspace_members_update"
  on public.workspace_members for update to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin_aal2()
  )
  with check (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin_aal2()
  );

drop policy if exists "owner_or_self_delete_member" on public.workspace_members;
create policy "owner_or_self_delete_member"
  on public.workspace_members for delete to authenticated
  using (
    user_id = auth.uid()
    or public.is_workspace_owner(workspace_id)
    or exists (
      select 1 from public.workspaces w
      where w.id = workspace_id and w.owner_id = auth.uid()
    )
    or public.is_platform_admin_aal2()
  );

drop policy if exists "workspaces_select_platform_admin" on public.workspaces;
create policy "workspaces_select_platform_admin"
  on public.workspaces for select to authenticated
  using (public.is_platform_admin_aal2());

drop policy if exists "workspace_owner_update" on public.workspaces;
create policy "workspace_owner_update"
  on public.workspaces for update to authenticated
  using (
    public.is_workspace_owner_or_admin(id)
    or public.is_platform_admin_aal2()
  )
  with check (
    public.is_workspace_owner_or_admin(id)
    or public.is_platform_admin_aal2()
  );

create or replace function public.protect_workspace_sensitive_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin')
  );
  v_is_platform_admin boolean := coalesce(public.is_platform_admin_aal2(), false);
  v_is_internal_sync boolean := coalesce(current_setting('app.internal_owner_sync', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id then
    if not (v_is_service or v_is_platform_admin or v_is_internal_sync or old.owner_id = auth.uid()) then
      raise exception 'forbidden: only workspace owner, platform admin (aal2), or service_role can change owner_id'
        using errcode = '42501';
    end if;
  end if;

  if new.ai_quota_monthly_tokens is distinct from old.ai_quota_monthly_tokens
     or new.ai_quota_used_tokens is distinct from old.ai_quota_used_tokens then
    if not (v_is_service or v_is_platform_admin) then
      raise exception 'forbidden: only platform admin (aal2) or service_role can change ai_quota columns'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop policy if exists "workspace_invitations_select" on public.workspace_invitations;
create policy "workspace_invitations_select"
  on public.workspace_invitations
  for select
  to authenticated
  using (
    public.is_workspace_member(workspace_id)
    or email = public.current_request_email()
    or public.is_platform_admin_aal2()
  );

create or replace function public.invite_workspace_member(
  p_workspace_id uuid,
  p_email text,
  p_role text default 'member'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(trim(p_email));
  v_user_id uuid;
  v_member public.workspace_members;
  v_invitation public.workspace_invitations;
begin
  if auth.uid() is null then
    raise exception 'invite_workspace_member requer sessão autenticada' using errcode = '28000';
  end if;

  if not (public.is_workspace_owner_or_admin(p_workspace_id) or public.is_platform_admin_aal2()) then
    raise exception 'sem permissão para convidar membros neste workspace' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'member') then
    raise exception 'papel inválido para convite: %', p_role using errcode = '22023';
  end if;

  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'email inválido' using errcode = '22023';
  end if;

  select id into v_user_id from auth.users where lower(email) = v_email limit 1;

  if v_user_id is not null then
    if exists (
      select 1 from public.workspace_members
      where workspace_id = p_workspace_id and user_id = v_user_id
    ) then
      raise exception 'este utilizador já é membro do workspace' using errcode = '23505';
    end if;

    insert into public.workspace_members (workspace_id, user_id, role, created_at)
    values (p_workspace_id, v_user_id, p_role, now())
    returning * into v_member;

    update public.workspace_invitations
       set status = 'accepted', updated_at = now()
     where workspace_id = p_workspace_id and email = v_email and status = 'pending';

    return jsonb_build_object(
      'status', 'added',
      'member', to_jsonb(v_member)
    );
  end if;

  insert into public.workspace_invitations (workspace_id, email, role, invited_by)
  values (p_workspace_id, v_email, p_role, auth.uid())
  on conflict (workspace_id, email) where status = 'pending'
  do update set role = excluded.role, updated_at = now()
  returning * into v_invitation;

  return jsonb_build_object(
    'status', 'pending',
    'invitation', to_jsonb(v_invitation)
  );
end;
$$;

revoke all on function public.invite_workspace_member(uuid, text, text) from public, anon;
grant execute on function public.invite_workspace_member(uuid, text, text) to authenticated;

create or replace function public.revoke_workspace_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_id uuid;
begin
  select workspace_id into v_workspace_id
  from public.workspace_invitations
  where id = p_invitation_id and status = 'pending';

  if v_workspace_id is null then
    raise exception 'convite não encontrado ou já resolvido' using errcode = 'P0002';
  end if;

  if not (public.is_workspace_owner_or_admin(v_workspace_id) or public.is_platform_admin_aal2()) then
    raise exception 'sem permissão para revogar este convite' using errcode = '42501';
  end if;

  update public.workspace_invitations
     set status = 'revoked', updated_at = now()
   where id = p_invitation_id;
end;
$$;

revoke all on function public.revoke_workspace_invitation(uuid) from public, anon;
grant execute on function public.revoke_workspace_invitation(uuid) to authenticated;

-- ------------------------------------------------------------
-- 5. RPCs de governança: membros, overview de workspaces e ajuste de quota
-- ------------------------------------------------------------
drop function if exists public.admin_list_workspace_members(uuid);
create function public.admin_list_workspace_members(p_workspace_id uuid)
returns table (
  workspace_id uuid,
  user_id uuid,
  role text,
  email text,
  full_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.is_platform_admin_aal2() or public.is_workspace_owner(p_workspace_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select
    wm.workspace_id,
    wm.user_id,
    wm.role::text,
    u.email::text,
    nullif(
      trim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')),
      ''
    )::text as full_name,
    wm.created_at
  from public.workspace_members wm
  left join auth.users u on u.id = wm.user_id
  where wm.workspace_id = p_workspace_id
  order by
    case wm.role when 'owner' then 0 when 'admin' then 1 else 2 end,
    wm.created_at asc;
end;
$$;

revoke all on function public.admin_list_workspace_members(uuid) from public, anon;
grant execute on function public.admin_list_workspace_members(uuid) to authenticated;

drop function if exists public.admin_list_workspaces_overview();
create function public.admin_list_workspaces_overview()
returns table (
  id uuid,
  name text,
  persona text,
  owner_id uuid,
  ai_quota_monthly_tokens integer,
  ai_quota_used_tokens integer,
  created_at timestamptz,
  active_plan text,
  member_count integer,
  pending_billing_count integer,
  credit_balance integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  return query
  select
    w.id,
    w.name::text,
    w.persona::text,
    w.owner_id,
    w.ai_quota_monthly_tokens::integer,
    w.ai_quota_used_tokens::integer,
    w.created_at,
    plan_info.effective_plan::text as active_plan,
    coalesce(mem.cnt, 0)::integer as member_count,
    coalesce(bill.cnt, 0)::integer as pending_billing_count,
    greatest(
      0,
      (
        case plan_info.effective_plan
          when 'bronze' then 50
          when 'silver' then 200
          when 'gold' then 500
          when 'platinum' then 999999
          else 10
        end
      ) + coalesce(cred.tx_sum, 0)
    )::integer as credit_balance
  from public.workspaces w
  cross join lateral (
    select coalesce(
      (
        select br.plan
        from public.billing_requests br
        where br.workspace_id = w.id
          and br.status = 'approved'
        order by coalesce(br.decided_at, br.created_at) desc
        limit 1
      ),
      (
        select s.plan
        from public.subscriptions s
        where s.workspace_id = w.id
          and s.status = 'active'
        order by s.created_at desc
        limit 1
      ),
      'free'
    ) as effective_plan
  ) plan_info
  left join lateral (
    select count(*)::integer as cnt
    from public.workspace_members wm
    where wm.workspace_id = w.id
  ) mem on true
  left join lateral (
    select count(*)::integer as cnt
    from public.billing_requests br
    where br.workspace_id = w.id
      and br.status = 'pending'
  ) bill on true
  left join lateral (
    select coalesce(sum(ct.amount), 0)::integer as tx_sum
    from public.credit_transactions ct
    where ct.workspace_id = w.id
  ) cred on true
  order by w.created_at desc;
end;
$$;

revoke all on function public.admin_list_workspaces_overview() from public, anon;
grant execute on function public.admin_list_workspaces_overview() to authenticated;

create or replace function public.admin_adjust_workspace_quota(
  p_workspace_id uuid,
  p_monthly_tokens integer default null,
  p_credit_delta integer default 0,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reason text;
  v_ws public.workspaces;
  v_active_plan text := 'free';
  v_plan_credits integer := 10;
  v_total_transactions integer := 0;
  v_current_balance integer := 0;
  v_balance_after integer := 0;
  v_new_monthly integer;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'reason is required' using errcode = '22023';
  end if;

  select * into v_ws
  from public.workspaces
  where id = p_workspace_id
  for update;

  if not found then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;

  v_new_monthly := v_ws.ai_quota_monthly_tokens;
  if p_monthly_tokens is not null then
    if p_monthly_tokens < 0 then
      raise exception 'monthly_tokens must be >= 0' using errcode = '22023';
    end if;

    update public.workspaces
       set ai_quota_monthly_tokens = p_monthly_tokens,
           updated_at = now()
     where id = p_workspace_id;

    v_new_monthly := p_monthly_tokens;
  end if;

  if coalesce(p_credit_delta, 0) <> 0 then
    perform pg_advisory_xact_lock(hashtext('credit_balance_' || p_workspace_id::text));

    select plan into v_active_plan
    from public.billing_requests
    where workspace_id = p_workspace_id
      and status = 'approved'
    order by coalesce(decided_at, created_at) desc
    limit 1;

    if v_active_plan is null then
      select plan into v_active_plan
      from public.subscriptions
      where workspace_id = p_workspace_id
        and status = 'active'
      order by created_at desc
      limit 1;
    end if;

    if v_active_plan is null then
      v_active_plan := 'free';
    end if;

    case v_active_plan
      when 'bronze' then v_plan_credits := 50;
      when 'silver' then v_plan_credits := 200;
      when 'gold' then v_plan_credits := 500;
      when 'platinum' then v_plan_credits := 999999;
      else v_plan_credits := 10;
    end case;

    select coalesce(sum(amount), 0)::integer into v_total_transactions
    from public.credit_transactions
    where workspace_id = p_workspace_id;

    v_current_balance := v_plan_credits + v_total_transactions;
    v_balance_after := v_current_balance + p_credit_delta;

    if v_balance_after < 0 then
      raise exception 'credit balance cannot become negative (current: %, delta: %)',
        v_current_balance, p_credit_delta
        using errcode = '22023';
    end if;

    insert into public.credit_transactions (
      workspace_id,
      user_id,
      amount,
      balance_after,
      reason,
      created_at
    ) values (
      p_workspace_id,
      auth.uid(),
      p_credit_delta,
      v_balance_after,
      left(v_reason, 255),
      now()
    );
  end if;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    p_workspace_id,
    auth.uid(),
    'workspace.quota_adjusted',
    'workspace',
    p_workspace_id,
    jsonb_build_object(
      'previous_monthly_tokens', v_ws.ai_quota_monthly_tokens,
      'monthly_tokens', v_new_monthly,
      'credit_delta', coalesce(p_credit_delta, 0),
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'ai_quota_monthly_tokens', v_new_monthly,
    'credit_delta', coalesce(p_credit_delta, 0)
  );
end;
$$;

revoke all on function public.admin_adjust_workspace_quota(uuid, integer, integer, text) from public, anon;
grant execute on function public.admin_adjust_workspace_quota(uuid, integer, integer, text) to authenticated;

-- ------------------------------------------------------------
-- 6. support_requests: colunas de triagem e RLS AAL2
-- ------------------------------------------------------------
alter table public.support_requests
  add column if not exists admin_notes text,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists resolved_at timestamptz;

drop policy if exists "admin_can_view_all_requests" on public.support_requests;
create policy "admin_can_view_all_requests"
  on public.support_requests
  for select
  to authenticated
  using (public.is_platform_admin_aal2());

drop policy if exists "admin_can_update_all_requests" on public.support_requests;
create policy "admin_can_update_all_requests"
  on public.support_requests
  for update
  to authenticated
  using (public.is_platform_admin_aal2())
  with check (public.is_platform_admin_aal2());

-- ------------------------------------------------------------
-- 7. platform_settings: tabela singleton de configuração global
-- ------------------------------------------------------------
create table if not exists public.platform_settings (
  id integer primary key default 1 check (id = 1),
  default_monthly_tokens integer not null default 100000 check (default_monthly_tokens >= 0),
  enabled_payment_methods text[] not null
    default array['transferencia', 'multicaixa_express', 'unitel_money', 'referencia']
    check (enabled_payment_methods <@ array['transferencia', 'multicaixa_express', 'unitel_money', 'referencia']::text[]),
  annual_discount_pct integer not null default 20 check (annual_discount_pct between 0 and 100),
  maintenance_mode boolean not null default false,
  maintenance_message text not null default '',
  publish_batch_size integer not null default 25 check (publish_batch_size between 1 and 500),
  publish_max_attempts integer not null default 5 check (publish_max_attempts between 1 and 20),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.platform_settings enable row level security;

drop policy if exists "platform_settings_select" on public.platform_settings;
create policy "platform_settings_select"
  on public.platform_settings for select to authenticated
  using (true);

drop policy if exists "platform_settings_update" on public.platform_settings;
create policy "platform_settings_update"
  on public.platform_settings for update to authenticated
  using (public.is_platform_admin_aal2())
  with check (public.is_platform_admin_aal2());

drop policy if exists "platform_settings_service_role_all" on public.platform_settings;
create policy "platform_settings_service_role_all"
  on public.platform_settings for all to service_role
  using (true)
  with check (true);

-- ------------------------------------------------------------
-- 8. Platform admins management RPCs
-- ------------------------------------------------------------
drop function if exists public.admin_list_platform_admins();
create function public.admin_list_platform_admins()
returns table (
  user_id uuid,
  email text,
  full_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  return query
  select
    pa.user_id,
    u.email::text,
    nullif(
      trim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')),
      ''
    )::text as full_name,
    pa.created_at
  from public.platform_admins pa
  left join auth.users u on u.id = pa.user_id
  order by pa.created_at asc;
end;
$$;

revoke all on function public.admin_list_platform_admins() from public, anon;
grant execute on function public.admin_list_platform_admins() to authenticated;

create or replace function public.admin_add_platform_admin(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
  v_real_email text;
  v_full_name text;
  v_created_at timestamptz;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  if v_email = '' then
    raise exception 'email is required' using errcode = '22023';
  end if;

  select
    u.id,
    u.email::text,
    nullif(
      trim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')),
      ''
    )::text
  into v_user_id, v_real_email, v_full_name
  from auth.users u
  where lower(u.email) = v_email
  limit 1;

  if v_user_id is null then
    raise exception 'user not found for email: %', v_email using errcode = 'P0002';
  end if;

  insert into public.platform_admins (user_id)
  values (v_user_id)
  on conflict (user_id) do nothing;

  select pa.created_at into v_created_at
  from public.platform_admins pa
  where pa.user_id = v_user_id;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    null,
    auth.uid(),
    'platform_admin.added',
    'platform_admin',
    v_user_id,
    jsonb_build_object('email', v_real_email)
  );

  return jsonb_build_object(
    'user_id', v_user_id,
    'email', v_real_email,
    'full_name', v_full_name,
    'created_at', v_created_at
  );
end;
$$;

revoke all on function public.admin_add_platform_admin(text) from public, anon;
grant execute on function public.admin_add_platform_admin(text) to authenticated;

create or replace function public.admin_remove_platform_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining integer;
  v_target_email text;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'cannot remove yourself as platform admin' using errcode = '22023';
  end if;

  perform 1 from public.platform_admins where user_id = p_user_id for update;
  if not found then
    raise exception 'platform admin not found' using errcode = 'P0002';
  end if;

  select count(*)::integer into v_remaining
  from public.platform_admins
  where user_id <> p_user_id;

  if v_remaining < 1 then
    raise exception 'cannot remove the last platform admin' using errcode = '23514';
  end if;

  select u.email::text into v_target_email
  from auth.users u
  where u.id = p_user_id;

  delete from public.platform_admins where user_id = p_user_id;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    null,
    auth.uid(),
    'platform_admin.removed',
    'platform_admin',
    p_user_id,
    jsonb_build_object('email', v_target_email)
  );
end;
$$;

revoke all on function public.admin_remove_platform_admin(uuid) from public, anon;
grant execute on function public.admin_remove_platform_admin(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9. audit_events: endurecimento e triggers automáticos
-- ------------------------------------------------------------
alter table public.audit_events
  alter column workspace_id drop not null;

drop policy if exists "audit_events_insert" on public.audit_events;

drop policy if exists "audit_events_select" on public.audit_events;
create policy "audit_events_select"
  on public.audit_events for select to authenticated
  using (
    (workspace_id is not null and public.is_workspace_owner(workspace_id))
    or public.is_platform_admin_aal2()
  );

create or replace function public.log_workspace_member_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_events (
      workspace_id,
      actor_id,
      action,
      resource_type,
      resource_id,
      metadata
    ) values (
      new.workspace_id,
      auth.uid(),
      'workspace_member.added',
      'workspace_member',
      new.user_id,
      jsonb_build_object('role', new.role)
    );
    return new;
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      insert into public.audit_events (
        workspace_id,
        actor_id,
        action,
        resource_type,
        resource_id,
        metadata
      ) values (
        new.workspace_id,
        auth.uid(),
        'workspace_member.role_changed',
        'workspace_member',
        new.user_id,
        jsonb_build_object('old_role', old.role, 'new_role', new.role)
      );
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    -- Ignorar em cascata de remoção do próprio workspace
    if not exists (select 1 from public.workspaces where id = old.workspace_id) then
      return old;
    end if;

    insert into public.audit_events (
      workspace_id,
      actor_id,
      action,
      resource_type,
      resource_id,
      metadata
    ) values (
      old.workspace_id,
      auth.uid(),
      'workspace_member.removed',
      'workspace_member',
      old.user_id,
      jsonb_build_object('role', old.role)
    );
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_audit_workspace_members on public.workspace_members;
create trigger trg_audit_workspace_members
  after insert or update or delete on public.workspace_members
  for each row
  execute function public.log_workspace_member_audit();

create or replace function public.log_platform_settings_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    null,
    coalesce(new.updated_by, auth.uid()),
    'platform_settings.updated',
    'platform_settings',
    null,
    jsonb_build_object(
      'default_monthly_tokens', new.default_monthly_tokens,
      'enabled_payment_methods', new.enabled_payment_methods,
      'annual_discount_pct', new.annual_discount_pct,
      'maintenance_mode', new.maintenance_mode,
      'publish_batch_size', new.publish_batch_size,
      'publish_max_attempts', new.publish_max_attempts
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_audit_platform_settings on public.platform_settings;
create trigger trg_audit_platform_settings
  after update on public.platform_settings
  for each row
  execute function public.log_platform_settings_audit();

-- ------------------------------------------------------------
-- 10. scheduler_heartbeats: colunas de telemetria e RLS AAL2
-- ------------------------------------------------------------
alter table public.scheduler_heartbeats
  alter column last_ok_at set default now();

alter table public.scheduler_heartbeats
  add column if not exists last_tick_at timestamptz,
  add column if not exists claimed_count integer not null default 0 check (claimed_count >= 0),
  add column if not exists published_count integer not null default 0 check (published_count >= 0),
  add column if not exists failed_count integer not null default 0 check (failed_count >= 0),
  add column if not exists error text;

drop policy if exists "scheduler_heartbeats_select_platform_admin" on public.scheduler_heartbeats;
create policy "scheduler_heartbeats_select_platform_admin"
  on public.scheduler_heartbeats for select to authenticated
  using (public.is_platform_admin_aal2());
