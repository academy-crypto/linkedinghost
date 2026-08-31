# Database & RLS Audit — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura de todas as 12 migrações + `rls.test.sql` + `config.toml`.
**Limitação:** sem Docker e sem supabase CLI local, os testes pgTAP NÃO foram
executados localmente (ver secção 5). Nenhuma operação foi feita contra o
projeto Supabase real.

## 1. Tabelas e políticas RLS (matriz)

Legenda: ✅ política correta · ⚠️ atenuação · ❌ falta/falha

| Tabela | Migração | RLS? | SELECT | INSERT | UPDATE | DELETE | Observação |
|---|---|---|---|---|---|---|---|
| workspaces | 01 | ✅ | ✅ member | ✅ owner | ✅ owner+member | — (sem delete) | owner=uid no insert |
| workspace_members | 01 | ✅ | ✅ member | ✅ owner | — | ✅ owner/self | |
| story_bank_items | 02 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | |
| story_suggestions | 02 | ✅ | ✅ member | ✅ member | — | — | unique(ws,idem_key) |
| redaction_rules | 03 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | |
| keyword_profiles | 04 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | 1 ativo por ws |
| reference_documents | 05 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | |
| content_items | 06 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | + trigger gate |
| content_versions | 06 | ✅ | ✅ via item | ✅ via item | — | — | |
| content_gate_results | 06 | ✅ | ✅ via item | ✅ via item | — | — | |
| calendar_entries | 07 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | |
| contacts | 07+08+11 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | + tier/phase/priority |
| ai_runs | 07 | ✅ | ✅ member | ✅ member | ✅ member | — | |
| integration_connections | 07 | ✅ | ✅ member | ✅ member | ✅ member | — | token_ref (Vault id) |
| subscriptions | 07 | ✅ | ✅ member | ✅ member | ✅ member | — | ⚠️ ver DB-01 |
| audit_events | 07 | ✅ | ✅ member | ✅ member | — | — | ⚠️ ver DB-02 |
| maturity_snapshots | 09 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | |
| post_engagements | 10+12 | ✅ | ✅ member | ✅ member | ✅ member | ✅ member | + saves/long_comments |

**Todas as tabelas têm RLS ativo e políticas por `is_workspace_member`.** Nenhuma
política `to public`/`to anon`/`using (true)` encontrada. (Pesquisa em todas as
migrações por `to anon|to public|using (true)|with check (true)` → zero.)

## 2. Achados

### DB-01 · BAIXA/MÉDIA — `subscriptions`: utilizador pode auto-atribuir plano pro/concierge

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Baixa (produto sem billing real) → com nota.
- **Arquivo:** `supabase/migrations/20260107000000_remaining_entities.sql` (linhas 184-190).
- **Descrição:** a policy `subscriptions_insert` permite a qualquer membro do
  workspace inserir uma subscription com `plan = 'pro'|'concierge'`, e a
  `subscriptions_update` permite alterá-la. **Nenhum endpoint/UI consome
  subscriptions hoje** (o produto não tem billing), por isso não há bypass de
  funcionalidade real. Mas a tabela permite que um utilizador se auto-declare
  "pro" se algum dia o produto ler esta tabela.
- **Correção recomendada:** restringir insert/update de `subscriptions` ao
  `service_role` (ex.: política `using (false)` para authenticated + inserts só
  via função server-side), OU documentar como placeholder. Como o produto
  explicitamente não tem billing, classificar como **baixa** e corrigir quando
  o billing for implementado; para já, endurecer a política é trivial.
- **Risco residual:** Nenhum hoje; futuro dependente de implementação.

### DB-02 · BAIXA — `audit_events`: membro pode inserir eventos de auditoria falsos

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Baixa.
- **Arquivo:** `supabase/migrations/20260107000000_remaining_entities.sql` (linhas 217-219).
- **Descrição:** o comentário diz "Só o sistema insere; a UI pode ler o próprio
  rasto", mas a policy `audit_events_insert` permite a **qualquer membro**
  inserir linhas (com `actor_id`, `action`, `metadata` arbitrários). Isto
  permite falsificar a trilha de auditoria (ex.: apagar suspeita inserindo
  evento "sincronizado ok").
- **Correção recomendada:** revogar insert de authenticated; inserir apenas via
  função `security definer` restrita a `service_role` (ou via trigger), e manter
  apenas select para membros.
- **Risco residual:** Baixo (a trilha não é usada para decisões hoje, mas deve
  ser íntegra).

