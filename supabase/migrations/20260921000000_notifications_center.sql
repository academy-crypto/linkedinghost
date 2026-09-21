-- ============================================================
-- 20260921000000_notifications_center.sql
-- Central de notificações in-app: cada notificação pertence a UM
-- utilizador (user_id), nunca a um workspace inteiro.
-- ============================================================

create table public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  type text not null
    check (type in ('welcome', 'billing_request_submitted', 'billing_request_decided')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 2000),
  link_page text, -- ex.: 'admin', 'billing': a página a abrir ao clicar
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index user_notifications_user_idx on public.user_notifications (user_id, read_at, created_at desc);

alter table public.user_notifications enable row level security;

-- Cada utilizador só vê e só marca como lidas as SUAS notificações.
create policy "user_notifications_select"
  on public.user_notifications for select to authenticated
  using (user_id = auth.uid());

create policy "user_notifications_update_own"
  on public.user_notifications for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- RLS decide QUAIS linhas, não QUAIS colunas. O "with check" acima não
-- impede alterar title/body da própria notificação. Isso faz-se com
-- privilégios por coluna: o cliente só pode escrever read_at.
revoke update on public.user_notifications from authenticated;
grant update (read_at) on public.user_notifications to authenticated;

-- INSERT só por service_role e por triggers security definer. Nenhuma
-- policy de insert para 'authenticated', de propósito: o cliente nunca
-- deve poder criar notificações arbitrárias para outros utilizadores.
