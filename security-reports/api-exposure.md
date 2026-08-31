# API Exposure — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura de código das Edge Functions, sync gateway, publishService.

## 1. Superfície API

| Endpoint | Protocolo | Função |
|---|---|---|
| .../functions/v1/ai-gateway | POST + OPTIONS | Geração de conteúdo IA |
| .../functions/v1/linkedin-oauth-callback | GET + OPTIONS | Callback OAuth LinkedIn |
| .../rest/v1/{table} | REST (via supabase-js) | Sync outbox→cloud |

## 2. Achados

### API-01 · INFORMAÇÃO — CORS permissivo (`*`) nas Edge Functions

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Informativa.
- **Arquivos:** `supabase/functions/ai-gateway/index.ts` linha 35,
  `linkedin-oauth-callback/index.ts` linha 26.
- **Descrição:** ambas as funções usam `Access-Control-Allow-Origin: *` com
  métodos e headers abertos. Como ambas exigem autenticação (JWT ou state), o
  CORS permissivo não expõe dados. No entanto, impede `credentials: include`
  e não é melhor prática.
- **Correção recomendada:** restringir Origin ao domínio da app (ou `*` se
  necessário). Não prioritário.
- **Risco residual:** Aceite.

### API-02 · BAIXA — Erros do provedor IA vazam detalhes internos

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Baixa.
- **Arquivo:** `supabase/functions/ai-gateway/index.ts` linha 122.
- **Descrição:** `{ error: "provedor falhou: <message>" }` inclui a mensagem
  de erro do `fetch`, que pode conter detalhes como URL, status code, corpo da
  resposta. Isto pode vazar informação sobre a configuração do provedor ou
  erros de rede.
- **Correção recomendada:** logar a mensagem completa server-side e devolver
  erro genérico ao cliente (ex.: `"erro do provedor de IA"`).
- **Risco residual:** Baixo (mensagem do fetch normalmente não contém dados
  sensíveis, mas pode incluir detalhes da arquitetura).

### API-03 · INFORMAÇÃO — Dados do utilizador enviados ao provedor de IA

- **Estado:** Reproduzida com segurança (código).
- **Criticidade:** Informativa.
- **Arquivo:** `supabase/functions/ai-gateway/index.ts` linhas 114-116.
- **Descrição:** o prompt enviado ao LLM externo (Groq/OpenAI) contém `topic`,
  `story`, `keywords` e `redaction` — dados do utilizador (histórias, regras de
  redação). Isto é inerente ao funcionamento do produto. O risco é (a) a
  confiança no provedor de LLM em não reter dados, (b) a ausência de
  autorização explícita do utilizador para partilhar estes dados com o
  provedor. Deve haver termos de uso ou consentimento explícito.
- **Correção recomendada:** documentar no produto que os dados do prompt são
  enviados ao provedor de IA; garantir que o provedor (Groq/OpenAI) não treina
  com dados da API (verificar política de privacidade do provedor).
- **Risco residual:** Aceite (consentimento implícito pelo uso do produto).

### API-04 · NÃO-ACHADO — Sem dados pessoais ou tokens em respostas

- **Estado:** Não reproduzido.
- **Arquivos:** todas as respostas JSON das edge functions.
- **Descrição:** `ai-gateway` devolve `{ text, runId, promptVersion }` — sem
  tokens, sem dados de outros utilizadores, sem stack traces. `linkedin-oauth-callback`
  devolve `{ ok, message }`. Sem exposição de PII.
- **Veredito:** OK.

### API-05 · NÃO-ACHADO — Sem webhooks expostos

- **Estado:** Não reproduzido.
- **Descrição:** nenhum webhook está configurado ou exposto no repositório.
- **Veredito:** OK.

### API-06 · NÃO-ACHADO — Sync usa tabela fixa (no mass assignment arbitrário)

- **Estado:** Não reproduzido.
- **Arquivo:** `packages/sync/src/map.ts`.
- **Descrição:** `ENTITY_TABLES` é um mapa fixo; `tableFor(entity)` lança erro
  para entidades desconhecidas. O payload do upsert é convertido por `toDbRow`
  (camelCase→snake_case, omite null). **Não há risco de escrita em tabelas
  arbitrárias.**
- **Veredito:** OK.

### API-07 · INFORMAÇÃO — Max rows default 1000 (Supabase API)

- **Estado:** Reproduzida com segurança (config.toml).
- **Arquivo:** `supabase/config.toml` linha 18: `max_rows = 1000`.
- **Descrição:** o limite de 1000 linhas por query REST é razoável para este
  produto (lista de histórias, contactos, etc.). Não há endpoints de
  exportação massiva ou paginação implementada.
- **Risco residual:** Aceite.

## 3. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| API-01 | Informativa | CORS * (com JWT, aceitável) | Reproduzida |
| API-02 | Baixa | Erro do provedor vaza detalhe | A corrigir |
| API-03 | Informativa | Dados do utilizador enviados ao LLM | Reproduzida |
| API-04 | — | Sem tokens/PII em respostas | OK |
| API-05 | — | Sem webhooks expostos | OK |
| API-06 | — | Sync com tabela fixa | OK |
| API-07 | Informativa | max_rows 1000 | OK |

**Conclusão:** a superfície API é pequena e bem controlada. O único achado
com reparação simples é o erro genérico do provedor (API-02).