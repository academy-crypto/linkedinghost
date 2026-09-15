# Ghost Profile LinkedIn — Frontend (desktop app)

## Visão geral

O **Ghost Profile LinkedIn** é um assistente pessoal de *ghostwriting* para LinkedIn,
com foco no mercado angolano. Funciona **local-first** (SQLite cifrado no desktop),
com sync opcional para a cloud (Supabase). A interface corre em Electron/Tauri 2
com React 18 + TypeScript + Vite + Tailwind CSS.

**Público-alvo:** profissionais que querem publicar conteúdo consistente no LinkedIn
sem gastar horas a escrever — advogados, consultores, gestores, empreendedores.

---

## Número de módulos: **15 páginas** (14 na navegação principal + Login)

---

## Módulos (páginas)

### 1. Login (`LoginPage`)
Autenticação obrigatória (RF-01). Com Supabase configurado usa Auth (email/password);
em modo demo aceita qualquer credencial não vazia para testes locais.

### 2. Onboarding (`OnboardingPage`)
Guia de 3 passos para configurar a conta pela primeira vez:
1. Nome, persona e tom de voz
2. Regras de redação (dados sensíveis a remover)
3. Banco de histórias pessoais para usar nos posts

Sem onboarding concluído, o resto da app não está disponível.

### 3. Dashboard (`DashboardPage`)
Visão geral do perfil e acesso rápido:
- Score de auditoria do perfil (completude / 100)
- Último rascunho gerado + resultado do *gate* de qualidade
- Botão de sincronização manual com a cloud (outbox → Supabase)
- Estado da última sincronização

### 4. Calendário editorial (`CalendarPage`)
Planeamento semanal de publicações:
- Geração de sugestões de temas (com IA via AiGateway **ou** motor offline determinístico)
- Rascunho → aprovação → agendamento → publicação
- **Agendar** para data/hora futura
- **Publicar agora** — envia diretamente para o LinkedIn (ou modo demo)
- Ciclo automático a cada 60s: publica entradas com status `scheduled` cujo momento já chegou
- Notificações por email (Resend) em cada publicação ou falha

### 5. Banco de histórias (`StoriesPage`)
Gestão de histórias pessoais para usar nos posts:
- Sugestão do dia (a história menos usada)
- Lista de todas as histórias com contagem de usos
- Registo de uso (+1) para evitar repetição

### 6. CRM de contactos (`ContactsPage`)
Networking de alto nível:
- Lista de contactos com prioridade (alta/média/baixa) e contexto da relação
- Campos cifrados em repouso no SQLite real (nome, empresa, notas)
- Isolamento por workspace

### 7. Lead Magnet (`LeadsPage`)
Funil de captação de oportunidades:
- Registo manual de leads com estado (novo → contactado → qualificado → convertido/perdido)
- Fonte de origem, valor estimado e notas
- Visão do funil por estado

### 8. Analytics (`AnalyticsPage`)
Painel de métricas offline (CSS/SVG — sem bibliotecas externas):
- Conteúdo: total de posts, publicados, em pipeline
- Engagement: total de interações, média por post
- Contactos: total, com prioridade
- Leads: novo, contactado, qualificado, convertido
- Uso de IA: total de operações, quota restante
- Períodos selecionáveis: 7, 14, 30 ou 90 dias

### 9. The Architect (`ArchitectPage`)
Ferramenta de IA para reconstrução estratégica do perfil LinkedIn:
- **Gerador de Headline** — 3 opções com base no nicho e resultado que entregas
- **Gerador de About** — texto "Sobre" estratégico
- **Gerador de Hashtags** — sugestões de hashtags por tópico
- Copiar resultado com um clique

### 10. Billing & Upgrade (`BillingPage`)
Planos de subscrição em Kwanzas (KZ) para o mercado angolano:
- 4 planos: FREE, BASIC, PROFESSIONAL, PLATINUM
- Escolha de plano + ciclo (mensal/anual) + método de pagamento (transferência/Multicaixa/Express)
- Submissão de pedido de upgrade
- Histórico de pedidos com estado (pendente/aprovado/rejeitado)

### 11. Admin (`AdminPage`)
Painel de administração (apenas para administradores):
- Validação de pedidos de subscrição — aprovar ou rejeitar
- Lista de todos os pedidos pendentes com detalhes (plano, método, valor)

