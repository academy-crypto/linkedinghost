# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **P1 — Profissionais em início de carreira ou transição:** Procuram visibilidade orgânica e crescimento profissional através de histórias de aprendizagem e projetos, com elevada sensibilidade à proteção do empregador atual.
- **P2 — Gestores de nível médio:** Detêm experiência prática de liderança, decisões e equipa; procuram cadência e consistência editorial para consolidar a marca pessoal.
- **P3 — Diretores e especialistas séniores:** Procuram autoridade técnica ou setorial sustentada em opiniões fundamentadas, dados concretos verificados, estudos de caso e debate qualificado entre pares.
- **P4 — C-level, fundadores e representantes de marca:** Têm agenda escassa e elevado risco reputacional; necessitam de entrega consolidada em lote (auditoria, calendário e rascunhos validados) com aprovação rápida via Modo Concierge, em vez de revisão item a item.
- **P5 — Porta-vozes institucionais:** Publicam em nome próprio com responsabilidade corporativa, exigindo camadas adicionais de sanitização de dados sensíveis e revisão/aprovação antes de considerar qualquer conteúdo pronto.
- **Ghostwriters e equipas de comunicação:** Operam múltiplos perfis executivos em workspaces isolados, gerindo voz, evidências e agendas editoriais sem mistura de contexto entre clientes.

## Product Purpose

O **Ghost Profile** é um SaaS multi-tenant comercial que transforma a prática de ghostwriting executivo num sistema estruturado de posicionamento e publicação: analisa o perfil atual do utilizador, captura a sua voz e evidências reais, gera conteúdo validado por regras determinísticas e entrega-o através de um motor de publicação resiliente com controlo humano obrigatório.

O sucesso mede-se pela entrega de uma primeira auditoria e de um primeiro rascunho validado logo na primeira sessão, pela preservação fiel da voz e da confidencialidade de cada conta sem intervenção de código e pela fiabilidade ponta a ponta da fila de agendamento e publicação sem qualquer publicação não autorizada.

## Positioning

Enquanto ferramentas genéricas de agendamento se limitam à fila de publicação e assistentes de escrita baseados em IA produzem texto genérico sem verificação factual nem contexto confidencial, o Ghost Profile unifica duas camadas num único produto comercial:

1. **Camada estratégica e editorial com gates determinísticos:** Voice DNA por workspace, Story Bank com controlo de rotação anti-repetição, Content Engine estruturado em 3 atos, Content Gate anti-clichê, Evidence Gate que bloqueia métricas não ancoradas em evidências reais do workspace e Redaction Rules para proteção automática de clientes e empregadores.
2. **Motor resiliente de publicação, media e integração programática (absorvido do CogSend):** Agendamento server-side com retentativas automáticas e auditoria de tentativas, suporte a anexos de imagem (com alt text) e vídeo, composição adaptada por plataforma (incluindo threads e auto-split), acesso via API keys pessoais e servidor MCP para agentes externos — mantendo o princípio absoluto *human-in-the-loop* (RF-05).

## Operating Context

- **Aplicação web-first (SPA/PWA):** Interface principal servida no browser (React + Vite), com wrapper desktop Tauri 2.x estritamente opcional e sem lógica de negócio exclusiva.
- **Workspaces multi-tenant isolados:** Cada conta ou cliente opera num workspace isolado por Row Level Security (RLS), com Voice DNA, regras de redação, palavras-chave prioritárias, banco de histórias e ligações OAuth próprias.
- **Ciclo de trabalho diário e semanal:** Onboarding estratégico de sessão única; diagnóstico e auditoria de perfil; editor rico TipTap com pré-visualização fiel ao feed; planeamento em calendário editorial; revisão consolidada em bloco no Modo Concierge; gestão de relacionamentos no CRM de contactos e leads; acompanhamento em Progresso & SSI com coaching diário assistido por IA.
- **Operação assistida por agentes e integrações:** Utilizadores e fluxos técnicos podem interagir com rascunhos e agendamentos através de API keys pessoais e servidor MCP, sujeitos às mesmas regras de validação e à confirmação humana explícita antes de publicar.

## Capabilities and Constraints

### Capacidades confirmadas

