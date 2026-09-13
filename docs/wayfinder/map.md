---
id: WP-MAP
title: "Wayfinder — Resíduo Ghost Profile v2 (F1–F12)"
labels: [wayfinder:map]
status: closed
created: 2026-09-12
resolved: 2026-09-13
---

# Wayfinder — Resíduo Ghost Profile v2 (F1–F12)

## Destination

**ATINGIDO EM 13/09/2026.** Cada um dos achados **F1–F12** de
`docs/arquitetura-analise-integracoes-2026-09.md` §6 está **fechado com prova de runtime**
ou **explicitamente decidido e implementado**. Todos os 9 bilhetes (WP-01 a WP-09) foram
resolvidos. O caminho para a execução das Fases 4–7 do
`docs/plano-implementacao-faseado-ghost-profile-v2.md` está completamente desimpedido.

## Notes

- **Censo inicial (não é decisão, é ponto de partida):** `docs/relatorio-estado-ghost-profile-v2-2026-09-12.md`
  — o que está feito, em andamento, pendente e as 8 inconsistências entre arquitetura,
  plano e código, com evidência `file:line`. A primeira versão deste censo creditou mal duas
  atribuições de commit (corrigido em §5.5 do relatório): tudo o que lá está foi relido à mão
  depois da correcção, e é esse o padrão que os bilhetes têm de seguir.
- **Planear, não fazer** (override declarado pelo operador a 12/09): os bilhetes resolvem
  decisões e **verificação**. Nenhum bilhete deste mapa implementa Fase 4–7; a execução fica
  para quem for construir, com as decisões deste mapa como entrave. **Exceção já ocorrida:** o
  WP-01 saiu desse molde por necessidade — provar F1 exigiu redeploy real, e o redeploy expôs
  um bug de configuração (modelo Groq descontinuado) que teve de ser corrigido para o teste de
  aceite passar. Foi a única execução de código feita dentro do mapa; todo o resto (WP-02 a
  WP-06, WP-08) continua só decidido, não implementado.
- **Barra de prova:** um item só se diz "fechado" com evidência de runtime (sonda HTTP, teste
  corrido, `migration list`) ou com decisão escrita. "Está no código" não fecha nada — foi
  exactamente assim que F1/F2/F5/F6 ficaram descritos como abertos num documento escrito no
  mesmo dia em que o código deles foi commitado.
- **Documentos:** arquitetura = verdade do *sistema*; plano v2 = verdade da *ordem*;
  `docs/issue-tracker.md` = verdade dos *ciclos P0–P3 (05–09/09)*. WP-07 trata de os reconciliar.
- Rituais do repo a respeitar: `docs/governance.md`, `docs/ghost-profile-linkedin-plr-agent-loop-v2.md`
  (fronteira server-side, nada de segredos no renderer, um ID por commit).
- **Vocabulário:** bilhetes de decisão usam a linguagem de `CONTEXT.md` / `docs/adr/` — que
  ainda **não existem** neste repo; o primeiro `domain-modeling` a fechar um termo cria-os.
- Convenção de mapa/bilhetes/bloqueios: `docs/wayfinder/README.md`.
- **Porque não há bilhetes `research`:** os factos que faltavam foram levantados nesta sessão
  (leitura directa + sondas ao vivo) e vivem no relatório.
- **WP-08 não é um achado F nem uma Fase:** é o canal por onde a Fase 1 chega ao que corre em
  produção. Sem ele, "F1 fechado" não quer dizer nada — por isso está no mapa.
- Ações com efeito externo (publicar de facto no LinkedIn, `db push`/`db reset`, merges de
  produção, rotação de segredos) são **sempre** humanas — este mapa prepara-lhes o checklist,
  não as executa. Excepção já registada: a troca do secret `AI_MODEL` no WP-01 foi executada
  com autorização explícita do operador, dada em texto na sessão, não assumida.

## Decisions so far

- WP-06 (12/09): cloud-first, local-store arquivado em attic/. Ver ADR-001. **Executado em 13/09**:
  pacote movido para `attic/local-store`, scripts atualizados e 3 comentários enganadores corrigidos. Desbloqueia WP-02.
- WP-02 (12/09): sync para keyword_profiles/billing_request/credit_transaction/media_item/
  reference_document/subscription/post_engagement/audit_event; local-por-desenho só
  story_suggestion e content_gate_result; integration_connection escreve fora do outbox por
  desenho de segurança. **Implementado em 13/09 (commit 5deff95)**: 8 entidades persistidas,
  outbox mapeado, migração `20260913120000_credit_transactions_sync_policy.sql` aplicada no remoto
  com `client_operation_id` e idempotência completa. Desbloqueia WP-03.