### 12. Media (`MediaPage`)
Upload local de ficheiros:
- Tipos: avatar, imagem de post, comprovativo, outro
- File picker nativo com preview de imagem
- Lista de ficheiros carregados com nome, tipo, tamanho
- Remover item

### 13. Concierge (`ConciergePage`)
Copiloto editorial com duas vistas, acessível a todas as personas (decisão 2026-09-15, PRD §14):

**Chat Copiloto** — modo demonstração enquanto CONC-01 não ligar o `ai-gateway`
(respostas de exemplo com banner visível; abre com estado vazio real, sem seed):
- Modos: Ghostwriting, Estratégia & Teses, Auditoria de Hook
- Ações locais reais (correm o motor determinístico/gate, não são fachada):
  - **Inserir no Calendário Editorial** — persiste o rascunho completo via
    `saveDraft` (gate `runGate` efetivamente corrido) e marca posição no
    calendário com `contentItemId` ligado; a entrada nasce `draft` ("scheduled"
    exige conteúdo aprovado — RF-05); `weekKey` derivado do `scheduledFor`
    (helper partilhado `lib/dates.ts`)
  - **Abrir no Architect** — usa o rascunho de trabalho e navega (não persiste
    ContentItem: a gravação acontece no Architect)
  - **Variação de Hook** — 3 ganchos distintos gerados pelo `content-engine`
    (estruturas Número & Resultado, Pergunta Provocatória, Contradição)

**Pacote Mensal em Bloco (Jornada 3)** — gera ao abrir o separador, com perfil,
keywords, banco de histórias e regras de redação reais (`generateConciergePackage`):
- Bento metrics: score de auditoria, rascunhos aprovados, falhas de gate, temas no calendário
- Auditoria (lacunas + recomendações) e calendário sugerido por história
- Rascunhos com badge do gate RF-03 (motor + gate determinísticos; score viral
  exibido só onde o motor o calcula — FIXTURE-01)
- **Aprovação única em bloco** (PRD §7): rascunhos com gate aprovado viram
  conteúdo `approved` no store; temas sugeridos entram no Calendário real em
  slots FUTUROS (a partir de amanhã, 09:30, via `computeScheduledSlot`) com o
  conteúdo da mesma história ligado (`calendar[].storyId ↔ storyBankItemId`) —
  nada é agendado em horas passadas que o ciclo de publicação disparasse
- RF-06: a APROVAÇÃO em bloco regista `registerStoryUse` para as histórias
  usadas (`metadata.usedStoryIds`); gerar/regenerar não conta uso

### 14. Progresso (`ProgressPage`)
Roadmap até à autoridade temática:
- Score de completude do perfil
- Critérios de maturidade (workspace configurado, voz definida, audit ≥ 70%, etc.)
- Estado de cada critério (cumprido / não cumprido) com badge
- Progresso percentual visível

### 15. Definições (`SettingsPage`)
Gestão contínua da conta:
- Nome da conta, persona e tom de voz
- Regras de redação (adicionar/editar/remover)
- Keywords de SEO (KeywordProfile)
- Documentos de referência (ReferenceDocument) — branding, SEO, indústria, voz

---

## Componentes partilhados (`components/`)

| Componente | Função |
|---|---|
| `ui.tsx` | Design system: Card, Button, PageHeader, StatusBadge, EmptyState, LoadingState — com suporte a tema claro/escuro |
| `DraftEditor.tsx` | Editor de rascunho: visualização, aprovação/rejeição, correção por IA |
| `GateResult.tsx` | Exibição do resultado do gate de qualidade (checks aprovados/falhados) |
| `PublishDialog.tsx` | Diálogo de confirmação de publicação no LinkedIn |
| `SourceBadge.tsx` | Badge de origem do conteúdo (IA / offline / manual) |

---

## Tecnologias

- **Runtime:** Tauri 2 (desktop) / navegador (dev web)
- **UI:** React 18 + TypeScript + Vite
- **Estilo:** Tailwind CSS com tema claro/escuro (`darkMode: "class"`)
- **Estado global:** Zustand (appState com workspace, user, tema, página ativa)
- **Armazenamento local:** `MemoryStore` (em memória para dev; SQLite cifrado no binário)
- **IA:** `@ghost/ai-gateway` com quota mensal e rate limiting (10 req/min + 100 req/dia)
- **Notificações:** Resend (email) com fallback para console em modo demo
- **Sync:** Outbox pattern → Supabase (REST + RLS)