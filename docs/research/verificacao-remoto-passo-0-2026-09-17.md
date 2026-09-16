# Verificação de Estado do Ambiente Remoto — Passo 0

> Commit do repositório: `d45e3c0d5c26caf13cfb6c09a0626d307c69f8d4` · Branch `master`
> Primeira sonda: `2026-09-17` · **Corrigida no mesmo dia (ver retratação abaixo)**
>
> Passo 0 da ordem de execução revista (`plano-correcao-adendo-2026-09-16.md`, §5).
> **Método: apenas leitura.** Nenhuma migration foi aplicada, nenhum deploy foi feito, nenhum write foi executado.

---

## ⚠️ RETRATAÇÃO — a primeira conclusão deste documento estava errada

**A primeira versão deste documento afirmava que o schema `public` estava vazio e que nenhuma das
migrations estava aplicada. Isso é FALSO.** O erro foi meu, no próprio comando de sonda, e é o tipo de
erro que vale a pena deixar escrito em vez de apagar.

**Causa raiz (bug de interpolação em PowerShell 5.1).** A sonda construía o URL assim:

```powershell
foreach ($t in $tabelas) {
  curl.exe ".../rest/v1/$t?select=id&limit=1"
}
```

Em PowerShell, `?` é um **caractere válido em nomes de variáveis**. `"$t?select=id"` não interpola `$t`
e depois o resto — o parser lê `$t?select` como **uma única variável inexistente**, que expande para
string vazia. O URL realmente enviado era `.../rest/v1/?select=id&limit=1` — **sem nome de tabela
nenhum**, 28 vezes. O `PGRST205` era a resposta do PostgREST a um pedido sem tabela, não um veredicto
sobre as tabelas.

**Porque a minha "prova" não provava nada.** Avancei que o controlo negativo (nome inventado,
`zzz_controlo`) devolvia `PGRST205` *igual* às tabelas reais, e concluí que isso mostrava que o remoto
respondia às tabelas como a um nome inexistente. Na verdade **ambos os pedidos iam sem tabela**, logo
devolviam o mesmo erro pelo mesmo motivo. O controlo negativo confirmava o bug, não a conclusão: li os
dois lados de uma comparação como evidência de uma conclusão que a comparação não sustentava.

**O que devia ter acendido o alarme e não acendeu:** os endpoints que usei para provar que "o projeto
está vivo" (`auth/v1/health`, `auth/v1/settings`) respondem **sem chave nenhuma**. Nunca validei que a
chave `anon` pertencia ao projeto, e associei aquele 200 ao projeto como se fosse validação de chave.
(Depois verifiquei: a chave **é** do projeto certo — `ref=grpxjyubijnueirmoinp`, `role=anon`,
`exp=2103398411`.)

**Correção de método aplicada:** interpolação com concatenação explícita
(`"$url/rest/v1/" + $t + "?..."`) e — mais importante — um controlo positivo **e** um negativo que
**diferem entre si**. Se os dois devolvem o mesmo resultado, o teste está partido, não a conclusão certa.

---

## Veredicto corrigido

**O ambiente remoto está íntegro e funcional. As 23 tabelas do schema `public` existem, o PostgREST
expõe-as, as RLS estão ativas e o Auth funciona.**

**Não há bloqueio de ambiente. Os passos 3 a 6 do plano podem avançar.**

---

## Evidência (sonda corrigida)

### 1. Controlo positivo — as tabelas existem

`GET /rest/v1/<tabela>?select=id&limit=1` com a chave `anon`. Um `200` com corpo `[]` é o resultado
**correto**: a tabela existe, o PostgREST expõe-a, e a RLS devolve zero linhas a um cliente anónimo (não
autenticado) — exatamente o que se espera.

| Tabela | HTTP | Tabela | HTTP |
|---|---|---|---|
| `workspaces` | **200** | `integration_connections` | **200** |
| `story_bank_items` | **200** | `subscriptions` | **200** |
| `story_suggestions` | **200** | `audit_events` | **200** |
| `redaction_rules` | **200** | `maturity_snapshots` | **200** |
| `keyword_profiles` | **200** | `post_engagements` | **200** |
| `reference_documents` | **200** | `leads` | **200** |
| `content_items` | **200** | `billing_requests` | **200** |
| `content_versions` | **200** | `media_items` | **200** |
| `content_gate_results` | **200** | `credit_transactions` | **200** |
| `calendar_entries` | **200** | `post_media` | **200** |
| `contacts` | **200** | `ai_runs` | **200** |
| `workspace_members` | **400** | `zzz_controlo` (controlo) | **404** |

**22 tabelas em 200 + 1 em 400 = as 23 tabelas do schema, todas confirmadas presentes.**