- **Onboarding Estratégico & Auditoria de Perfil:** Sessão inicial guiada que define objetivos, voz, primeira regra de redação e primeira história, gerando auditoria 360º do perfil (Headline, Sobre, Experiência, Keywords e score estratégico).
- **Voice DNA & Perfil Editorial:** Configuração persistida por workspace (`tone`, `audience`, `language`, `volume`, `preferredHook`, `offLimitsTopics`, Topic DNA, frases/enquadramentos banidos e vocabulário) lida server-side pelo `ai-gateway`.
- **Story Bank:** Repositório estruturado de histórias, vitórias, falhas e lições com contagem de utilizações e sugestão priorizada das histórias menos usadas.
- **Content Engine, Content Gate & Evidence Gate:** Redação em 3 atos com verificação determinística em tempo real (hook nas duas primeiras linhas, estrutura em 3 atos, keywords mínimas, CTA específico, limite de hashtags, ausência de clichês proibidos e verificação de métricas citáveis contra o banco de evidências do workspace).
- **Redaction Rules:** Regras de substituição e bloqueio de termos confidenciais (empregador atual, clientes, termos sob NDA) aplicadas na origem dos textos e verificadas pelo Content Gate.
- **RF-05 (Human-in-the-loop obrigatório):** Nenhuma ação de publicação ou envio para rede externa ocorre sem confirmação explícita do utilizador (`confirmed: true`).
- **Modo Concierge:** Geração e entrega em lote de auditoria, calendário e rascunhos validados para revisão consolidada e aprovação rápida (persona P4).
- **CRM de Contactos & Leads:** Pipeline de networking estratégico com notas, histórico de interações, segmentação e prioridades (`Contact.priority`).
- **Progresso, SSI & Coaching IA:** Estimativa de Social Selling Index (SSI), consistência semanal, metas de autoridade e sugestões diárias de engajamento.
- **Billing por Créditos:** Consumo transparente por operação com transações idempotentes (`client_operation_id` UUID) e subscrições.
- **Motor de Publicação, Media/Vídeo & Conectividade (absorvido do CogSend):**
  - Publicação direta e agendada na API oficial do LinkedIn (versão `202609` na Fase 1), com expansão planeada na Fase 2 para X, Threads, Bluesky, Mastodon e conector opcional Zernio.
  - Suporte a media por publicação: imagens com texto alternativo (`alt text`), pré-visualizações OpenGraph de links e vídeo (com seleção de capa e conversão no browser quando exigido pela plataforma).
  - Composer multi-plataforma com overrides por canal, threads e divisão automática de rascunhos longos (*auto-split*).
  - Retentativas automáticas em falhas transitórias, registo de tentativas (`publish_attempts`) e insights de entrega (publicados vs. falhados e motivos de falha).
  - API keys pessoais (leitura ou leitura/escrita) e servidor MCP para clientes compatíveis (ex. Claude Code, Codex).
- **Notificações & Segredos:** Envio transacional com Brevo v3 primário e fallback automático para Resend; tokens OAuth e credenciais cifrados server-side (Supabase Vault).

### Restrições técnicas e de negócio

- **Modelo comercial único:** SaaS multi-tenant comercial único; não existe edição self-hosted em Cloudflare D1.
- **Persistência cloud-first e isolamento:** Supabase Postgres com RLS ativo e testado em 100% das tabelas como fonte canónica de verdade (ADR-0001); evolução híbrida para Cloudflare R2, Workers e Queues reservada para armazenamento de media e disparo resiliente na Fase 3 (ADR-0002), sem ETL de bases D1 legadas.
- **Sem scraping ou automação de browser:** Todas as integrações sociais operam exclusivamente via APIs oficiais autorizadas ou conectores API licenciados (Zernio).
- **Idiomas:** Português como idioma inicial de operação, com suporte estrutural preparado para inglês.
- **Atribuição legal:** Código absorvido do CogSend sob licença MIT mantido com atribuição em `THIRD-PARTY-NOTICES.md`.

## Brand Commitments

- **Nome oficial do produto:** Ghost Profile.
- **Integridade editorial:** O produto nunca inventa métricas, nunca publica conteúdo genérico sem passar pelos gates de qualidade/evidência e nunca atua autonomamente em nome do utilizador sem aprovação explícita (RF-05).
- **Discricionariedade corporativa:** Proteção de identidade do empregador e dados sensíveis por defeito em todas as jornadas.

## Evidence on Hand

- Documentação de produto e arquitetura no repositório: `README.md`, `docs/README.md`, `docs/ghost-profile-linkedin-prd-v2.md`, `docs/ghost-profile-linkedin-plr-agent-loop-v2.md`, `docs/adr/0001-persistencia-cloud-first.md`, `docs/adr/0002-fusao-cogsend-motor-publicacao.md` e `THIRD-PARTY-NOTICES.md`.
- Implementação modular existente em `packages/` (`domain`, `content-engine`, `ai-gateway`, `analytics`, `concierge`, `linkedin`, `sync`) e `supabase/` (`migrations/`, `functions/`, `tests/database/rls.test.sql`).
- **Ausências declaradas (não fabricar):** Não existem testemunhos de clientes publicados, estudos de caso comerciais externos, métricas de receita nem benchmarks comparativos validados no repositório. Futuras superfícies públicas não devem inventar provas sociais nem números de adoção.

## Product Principles

1. **Soberania humana irrevogável (RF-05):** A automação prepara, valida e agenda após aprovação; só o utilizador autoriza a publicação externa.
2. **Qualidade e evidência antes da velocidade:** Nenhum rascunho é apresentado como pronto sem passar pelo Content Gate, pelo Evidence Gate e pelas Redaction Rules do workspace.
3. **Configuração por conta, nunca código por cliente:** Voz, audiência, proibições, palavras-chave e memórias vivem nos dados do workspace e guiam o mesmo motor para perfis de P1 a P5.
4. **Resiliência de entrega sem acoplamento:** O motor de publicação isola falhas transitórias com backoff, regista tentativas auditáveis e adapta formatos por canal sem duplicar o fluxo editorial.
5. **Web-first com acessibilidade e privacidade por defeito:** A experiência completa corre em navegador moderno sob isolamento estrito multi-tenant, com desktop nativo apenas como empacotamento opcional.

## Accessibility & Inclusion

- Navegação integral por teclado com anéis de foco visíveis (`:focus-visible`) restritos a controlos discretos (botões, links, separadores e seletores), preservando a clareza de campos de edição de texto.
- Respeito obrigatório pela preferência do sistema `prefers-reduced-motion` em todas as transições e animações de interface.
- Suporte nativo a texto alternativo (`alt text`) em imagens anexadas a publicações para leitores de ecrã e acessibilidade nas redes de destino.
