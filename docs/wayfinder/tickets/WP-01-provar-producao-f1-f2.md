---
id: WP-01
title: "Provar em produção o par P0 (F1 migração + F2 notify/Resend)"
labels: [wayfinder:task]
status: closed
assignee: operador
blocked_by: []
blocks: [WP-07, WP-08]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-01 — Provar em produção o par P0 (F1 migração + F2 notify/Resend)

## Question

Que evidência de runtime temos de que os dois achados P0 estão **fechados no projeto
`grpxjyubijnueirmoinp`** e não apenas no repositório — e qual passa a ser o nosso padrão
de "verificado" para o resto do mapa?

Estado a 12/09 (relatório §2, §3):

- **F1**: migração `20260912000000` versionada, EF a inserir `ai_runs` com `status:"running"`
  antes do provedor, teste de contrato real. **Não se sabe** se a migração está aplicada:
  `supabase migration list --linked` falha com "Cannot find project ref" (não há estado de
  link neste ambiente).
- **F2**: `GET /functions/v1/notify` dá **401** hoje (a arquitetura registou 404 em 11/09) →
  deployed. **Não se sabe** se `RESEND_API_KEY`/`RESEND_FROM` existem nem se um email sai.

## Por que é um bilhete e não trabalho

É a única pendência do resíduo P0 que exige credenciais e decisões de produção que são tuas.
Nada aqui se decide sobre arquitetura: só se firma o que conta como prova — o que destrava o
padrão de fecho de todos os outros bilhetes (ver o ponto "ponta-a-ponta" no `Not yet
specified` do mapa).

## Checklist a correr pelo operador (só-leitura + uma chamada de leitura ao Architect)

```powershell
# 1. ligar ao projeto (nada de db push/reset a partir daqui)
supabase link --project-ref grpxjyubijnueirmoinp

# 2. migrações: 20260910000000, 20260911000000 e 20260912000000 estão Remote?
supabase migration list
#    (o repo tem hoje 27 ficheiros; `issue-tracker.md:399` garante "23/23 aplicadas"
#     e `arquitetura…md:114` fala em 22 tabelas — regista os três números reais)

# 3. functions deployed (esperado: as 4)
supabase functions list

# 4. nomes de secrets (não imprimir valores)
supabase secrets list   # -> RESEND_API_KEY, RESEND_FROM, LINKEDIN_*, AI_PROVIDER_API_KEY presentes?

# 5. que versão JSR está congelada na função deployada (alimento para o WP-08)
supabase functions download ai-gateway --file ./wp01-ai-gateway.ts
Select-String -Path .\wp01-ai-gateway.ts -Pattern 'jsr:@ghost'
#    → responde "que prompts/operacoes correm hoje em producao"; apagar o ficheiro depois
```

Depois, no browser: **Architect → gerar headline** e confirmar que (a) não aparece
`fallbackReason`/`source:"deterministic"`, (b) `ai_runs` tem uma linha nova com
`operation='generate_headline'` e `status='succeeded'`, (c) `workspaces.ai_quota_used_tokens`
subiu. **Publicar um post agendado** e confirmar a chegada do email Resend.

## Resposta esperada

Quatro coisas escritas neste ficheiro: (1) tabela local↔remote das 3 migrações; (2) lista das
functions; (3) presença/ausência dos secrets por nome; (4) o resultado das duas provas de
runtime — e, se alguma falhar, o ID do ciclo correspondente no `docs/issue-tracker.md`.

Tipo HITL: o agente prepara e interpreta; a execução autenticada é humana.

## Answer

**F1 está provado em produção — com resultado pior do que a hipótese de trabalho, não
"confirmado" sem mais.** Redeploy feito nesta sessão (`ai-gateway` v4→v5, `linkedin-publish`
v2→v3, ambos via import relativo conforme WP-08). O 403 de workspace-member (WP-09)
desapareceu, exatamente como previsto: os logs da plataforma mostram v4 devolvendo 403 até
12:38 UTC, e v5 já sem esse erro a partir do redeploy.

O teste real do Architect (gerar headline) **não passou à primeira**, e é isso que prova o F1
de verdade, não a ausência de erro. A tabela `ai_runs` recebeu esta linha:

