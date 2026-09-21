-- ============================================================
-- 20260921000002_workspace_members_welcomed_at.sql
-- Adicionar coluna welcomed_at para detectar primeiro login por workspace.
-- ============================================================

-- 1. Adicionar coluna welcomed_at
alter table public.workspace_members
  add column if not exists welcomed_at timestamptz;

-- 2. Backfill: quem já existe hoje NÃO deve ver o tour de boas-vindas
--    no dia em que isto for para produção.
update public.workspace_members set welcomed_at = now() where welcomed_at is null;

-- 3. Função RPC para marcar como welcomed (security definer, apenas welcomed_at)
create or replace function public.mark_welcomed(p_workspace_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.workspace_members
     set welcomed_at = now()
   where workspace_id = p_workspace_id
     and user_id = auth.uid()
     and welcomed_at is null;
$$;

revoke all on function public.mark_welcomed(uuid) from public, anon;
grant execute on function public.mark_welcomed(uuid) to authenticated;

-- 4. Trigger: ao inserir membro novo (owner ou convidado), gravar welcome notification
--    Cobre donos e convidados de uma vez.
create or replace function public.notify_new_member_welcome()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_name text;
begin
  -- Só notificar se o membro ainda não tiver sido welcomed
  if new.welcomed_at is null then
    begin
      select name into v_workspace_name from public.workspaces where id = new.workspace_id;

      insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
      values (
        new.user_id,
        new.workspace_id,
        'welcome',
        'Bem-vindo ao Ghost Profile',
        case
          when v_workspace_name is null then
            'Bem-vindo à plataforma. Explora o Banco de Histórias, gera o teu primeiro rascunho com o Concierge, e configura o teu perfil no Sidebar.'
          else
            format('Bem-vindo ao workspace "%s". Explora o Banco de Histórias, gera o teu primeiro rascunho com o Concierge, e configura o teu perfil no Sidebar.', v_workspace_name)
        end,
        'concierge'
      );
    exception when others then
      raise warning 'notify_new_member_welcome falhou: %', sqlerrm;
    end;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_new_member_welcome on public.workspace_members;
create trigger trg_new_member_welcome
  after insert on public.workspace_members
  for each row execute function public.notify_new_member_welcome();
