-- ============================================================
-- 20260920300000_workspace_invitations.sql
--
-- AUDITORIA 2026-09-20 — OUTBOX-02, fecho definitivo.
--
-- `store.inviteMember` tinha três problemas ao mesmo tempo, e os três nascem
-- da mesma decisão errada: tratar um convite como se fosse um upsert genérico
-- de outbox, igual a uma story ou a um content_item.
--
--   1. "workspace_member" nunca esteve em ENTITY_TABLES → falha imediata.
--   2. O payload trazia `id`, `email`, `name` — colunas que `workspace_members`
--      não tem (a tabela não guarda nome nem email, só `user_id`).
--   3. `userId: crypto.randomUUID()` — um id inventado, que nunca
--      corresponderia a uma linha de `auth.users`.
--
-- O erro de fundo do (3) não tem correção dentro do outbox genérico: o
-- cliente NUNCA pode resolver "qual é o user_id de quem eu convidei por
-- email" — essa informação não está disponível no browser, só no `auth.users`
-- do servidor, e só com privilégio elevado. Um upsert client-side, por mais
-- bem mapeado que fosse, teria sempre de inventar alguma coisa no lugar do
-- (3). A correção é estrutural: convites deixam de passar pelo outbox
-- genérico, tal como `integration_connection` já não passa (ver
-- packages/sync/src/map.ts) — a identidade só pode ser resolvida
-- server-side, sob uma função com privilégio para isso.
--
-- DESENHO
--   `workspace_invitations` é uma fila de convites por EMAIL, não por
--   user_id — porque o convidado pode nem ter conta ainda. Só existem dois
--   caminhos de escrita, ambos via função security definer, nunca por INSERT
--   directo do cliente:
--
--   - `invite_workspace_member(workspace_id, email, role)`: se o email já
--     corresponde a um `auth.users` existente, adiciona directamente a
--     `workspace_members` com o `user_id` REAL (resolvido aqui, nunca no
--     cliente) e devolve {status: 'added'}. Se não existe conta com esse
--     email, grava um convite pendente e devolve {status: 'pending'} — não
--     há `user_id` para inventar, e não se inventa nenhum.
--   - `accept_workspace_invitation(invitation_id)`: o convidado, depois de
--     criar conta e autenticar, aceita o seu próprio convite (verificado por
--     email, não por confiança do cliente) e só AÍ nasce a linha em
--     `workspace_members`, com o `auth.uid()` da sessão dele.
--
--   `revoke_workspace_invitation` fecha o ciclo (o "removeMember" de um
--   convite ainda pendente).
--
-- NOTA HONESTA SOBRE A FILA JÁ PRESA EM PRODUÇÃO
--   Ao contrário de `publish_attempts`, a fila de convites presos NUNCA foi
--   uma tabela Postgres — é o outbox local (`ghost.outbox.v1:<user-id>` em
--   localStorage, ver store.ts). `tableFor("workspace_member")` lançava ANTES
--   de qualquer pedido de rede, portanto nada disto chegou alguma vez ao
--   Postgres para eu reconciliar aqui com uma função de leitura. A limpeza
--   dessas entradas é no browser de cada utilizador afectado, não no servidor
--   — ver o utilitário `listUnrecoverableOutboxEntries` em store.ts, que é o
--   equivalente correcto desta vez, só que roda no cliente, não numa migração.
-- ============================================================

create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  -- Alinhado com o check constraint REAL de workspace_members.role
  -- (20260919120000_fix_workspace_member_rbac.sql: 'owner'|'admin'|'member').
  -- Owner não é convidável — só existe um, criado com o workspace.
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Só pode haver UM convite pendente por email por workspace — impede
-- duplicar convites a repetir "Convidar" várias vezes. Índice parcial: depois
-- de aceite ou revogado, o mesmo email pode voltar a ser convidado (nova
-- linha), o histórico das tentativas anteriores fica.
create unique index workspace_invitations_pending_email_key
  on public.workspace_invitations (workspace_id, email)
  where status = 'pending';

alter table public.workspace_invitations enable row level security;

-- Leitura directa é permitida (para a UI listar convites pendentes); toda a
-- ESCRITA passa pelas funções abaixo. Sem policy de INSERT/UPDATE/DELETE
-- para `authenticated`: por omissão, RLS nega, e as funções `security
-- definer` contornam isso de propósito — é essa a fronteira que impede o
-- cliente de gravar o que quiser nesta tabela.
create policy "workspace_invitations_select"
  on public.workspace_invitations
  for select
  to authenticated
  using (
    public.is_workspace_member(workspace_id)
    or email = public.current_request_email()
  );