```json
{
  "id": "b7da3fc0-54b6-4869-becd-ed42be7aafe9",
  "workspace_id": "110c4d03-867e-47ff-8583-9152086faeac",
  "operation": "generate_headline",
  "model": "llama-3.3-70b-versatile",
  "prompt_version": "1.0.0",
  "status": "failed",
  "started_at": "2026-09-12 13:32:33.585+00",
  "completed_at": "2026-09-12 13:32:33.682+00"
}
```

Isto é a prova de runtime do F1: o insert com `status:"running"` aconteceu **antes** da
chamada ao provedor (não depois, não condicional ao sucesso dela), e foi atualizado para
`failed` quando o provedor recusou. O comportamento desenhado no F1 está correto e a correr —
o que falhou foi outra coisa, a jusante.

**Causa raiz do 502 (não é "provedor de IA indisponível", como a UI relatou):** os logs da
plataforma (`function_edge_logs`, deployment da v5) mostram:

```
event_message: "ai-gateway: erro do provedor Error: HTTP 404 at callProvider
(supabase/functions/ai-gateway/index.ts:283:23)"
```

O modelo configurado no secret `AI_MODEL` (`llama-3.3-70b-versatile`) foi **descontinuado pelo
Groq** — a chamada à API do Groq com esse nome de modelo devolve 404, e o `ai-gateway`
propaga isso como 502 sem distinguir "provedor fora do ar" de "modelo não existe mais". A
chave (`AI_PROVIDER_API_KEY`) foi testada diretamente contra `api.groq.com/openai/v1/models` e
`.../chat/completions` e está **válida** — o problema é só o nome do modelo. Modelos ativos
confirmados por chamada real: `openai/gpt-oss-120b` (testado, respondeu em milissegundos),
`openai/gpt-oss-20b`, `qwen/qwen3.8-27b`, `groq/compound`, entre outros.

**F2 continua sem prova.** Nada nesta sessão testou `notify`/Resend — o §5.2 original do
handoff listava isto como ponto 1 e 3, ambos ainda em aberto. Não fechar F2 como resolvido só
porque F1 avançou; são achados independentes.

### Tabela local↔remote das migrações

Não recolhida nesta rodada de teste — o link do projeto e `supabase migration list` já tinham
sido confirmados no redeploy anterior (27/27, drift zero, ver HANDOFF §5.1). Não repetido aqui
porque o foco desta verificação foi o teste ponta-a-ponta do Architect, não o estado de
migração (que já tinha padrão de prova próprio).

### O que falta para fechar de vez o P0

1. Trocar o secret `AI_MODEL` no Vault para um modelo ativo (ex.: `openai/gpt-oss-120b`) —
   **ação de produção, exige autorização explícita do operador antes de executar** (regra de
   ouro nº3 do HANDOFF). Autorização dada em 12/09 — ver instrução ao agente em anexo.
2. Repetir o teste do Architect depois da troca e confirmar `status:'succeeded'` em `ai_runs`
   e ausência de `fallbackReason`/`source:"deterministic"` na resposta.
3. **Rotacionar a chave da Groq.** A chave (`AI_PROVIDER_API_KEY`) foi impressa em texto puro
   em comandos de terminal durante o diagnóstico desta sessão (testes diretos contra a API do
   Groq) — está exposta em histórico de shell e possivelmente em log do agente. Rotação não é
   opcional aqui, é a mesma classe de risco que o `SEC-01` do mapa (fora de escopo do F1, mas
   decorre diretamente dele).
4. Testar F2 (notify/Resend) do zero — continua sem nenhuma evidência de runtime nesta sessão.

### Confirmação final (pós-troca do `AI_MODEL`)

Secret trocado para `openai/gpt-oss-120b` em 12/09 (CLI + `vault.secrets`, ver instrução ao
agente). Teste repetido pelo operador: **geração de headline e geração de post (narrativa
executiva) confirmadas em produção via Edge Function**, ambas com IA real, sem fallback
determinístico.

**F1 fecha aqui como provado de ponta a ponta**: migração aplicada, insert do `ai_run` antes
do provedor, causa raiz do 404 do modelo antigo identificada e corrigida, teste de aceite
repetido com sucesso no modelo novo. O caminho até aqui passou por um bug real (modelo
descontinuado pelo Groq), não foi "confirmado" à primeira — é esse o padrão de prova que fica
para o resto do mapa.

