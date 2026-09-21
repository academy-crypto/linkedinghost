-- ============================================================
-- 20260921000001_billing_request_notification.sql
-- Triggers para notificar admins e solicitantes sobre mudanças de estado
-- de pedidos de billing.
-- ============================================================

-- ============================================================
-- 1. Adicionar coluna requested_by em billing_requests (se não existir)
-- ============================================================
alter table public.billing_requests
  add column if not exists requested_by uuid references auth.users (id) on delete set null;

-- ============================================================
-- 2. Trigger: Ao inserir billing_request 'pending', notificar platform admins
-- ============================================================
create or replace function public.notify_billing_request_submitted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_name text;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  begin
    select name into v_workspace_name from public.workspaces where id = new.workspace_id;

    insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
    select
      pa.user_id,
      new.workspace_id,
      'billing_request_submitted',
      'Novo pedido de pagamento pendente',
      format('%s submeteu um pedido do plano %s (%s Kz). Ref: %s',
             coalesce(v_workspace_name, 'Um workspace'), new.plan, new.amount_kz, new.payment_ref),
      'admin'
    from public.platform_admins pa;
  exception when others then
    raise warning 'notify_billing_request_submitted falhou: %', sqlerrm;
  end;

  return new;
end;
$$;

drop trigger if exists trg_billing_request_notify on public.billing_requests;
create trigger trg_billing_request_notify
  after insert on public.billing_requests
  for each row execute function public.notify_billing_request_submitted();

-- ============================================================
-- 3. Trigger: Ao decidir billing_request (approved/rejected), notificar solicitante
-- ============================================================
create or replace function public.notify_billing_request_decided()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'pending'
     and new.status in ('approved', 'rejected')
     and new.requested_by is not null then
    begin
      insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
      values (
        new.requested_by,
        new.workspace_id,
        'billing_request_decided',
        case new.status when 'approved' then 'Pedido de pagamento aprovado'
                        else 'Pedido de pagamento rejeitado' end,
        format('O teu pedido do plano %s (%s Kz) foi %s.',
               new.plan, new.amount_kz,
               case new.status when 'approved' then 'aprovado' else 'rejeitado' end),
        'billing'
      );
    exception when others then
      raise warning 'notify_billing_request_decided falhou: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_billing_request_decided_notify on public.billing_requests;
create trigger trg_billing_request_decided_notify
  after update of status on public.billing_requests
  for each row execute function public.notify_billing_request_decided();
