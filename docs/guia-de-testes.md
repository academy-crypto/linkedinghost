# Guia de Teste — Ghost Profile LinkedIn

> Versão: Fase B (PRD v1.2) · 216 testes unitários · typecheck EXIT 0

---

## 1. Pré-requisitos

| Item | Valor |
|---|---|
| URL local | `http://localhost:1420` |
| Supabase URL | no teu `.env` (`VITE_SUPABASE_URL`) — não escrever o valor real na doc |
| Credenciais de login | conta de teste local via `.env` (`TEST_EMAIL` / `TEST_PASSWORD`) — nunca valores reais na doc |
| Conta | Criada no Dashboard → **Authentication → Users** (Active) |
| `.env` | `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` preenchidos |

---

## 2. Fluxo de Login

### 2.1. Ecrã de autenticação

**O que vê:** formulário centrado com campos Email e Password, botão "Entrar" e "Criar conta".

**Inputs:**
| Campo | Valor de teste | Notas |
|---|---|---|
| Email | `${TEST_EMAIL}` (do `.env`) | `type="email"`, validado no frontend |
| Password | `${TEST_PASSWORD}` (do `.env`) | `type="password"`, mínimo 6 caracteres |

**Ações:**
- ✅ **Entrar**: clicar "Entrar" → autentica via `POST /auth/v1/token?grant_type=password` → redireciona para o Onboarding (ou Dashboard se já tiver workspace)
- ✅ **Criar conta**: aparece apenas com cloud configurada → `POST /auth/v1/signup` → se email já existir, tenta login automático
- ❌ **Email vazio**: botão desativado
- ❌ **Password vazia**: botão desativado
- ❌ **Credenciais erradas**: mostra erro "Invalid login credentials"

**Fluxo alternativo (demo):** sem `.env` configurado, aceita qualquer email+password não vazios e cria sessão demo.

**Validação pós-login:** após login bem-sucedido, o header mostra:
> `Conta: {workspace.name} · persona {persona} · sessão {email}`

---

## 3. Onboarding — 3 passos (Jornada 1)

Acesso: primeiro login ou botão "Onboarding" no header.

### 3.1. Passo 1 — Conta e perfil

**O que vê:** formulário "Define a tua Voz Executiva" com:

| Campo | Input | Valor de teste | Obrigatório |
|---|---|---|---|
| Nome da conta / marca | `<input>` | `Marca de Teste` | ✅ |
| **Headline do LinkedIn** | `<input maxlength=300>` | `Diretora de Engenharia · a escalar equipas de plataforma` | ❌ (opcional, mas é ela que a IA usa) |
| Perfis editoriais | **6 botões** (grelha), não um `<select>` | clicar em `Tech Founder / C-Level` | ❌ |
| SSI do LinkedIn | `<input type="number" min=0 max=100>` | `82` | ❌ (opcional, 0–100) |
| Tom de voz | 4 atalhos + `<input>` de texto livre | sugestão do perfil, ou `neutro e ponderado` | ❌ (default preenchido) |
| Para quem escreves | `<textarea>` | `Gestores de equipa em scale-ups` | ✅ |
| Área em que és referência | `<input>` | `segurança corporativa` | ❌ (etiqueta "Opcional") |
| Público prioritário | `<input>` | `CISOs de empresas cotadas` | ❌ (etiqueta "Opcional") |

> **Este Passo 1 foi corrigido a 2026-09-24** (plano
> `ghost-profile-linkedin-plano-onboarding-preenchimento-2026-09-24.md`) **e a
> 2026-09-25** (headline editável no próprio ecrã). A versão anterior deste guia
> descrevia um `<select>` de persona — já não existe. Há agora um cenário próprio
> para a validação humana em `docs/roteiro-testes-manuais-usuario.md` → **Cenário O**.

**Ações (regra atual):**
- ✅ Escrever a headline no próprio ecrã → fica no `Profile` da conta ao gerar,
  censurada pelo termo proibido tal como o texto importado
- ✅ O import do `Profile.csv` preenche a **headline** (e não o nome da conta,
  como fazia antes)
