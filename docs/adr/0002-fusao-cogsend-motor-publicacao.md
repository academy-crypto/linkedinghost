# ADR-002 — Fusão do motor de publicação do CogSend no Ghost Profile

**Status:** Aceite — 2026-11-29  
**Relacionada com:** [ADR-001 — Persistência Cloud-First](./0001-persistencia-cloud-first.md), [PRODUCT.md](../../PRODUCT.md), [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)

## Contexto

O **Ghost Profile** atingiu maturidade na sua camada estratégica e editorial — onboarding em sessão única, auditoria de perfil, Voice DNA (`workspaces.voice` e `workspaces.profile`), banco de histórias e evidências (`workspace_evidence`), `Content Gate`, `Evidence Gate`, `RedactionRule`, Modo Concierge, CRM de contactos/leads, ecrã de Progresso/SSI e faturação por créditos em Supabase Postgres com RLS estrito. Contudo, conforme registado em [`docs/README.md`](../README.md#L105), a camada de publicação e agendamento sofria de lacunas estruturais:

1. O cliente LinkedIn (`packages/linkedin/src/client.ts`) ainda operava com `LINKEDIN_API_VERSION = "202501"`, sem fluxo unificado para anexos complexos de imagem e vídeo nem adaptação de threads.
2. O agendamento dependia de temporização no cliente/renderer, sem fila resiliente com retentativas automáticas nem consola de diagnóstico de falhas de entrega.
3. Não existia suporte multi-plataforma (X, Threads, Bluesky, Mastodon) nem integração com Zernio para evitar que cada utilizador ou workspace tenha de registar aplicações OAuth próprias em todas as redes.
4. Não existia exposição programática via API keys pessoais nem servidor MCP para agentes externos (ex. Claude Code, Codex) interagirem com rascunhos respeitando os gates de qualidade e a aprovação humana (RF-05).

Paralelamente, o projeto **CogSend** (licença MIT, ver [`THIRD-PARTY-NOTICES.md`](../../THIRD-PARTY-NOTICES.md)) resolve exatamente essa metade operacional — motor de publicação resiliente com retentativas até 5 tentativas, LinkedIn `202609`, providers para X/Threads/Bluesky/Mastodon, conector Zernio, upload e validação de imagens/vídeo (incluindo conversão em browser e capa de vídeo), composer com threads/auto-split/overrides por plataforma, servidor MCP e API keys pessoais.

Era necessário fechar a arquitetura de unificação entre os dois códigos sem fragmentar o produto nem introduzir uma segunda base de dados incompatível.

## Decisões fechadas

Ficam formalmente fechadas cinco decisões de arquitetura para a fusão:

### 1. Produto único SaaS multi-tenant comercial (sem edição self-hosted D1)
O produto resultante é exclusivamente o **Ghost Profile**, operado como **SaaS multi-tenant comercial único**. Não será mantida nem distribuída uma edição *self-hosted* baseada em Cloudflare D1/SQLite nem o modelo de administrador único do CogSend. Toda a lógica absorvida passa a respeitar o isolamento por `workspace_id`, autenticação Supabase Auth e políticas RLS.

### 2. Evolução de canais em duas fases: LinkedIn `202609` + media → Multi-plataforma + Zernio
- **Fase 1 (prioridade imediata):** Atualizar e consolidar a integração oficial do LinkedIn para a versão de API **`202609`** (alinhada com `LINKEDIN_VERSION = '202609'`), integrando publicação de texto, links com pré-visualização, imagens com `alt text` e vídeo MP4, além de flattening determinístico de threads para post único no LinkedIn e renovação/diagnóstico de estado de ligação.
- **Fase 2 (expansão de canais):** Ativar publicação multi-plataforma para **X, Threads, Bluesky e Mastodon**, juntamente com a integração **Zernio** como via opcional de ligação (permitindo ao utilizador ligar LinkedIn, X, Threads e Bluesky sem registar apps OAuth próprias, coexistindo lado a lado com ligações OAuth diretas).

### 3. Infraestrutura híbrida: Supabase (dados, auth, Vault, IA) + Cloudflare (R2, Workers, Queue na Fase 3)
A plataforma adota uma divisão clara de responsabilidades entre os dois fornecedores:
- **Supabase (núcleo transacional e identidade):** PostgreSQL 15+ com RLS em 100% das tabelas, Supabase Auth (JWT/multi-tenant), Supabase Vault para cifra em repouso de tokens OAuth e API keys de terceiros (incluindo Zernio), e Edge Functions Deno para `ai-gateway`, `notify` (Brevo v3 + fallback Resend) e endpoints sincronizados com o domínio.
- **Cloudflare (plano de media e execução assíncrona na Fase 3):** Adoção progressiva de **Cloudflare R2** (armazenamento de objetos e entrega pública/assinada para imagens e vídeos exigidos pelas APIs de destino e pelo Zernio), **Cloudflare Workers** e **Cloudflare Queues** para disparo agendado, backoff exponencial e retentativas resilientes — mantendo o Postgres do Supabase como fonte canónica de verdade (ADR-001) e sem introduzir D1.

### 4. Entrega Web-first (SPA/PWA) com wrapper Tauri 2.x opcional
O Ghost Profile assume **Web-first (SPA/PWA)** como superfície primária de distribuição e uso. A aplicação desktop **Tauri 2.x** (`apps/desktop/src-tauri`) permanece apenas como empacotamento opcional para utilizadores que prefiram janela nativa, ficando proibido acoplar funcionalidades de agendamento, persistência, transcodificação ou publicação a APIs exclusivas de Rust/Tauri.

### 5. Absorção seletiva de código e capacidades sem ETL D1 → Postgres
A fusão ocorre por **absorção de capacidades e código TypeScript/conceitual** do CogSend (respeitando os termos da licença MIT em `THIRD-PARTY-NOTICES.md`), e **não** por fusão de repositórios ou migração de dados:
- **Não haverá ETL de Cloudflare D1 para PostgreSQL.** Esquemas Drizzle/SQLite específicos do CogSend são descartados; as entidades necessárias (`publish_attempts`, metadados de media/vídeo, chaves API por workspace, conexões multi-plataforma/Zernio e overrides por canal) são modeladas diretamente em migrações SQL do Supabase com RLS.
- O código de UI em SvelteKit do CogSend não é portado diretamente; apenas os módulos puros de domínio/servidor (providers, cálculo de planos de publicação, auto-split de threads, dimensões/limites de media, cliente Zernio, operações MCP/API) e a disciplina de acessibilidade CSS (`:focus-visible` em `@layer base` e `prefers-reduced-motion`) são adaptados para o monorepo React/TypeScript/Supabase do Ghost Profile.

---

## Roteiro das 5 fases

| Fase | Nome | Âmbito e Entregáveis Principais |
|:---:|---|---|
| **1** | **LinkedIn `202609` + Media & Publicação Confiável** | Atualizar o provider LinkedIn para API `202609`; suportar upload e publicação de imagens (com `alt text`) e vídeo MP4; consolidar `publish_attempts`, deteção de token expirado/revogado e confirmação explícita RF-05 no fluxo de publicação e agendamento. |
| **2** | **Multi-Plataforma & Conector Zernio** | Introduzir providers para X, Threads, Bluesky e Mastodon e o conector opcional Zernio; evoluir o composer TipTap com separadores por plataforma, overrides de texto/media e *auto-split* de threads longas mantendo `Content Gate` e `Evidence Gate` ativos antes do envio. |
| **3** | **Infraestrutura Híbrida Cloudflare (R2 + Workers + Queue)** | Introduzir Cloudflare R2 para media/vídeo (com URLs públicas/assinadas compatíveis com LinkedIn/Zernio) e Workers + Queues para execução de agenda server-side, retentativas automáticas com backoff (até 5 tentativas) e telemetria de entrega em `publish_attempts`. |
| **4** | **API Keys Pessoais & Servidor MCP** | Expor API keys por workspace (escopos read-only / read-write guardados com hash/Vault) e servidor MCP compatível com clientes como Claude Code e Codex para criar rascunhos, consultar Story Bank/evidências e preparar agendamentos — preservando obrigatoriamente a trava RF-05 (rascunho/sugestão nunca publica sem confirmação humana). |
| **5** | **Consolidação Web-First, Insights de Entrega & Design System** | Consolidar a SPA/PWA sob o sistema visual *Editorial Instrument* (`docs/DESIGN.md`), integrar painel unificado de insights de entrega (publicados vs. falhados a 7/30/90 dias e diagnóstico de erros por canal) e arquivar código legado redundante. |

---

## Consequências

**Positivas:**
- Elimina a duplicação de investimento num motor de publicação multi-canal, aproveitando código já testado para LinkedIn `202609`, vídeo, threads, Zernio e MCP.
- Preserva integralmente o modelo de negócio SaaS multi-tenant, o isolamento RLS em Supabase Postgres e os diferenciais editoriais do Ghost Profile (Voice DNA, Evidence Gate, Redaction Rules, Modo Concierge e RF-05).
- Garante que o agendamento deixa de depender de browser aberto e passa a ter execução server-side auditável.

**Negativas / Custos aceites:**
- O projeto passa a gerir dois planos de infraestrutura na Fase 3 (Supabase + Cloudflare R2/Workers/Queues), exigindo fronteira clara de autenticação entre Worker/Queue e Supabase (`service_role` ou tokens assinados curtos) e cobertura de testes de segurança dedicada.
- A tradução de código originalmente escrito para SvelteKit/D1 exige adaptação cuidadosa para os pacotes `@ghost/*` e Deno/Edge Functions sem importar dependências Svelte ou SQLite para o bundle final.
- Toda a atribuição MIT do CogSend e avisos de dependências aplicáveis devem permanecer atualizados em [`THIRD-PARTY-NOTICES.md`](../../THIRD-PARTY-NOTICES.md).