O `400` de `workspace_members` é a **prova mais forte de todas**, não uma falha: devolve
`42703 column workspace_members.id does not exist`. A tabela respondeu e queixou-se do `select=id`
porque `workspace_members` tem chave primária composta (`workspace_id, user_id`) e **não tem coluna
`id`** — exatamente como declarado na migration `20260101000000_base_workspaces.sql:27-33`. O PostgREST
conhece o esquema da tabela ao ponto de validar a coluna pedida.

### 2. Controlo negativo — agora difere do positivo

`zzz_controlo` devolve `404 PGRST205` **com uma dica que só pode existir se o catálogo estiver
carregado**:

```json
{"code":"PGRST205","details":null,
 "hint":"Perhaps you meant the table 'public.contacts'",
 "message":"Could not find the table 'public.zzz_controlo' in the schema cache"}
```

O `hint` sugere `public.contacts` — o PostgREST está a fazer correspondência difusa **sobre um catálogo
que conhece**. É a confirmação de que o schema cache está populado com as tabelas reais.

### 3. Auth e provider

| Sonda | Resultado |
|---|---|
| `GET /auth/v1/health` | **200** · GoTrue v2.197.0 |
| `GET /auth/v1/settings` | **200** · `linkedin_oidc: true`, `email: true`, `disable_signup: false`, `mailer_autoconfirm: false` |

**O provider `linkedin_oidc` está ativo no remoto.** Isto fecha a dúvida da auditoria sobre o Fluxo A
(login LinkedIn por Supabase Auth): está configurado.

### 4. Edge Functions

| Função | HTTP | Leitura |
|---|---|---|
| `ai-gateway` | 401 `{"error":"token inválido"}` | Deployed, valida auth |
| `linkedin-publish` | 401 `{"error":"token inválido"}` | Deployed, valida auth |
| `notify` | 401 `{"error":"token inválido"}` | Deployed, valida auth |
| `linkedin-oauth-callback` | 400 `{"error":"faltam code/state na chamada de retorno"}` | Deployed |
| `publish-scheduled` | 404 `{"code":"NOT_FOUND"}` | Não existe — é a função da Fase 1 |

401 em vez de 500 prova deploy **e** verificação de JWT a funcionar.

### 5. Explicação histórica encontrada

`docs/issue-tracker.md:345` documenta o incidente que explica os números:

> "**INCIDENTE no reset (documentado):** `db reset --linked` corrido da **home** do operador (sem
> `config.toml`/`migrations/` → contexto vazio, WARN `no files matched seed.sql`) → **apagou a produção
> inteira e aplicou 0 migrations**. Confirmação destrutiva dada duas vezes [...]. **Recuperação:**
> `supabase db push --linked --yes` a partir do repo aplicou **as 23/23** ('Finished', exit 0)."

Isto reconcilia os números: o repositório tem **32 ficheiros de migration**, mas o resultado são
**23 tabelas** — porque 9 dessas migrations não criam tabelas (adicionam colunas, policies, funções RLS,
helpers de Vault, índices). Os "23/23" do issue-tracker e as "28/28 migrações" do README contam coisas
diferentes, e nenhum dos dois estava a mentir sobre tabelas.

---

## O que fica por verificar (não confirmado em runtime)

Estas verificações **exigem sessão autenticada ou acesso ao painel** e não foram feitas:

