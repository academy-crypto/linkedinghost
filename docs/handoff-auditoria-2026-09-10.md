# Handoff — auditoria de 2026-09-10 (continuidade)

> Summary de sessão para um agente fresco. **Não duplica** o que já está nos artefactos:
> lê-os por referência. Gerado no fim da sessão de `/code-review` híbrido e **corrigido**
> depois de um agente de continuidade ter refutado um dos achados críticos (§7.6 do relatório).
> Comando para arrancar o agente contínuo (o CLI `claude` não estava disponível nesta
> sessão): `claude --bg --name "Fechar portão de contratos e P0 da auditoria" "$(cat docs/handoff-auditoria-2026-09-10.md)"`

## Onde a sessão parou

Estado: `HEAD = 1d89129` (branch `fix/vercel-monorepo-build`, **fundida** em
`origin/master` no merge `2c197bd`). Árvore de trabalho com alterações **não commitadas**
de documentação desta sessão:

```
 M .gitignore          (pré-existente, NÃO desta sessão — linhas .vercel/.env* por commitar)
 M README.md           (esta sessão)
 M docs/governance.md  (esta sessão)
 M docs/issue-tracker.md (esta sessão)
 M docs/supabase-setup.md (esta sessão)
?? docs/auditoria-2026-09-10-relatorio.md      (esta sessão)
?? docs/auditoria-2026-09-10-recomendacoes.md  (esta sessão)
?? docs/deploy.md                              (esta sessão)
?? docs/handoff-auditoria-2026-09-10.md        (esta sessão)
?? _lixo_modulos/        (não ignorado — HYG-01)
?? relatorio de problema.md (⚠ contém literal de credencial na linha 13 — ver abaixo)
```

**Nada de código, migração ou workflow foi alterado** — a sessão teve autorização apenas
para análise + documentação, e **nenhum commit foi feito**.

⚠ **Antes de tocares em `relatorio de problema.md`:** essa recomendação foi escrita errada
nesta sessão e já foi corrigida. O ficheiro é a fonte declarada do loop mas **contém o
literal de credencial que o `SEC-04` removeu da documentação tracked**. Ordem obrigatória:
rotação pelo operador → redigir a linha 13 → só então versionar. Um `git add` deste ficheiro
hoje alarga a exposição do segredo.

## Artefactos a ler (nesta ordem)

1. `docs/auditoria-2026-09-10-recomendacoes.md` — **o plano de execução**. P0-0 é o
   multiplicador: tornar os contratos `domain ↔ migrations ↔ functions` verificáveis antes
   de corrigir os bugs.
2. `docs/auditoria-2026-09-10-relatorio.md` — evidência por especialidade; **lê o §7**
   primeiro: são as alegações falsas que esta sessão produziu e rejeitou, incluindo a mais
   grave (o falso crítico `AI-01`).
3. `docs/issue-tracker.md`, secção final "Ciclos abertos pela auditoria de 2026-09-10" —
   as 24 issues com ID, severidade e `ficheiro:linhas` (4 Críticos, 8 Altos, 12 Médios/Baixos).
   **+1 na execução do D-01** (`SYNC-06`, 2026-09-10): 14 campos do domínio sem coluna na
   tabela da entidade, medido pelo gate `packages/sync/test/columns.test.ts` → 25 ciclos.
4. `docs/deploy.md` — env vars reais por superfície, sequência de deploy, `DEPLOY-03`/`DEPLOY-04`.
5. `docs/governance.md` — ações de segurança **vencidas** (rotação de credencial).

## Baseline de execução (para não perderes tempo a re-medir)

`pnpm --filter "./packages/**" -r build` = 0 · `pnpm typecheck` = 0 · `pnpm lint` = 0 erros
/ 9 warnings unused · `pnpm test` = **423/423** (domain 143, local-store 58, content-engine 21,
ai-gateway 46, analytics 10, concierge 4, sync 7, linkedin 17, desktop 117).
⚠ Medido pelo supervisor **com acesso alargado ao sandbox**: sem ele, `pnpm test`/`build`
falham com `EPERM spawn` ao carregar `vitest.config.ts` (named pipes bloqueados) — é ambiente,
não o repo (mesmo sintoma que o ENV-01 atribuiu a `node_modules`). O agente de continuidade
não tinha autorização para re-executar, logo o 423/423 não foi duplicado por segunda fonte.

## Os bloqueadores por atacar