### DB-03 · INFORMAÇÃO — `integration_connections.token_ref` é um ID de segredo do Vault

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `supabase/functions/linkedin-oauth-callback/index.ts` (linhas 91-110).
- **Descrição:** o token LinkedIn é guardado no Vault via `vault_create_secret`;
  a tabela só guarda `token_ref = secretId`. Um membro com SELECT na tabela vê o
  `token_ref` (um UUID), **não o token**. Para ler o token seria preciso chamar
  `vault_decrypted_secrets` / a função `get_vault_secret` — que **não está
  versionada em migrations** (ver S-09 em secrets-audit.md): o repo não define
  quem pode executar `get_vault_secret`. **Ação:** criar migration que define a
  função com `security definer` + `revoke execute ... from anon, authenticated`
  (só service_role), e confirmar no projeto cloud.
- **Risco residual:** Desconhecido até a migration existir (BLOCKED de verificação).

### DB-04 · INFORMAÇÃO — `content_gate_guard` é `security definer`

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `supabase/migrations/20260106000000_content_and_gate.sql` (linhas 72-100).
- **Descrição:** trigger `security definer` com `search_path = public` fixo;
  só faz SELECT em `content_gate_results`. Bloqueia `ready/approved/scheduled/
  published` sem gate aprovado. Sem risco de elevação (sem escrita via função).
- **Veredito:** OK (follows threat-model nota).

### DB-05 · INFORMAÇÃO — `is_workspace_member` e `handle_new_workspace_owner` security definer

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `supabase/migrations/20260101000000_base_workspaces.sql` (linhas 42-75).
- **Descrição:** ambas `security definer` com `search_path = public` fixo. A
  primeira só SELECT; a segunda só INSERT na própria workspace com owner=uid.
  Sem risco de escalonamento.
- **Veredito:** OK.

### DB-06 · BAIXA — `contacts.priority`/`tier`/`connection_phase` sem check no tier

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `supabase/migrations/20260830143654_contact_tier_phase.sql`.
- **Descrição:** `tier integer not null default 2` **sem check** (ex. `between 1 and 5`);
  `connection_phase` tem check. Um cliente pode inserir `tier = 99`. Impacto
  baixo (dado não sensível, autorreportado), mas o domínio (`Contact`) pode
  validar. Nota informativa — corrigir na migração futura.
- **Risco residual:** Baixo.

### DB-07 · NÃO-ACHADO — storage sem buckets públicos

- **Estado:** Não reproduzido.
- **Arquivo:** `supabase/config.toml` [storage] — sem `storage.buckets` definidos;
  `file_size_limit = 50MiB`. Não há uploads de ficheiros na UI. OK.

## 3. Testes de RLS (rls.test.sql)

- `plan(30)` e **30 `select is(...)`** — contagem bate (30/30).
- Cobre: isolamento workspaces (2), story_bank (2), RF-03 gate (2), calendar (2),
  contacts (2), tabelas novas têm políticas (1), ai_runs (2), priority default (1),
  maturity_snapshots (3), post_engagements (5), contacts tier/phase (5), etc.
- Teste negativo explícito: "bob não vê a história/calendário/contacto de alice".
- **Limitação crítica:** estes testes **não foram executados** nesta máquina
  (sem Docker/CLI Supabase). Dependem do job `db-tests` da CI
  (`.github/workflows/ci.yml` → `supabase start` + `supabase test db`), que
  também **ainda não correu** (não há push/PR desde a criação do workflow).
- **Estado dos testes:** EXISTEM e estão bem escritos; EXECUÇÃO pendente de CI.

## 4. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| DB-01 | Baixa | subscriptions auto-atribuível (sem billing real) | A corrigir |
| DB-02 | Baixa | audit_events inserível por membro (trilha falsificável) | A corrigir |
| DB-03 | Informativa | token_ref é ID do Vault; get_vault_secret não versionada | BLOCKED verificação |
| DB-04 | OK | content_gate_guard security definer | PASS |
| DB-05 | OK | is_workspace_member security definer | PASS |
| DB-06 | Baixa | tier sem check de intervalo | A corrigir (futuro) |
| DB-07 | — | Sem buckets públicos | PASS |

**Conclusão:** a base RLS é **forte**: todas as tabelas isoladas por workspace,
sem políticas anon/permissivas, helpers security definer com search_path fixo,
trigger de gate server-side. Achados baixos apenas (subscriptions, audit_events
insert). **Verificação executável pendente** (CI db-tests).