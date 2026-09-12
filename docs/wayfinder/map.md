---
id: WP-MAP
title: "Wayfinder — Resíduo Ghost Profile v2 (F1–F12)"
labels: [wayfinder:map]
status: open
created: 2026-09-12
---

# Wayfinder — Resíduo Ghost Profile v2 (F1–F12)

## Destination

Chegar ao fim com **cada um dos achados F1–F12** de
`docs/arquitetura-analise-integracoes-2026-09.md` §6 **fechado com prova de runtime** ou
**explicitamente decidido** (sincroniza / é local por desenho / aceita-se o risco) e
essa decisão gravada onde alguém a vá encontrar (bilhete fechado + ADR ou comentário no
código). O mapa está claro quando não restar nada por decidir antes de alguém executar as
Fases 4–7 do `docs/plano-implementacao-faseado-ghost-profile-v2.md`.

## Notes

- **Censo inicial (não é decisão, é ponto de partida):** `docs/relatorio-estado-ghost-profile-v2-2026-09-12.md`
  — o que está feito, em andamento, pendente e as 8 inconsistências entre arquitetura,
  plano e código, com evidência `file:line`. A primeira versão deste censo creditou mal duas
  atribuições de commit (corrigido em §5.5 do relatório): tudo o que lá está foi relido à mão
  depois da correcção, e é esse o padrão que os bilhetes têm de seguir.
- **Planear, não fazer** (override declarado pelo operador a 12/09): os bilhetes resolvem
  decisões e **verificação**. Nenhum bilhete deste mapa implementa Fase 4–7; a execução fica
  para quem for construir, com as decisões deste mapa como entrave.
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
  (leitura directa + sondas ao vivo) e vivem no relatório. Restam dois factos que só se obtêm com
  credenciais humanas — o que está aplicado no projeto e **que versão JSR** a função deployada
  importa — e ambos estão enrolados no checklist do WP-01, não em bilhetes de pesquisa.
- **WP-08 não é um achado F nem uma Fase:** é o canal por onde a Fase 1 chega ao que corre em
  produção. Sem ele, "F1 fechado" não quer dizer nada — por isso está no mapa.
- Ações com efeito externo (publicar de facto no LinkedIn, `db push`/`db reset`, merges de
  produção, rotação de segredos) são **sempre** humanas — este mapa prepara-lhes o checklist,
  não as executa.

## Decisions so far

<!-- um por bilhete fechado; o detalhe vive no bilhete -->

(nenhum — mapa aberto em 12/09/2026)

## Not yet specified

- **Storage de media** (`media_item.localPath` → `remoteUrl` via Supabase Storage): só se
  torna questão bilhetável se WP-02 decidir sincronizar `media_item`. Reaparece daqui o ciclo
  `MEDIA-01` do tracker, que está bloqueado por arquitetura desde 05/09.
- **Guarda partilhada para ai-gateway**: se WP-04 decidir rate-limit persistente em vez de
  aceitar a quota de BD, a mesma infraestrutura (tabela dedicada vs Redis) serve o ciclo
  `IDEM-01` (idempotência in-memory). O desenho do bilhete depende do resultado de WP-04.
- **Padrão de prova "ponta-a-ponta" sem ações externas**: o plano v2 dá a publicação LinkedIn
  como "feita e confirmada por sonda ao vivo" quando a arquitetura diz o contrário (§9: troca
  de código e publicação não exercidas). O que conta como prova aceitável firma-se em WP-01;
  só depois é que se sabe se isto é um bilhete ou uma linha do relatório.
- **Honestidade de proveniência no `MemoryStore`**: se WP-06 decidir cloud-first puro, há que
  decidir o que a UI diz quando um ecrã é volátil por natureza (perde-se em F5). O texto e o
  alcance desse aviso dependem de WP-02 e WP-06.
- **`integration_connection`**: lê ao vivo, nunca escreve via sync (o guard CSRF/replay do
  OAuth callback proíbe-o). WP-02 decide o estatuto; se a resposta for "sincronizar só alguns
  campos", isso é bilhete novo.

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