| ID | Sev. | Uma linha | Primeiro passo |
|---|---|---|---|
| `SYNC-03` | Crítico | `MemoryStore` em memória, `local-store` não é dependência, sync sem pull → refresh limpa tudo | decisão de arquitetura (aprovação humana) |
| `QUOTA-01` | Crítico | cliente escreve a própria quota no outbox → `upsert … ON CONFLICT DO UPDATE` com JWT do user | tirar do payload + `revoke update (ai_quota_*)` |
| `LINK-01` | Crítico | callback escreve `token_expires_at` (coluna que nenhuma migração define) e ninguém cria a linha com `oauth_state` | decidir contrato e autor da linha `integration_connections` |
| `SEC-01`/`SEC-04` | Crítico | credencial no histórico publicado **e** em `relatorio de problema.md:13` | rotação humana (não esperes por engenharia) |
| `TEST-02` | Alto | Edge Functions fora de typecheck/lint; o único teste de contrato compara domínio ↔ função, **nunca ↔ BD** | job `deno check` + paridade contra `pg_get_constraintdef` |
| `AI-01` | Alto | **reclassificado**: o CHECK já tem as 14 operações (`20260906000000:99-109`); o que falta é a allow-list de `operation` antes do `callProvider` (`:136` só valida presença) → custo sem cobrança (`:240-242` antes de `:247-251`) | validar enum + decidir ordem registo↔gasto |
| `AI-03` | Alto | `OPERATION_PROMPT_VERSIONS` só é lido pelo teste; o runtime grava sempre a versão base (`:232`) | usar por operação ou remover o mapa |
| `E2E-02` | Alto | o único E2E corre em modo demo (`playwright.config.ts:30-36`) e o "Sincronizar" é respondido pelo `DemoGateway` (`syncService.ts:9-17`) → "E2E verde" nunca provou auth/sync | spec com cloud real **ou** renomear para demo e corrigir as alegações |

Mais: `SEC-05` OAuth callback sem validar sessão; `AI-02` quota não mensal/não atómica;
`SYNC-04` stubs do outbox; `RBAC-02`, `SYNC-05`, `CONTENT-01`, `DATA-03`,
`DEPLOY-02/03/04`, `NAV-01`, `HYG-01`, `SEC-06`, `DOC-03`, `UI-04`.

## Regras deste repo que vinculam o trabalho

- `docs/governance.md` §2-§3: CI com typecheck/lint/testes/build/E2E/pgTAP/gitleaks;
  **segredos nunca em repo, bundle, docs ou logs**; rotação imediata de chave exposta.
- PLR §4 / `docs/issue-tracker.md:7-9`: **um ID por commit**; **nunca declarar testes
  aprovados sem execução real**; fronteira server-side para LinkedIn/Resend; design system
  GHOST (`radius: 0`, sem sombras, sem azul LinkedIn).
- Não reescrever migrações aplicadas; **não** correr `supabase db reset --linked` sem
  aprovação humana explícita (o incidente de 2026-09-06 apagou a produção).
- Não fazer deploy das Edge Functions antes de `LINK-01` + `SEC-05` (+ `AI-01`/`AI-03` para
  o caminho de IA ter custo controlado e auditável).
- **Método herdado desta sessão:** ao ler uma constraint/column em `supabase/migrations`,
  procura **sempre** a última migração que a toca. Duas definem o `CHECK` de
  `ai_runs.operation` com 11 valores e uma terceira repõe 14 — foi esse leitura parcial que
  produziu o falso crítico desta auditoria.

## Ambiente / ferramentas

- Windows, `pwsh`, pnpm workspace (`apps/*`, `packages/*`, `supabase`). Sem Docker →
  `supabase test db` só na CI (job `db-tests`). Sem CLI `supabase` instalado localmente.
- Sem `rg` no PATH: usar `git grep`. `Get-Content` precisa `-Encoding utf8` (senão mostra
  mojibake fantasma — já custou um falso positivo nesta sessão).
- As sessões de sub-agente abortaram repetidamente; se voltares a delegar, usa briefings
  curtos e `read`/`grep`/`glob` em vez de shell, e **pede explicitamente refutação** — foi
  assim que o `AI-01` falso apanhou uma correção antes de virar trabalho perdido.

## Skills sugeridas para o próximo agente

1. **`code-review`** — para rever o diff dos P0 antes de abrir PR (fix point: `master`
   ou o merge `2c197bd`); os dois eixos separam Standards de Spec.