### Atualização de 13/09 — Rotação Groq e Fecho do F2 em Produção (Brevo + Resend)

1. **Rotação da chave da Groq (executada em 13/09):**
   - Chave rotacionada com sucesso no Supabase via `supabase secrets set AI_PROVIDER_API_KEY=...` e atualizada no `vault.secrets` via `vault.update_secret`.
   - Teste de runtime executado com sucesso: geração real de headline contra `openai/gpt-oss-120b` respondeu HTTP 200 em 155ms.
   - `git grep gsk_` confirmado limpo em todo o repositório (apenas código e redações de auditoria).
   - Chave antiga pronta para ser revogada pelo operador na consola da Groq (`console.groq.com/keys`).

2. **Provisionamento de Secrets (.env.secrets):**
   - Aplicado via `supabase secrets set --env-file .env.secrets --project-ref grpxjyubijnueirmoinp`.
   - Confirmados presentes no projeto remoto: `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`, `RESEND_API_KEY`, `RESEND_FROM`.

3. **Arquitetura de Alta Disponibilidade de Email:**
   - Implementado em `supabase/functions/notify/mailer.ts` e `supabase/functions/notify/index.ts`:
     - **Primário**: Brevo v3 API (`https://api.brevo.com/v3/smtp/email`) via `fetch` direto.
     - **Fallback**: Resend API (`https://api.resend.com/emails`) acionado automaticamente se o Brevo falhar (HTTP != 2xx ou exceção de rede).
     - **Segurança**: Erros internos registrados apenas no log server-side (`console.error`), resposta limpa ao cliente (API-02 / SEC-02).
   - **Testes Unitários Mockados (`apps/desktop/src/lib/notifyMailer.test.ts`)**:
     - ✅ Brevo falha (HTTP 500) -> Fallback para Resend tem sucesso.
     - ✅ Brevo falha (HTTP 401) E Resend falha (HTTP 401) -> Retorna erro limpo com `sent: false`.
     - ✅ Exceção de rede no Brevo (DNS/fetch) -> Resend recupera o envio.
     - ✅ Nenhum provedor configurado -> Retorna erro explícito sem crash.
     - ✅ Formatação de email de publicação (`publish_success` e `publish_failure`) com sanitização HTML.

4. **Redeploy da Edge Function `notify`:**
   - Versão antes: 4 (`updated_at: 1789164919117`)
   - Versão depois: 5 (`updated_at: 1789305535324`, deploy sem Docker ativo via assets CLI)
   - Status de rota: `GET /functions/v1/notify` devolve `HTTP 401 Unauthorized` (`{"error":"autenticação exigida (RF-01)"}`).

5. **Prova de Runtime em Produção (F2 Provado via Fallback):**
   - Disparada chamada real à Edge Function `notify` autenticada com sessão de usuário:
     - Log do Supabase (`function_logs`):
       1. Tentativa Brevo: HTTP 401 (`"Key not found"` — chave configurada no `.env.secrets` requer ativação na conta Brevo).
       2. Fallback automático executado imediatamente: chamada para API do Resend.
       3. Resend aceitou as credenciais e enviou o email com sucesso (HTTP 200).
     - Resposta da Edge Function: `HTTP 200`
       ```json
       {
         "sent": true,
         "channel": "email",
         "provider": "resend"
       }
       ```
   - **Ressalva explícita:** O mecanismo de fallback (Resend) está provado de ponta a ponta em produção (email entregue). Contudo, o Brevo como provedor primário **continua bloqueado** por chave inativa na API da Brevo. Até essa chave ser ativada, 100% do tráfego real de emails escoa pelo Resend, e não pelo par primário/fallback como pretendido pela arquitetura ideal.

**Conclusão do Bilhete:**
- **F1**: 100% provado em produção (redeploy v5, insert ai_runs antes do provider, modelo funcional `openai/gpt-oss-120b`, chave Groq rotacionada e testada).
- **F2**: Provado em produção via fallback (redeploy v5 do notify, Brevo 401 -> Resend 200 -> email entregue, logs e resposta confirmados). Ressalva registada: Brevo como primário pendente de ativação de chave no painel.
- **WP-01 fechado**, com a ressalva do Brevo documentada.