1. Versão deployed de cada Edge Function (`supabase functions list`) e as suas env vars
   (`SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER_API_KEY`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`).
2. Primeiro `INSERT` real em `ai_runs` para as operações adicionadas em `20260912000000`.
3. Ciclo OAuth completo de ponta a ponta (autorizar → callback → `/v2/userinfo` → publicação com
   `x-restli-id` real).
4. Disponibilidade de `pg_cron` / `pg_net` para a Fase 1:
   `select * from pg_available_extensions where name in ('pg_cron','pg_net');`

### Divergência repo↔remoto: verificada e INEXISTENTE

Numa primeira revisão deste documento afirmei que `story_suggestions.idempotency_key` existia no remoto
mas não em nenhuma migration do repo. **Era falso, e o erro foi meu outra vez — mas de outro tipo.**

A migration `20260102000000_story_bank_items.sql:34` declara exatamente:

```sql
idempotency_key text not null check (char_length(idempotency_key) between 1 and 50),
...
unique (workspace_id, idempotency_key)
```

O ficheiro tem 81 linhas; eu tinha lido apenas as primeiras 20-45 e concluí ausência a partir de uma
leitura parcial. **Ler parte de um ficheiro e inferir o todo é o mesmo erro de raciocínio que produziu a
retratação principal deste documento, com outra roupa.** Registo-o aqui porque a lição é a mesma: uma
conclusão de ausência exige uma busca exaustiva, não uma leitura parcial.

**Resultado da comparação completa:** o esquema remoto fornecido pelo operador corresponde
**exatamente** ao que as migrations do repo produzem — 23 tabelas, colunas com os mesmos nomes e tipos,
incluindo `profile_snapshot`/`snapshot_synced_at` em `integration_connections`, as colunas `tier` /
`connection_phase` / `last_dm_at` / `comment_activity_started_at` / `linkedin_ssi_relevance` / `priority`
em `contacts`, e `saves` / `long_comments` / `replied_within_90min` em `post_engagements`.
**Não há divergência a explicar.**

Confirmação adicional que a colagem do operador permitiu: a função `public.is_workspace_approver`
(definida em `20260906000000_billing_rbac_and_credits_ledger.sql:11`) existe e é usada na policy de
`billing_requests`. É a **única verificação de role server-side do sistema** e é relevante para a Fase 1:
hoje a publicação não usa nada equivalente, apesar de `workspace_members.role` incluir `approver`.

---

## Consequência para o plano

O passo 0 **fecha**, e fecha bem:

| Passo (§5 do adendo) | Estado | Commit |
|---|---|---|
| 0 — verificar remoto | ✅ Feito — ambiente íntegro, **sem bloqueio** | — |
| 0b — commitar `novas-features.md` | ✅ Feito | `bee7340` |
| 1 — Fase 0.5 (copy) + 0.6 (docs) | ✅ Feito | `0fb68a6` |
| 2 — Fase 0.1 (`PublishDialog` em demo) | ✅ Feito, com teste de regressão novo | `d525e75` |
| 3 — Fase 0.2 (`linkedin-publish` valida conteúdo) + contrato de idempotência | 🟢 **Desbloqueado** | — |
| 4 — Fase 0.3 (lock na BD) + Fase 1.2/1.3 | 🟢 **Desbloqueado** | — |
| 5 — Fase 0.4 (backfill + FK + `storyId`) | 🟢 **Desbloqueado** | — |
| 6 — Fase 1.1/1.4 (função agendada + cron) | 🟡 Depende dos passos 3–5 | — |

**Nota sobre o Passo 5 (Fase 0.4):** passa a ter um pré-requisito que antes era invisível. O backfill dos
órfãos de `calendar_entries.content_item_id` deve ser **medido** nos dados reais antes de se escrever a
constraint, para se saber quantas linhas existem a corrigir. Com o remoto acessível isto é verificável;
antes era especulação sobre uma tabela que eu julgava não existir.

---

## Estado da execução do plano

**Suíte:** 218 testes em 28 ficheiros, todos verdes (215 antes da Fase 0.1; +3 do teste novo de
`PublishDialog`). `typecheck` limpo nos 8 projetos. `lint`: 0 erros, 74 avisos pré-existentes (imports
não usados; nenhum introduzido por estas alterações).

### Hardcoded restantes identificados durante a Fase 0.5 (entrada para a Fase 6)

Não corrigidos por estarem fora do âmbito da Fase 0.5 e por a Fase 6 os tratar explicitamente:

| Literal | Local | Nota |
|---|---|---|
| `const ssiScore = 82` | `apps/desktop/src/AnalyticsPage.tsx:206` | Score fixo. A descrição da própria página diz "SSI autorreportado" e a fonte real existe (`maturity_snapshots.self_reported_ssi`, via `store.getMaturityPrefs`), mas não está ligada a este mostrador |
| `"Top 1% Indústria"` | `AnalyticsPage.tsx:331` | Afirmação de posicionamento sem fonte |
| `"+6 pts este mês"` | `AnalyticsPage.tsx:365` | Variação fabricada |
| `"Relação Impressão / Visita 5.4%"` + `"+1.8% acima da média B2B"` | `AnalyticsPage.tsx:644-645` | Já registado no adendo §2 |
| `"Terça & Quinta"` / `"08:30 — 10:00 (GMT+1)"` | `AnalyticsPage.tsx:655-656` | Já registado no adendo §2 |
| `hookScore: 92/91/94/89` | `apps/desktop/src/CalendarPage.tsx:168,192,202,212,372` | Já registado no adendo §2 |

O critério de aceite da Fase 6 ("todo número visível tem origem rastreável, nenhum é constante de
código") só fecha quando estes seis pontos estiverem resolvidos — os três primeiros não estavam
listados no plano original.

---

## Não fiz

"Nenhuma alteração de código, migrations, configurações, dados ou secrets foi realizada."

Método: sondas HTTP **read-only** (`GET`, e `POST` com corpo `{}` nas Edge Functions) contra o projeto
remoto, usando a chave `anon` que já existe no `.env` local do repositório. Nenhuma operação de escrita
foi executada, nenhuma migration foi aplicada, nenhum deploy foi feito. A chave foi lida para memória do
processo e transmitida por variável de ambiente (nunca na linha de comando, para não ficar exposta no
processlist); **nenhum valor de segredo é reproduzido neste documento** — apenas os campos `ref`, `role`
e `exp` do JWT, que são públicos e servem precisamente para provar a que projeto a chave pertence.
