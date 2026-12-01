-- ============================================================
-- 20260928000000_billing_notifications_and_webhook.sql
-- Mensagens personalizadas por operação nas notificações de faturação
-- (in-app em `user_notifications`) e despacho seguro por webhook
-- (`pg_net` -> Edge Function `notify-billing` via Brevo/Resend).
-- ============================================================

-- 1. Helper: descrição legível da operação (plano/ciclo e/ou booster)
create or replace function public.format_billing_operation(
  p_plan text,
  p_billing_cycle text,
  p_notes text default null
)
returns text
language plpgsql
immutable
as $$
declare
  v_plan_code text := lower(trim(coalesce(p_plan, '')));
  v_plan_label text;
  v_cycle_label text;
  v_booster text := null;
  v_notes text := coalesce(p_notes, '');
begin
  v_plan_label := case v_plan_code
    when 'free' then 'Gratuito'
    when 'bronze' then 'Bronze'
    when 'silver' then 'Silver'
    when 'gold' then 'Gold'
    when 'platinum' then 'Platinum'
    else initcap(nullif(v_plan_code, ''))
  end;

  v_cycle_label := case lower(trim(coalesce(p_billing_cycle, 'monthly')))
    when 'annual' then 'Anual'
    else 'Mensal'
  end;

  if v_notes ~* '(\+200[.,]?000([^0-9]|$)|pack\s*master)' then
    v_booster := 'Pack Master (+200.000 tokens)';
  elsif v_notes ~* '(\+75[.,]?000([^0-9]|$)|pack\s*pro)' then
    v_booster := 'Pack Pro (+75.000 tokens)';
  elsif v_notes ~* '(\+25[.,]?000([^0-9]|$)|pack\s*mini)' then
    v_booster := 'Pack Mini (+25.000 tokens)';
  elsif v_notes ~* 'booster' then
    v_booster := 'Recarga de tokens';
  end if;

  if v_plan_code = 'free' and v_booster is not null then
    return 'Recarga ' || v_booster;
  end if;

  if v_booster is not null then
    return format('Plano %s (%s) + %s', coalesce(v_plan_label, 'Selecionado'), v_cycle_label, v_booster);
  end if;

  return format('Plano %s (%s)', coalesce(v_plan_label, 'Selecionado'), v_cycle_label);
end;
$$;

-- 2. Helper: formatação de Kwanzas independente de locale (ex: 15 000 Kz)
create or replace function public.format_kz_amount(p_amount numeric)
returns text
language sql
immutable
as $$
  select trim(replace(to_char(coalesce(round(p_amount), 0), 'FM999,999,999,990'), ',', ' ')) || ' Kz';
$$;

-- 3. Helper: método de pagamento em português legível
create or replace function public.format_payment_method_pt(p_method text)
returns text
language sql
immutable
as $$
  select case lower(trim(coalesce(p_method, '')))
    when 'transferencia' then 'Transferência Bancária (IBAN)'
    when 'multicaixa_express' then 'Multicaixa Express'
    when 'unitel_money' then 'UNITEL Money'
    when 'referencia' then 'Pagamento por Referência'
    else coalesce(nullif(trim(p_method), ''), 'Pagamento')
  end;
$$;

-- 4. Despacho fail-closed do webhook para `notify-billing` via pg_net + Vault
-- Nunca aborta a transação de faturação nem expõe segredos em logs.
create or replace function public.dispatch_billing_webhook(
  p_event_type text,
  p_record jsonb,
  p_old_record jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, vault, net, pg_temp
as $$
declare
  v_has_net boolean := false;
  v_has_vault_fn boolean := false;
  v_url text;
  v_secret text;
  v_request_id bigint;
  v_headers jsonb;
  v_body jsonb;
begin
  select exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net'
      and p.proname = 'http_post'
  ) into v_has_net;

  if not v_has_net then
    return null;
  end if;

  select exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'get_vault_secret'
  ) into v_has_vault_fn;

  if not v_has_vault_fn then
    return null;
  end if;

  begin
    v_url := nullif(trim(public.get_vault_secret('billing_notify_function_url')), '');
    if v_url is null then
      v_url := nullif(trim(public.get_vault_secret('publish_cron_function_url')), '');
    end if;
    if v_url is null then
      v_url := nullif(trim(current_setting('app.settings.supabase_url', true)), '');
    end if;

    if v_url is null then
      raise warning 'dispatch_billing_webhook: URL do Supabase não configurado no Vault — e-mail de faturação não enviado';
      return null;
    end if;

    v_secret := public.get_vault_secret('billing_notify_webhook_secret');
    if v_secret is null
       or length(v_secret) < 32
       or v_secret like 'PREENCHER%' then
      raise warning 'dispatch_billing_webhook: billing_notify_webhook_secret ausente ou curto no Vault — e-mail de faturação não enviado';
      return null;
    end if;

    v_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    );
    v_body := jsonb_build_object(
      'type', p_event_type,
      'table', 'billing_requests',
      'schema', 'public',
      'record', p_record,
      'old_record', p_old_record
    );

    execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 15000)'
      into v_request_id
      using (rtrim(v_url, '/') || '/functions/v1/notify-billing'), v_headers, v_body;

    return v_request_id;
  exception when others then
    raise warning 'dispatch_billing_webhook falhou (%): %', p_event_type, sqlerrm;
    return null;
  end;
