# Auditoria de módulos — 2026-09-15 — Turno 2/∞

**MÓDULO ATIVO: Media** (concluído neste turno; fila de módulos da missão esgotada — ver fim do relatório)

## Módulo

**2. Media** — `apps/desktop/src/MediaPage.tsx` (168 linhas), `store.ts` (`createMediaItem` :1212-1236, `removeMediaItem` :1244-1247), `packages/sync/src/{map.ts,sync.ts}`, `apps/desktop/src/lib/{authService.ts,syncService.ts}`, `supabase/migrations/20260905000000_media_items.sql`, `supabase/config.toml`, `packages/domain/src/entities/media.ts`.

**Método deste turno (evidência de runtime):** app corrido em modo demo local (`serve-demo.js` — env vazio forçado por `child_process.spawn`, nunca a env do PowerShell que apaga variáveis e cai no `.env` de produção), Chromium via Playwright, persona CTO P4 em onboarding completo. Sondas: `media-probe.js`, `media-journal-probe.js`, `journal-analise2.js` (fora do repo, em `%TEMP%\ghost-audit\`). Fixtures reais: PNG 69 B, `.txt` 1,1 KB, `.bin` 4 MB, payload virtual com nome de 460 caracteres, e um `.txt` "comprovativo" com IBAN e senha como canário de privacidade. Varredura exaustiva de especificações distribuída a sub-agente (resultado incorporado em §Comportamento esperado/Lacunas). Rede monitorada em todas as páginas. HEAD `49d28d2` — todas as linhas citadas foram re-lidas neste turno.

## Personas relevantes

- **P4 (CTO Autor)** — persona operada na sonda; é quem carrega avatar e imagens de post.
- **P2/P3** — mesmos fluxos; nada no módulo distingue personas (não é bug; é registo).
- **Membro de equipa não-owner (RF-13 multi-membro)** — relevante porque `local_path` sincroniza para a tabela com RLS por `is_workspace_member`: qualquer membro do workspace leria o fragmento de conteúdo de ficheiro dos outros (ver LACUNA-01; não foi demonstrado em runtime porque o modo demo não tem cloud — evidência de código: `store.ts:1234` + `map.ts:22` + migração `:28-42`).

## Comportamento esperado (docs, verificado HEAD)

- **`frontend-modules.md:95-100` (§12)**: "Upload local de ficheiros: tipos avatar/imagem de post/comprovativo/outro; **file picker nativo com preview de imagem**; lista com nome, tipo, tamanho; remover item".
- **`plano-implementacao-pendentes.md:79-91` (Fase 3)**: desktop (Tauri) file picker + preview; **persistência local-first com o ficheiro em `dataDir/media/`** + sync opcional para Supabase Storage; entidade `media_item` com `remoteUrl?`; "botão de upload … mostrando **thumbnail**".
- **`README.md:78`**: "Supabase Storage (armazenamento de media e documentos)" apresentado como stack.
- **WP-02 (`wayfinder/tickets/WP-02-contrato-de-persistencia.md:34`)**: `media_item` "Sincroniza — é o asset que o usuário anexou a um post; perder isso é perder trabalho de conteúdo, **não só metadado**".
- **MEDIA-01 (`issue-tracker.md:403`)**: P2 **bloqueado** — "arquitetura: upload p/ Supabase Storage → `remoteUrl`; truncamento é sintoma".
- **PLR (`ghost-profile-linkedin-plr-agent-loop-v2.md:20`)**: toda a entidade com RLS tem "teste positivo e negativo".
- **`guia-de-testes.md`**: **não existe secção Media** — nenhuma aceitação testável do módulo está escrita. (Lacuna de spec, não comportamento.)

## Comportamento observado (runtime desta sessão)

1. **Estado vazio honesto**: "Nenhum ficheiro ainda. Carrega uma imagem acima." + subtítulo "Upload de imagens e ficheiros (avatar, posts, comprovativos)." OK.
2. **Upload "não envia" nada**: ao carregar 4 ficheiros reais (PNG 69 B, TXT 1,1 KB, BIN 4 MB, nome-460) → **zero pedidos de rede** para fora do servidor local (`evidence.json.network` vazio). O item aparece na lista com nome, tipo e tamanho corretos (`69 B`, `4.0 MB`), mas o conteúdo **não é gravado em lado nenhum como ficheiro**: `MediaPage.tsx:70` guarda apenas `localPath: dataUrl.slice(0, 200)`; `remoteUrl: null` (`store.ts:1229`). Em demo, `DemoGateway` (syncService.ts:9-17) finge o envio (upsert = `this.sent.push(table)`) e descarta.
3. **Preview de imagem não entregue**: o cartão de um PNG real renderiza **ícone SVG genérico** `lucide-image` — `<img>` nunca existe no DOM (runtime: `temImgTag:false, temSvg:true`). Contradiz `frontend-modules.md:98` ("preview de imagem") e `plano…:85,90` ("thumbnail"). O truncamento a 200 chars tornaria o preview impossível mesmo que quisessem.
4. **Validação zero no cliente**: `.txt` aceite e rotulado "Avatar · 1.1 KB · plain"; 4 MB aceite sem aviso nem limite (FileReader completo, ~1,5 s até ao cartão); nome de 460 caracteres aceite. O input file **não tem `accept`** (runtime: `accept:null`). O select mantém o último kind (txt ficou "Avatar") — kind não é validado contra o mime.
5. **Canário de privacidade provado**: carreguei um `.txt` "comprovativo" contendo `IBAN: PT50000201231234567890154` e `palavra-passe do banco: S3nh0r4-Banc4ria-2026`. O journal `ghost.outbox.v1:<uid>` no localStorage ficou com o payload `localPath` = prefixo do data URL; **o ficheiro tem 131 bytes → o conteúdo integral (IBAN + senha) ficou decodificável em texto-livre no localStorage** (runtime: `contém IBAN? true | contém palavra-passe? true`). Para ficheiros maiores ficam recuperáveis os primeiros ~133 bytes. Esta coluna é a que `map.ts:22` **sincroniza para o Postgres** (limite do check `local_path ≤ 500` comporta os 200 chars). Não é leak cross-account (chave por uid, `purgeOnLogout` store.ts:413-424); é conteúdo de ficheiro a viajar como "metadado".
6. **Remover sem confirmação**: clique em "Remover" → item desaparece instantaneamente (4→3 cartões), **sem qualquer diálogo** (runtime: `sumiuSemConfirmacao:true`, zero dialogs capturados); enfileira `delete` no outbox (`store.ts:1246`, payload `{}` — suficiente para o `gateway.delete(table, entityId)` de `sync.ts:70`).
7. **F5 em demo**: lista fica vazia (MemoryStore volátil — ADR-001) enquanto o journal mantém as 5 ops media (upserts + delete). Contradiz a expectativa "asset que não se perde" do WP-02 no único modo corrido nesta estação.
8. **Nome > 300 chars = poison-pill silencioso em cloud**: aceite no cliente (observado), viola `CHECK (char_length(original_name) between 1 and 300)` (`20260905000000_media_items.sql:16`) → o flush real rejeitaria para sempre: `markFailed` incrementa `outboxAttempts` (store.ts:492-495) mas **nenhum código lê esse contador** — retry eterno a cada 60 s (`syncService.ts:103-132`), sem cap, sem entrada descartada; `pending().slice(0,100)` (store.ts:482) pode ser ocupado por entradas envenenadas. Nenhum `lastSync` é renderizado em componente algum (grep `.tsx`: zero consumidores de `lastSync`) → **falha de sync invisível para sempre**. (Não reproduzível em demo — não toquei na cloud; evidência de código + runtime do aceite do cliente.)
9. **Tauri `dataDir/media/` não existe**: `src-tauri/src/` só tem o comando `greet` (grep `media|fs|write` HEAD) — o comentário do cabeçalho da migração (`:4`) e os comentários do `MediaPage.tsx:9-12` descrevem cópia local que nunca foi implementada em nenhum platform.
10. **a11y melhor que Concierge**: `aria-label` no select ("Tipo de ficheiro") e no input ("Ficheiro a carregar") (runtime: `a11y-media` confirmou ambos), `aria-label` por item no Remover, erro com `role="alert"` (`:119`). Falta: o label do botão Remover é o único indicativo destructive; sem focus-trap em destrutivos.

## Lacunas encontradas

| # | Classe | Severidade | Descrição e evidência |
|---|--------|-----------|----------------------|
| MEDIA-02 (nova) | Privacidade/segurança | **P1** | Conteúdo de ficheiro (até ~133 bytes; ficheiros pequenos **inteiros**) persistido em texto-livre (base64) no journal localStorage e mapeado para `media_items.local_path` **na cloud** (RLS por workspace membro). Runtime: IBAN+senha decodificados do journal do browser. Ficheiros = comprovativos bancários/IDs, os dados mais sensíveis que o produto pede ao utilizador. Código: `MediaPage.tsx:70` + `store.ts:1224-1234` + `map.ts:22`. O MEDIA-01 trata o truncamento como sintoma cosmético; a consequência conteúdo-no-payload não está bilhetada. |
| MEDIA-03 (nova) | Funcionalidade | **P2** | Promessa de produto "preview de imagem"/"thumbnail" não entregue: cartão renderiza sempre ícone genérico mesmo para PNG. Evidência: runtime `temImgTag:false` + `MediaPage.tsx:135-143`; spec `frontend-modules.md:98`, `plano…:85,90`. |
| MEDIA-04 (nova) | Lógica de negócio | **P2** | Validação cliente-ausente vs constraints DB: `original_name>300` aceite → linha rejeitada no flush com retry **eterno e invisível** (`outboxAttempts` nunca lido — store.ts:492-495; zero consumidores `lastSync` nos .tsx). Aceite do `.txt` como avatar (runtime) mostra que nem kind vs mime é validado. Specs não definem limites de tamanho/tipo nenhures (sub-agente: nenhum doc especifica; único limite real é `file_size_limit=50MiB` global `config.toml:117` — não aplicado na app). |
| MEDIA-05 (nova) | UX | **P3** | Ação destrutiva sem confirmação e sem undo (runtime: clique → sumiu; checklist "confirmar ações destrutivas" falha). `MediaPage.tsx:82-85`. |
| MEDIA-06 (nova) | Comunicação/verdade | **P2** | Documentação à frente da realidade: `README.md:78` "Supabase Storage" como stack — zero buckets (exemplo comentado `config.toml:119-124`, grep bucket/storage no código: nada); comentário da migração `:4` e `media.ts:6-11` prometem cópia para `dataDir/media/` — src-tauri sem nenhuma implementação; `security-reports/database-rls-audit.md:120` "Não há uploads de ficheiros na UI. OK." — falso desde `1392b52`. |
| MEDIA-07 (nova) | Testes | **P2** | `supabase/tests/database/rls.test.sql` sem **qualquer** teste para `media_items` (sub-agente: grep `[Mm]edia` em `supabase/tests` vazio) → viola invariante PLR "teste positivo e negativo" (`plr…v2.md:20`). RLS está definida na migração (`:28-42`) mas não verificada. |
| MEDIA-08 (nova) | UX/estética | **P3** | Cor destructive inline fora do design system: botão "Remover" usa `text-[#e4c56a]` (âmbar = cor de destaque editorial, não de erro) — `MediaPage.tsx:156`; mesmo padrão dos hexes inline do REVIEW-P3. Loading de 4 MB sem feedback (botão não muda; `loading` só visível >instantaneamente — FileReader síncrono até 1,5 s observado). |
| MEDIA-09 (nova) | Coerência de docs | **P2** | "F3 fechado/WP-02 implementado" (`arquitetura-analise-integracoes-2026-09.md:414`, `README.md:88`) convive com MEDIA-01 **bloqueado** (`issue-tracker.md:403`) e com a razão de produto do WP-02 ("perder asset é perder trabalho, não só metadado") — o que sincroniza são só metadados truncados com conteúdo incrustado. O título do MEDIA-01 ("Media sem outbox") está também desatualizado: o outbox existe (`store.ts:1234`) desde o WP-02; só o storage falta. |

**Nota de vigilância (não é lacuna, verificada):** a chave `ghost.onboarding.v1:anon` existe no journal pré-login com estado por-defeito vazio (persona "P2" default, campos "") — confirmei o conteúdo: **nenhum dado de utilizador sob `:anon`**; as escritas pós-login vão para a chave por uid e `markDone` remove-a (onboarding.ts:173-174, 205-206). Nenhuma evidência de leak cross-account neste turno → sem stop condition.

## Checklist de UX (Media)

- **Empty state**: ✓ ("Nenhum ficheiro ainda…") — claro e com instrução.
- **Loading**: △ upload visível ~1,5 s sem qualquer feedback de progresso; `loading:true` só no instante, sem spinners; em ficheiros grandes o browser bloqueia durante o FileReader (`MediaPage.tsx:66` lê o ficheiro inteiro para o rejeitar a seguir).
- **Erro**: △ existe `role="alert"` para ficheiro não lido/não selecionado (`:119-121`), mas não há erros de tamanho/tipo (validação ausente) nem qualquer visibilidade de falhas de sync cloud (MEDIA-04).
- **Ações destrutivas**: ✗ remover sem confirmação, sem undo (MEDIA-05).
- **Copy/tom**: ✓ PT-PT coerente com o produto ("Upload de imagens e ficheiros"); labels dos kinds corretos (Avatar/Imagem de post/Comprovativo/Outro — runtime `kindOptions`).
- **Fricção**: △ o kind não reseta após upload (txt ficou "Avatar"); sem drag-and-drop; sem multi-seleção (input único, `:106`); picker mostra todos os ficheiros (falta `accept`).
- **a11y**: ✓ acima da média do repo (aria-labels em select/file/remover verificados em runtime; `title` no nome truncado `:145`).
- **Consistência DS**: ✗ hex inline âmbar no Remover (`#e4c56a`, MEDIA-08); resto usa tokens.
- **Promessa vs entrega**: ✗✗ "upload" que não armazena ficheiro, "preview de imagem" que mostra ícone, "dataDir/media/" que não existe, "Supabase Storage" sem bucket, "Sync Ativo" com falhas invisíveis (MEDIA-02/03/04/06).

## Ambiguidades de spec (para o Luciano)

1. **O que é o módulo Media no produto?** PRD v2 não o define (zero linhas Media na tabela de funcionalidades); só `frontend-modules.md` §12 o descreve. É "repositório de assets para publicar no LinkedIn" (então precisa storage real + ligação a posts), "gaveta de ficheiros do utilizador" (precisa ficheiros gravados) ou "diário de comprovativos para Billing" (BillingPage não os usa — nada na app consome media_item)? A resposta define a severidade correta de MEDIA-01/02.
2. **O `local_path` com fragmento de conteúdo vai mesmo para a cloud?** O WP-02 decidiu "sincroniza metadados" mas a coluna passa a conter bytes de ficheiro dos utilizadores (MEDIA-02). Aceitável? Precisa de decisão de privacidade antes do bucket existir.
3. **Limites de ficheiro do produto**: nenhum doc especifica tamanho máximo, MIME aceites, nem nº máximo de itens; `50 MiB` global do storage não é spec de Media. Fixar onde?
4. **`guia-de-testes.md` não tem secção Media** — não existe nenhum critério de aceitação testável para as ações acima; não inventei cenários. Escrever secção (e E2E `media.spec.ts` inexistente) é tarefa de spec, não de auditoria.
5. **Referência (Settings) vs Media**: docs usam "upload" para os dois (`prd-v2.md:85` "upload de guias"; a UI regista só URL) — convenho em manter `reference_document` fora do escopo Media; confirmar.

## Fila / condição de paragem

Auditei os **2 módulos pedidos pela missão (Concierge, Media)** — **fila de módulos esgotada**. A regra da missão manda parar aqui e reportar: os candidatos naturais da próxima fila (Calendário/Drafts, Billing, Architect, Onboarding aprofundado) pertencem a nova decisão. A acrescentar, este turno encontrou **3 candidatos a decisão humana** que não me compete tomar: MEDIA-02 (conteúdo de ficheiro no journal/DB), a decisão de arquitetura do MEDIA-01 (bucket Storage vs esconder a página em cloud até existir) e a ausência total de critérios de aceitação de Media (ponto 4 acima).

**MÓDULO ATIVO: nenhum — fila da missão esgotada, à espera do Luciano.**

---
*Não fiz: nenhuma alteração a código, migrações, configuração, testes, dados ou segredos; nada escrito na cloud (nenhum pedido de produção foi feito deste turno — o único servidor foi o dev local com env forçado vazio); nenhuma reposição de dados nem reset de reprocessamento; este ficheiro (`docs/auditoria-2026-09-15-modulo-media.md`) é o único artefacto criado no repo, além do relatório Concierge do turno anterior.*