2. **`tdd`** — `QUOTA-01` e `AI-01`/`AI-03` têm comportamento esperado conhecido e devem
   nascer red-green (ex.: `operation` inválida → 400 **sem** chamar o provedor). Nota: o
   teste de paridade de enums **não** falha hoje — a constraint efetiva já está alinhada;
   escreve-o para que falhe quando o domínio crescer sem migração.
3. **`diagnosing-bugs`** — para `LINK-01`/`SYNC-03`, onde o sintoma (403/500, dados que
   desaparecem) está a várias camadas do ponto de rotura.
4. **`domain-modeling`** — `QUOTA-01` + `DATA-03` + `SYNC-04` + `AI-03` são o mesmo problema
   de modelo: falta um tipo `Quota`, um contrato de linha de outbox e uma fonte única para o
   conjunto de operações de IA; vale um `CONTEXT.md`/ADR.
5. **`codebase-design`** — para decidir a seam do sync (pull + hidratação de stubs) antes
   de escrever código.
6. **`setup-pre-commit`** / **`git-guardrails-claude-code`** — a árvore tem `db reset`
   destrutivo no histórico recente e literais de segredo que voltaram; ganchos locais e
   bloqueio de comandos destrutivos são o controlo que falta entre sessões.
7. **`wizard`** — a rotação da credencial + configuração de *redirect URLs* no painel
   Supabase + secrets das 4 Edge Functions são passos que só um humano faz; um wizard
   interativo é o formato certo (`docs/deploy.md` §3-5 já lista o quê).
8. **`writing-for-agents`** — se criares `AGENTS.md`/`CLAUDE.md` (não existe nenhum);
   as regras do PLR §4 deviam estar onde um agente as lê por defeito.

## Perguntas ao operador antes de qualquer implementação

**Respondidas (2026-09-10):**
1. ✅ Migrações **24/24**, Local = Remote, zero pendentes (inclui `20260909000000` do RLS-01).
2. ✅ Constraint **efetiva** de `ai_runs.operation` lida na BD de produção via
   `pg_get_constraintdef`: as **14** operações do domínio. `AI-01` é **só código** — zero
   migração — e tem duas decisões separadas: (a) allow-list antes do `callProvider`
   (`ai-gateway/index.ts:136`), (b) ordem registo↔gasto (*cobrar antes* vs *gastar +
   compensar*, `:227-251`). Latente hoje: a função não está deployada.
3. ✅ Credencial de teste **revogada** no painel do Supabase → `SEC-01`/`SEC-04` cumpridos.

**Ainda por responder:** *(nenhuma — as cinco foram respondidas a 2026-09-10; ver D-01 a D-04 em
`docs/issue-tracker.md`)*

1. ✅ **Purge:** **não se faz.** A regra do operador era condicional ao tipo de valor, e o
   apuramento do histórico (106 commits) mostra que só lá está uma **palavra-passe de conta de
   teste**, já revogada — sem `service_role`, sem password de BD, sem chave de provedor. Purga
   reescreveria todos os SHA e partiria as citações do registo de governança. §D-04.
2. ✅ **`SYNC-03`: cloud-first.** Apagar o `MemoryStore`, ligar as páginas ao Supabase, **não**
   ligar o `packages/local-store`. Consequências (6) e o trabalho real em §D-01.
3. ✅ **`LINK-01`: reaproveitar `expires_at`** — verificado que só existe em
   `integration_connections`, sem semântica concorrente. §D-02 (abriu `LINK-02`).
4. ✅ **`AI-01(b)`: cobrar antes de gastar** (+ allow-list antes do `callProvider`). §D-03.
5. ✅ **Docs:** commit como `DOC-02` + push.

**Próximo trabalho real (não é documentação):** o ciclo `SYNC-03`/D-01 — substituir a camada
de dados das 15 páginas por acesso directo ao Supabase com *pull* de entidades e estados de
loading/erro/vazio. É o maior item da lista e deve abrir com TDD no contrato `Store`, não com
uma reescrita big-bang.

**Feito na sessão seguinte ao handoff (incremento 1 de `SYNC-03`):** contrato de mapeamento
nos dois sentidos + gate que lê as migrações (`packages/sync/{src/map.ts,test/columns.test.ts}`).
Mediu-se ali que **14 campos do domínio não têm coluna** na tabela da entidade → novo ciclo
`SYNC-06` (Alto), com a lista pinned em `GAP_CONHECIDO`. Isto é o pavimento do D-01: antes
deste número, "ligar as páginas ao Supabase" parecia mecânico e não é.