- ✅ Preencher o nome → o botão continua desativado enquanto o público estiver vazio
- ✅ Clicar num perfil → **Tom** e **Para quem escreves** são preenchidos com o
  preset da persona (P4 → "visão, concisão e liderança" / "investidores, parceiros
  e liderança de mercado") → botão "Continuar para Proteção" fica ativo
- ❌ Um SSI inválido (`62,5`, `150`) → erro **debaixo do campo**, e o botão de
  continuar desativado. Os saltos de navegação no topo bloqueiam da mesma forma
- ✅ SSI vazio → não é erro (é opcional)
- ✅ F5 a meio do Passo 1 → nome, headline, perfil escolhido e sugestões voltam
  intactos

**O que conta como falha:**
- ❌ Dois cartões acesos ao mesmo tempo. Os 6 cartões cobrem só 3 níveis de
  carreira, por isso a seleção é feita pelo **cartão**, não pela persona — era a
  causa do achado 3.1.
- ❌ Texto escrito pela pessoa substituído por uma sugestão ao trocar de perfil.
- ❌ Um código interno ("P2", "P4") visível no ecrã.
- ❌ Alguém a ter de sair da app para corrigir a headline.

### 3.2. Passo 2 — Proteção & Redação

**O que vê:** formulário "Regras de Proteção & Anonimização".

| Campo | Input | Valor de teste | Obrigatório |
|---|---|---|---|
| Termo proibido / confidencial | `<input>` | `Cliente X` | ✅ |
| Termo substituto | `<input>` | `um cliente do setor hoteleiro` | ❌ (mas recomendado) |
| Frases e ideias que não queres usar | `<textarea>` (uma por linha) | `guru` | ❌ |

**Ações:**
- ✅ Preencher termo proibido → botão "Continuar para História" ativo
- ❌ Termo proibido vazio → botão desativado
- ✅ Clicar "Continuar" → avança para passo 3 (História)

### 3.3. Passo 3 — História

**O que vê:** formulário "Conta uma História de Impacto" com campos:

| Campo | Input | Valor de teste | Obrigatório |
|---|---|---|---|
| Título (o tema) | `<input>` | `Como reduzimos o onboarding de 3 semanas para 3 dias` | ✅ |
| Contexto (situação) | `<textarea>` | `A equipa crescia rápido e os novos contratados demoravam 3 semanas a ficar produtivos` | ✅ |
| Facto (o que aconteceu) | `<textarea>` | `Implementámos um programa de mentoria e reduzi o onboarding para 3 dias` | ✅ |
| Número | `<input>` | `+40% de retenção` | ❌ |
| Categoria | `<select>` | `Aprendizagem` | ✅ (default "learning") |

**Ações:**
- ✅ Com título, contexto e facto preenchidos → aparece botão "Gerar primeiro rascunho"
- ❌ Um dos 3 campos obrigatórios vazio → hint "Preenche o título, o contexto e o facto"
- ✅ Clicar "Gerar primeiro rascunho" → gera rascunho com gate → mostra resultado

### 3.4. Resultado do rascunho

**O que vê:**
- ✅ "Primeiro Rascunho Editorial Gerado"
- ✅ Faixa **«Proteção verificada»** (achado 3.2): diz o que a regra de
  confidencialidade fez, citando o termo e o substituto. Aparece **também** quando
  não foi importado nenhum `Profile.csv`. Se o termo proibido sobreviver ao texto
  gerado, a mesma faixa tem de dizer «ainda aparece no rascunho» — uma confirmação
  automática seria pior do que não ter nada.
- ✅ Badge de origem (`SourceBadge`): "✨ Gerado por IA" ou "✍️ Escrito à mão"
- ✅ Corpo do post com hook + desenvolvimento + conclusão + CTA
- ✅ Resultado do gate em palavras ("Aprovado" / "Por rever"), não o enum `APPROVED`
- ✅ Botões "Aqui está o meu perfil" / "Auditar o meu perfil agora" / "Aceder ao
  Dashboard Editorial"

**Validação do gate:** verificar que o texto gerado:
- ✅ Tem hook nas primeiras 2 linhas (contradiction, number_result, story_open, question_challenge, polarizing_statement)
- ✅ Tem estrutura em 3 atos (hook, development, conclusion)
- ✅ Tem CTA com pergunta específica (não "o que achas?")
- ✅ Usa ≥2 keywords do perfil
- ✅ ≤5 hashtags
- ✅ Sem termos de redação proibidos
- ✅ Sem clichês da lista FORBIDDEN_CLICHES
- ✅ Sem referência ao empregador (quando configurado)

---

## 4. Dashboard

### 4.1. Cartão de auditoria

**O que vê:** score de completude do perfil (0-100), lacunas e recomendações.

**Valores esperados (após onboarding):** score baixo (~20-30) porque só tem headline/summary vazios.

### 4.2. Último rascunho

**O que vê:** corpo do rascunho, resultado do gate, botões "Publicar" e "Editar".

**Ações:**
- ✅ **Editar**: abre o `DraftEditor` com validação em tempo real (writing rules)
- ✅ **Publicar**: abre o `PublishDialog` (ver secção 4.4)
- ✅ **Cancelar edição**: volta à visualização

### 4.3. Lista de conteúdos

**O que vê:** tabela de todos os conteúdos com status (draft/ready/published).

**Para itens publicados:**
- ✅ Inputs de "Likes" e "Comentários" (números, min 0)
- ✅ Botão "Registar interações"
- ✅ Resumo de interações registadas

### 4.4. Publicar (PublishDialog)

**O que vê:** modal de confirmação com:

| Campo | Valor |
|---|---|
| Pré-visualização | Corpo do post em caixa cinzenta |
| Checkbox confirmação | "Confirmo que quero publicar este conteúdo no meu perfil LinkedIn" |
| Modo demo | Badge "⚠️ LinkedIn não ligado" quando não há token OAuth |

**Ações:**
- ✅ Sem confirmação → botão "Publicar" desativado
- ✅ Com confirmação + demo → "Publicar (demo)" → mostra "🧪 Publicado em modo de demonstração"
- ❌ Fechar sem publicar → modal fecha

### 4.5. Sincronização

**Botão "Sincronizar":** corre o `SyncEngine` do outbox local → cloud.

**Resultado:**
- ✅ Com cloud: envia operações pendentes via Supabase REST (RLS)
- ✅ Sem cloud: `DemoGateway` marca tudo como enviado
- ✅ Mostra sumário: "Último sync: X enviado(s), Y com erro"

---

## 5. Calendário Editorial

### 5.1. Sugestões de temas

**O que vê:** lista de sugestões geradas pelo `suggestCalendarTopics` (baseado em keywords + histórias).

**Ações:**
- ✅ Botão "Gerar" ao lado de cada sugestão → gera rascunho sobre esse tema
- ✅ Toggle "Usar IA na geração" → com IA usa `AiGateway` (quota + AiRun), sem IA usa `generateFirstDraft` offline

### 5.2. Entradas da semana

**O que vê:** lista de entradas no calendário com status.

### 5.3. Gerado recentemente

**O que vê:** corpo do conteúdo gerado + resultado do gate.

---

## 6. Banco de Histórias

### 6.1. Sugestão de hoje

**O que vê:** cartão verde com a história menos usada (sugerida pelo `suggestLeastUsedStory`).

**Ações:**
- ✅ Botão "Usar agora" → regista +1 uso (`registerStoryUse`)

### 6.2. Lista de histórias

**O que vê:** todas as histórias com:
- Categorias (learning, win, decision, team, failure, vision, brand)
- Contagem de usos
- Data da última utilização
- Botão "+1 uso"

---

## 7. Contactos (CRM)

### 7.1. Novo contacto

| Campo | Input | Valor de teste |
|---|---|---|
| Nome | `<input>` | `Ana Silva` |
| Empresa | `<input>` | `Grupo Hoteleiro X` |
| Função | `<input>` | `Directora de Marketing` |
| Tags | `<input>` | `hoteleira, luanda, decisora` |
| Prioridade | `<select>` | `Prioridade: alta` |

**Opções de prioridade:** `standard` (default), `high`, `critical`

**Ações:**
- ✅ Nome preenchido → botão "Adicionar contacto" ativo
- ❌ Nome vazio → botão desativado
- ✅ Adicionar → aparece na lista com tags `#hoteleira #luanda #decisora` e badge "alta"

### 7.2. Lista de contactos

**O que vê:** nome, empresa · função, prioridade, tags, botão "Remover".

**Tags visuais:** prioridade crítica → vermelho, alta → âmbar, standard → sem cor.

---

## 8. Concierge — Copiloto e Pacote Mensal

**O que vê:** duas vistas alternáveis no topo — `Chat Copiloto` e `Pacote em Bloco`. Um pill âmbar "Modo demonstração — sem motor IA ligado" e um banner `role=status` lembram que o chat não chama IA real.

**Fluxo:**
- ✅ A página abre no **chat**, com estado vazio real (sem conversa inventada)
- ✅ O pacote **gera ao abrir o separador "Pacote em Bloco"** (não ao entrar na página), usando `generateConciergePackage` com perfil + keywords + histórias + voz + regras de redação reais
- ✅ Mostra métricas, auditoria, calendário sugerido e rascunhos com status do gate (RF-03)

**Ações:**
- ✅ Botão "Regenerar pacote" → recalcula tudo
- ✅ Botão "Aprovar pacote em bloco (N)" → rascunhos com gate aprovado viram conteúdo `approved` no store e os temas entram no Calendário Editorial real em slots FUTUROS (amanhã em diante, 09:30) — aprovar nunca publica de imediato (aprovação única, PRD §7)
- ✅ RF-06: `reuseCount` das histórias só incrementa na APROVAÇÃO do pacote — gerar/abrir o separador não conta uso
- ✅ No chat: "Inserir no Calendário Editorial" persiste o conteúdo completo do rascunho e marca a posição como `draft` (a publicação exige aprovação — RF-05); "Abrir no Architect" navega com o rascunho de trabalho; "Variação de Hook" gera 3 ganchos distintos com o estado real do gate visível em cada cartão

---

## 9. Progresso (Maturidade)

### 9.1. Nível atual

**O que vê:** badge do nível (Foundation → Top Voice eligible) + barra de progresso.

**Níveis (em ordem):**
1. `foundation` — Fundação
2. `solid_profile` — Perfil robusto
3. `consistent_content` — Conteúdo consistente
4. `topical_authority` — Autoridade temática
5. `top_voice_eligible` — Elegível para Top Voice

### 9.2. Métricas contínuas

- Auditoria (score)
- Posts nas últimas 6 semanas
- Tipos de abertura (hook diversity)
- Formatos usados
- Contactos prioritários ativos
- Melhor reauditoria (90 dias)

### 9.3. Ligaçãodo LinkedIn

**O que vê:** "Ligada. Publicação real disponível." ou "Não ligada — publicação em modo de demonstração."

### 9.4. Evolução (snapshots)

**O que vê:** timeline de snapshots de maturidade com data, nível, e SSI (se preenchido).

### 9.5. Checklist de critérios

**Critérios (10):**
1. `workspace_configured` — Conta criada
2. `voice_configured` — Voz e público definidos
3. `audit_completeness_70` — Auditoria ≥ 70
4. `cadence_met_6_weeks` — Cadência nas últimas 6 semanas
5. `hook_diversity_3_of_4` — 3 tipos de abertura diferentes
6. `format_diversity_2_types` — 2 formatos de conteúdo
7. `stories_used_recently` — História usada recentemente
8. `high_priority_contact_active` — Contacto prioritário ativo
9. `audit_reaudit_85_90d` — Reauditoria ≥ 85
10. `self_nomination_submitted` — Auto-nomeação submetida

### 9.6. Coaching por IA

**Ações:**
- ✅ Botão "Gerar recomendações por IA"
- ✅ Sem provedor real → "Provedor não configurado — recomendações determinísticas" (usando `deriveRecommendations`)
- ✅ Com provedor real → recomendações priorizadas por IA
- ✅ Se todos os critérios cumpridos → "Todos os critérios estão cumpridos"

### 9.7. Dados opcionais

| Campo | Input | Valor |
|---|---|---|
| SSI autorreportado | `<input type="number" min=0 max=100>` | `55` |
| Auto-nomeação submetida | `<input type="checkbox">` | `true` |

**Ações:**
- ✅ Botão "Recalcular" → atualiza maturidade com SSI + auto-nomeação
- ❌ SSI < 0 ou > 100 → botão desativado

---

## 10. Definições

### 10.1. Conta e perfil

| Campo | Input | Valor de teste |
|---|---|---|
| Nome da conta | `<input>` | `Marca de Teste` |
| Persona | `<select>` | `P2 — Gestor de nível médio` |
| Tom de voz | `<input>` | `prático e direto` |
| Objetivos (público-alvo) | `<textarea>` | `Gestores de equipa em scale-ups` |

**Ações:**
- ✅ Botão "Guardar alterações" → mostra "Guardado ✓" por 2s
- ✅ Mudar persona → mostra aviso "Mudar de persona não altera as keywords já guardadas"

### 10.2. Redação de dados sensíveis

| Campo | Input | Valor |
|---|---|---|
| Termo proibido | `<input>` | `nome do cliente` |
| Substituto | `<input>` | `um cliente do setor` |

**Ações:**
- ✅ Adicionar regra → aparece na lista
- ✅ Editar regra → inline com inputs, botão "Guardar" / "Cancelar"
- ✅ Ativar/Desativar → toggle com `line-through` quando inativa
- ✅ Remover regra → desaparece da lista

### 10.3. Keywords (perfil de SEO)

| Campo | Input | Valor |
|---|---|---|
| Keywords prioritárias | `<input>` | `liderança, gestão de equipa, scale-up` |
| Keywords de diferenciação | `<input>` | `onboarding acelerado, mentoria` |

**Ações:**
- ✅ Botão "Guardar keywords" → persiste e mostra "Preset inicial: {preset}"

### 10.4. Biblioteca de referência

| Campo | Input | Valor |
|---|---|---|
| Título | `<input>` | `Guia de branding` |
| URL do documento | `<input>` | `https://docs.example.com/branding.pdf` |
| Tipo de documento | `<select>` | `Branding` |

**Tipos:** `branding`, `seo`, `industry`, `voice`

**Ações:**
- ✅ Adicionar documento → aparece na lista com tipo e URL
- ❌ Título ou URL vazio → botão desativado
- ✅ Remover documento → desaparece

---

## 11. Validação de Escrita (Writing Rules — RF-1.1)

### 11.1. Palavras banidas (17)

Bloqueante se encontrada no texto:
`robusto, holístico, transformador, ecossistema, sinergias, mergulhar em, desvendar, no cenário atual, cada vez mais, nos dias de hoje, no mundo atual, vale ressaltar, é importante destacar, sem dúvida, certamente, absolutamente, com certeza`

### 11.2. Transições proibidas (9)

Bloqueante se encontrada:
`não esperava o que aconteceu a seguir, aprendi nesse momento algo que uso até hoje, a verdade é que, foi aí que percebi, essa experiência me ensinou, o que poucos percebem é, isso mudou tudo, exatamente isso, é exactamente isso`

### 11.3. Pontuação proibida

- `—` (U+2014) — travessão
- `–` (U+2013) — meia-risca
- `- ` no início de linha

### 11.4. Title case (aviso, não bloqueante)

Se ≥3 palavras começam por maiúscula → aviso "Título em title case".

### 11.5. Aberturas proibidas por tipo

**DM:** `grato pela conexão, grata pela conexão, obrigado por aceitares, obrigada por aceitares`

**Comentário:** `exatamente isso, ótimo ponto, óptimo ponto, obrigado por partilhar, obrigada por partilhar, obrigado pela partilha, obrigada pela partilha, agradeço`

---

## 12. Geração com IA (generateWithValidation — RF-1.2)

### Operações Fase B disponíveis

| Operação | Input variables | Output type | Prompt |
|---|---|---|---|
| `generate_cold_connection` | contact, topic, insight, feedback | `dm` | DM para conexão fria |
| `generate_follow_up` | contact, detail, topic, feedback | `dm` | Follow-up personalizado |
| `generate_post_connect_dm` | contact, detail, topic, feedback | `dm` | DM pós-conexão (48h) |
| `generate_dm_conversion` | contact, detail, topic, feedback | `dm` | Conversão de like/comentário em DM |
| `generate_strategic_comment` | postText, postType, contact, topic, feedback | `comment` | Comentário por tipo de post (`técnico`, `motivacional`, `dados`, `polémico`, `inglês`) |

### Loop de regeneração
1. Chama gateway → `validateWriting(text, outputType)` 
2. Se violações bloqueantes e restarem tentativas → injeta `feedback` nas variables e regenera
3. `maxAttempts` (default 2) configura o número máximo de chamadas

---

## 13. Sincronização (Sync)

### Fluxo do outbox
1. Operações locais (create/update/delete) são registadas no outbox
2. Botão "Sincronizar" → `SyncEngine.runOnce()` → processa pendentes
3. Com cloud: `SupabaseGateway` usa token da sessão (RLS) para upsert/delete no REST
4. Sem cloud: `DemoGateway` marca como enviado sem contactar servidor

---

## 14. Cenários de teste recomendados

### 14.1. Fluxo feliz (smoke test)
1. Login com a conta de teste do `.env` (`TEST_EMAIL` / `TEST_PASSWORD`) ✅
2. Onboarding completo (3 passos) → rascunho gerado ✅
3. Dashboard → ver auditoria e rascunho ✅
4. Editar rascunho → verificar validação de escrita ✅
5. Publicar (demo) → confirmar modal e resultado ✅
6. Sincronizar → ver sumário ✅
7. Contactos → adicionar e listar ✅
8. Calendário → gerar rascunho ✅
9. Progresso → ver maturidade e coaching ✅
10. Definições → alterar keywords e guardar ✅

**Cobertura automatizada (E2E-02, reescrito 2026-09-14 contra a UI pós-`acadf27`)**:
os passos 1–3 + navegação Calendário/Histórias/Leads correm em
`apps/desktop/e2e/onboarding.spec.ts` em modo demo (sem rede). Nota de
realidade: os passos 4–7 e 9–10 **não são cobertos pelo Playwright** — o
botão do dashboard chama-se "RF-01 Sync Ativo" (não "Sincronizar") e a
página de Contactos só é alcançável por CTA dentro do Progresso (a sidebar
pós-`acadf27` navega para "Leads & CRM Social") — manter como teste manual
até bilhete de automatização. **Novos cenários automatizados obrigatórios de
regressão** (adicionados nesta sessão): `F5 recupera o ecrã` (RELOAD-01) e
`sessão demo sobrevive ao F5`; a nível unit, a troca de conta sem reload
tem de limpar a store e o journal do tenant anterior (LEAK-01,
`outboxJournal.test.ts`) e os eventos de auth não podem navegar
(`App.authEvents.test.tsx`).

### 14.2. Validação negativa

| Teste | Resultado esperado |
|---|---|
| Login com password errada | Erro "Invalid login credentials" |
| Login com email vazio | Botão desativado |
| Onboarding sem nome | Botão "Continuar" desativado |
| História sem contexto | Botão "Gerar" não aparece |
| Contacto sem nome | Botão desativado |
| Publicar sem confirmação | Botão desativado |
| DraftEditor com palavra banida | Violação bloqueante detetada |
| SSI > 100 | Botão "Recalcular" desativado |

### 14.3. Escrita (writing rules)

| Texto de teste | Violação esperada |
|---|---|
| `O processo é robusto e confiável` | Palavra banida: "robusto" |
| `foi aí que percebi que a equipa` | Transição proibida |
| `Achava que era simples — na verdade` | Travessão — (U+2014) |
| `Grato pela conexão, gostava de` | DM não abre com "Grato pela conexão" |
| `Exatamente Isso. Ótimo Ponto.` | Comentário não abre com "exatamente isso" |
| `Este Texto Está Em Title Case` | Aviso de title case |

---

## 15. Ambientes

| Ambiente | Login | Sync | IA |
|---|---|---|---|
| **Cloud (real)** | Supabase Auth | REST + RLS | AiGateway com provedor configurado |
| **Demo (default)** | Qualquer email+password | DemoGateway (marca enviado) | MockProvider (offline) |

A troca entre cloud e demo é feita pela presença de `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` no `.env`.