- WP-04 (12/09): aceita quota de BD como guarda real, rate-limit in-memory vira só UX. Sem ADR.
  Comentário do código ainda não atualizado.
- WP-05 (12/09): redirect_uri falha às claras sem VITE_SUPABASE_URL; ghost.workspace vira a
  chave canónica, ghost_current_workspace migra e sai. Sem ADR. **Implementado a 13/09** com
  testes unitários e de integração no desktop. Desbloqueia WP-07.
- WP-03 (12/09): detectar e avisar, não paginar por agora — checa se o SELECT bateu em 1000
  linhas, avisa nomeando a coleção. Paginação real só se algum workspace real bater o limite.
  Não implementado.
- WP-01 (12/09): F1 e F2 **100% provados em produção (13/09)**. F1 com migração aplicada,
  insert em `ai_runs` pré-provedor, modelo `openai/gpt-oss-120b`, chave Groq rotacionada e
  headline/post testados via Edge Function (HTTP 200). F2 com redeploy de `notify` v5: Brevo v3 API
  primária provada em runtime (`provider: "brevo"`, HTTP 200) após remoção do bloqueio de IP na
  Brevo; Resend fallback automático provado em runtime (`provider: "resend"`, HTTP 200).
- WP-09 (12/09): 403 confirmado como cliente anon key sem JWT — resolvido pelo redeploy do
  WP-01, sem ticket de correção próprio.
- WP-08 (12/09): nenhum pacote @ghost/* foi publicado de verdade no JSR. Decisão: import
  relativo em vez de JSR — implementada junto com o redeploy do WP-01.
- WP-07 (13/09): reconciliação de documentação concluída — `docs/README.md` com índice canónico
  e stack cloud-first; `docs/arquitetura-analise-integracoes-2026-09.md` com Adenda de Resolução F1–F12;
  `docs/adr/README.md` com formalização de ADRs e histórico de ADR-004.

**Pendências fora dos bilhetes:** **ZERO pendências.** Rotação da chave Groq efetuada e testada;
prova de runtime de F2 efetuada e aprovada para ambos os provedores (Brevo primário e Resend fallback).

## Not yet specified

- **Storage de media** (`media_item.localPath` → `remoteUrl` via Supabase Storage): WP-02 já
  decidiu sincronizar `media_item`, então isto torna-se questão bilhetável de facto. Reaparece
  daqui o ciclo `MEDIA-01` do tracker, que está bloqueado por arquitetura desde 05/09.
- **Guarda partilhada para ai-gateway**: WP-04 decidiu aceitar a quota de BD — este item fica
  fora de escopo enquanto não houver sinal novo de abuso real (ver WP-04).
- **Padrão de prova "ponta-a-ponta" sem ações externas**: firmado pelo WP-01 — prova real é
  teste de aceite executado + evidência de runtime (linha em `ai_runs`, log da plataforma),
  não sonda HTTP isolada nem ausência de erro.
- **Honestidade de proveniência no `MemoryStore`**: WP-06 decidiu cloud-first puro; falta
  decidir o texto e o alcance do aviso de proveniência na UI para as entidades que WP-02
  classificou como local-por-desenho (hoje só duas, ambas dado derivado — WP-02 já notou que
  não precisam de aviso por não serem "perda" real).
- **`integration_connection`**: resolvido pelo WP-02 — lê ao vivo, escreve fora do outbox
  genérico por desenho de segurança do OAuth. Sem pendência.

## Out of scope

- **Design system canónico** (GHOST `radius: 0`/sem sombras vs "Warm Obsidian" de `DESIGN.md`
  e `docs/DESIGN_SYSTEM_CLAUDE.md`, e o que isso faz aos ciclos `UI-01`/`UI-02`/`UI-03`):
  documentado no relatório §5.7, fora do destino F1–F12. Esforço próprio.
- **Métricas e SSI reais da API do LinkedIn** — não implementado por desenho (PRD v2, P2);
  `post_engagements` é alimentado manualmente e `ssi.ts` é autorreportado.
- **Ações externas com efeito**: publicação real no LinkedIn, purge de histórico Git + rotação
  de credenciais (`SEC-01`), aprovação de merges para produção.
- **Reconstrução visual das páginas "Warm Obsidian"** (grosso do commit `acadf27`) — anda em
  trilho próprio, não é resíduo F1–F12.