-- ------------------------------------------------------------
-- Primitivo de identidade: o email da sessão actual, lido directamente da
-- claim do JWT.
--
-- Não se usa `auth.email()`: essa função só existe em builds mais recentes do
-- GoTrue/Supabase, e depender dela sem confirmar a versão instalada troca um
-- bug conhecido por um "function does not exist" em produção. A claim do JWT
-- é o primitivo de que `auth.email()` é só um atalho — usá-la directamente
-- funciona em qualquer versão.
-- ------------------------------------------------------------
create or replace function public.current_request_email()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select lower(nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'email', ''));
$$;

comment on function public.current_request_email() is
  'Email da sessão autenticada actual, lido da claim do JWT. Null fora de um pedido autenticado.';

-- ------------------------------------------------------------
-- invite_workspace_member — o único caminho de escrita para convidar.
-- ------------------------------------------------------------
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

  if not public.is_workspace_owner_or_admin(p_workspace_id) then
    -- 42501 (insufficient_privilege), o mesmo código que a RLS usaria — quem
    -- chama esta função sem ser owner/admin não devia sequer saber se o
    -- workspace existe, e não sabe: a mensagem não distingue "não existe" de
    -- "não tens permissão".
    raise exception 'sem permissão para convidar membros neste workspace' using errcode = '42501';
  end if;

  if p_role not in ('admin', 'member') then
    raise exception 'papel inválido para convite: %', p_role using errcode = '22023';
  end if;

  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'email inválido' using errcode = '22023';
  end if;

  -- A resolução que o cliente NUNCA podia fazer: existe uma conta com este
  -- email? Isto só é seguro aqui, sob security definer — um RPC de cliente
  -- que devolvesse isto directamente seria um oráculo de enumeração de
  -- contas. Esta função nunca devolve essa resposta em bruto, só o efeito
  -- (added vs pending).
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

    -- Se havia um convite pendente para este email, fecha-o — evita um
    -- convite "pendente" fantasma para alguém que afinal já tinha conta.
    update public.workspace_invitations
       set status = 'accepted', updated_at = now()
     where workspace_id = p_workspace_id and email = v_email and status = 'pending';

    return jsonb_build_object(
      'status', 'added',
      'member', to_jsonb(v_member)
    );
  end if;

  -- Sem conta ainda: fica como convite pendente. Nenhum user_id inventado —
  -- a linha simplesmente não tem essa coluna até `accept_workspace_invitation`
  -- a preencher.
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

comment on function public.invite_workspace_member(uuid, text, text) is
  'Único caminho para convidar um membro. Resolve o user_id real por email
   (auth.users) sob privilégio de servidor — nunca confia num id vindo do
   cliente. Conta existente -> adiciona directo a workspace_members. Conta
   inexistente -> grava convite pendente, sem inventar user_id nenhum.';

-- ------------------------------------------------------------
-- revoke_workspace_invitation — o "removeMember" de um convite pendente.
-- ------------------------------------------------------------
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

  if not public.is_workspace_owner_or_admin(v_workspace_id) then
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
-- accept_workspace_invitation — infraestrutura pronta, ainda NÃO chamada
-- pela UI nesta passagem (ver relatório: é decisão de UX/fluxo de onboarding
-- do convidado, fora do que esta correcção de bug pedia). Fica documentada e
-- testável desde já para a próxima passagem não partir do zero.
-- ------------------------------------------------------------
create or replace function public.accept_workspace_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invitation public.workspace_invitations;
  v_member public.workspace_members;
begin
  if auth.uid() is null then
    raise exception 'accept_workspace_invitation requer sessão autenticada' using errcode = '28000';
  end if;

  select * into v_invitation
  from public.workspace_invitations
  where id = p_invitation_id and status = 'pending';

  if v_invitation.id is null then
    raise exception 'convite não encontrado ou já resolvido' using errcode = 'P0002';
  end if;

  -- A verificação que importa: o email do convite tem de bater com o email
  -- da SESSÃO, não com um parâmetro que o cliente poderia mandar à vontade.
  if v_invitation.email is distinct from public.current_request_email() then
    raise exception 'este convite não pertence à conta autenticada' using errcode = '42501';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role, created_at)
  values (v_invitation.workspace_id, auth.uid(), v_invitation.role, now())
  returning * into v_member;

  update public.workspace_invitations
     set status = 'accepted', updated_at = now()
   where id = p_invitation_id;

  return jsonb_build_object('member', to_jsonb(v_member));
end;
$$;

revoke all on function public.accept_workspace_invitation(uuid) from public, anon;
grant execute on function public.accept_workspace_invitation(uuid) to authenticated;