end;
$$;

revoke all on function public.dispatch_billing_webhook(text, jsonb, jsonb) from public, anon, authenticated;

-- 5. Trigger de submissão: notificação in-app personalizada para admins + webhook
create or replace function public.notify_billing_request_submitted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_name text;
  v_op text;
  v_amount_fmt text;
  v_method text;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  begin
    select name into v_workspace_name from public.workspaces where id = new.workspace_id;
    v_op := public.format_billing_operation(new.plan, new.billing_cycle, new.notes);
    v_amount_fmt := public.format_kz_amount(new.amount_kz);
    v_method := public.format_payment_method_pt(new.payment_method);

    insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
    select
      pa.user_id,
      new.workspace_id,
      'billing_request_submitted',
      format('Novo pedido pendente: %s', v_op),
      format('%s submeteu %s (%s via %s · Ref. %s).',
             coalesce(v_workspace_name, 'Um workspace'),
             v_op,
             v_amount_fmt,
             v_method,
             new.payment_ref),
      'admin'
    from public.platform_admins pa;
  exception when others then
    raise warning 'notify_billing_request_submitted falhou: %', sqlerrm;
  end;

  perform public.dispatch_billing_webhook('INSERT', to_jsonb(new), null);
  return new;
end;
$$;

drop trigger if exists trg_billing_request_notify on public.billing_requests;
create trigger trg_billing_request_notify
  after insert on public.billing_requests
  for each row execute function public.notify_billing_request_submitted();

-- 6. Trigger de decisão: notificação in-app personalizada com motivo real + webhook
create or replace function public.notify_billing_request_decided()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_name text;
  v_op text;
  v_amount_fmt text;
  v_reason text;
  v_has_booster boolean;
  v_title text;
  v_body text;
begin
  if old.status = 'pending'
     and new.status in ('approved', 'rejected') then
    if new.requested_by is not null then
      begin
        select name into v_workspace_name from public.workspaces where id = new.workspace_id;
        v_op := public.format_billing_operation(new.plan, new.billing_cycle, new.notes);
        v_amount_fmt := public.format_kz_amount(new.amount_kz);
        v_reason := nullif(trim(coalesce(new.rejection_reason, '')), '');
        v_has_booster := coalesce(new.notes, '') ~* '(\+(25|75|200)[.,]?000([^0-9]|$)|pack\s*(mini|pro|master)|booster)';

        if new.status = 'approved' then
          v_title := format('%s aprovado', v_op);
          if lower(trim(coalesce(new.plan, ''))) = 'free' and v_has_booster then
            v_body := format(
              'O teu pedido de %s (%s · Ref. %s) foi aprovado e os tokens já foram creditados no workspace %s.',
              v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
            );
          elsif v_has_booster then
            v_body := format(
              'O teu pedido de %s (%s · Ref. %s) foi aprovado. O plano está ativo e os tokens extra já foram creditados no workspace %s.',
              v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
            );
          else
            v_body := format(
              'O teu pedido de %s (%s · Ref. %s) foi aprovado e já está ativo no workspace %s.',
              v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
            );
          end if;
        else
          v_title := format('%s rejeitado', v_op);
          v_body := format(
            'O teu pedido de %s (%s · Ref. %s) foi rejeitado. Motivo: %s',
            v_op,
            v_amount_fmt,
            new.payment_ref,
            coalesce(v_reason, 'Não especificado pela equipa de faturação.')
          );
        end if;

        insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
        values (
          new.requested_by,
          new.workspace_id,
          'billing_request_decided',
          v_title,
          v_body,
          'billing'
        );
      exception when others then
        raise warning 'notify_billing_request_decided falhou: %', sqlerrm;
      end;
    end if;

    perform public.dispatch_billing_webhook('UPDATE', to_jsonb(new), to_jsonb(old));
  end if;

  return new;
end;
$$;

drop trigger if exists trg_billing_request_decided_notify on public.billing_requests;
create trigger trg_billing_request_decided_notify
  after update of status on public.billing_requests
  for each row execute function public.notify_billing_request_decided();
