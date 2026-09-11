# Prompts do Design System Claude (Anthropic) para o Google Stitch

Este documento contém a especificação formal do **Design System Claude (Anthropic)** e prompts prontos para copiar e colar no **Google Stitch** (ou qualquer ferramenta de geração visual de UI).

---

## 🎨 Parte 1: Bloco de Contexto do Design System (Colar no início ou no System Prompt)

```text


[DESIGN SYSTEM CONTEXT: CLAUDE / ANTHROPIC EDITORIAL]
You are an expert UI/UX designer specialized in the Anthropic/Claude design system.
Follow these design tokens strictly:

1. Color Palette:
   - Primary Accent: #cc785c (Claude signature warm terracotta/coral)
   - Primary Hover / Active: #a9583e
   - Background (Dark Mode): #181715 (Deep warm obsidian charcoal, NOT cold pure black)
   - Elevated Surfaces / Cards: #1f1e1b, #252320, #2d2a26
   - Canvas (Light Mode / Cream): #faf9f5 (Warm tinted cream)
   - Secondary Surfaces (Light): #f5f0e8, #efe9de
   - Borders / Dividers: #34322e (subtle warm hairlines)
   - Text Primary: #faf9f5 (Dark mode) / #141413 (Light mode)
   - Text Muted: #a09d96 (Dark mode) / #6c6a64 (Light mode)
   - Semantic Accents: Teal #5db8a6 (AI features), Amber #e8a55a (drafts/pending), Green #5db872 (published/success), Red #c64545 (errors)

2. Typography:
   - Display & Headings (h1, h2): Editorial Serif ("Copernicus", "Tiempos Headline", "Libre Caslon Text"). High readability, warm authoritative tone.
   - Body & Controls: Humanist Sans-Serif ("Styrene B", "Inter", "Hanken Grotesk"). Clean and approachable.
   - Metadata / Badges / Code: Monospace ("JetBrains Mono"). Compact and technical.

3. Geometry & Elevation:
   - Rounded Corners: Humanist curves (sm: 6px, md: 8px, lg: 12px, xl: 16px, pill: 9999px). NEVER sharp 0px brutalist corners.
   - Shadows: Soft, diffuse, warm-tinted shadows (e.g. 0 4px 20px -2px rgba(0,0,0,0.4)) with subtle terracotta glow on active primary elements.
   - Micro-interactions: Minimalist, smooth transitions, subtle border highlights on hover.
```
Me diz se entendeu tudo? Responda somente em portugues.

---

## 🖥️ Parte 2: Prompts Prontos por Tela para o Google Stitch

---

### Prompt 1: Tela de Login e Autenticação (LoginPage)

```text
esign a web application login screen for "Ghost Profile - Editorial Infrastructure for LinkedIn".
Adopt the Claude / Anthropic Design System (warm obsidian dark theme #181715, warm coral accent #cc785c, serif editorial headlines, and smooth 12px rounded cards).

Key Elements & Layout:
- Centered layout on an obsidian background (#181715) with subtle ambient warmth.
- Header: Brand logo mark, title "Ghost Profile" in refined serif typography, subtitle "EDITORIAL INFRASTRUCTURE" in muted uppercase tracking-widest monospace font.
- Main Card (Surface: #1f1e1b, border: #34322e, rounded-2xl, soft shadow):
  - Top accent line: Thin horizontal gradient highlight in Claude coral (#cc785c).
  - Prominent "Continue with LinkedIn" OAuth button with official LinkedIn icon, elevated dark container (#252320), smooth hover state, and crisp white text.
  - Subtle divider line with "OR SIGN IN WITH EMAIL" in muted uppercase mono text.
  - Form inputs for "Corporate Email" and "Password" with rounded-lg borders, dark background (#141311), and focused border glow in #cc785c.
  - "Forgot password" link with terracotta hover effect.
  - Primary Submit Button: Bold "Enter ->" in vibrant Claude warm coral (#cc785c), white text, rounded-xl with soft glow on hover.
- Footer: Subtle disclaimer in small mono caption: "Authenticated via Supabase Auth & LinkedIn OIDC".
```

---

### Prompt 2: Painel Principal / Visão Geral (DashboardPage)

```text
Design the main dashboard interface for "Ghost Profile", a high-end LinkedIn ghostwriting and executive editorial platform.
Style: Claude / Anthropic Design System. Dark warm obsidian background (#181715), elevated charcoal cards (#1f1e1b, #252320), warm coral CTA buttons (#cc785c), teal highlights (#5db8a6) for AI modules.
D
Layout Structure:
1. Left Collapsible Sidebar (#141311, 280px width, border-r #252320):
   - Top: "Ghost Profile" in elegant serif font.
   - Navigation groups: Overview (Dashboard, Progress), Content (Editorial Calendar, Story Bank, The Architect, Concierge), Network (Contacts, Leads, Analytics), Account (Settings, Billing).
   - Active item: Rounded-lg pill with subtle terracotta background (#cc785c at 15% opacity) and #cc785c icon/text.
   - Bottom: User profile card with circular avatar, user name, "in" badge for connected LinkedIn account, and logout icon.

2. Main Content Area (Obsidian canvas #181715):
   - Top Header Bar: Page title "Dashboard Editorial", workspace switcher dropdown ("Ghostwriter Pro"), and a primary "New Draft" button in Claude coral (#cc785c).
   - Metrics Grid (3 cards, rounded-xl #1f1e1b, border #34322e):
     - Card 1: "Published This Week" (Large serif number "5", trend "+2 vs last week" in success green #5db872).
     - Card 2: "AI Token Quota" (Progress bar with teal accent #5db8a6 showing 42,000 / 100,000 tokens).
     - Card 3: "Average Engagement" (Number "8.4%", subtle sparkline graph).
   - Active Pipeline Section:
     - Table / List of upcoming LinkedIn posts with status badges: "Draft" (amber #e8a55a), "Validated" (teal #5db8a6), "Scheduled" (purple/coral).
     - Action buttons: "Edit", "Simulate SSI Score", "Instant Publish to LinkedIn".
```

---

### Prompt 3: Calendário Editorial e Agendamento (CalendarPage)

```text
Design an editorial content calendar view for LinkedIn ghostwriters in "Ghost Profile".
Theme: Anthropic Claude Design System (warm dark obsidian #181715, serif typography for dates and titles, coral #cc785c for scheduled slots, and rounded-xl card architecture).

Screen Components:
- Top bar with Month / Week switcher, "Today" button, navigation chevrons, and "Schedule Post" primary button in #cc785c.
- Monthly Calendar Grid:
  - 7 columns (Mon - Sun). Day cells with dark background (#1a1917) and delicate borders (#2d2a26).
  - Current day highlighted with a subtle warm terracotta border.
  - Event Cards inside cells (rounded-md, padding 6px):
    - Example 1: "Thought Leadership: The Future of Autonomous Agents" (Teal badge, scheduled for 09:30).
    - Example 2: "Case Study: Scaling B2B SaaS" (Coral badge, scheduled for 14:00).
    - Example 3: "Personal Story: From Junior Dev to CTO" (Amber badge, draft status).
- Slide-over / Drawer panel on the right:
  - Post Preview card mimicking a live LinkedIn mobile feed post with author header, post text in clean typography, media attachment preview, and "Confirm & Schedule" action button.
```

---

### Prompt 4: The Architect — Motor de Geração e Auditoria de Conteúdo com IA (ArchitectPage)

```text
Design the "The Architect" screen for "Ghost Profile", an AI-powered LinkedIn content generation and editorial engine.
Theme: Claude / Anthropic Design System (editorial typography, warm obsidian dark surfaces #181715, warm coral #cc785c and intelligent teal #5db8a6 accents).

Layout:
- Two-column workspace:
  - Left Panel (Control & Prompts - 40% width, #1f1e1b background):
    - Tone & Voice Selector: Chips for "Thought Leader", "Contrarian", "Analytical", "Storyteller" with rounded-pill borders.
    - Persona & Target Audience selector dropdowns.
    - Narrative Framework: Accordion options (Hook -> Story -> Lesson -> CTA).
    - Core Idea Input: Textarea with warm focus ring, character counter, and "Generate with Claude" primary button featuring a subtle sparkle icon and coral gradient glow.
  - Right Panel (Editor & Post Audit - 60% width):
    - Headline in serif font: "Generated Editorial Draft".
    - Live text editor with word count, estimated read time, and formatting toolbar (bold, quotes, lists).
    - "Editorial Guardrails & Compliance" Card below:
      - Checklist with green checkmarks for: "No buzzword stuffing", "Hook under 120 chars", "High engagement question at ending".
      - "Simulate LinkedIn SSI Impact" gauge card showing score 82/100.
```

---

### Prompt 5: Onboarding e Criação de Workspace (OnboardingPage)

```text
Design a multi-step onboarding wizard for "Ghost Profile", helping a new user set up their LinkedIn ghostwriting workspace.
Theme: Anthropic / Claude warm minimalism. Warm canvas obsidian (#181715), centered card (#1f1e1b, rounded-2xl), editorial serifs for step titles, and warm coral (#cc785c) for progression.

Key Elements:
- Progress indicator at the top: 3 steps ("Profile Connection", "Tone of Voice", "Target Goals") connected by a thin line with completed steps in #cc785c.
- Step Title: "Define your Executive Voice" in Libre Caslon Text serif font.
- Subtitle: "Choose the archetypes and topics that will anchor your authority on LinkedIn."
- Selection Grid: 6 selectable persona cards (e.g. "Tech Founder", "Growth Strategist", "Venture Capitalist", "Domain Expert") with icons, descriptions, and active borders in #cc785c with a checkmark badge.
- Action Buttons: "Skip for now" in muted ghost button, and "Next Step ->" in solid coral #cc785c with rounded-xl padding.
```

---

### Prompt 6: Banco de Histórias e Memórias Corporativas (StoriesPage)

```text
Design the "Story Bank" (Banco de Histórias) screen for "Ghost Profile", a personal branding and executive storytelling platform.
Theme: Claude / Anthropic Design System (warm obsidian dark theme #181715, editorial serif headlines, warm coral #cc785c accents, teal badges #5db8a6).

Layout & Components:
- Header: Page title "Banco de Histórias", subtitle "O repositório de experiências, métricas e momentos de viragem para alimentar o Ghostwriter", search input with warm focus ring, and a prominent "+ Nova História" button in coral #cc785c.
- Filter Bar: Category chips (All, Aprendizagem, Resultado/Win, Decisão, Equipa, Erro/Lição, Visão, Marca) with rounded-full pills and count badges.
- Story Bento Grid:
  - Cards (Surface: #1f1e1b, border: #34322e, rounded-xl, hover:border-primary/50 transition):
    - Top: Category badge (e.g. "Resultado / Win" in teal #5db8a6) and Reuse counter ("Usado em 3 posts").
    - Title in serif font: "Como reduzimos em 60% as reuniões na equipa de engenharia".
    - 3-Act Structure Preview:
      - Context: "A equipa estava sobrecarregada de alinhamentos e pouca autonomia..."
      - Fact/Turning Point: "Instituímos sextas-feiras sem reuniões e assincronia rigorosa."
    - Quantitative Metric pill: "+40% produtividade" highlighted in warm amber #e8a55a.
    - Footer: "Transformar em Rascunho" action button with Wand2 icon, and edit/delete icons.
- Drawer / Modal for "Nova História": Form with fields for Title, Category dropdown, Context, Fact, Number (optional), and "Guardar no Banco" button.
```

---

### Prompt 7: Rede, CRM e Leads Sociais (ContactsPage & LeadsPage)

```text
Design the "Executive Network & Social CRM" screen for "Ghost Profile".
Theme: Anthropic Claude warm obsidian aesthetic (#181715, #1f1e1b cards, #cc785c primary actions, #5db8a6 relationship health badges).

Layout Structure:
- Header: Title "Rede Executiva & Prospeção", stats row (Total Contacts: 1,420, High Affinity Leads: 38, Response Rate: 42%).
- Pipeline Stage Tabs: "Todos", "Descoberta", "Aquecimento", "Abordagem Realizada", "Oportunidade / Chamada".
- Main View - Dual toggle (Kanban Board vs. List Table):
  - Kanban Columns (rounded-xl, subtle #252320 container):
    - Cards: Contact avatar, Full name ("Marta Silveira"), Headline ("VP of Product @ FinScale"), LinkedIn connection badge, Mutual connections tag.
    - AI Approach Note: "Comentou no teu post de Quinta sobre autonomia de produto. Gancho de abordagem pronto."
    - Engagement Score: Progress indicator (85/100 Affinity).
    - Quick Action: "Copiar Gancho de DM" in terracotta outline button.
- Slide-out Profile Drawer:
  - Contact details, past post interactions, notes timeline, and AI Suggested Message based on the author's tone and the contact's background.
```

---

### Prompt 8: Analytics, Dwell Time e Impacto no SSI (AnalyticsPage & ProgressPage)

```text
Design the "Editorial Analytics & SSI Mastery" screen for "Ghost Profile".
Theme: Claude / Anthropic Design System (editorial typography, warm dark obsidian #181715, elegant data visualizations with coral #cc785c, teal #5db8a6, and amber #e8a55a lines).

Key Components:
- Header: "Métricas Editoriais & Reputação", period filter ("Últimos 30 dias", "Trimestre", "Ano").
- Top Bento Row:
  - Card 1: "LinkedIn Social Selling Index (SSI)": Large 82/100 dial chart with breakdown into 4 pillars (Establish Brand, Find Right People, Engage with Insights, Build Relationships).
  - Card 2: "Taxa Média de Retenção & Dwell Time": 4.2 min média de leitura, sparkline chart.
  - Card 3: "Alcance Orgânico Acumulado": 142.8k impressões (+24% vs mês anterior).
- Main Chart Card:
  - Multi-line engagement chart comparing Post Impressions vs Profile Visits over time with delicate warm gridlines.
- Best Performing Post Showcase:
  - Top post card with thumbnail, headline in serif font, total comments, shares, and AI analysis: "O gancho interrogativo aumentou o dwell time em 3.2x".
- Recommendation Engine: 3 bullet points with actionable tips for the upcoming week.
```

---

### Prompt 9: Concierge — Assistente Conversacional de Conteúdo (ConciergePage)

```text
Design the "Editorial Concierge" conversational AI screen for "Ghost Profile".
Theme: Anthropic / Claude native interface (resembling Claude.ai's conversational elegance with warm dark obsidian #181715, warm message cards #1f1e1b, editorial serif headings, and coral #cc785c accent).

Screen Layout:
- Centered conversational stream (max-width 850px):
  - Empty state greeting: "Olá, Luciano. Qual é a tese ou história que queres explorar hoje?" in Newsreader serif typography.
  - Quick action suggestion prompts:
    - Chip 1: "Sugerir 3 temas para a próxima semana com base nas minhas histórias"
    - Chip 2: "Reescrever o último rascunho com tom mais afirmativo e menos clichês"
    - Chip 3: "Auditar a força do meu hook para founders de tecnologia"
  - Chat Message Thread:
    - User message: Clean dark pill aligned to the right.
    - Concierge (AI) response: Humanist typography with structured thinking callouts, code/post quote blocks, and interactive "Inserir no Calendário" / "Copiar para o Editor" buttons.
- Bottom Input Bar:
  - Floating pill-shaped bar with attachment icon, mode selector ("Estratégia", "Ghostwriting", "Auditoria"), text input with placeholder "Conversa com o teu estrategista editorial...", and round coral send button.
```

---

### Prompt 10: Definições & Gestão de NDA/Privacidade (SettingsPage)

```text
Design the "Settings & Privacy Governance" (Definições) screen for "Ghost Profile".
Theme: Claude / Anthropic Design System (clean dark obsidian #181715, structured card sections #1f1e1b, warm coral highlights #cc785c).

Sections:
1. "Conexão LinkedIn & Contas":
   - Connected account card with profile picture, OAuth token status ("Ativo & Seguro"), and "Reconectar LinkedIn" button.
2. "Regras de Proteção de Dados & NDA":
   - Interactive table of active redaction rules: Forbidden Term ("Cliente Alpha") -> Substitute Term ("Líder europeu de energia") -> Toggle Switch.
   - "+ Adicionar Nova Regra" action.
3. "Recalibração do Ciclo Editorial":
   - Informative card explaining that the user can restart or fine-tune their Persona, Tone of Voice, and Anchor Story.
   - Primary button in warm outline: "Recalibrar Onboarding & Persona".
4. "Motor de IA & Provedores":
   - Quota usage meter (Tokens utilizados no ciclo mensal), provider selector (Claude 3.5 Sonnet / Local Offline Engine).
```

---

### Prompt 11: Sidebar de Navegação Global (Global Sidebar Navigation & Executive OS)

> **Nota Estratégica**: A secção de "Contactos" foi unificada diretamente dentro do módulo de "Leads & CRM Social" através do botão de ação `+ Novo Lead / Contacto`, eliminando redundâncias no menu.

```text
Design the Global Left Sidebar Navigation component for "Ghost Profile — Executive OS".
Theme: Anthropic / Claude Design System (Warm Obsidian dark palette #141311 surface, #0f0e0c lowest container, #1c1b19 low container, borders in #363432 / #54433e, primary coral #ffb59d / #cf7a5e, teal accents #77d7ca).

Layout & Dimensions:
- Fixed 260px width collapsible to 68px icon-only rail, full height (h-screen).
- Brand Header:
  - Stylized "GP" monogram logo badge (8x8 rounded-lg in coral container #7a341d/60 with subtle glow).
  - Title: "Ghost Profile" in Newsreader serif (font-bold) + "Executive OS" micro-label in Space Mono uppercase tracking-widest.
  - Collapse button (left_panel_close / chevron icon).

Navigation Hierarchy (Organized into 4 expandable categories):
1. "VISÃO GERAL":
   - Dashboard (icon: dashboard / layout_dashboard)
   - Progresso & Maturidade (icon: trending_up / military_tech)
2. "CONTEÚDO":
   - Calendário editorial (icon: calendar_today / calendar_days)
   - Banco de Histórias (icon: auto_stories / library_books)
   - The Architect (icon: architecture / hard_hat)
   - Editorial Concierge (icon: auto_awesome / sparkles) — with active pulsating coral indicator dot.
3. "REDE & GROWTH":
   - Leads & CRM Social (icon: group_add / user_plus) — Note: "Contactos" is unified inside this module via quick action button "+ Novo Lead / Contacto".
   - Analytics & Reputação (icon: insert_chart / bar_chart)
4. "CONTA & GOVERNANÇA":
   - Media Library (icon: perm_media / image)
   - Planos & Upgrade (icon: credit_card / workspace_premium)
   - Definições & Governança (icon: settings / tune)
   - Painel Admin (icon: shield / admin_panel_settings)

Footer Anchor (User Session & Profile):
- User card in #1c1b19 with circular avatar, online teal dot, name "Luciano Amós", badge "in" for LinkedIn connection.
- Sub-text: "lucianoamos@gmail.com".
- Persona indicator: "Persona: P2 Executivo" in Space Mono + "● Ativo" status in teal (#77d7ca).
- Quick logout icon button (logout).
```

---

### Prompt 12: Maturidade & Progresso Editorial (ProgressPage)

```text
Design the "Editorial Maturity & Authority Progress" screen for "Ghost Profile".
Theme: Anthropic / Claude Design System (Warm Obsidian #141311 background, #211f1d cards, coral #ffb59d/#cf7a5e accents, vibrant teal #77d7ca for achievements, Newsreader serif typography for headings and milestones).

Screen Sections:
1. Header:
   - Title: "Progresso & Maturidade Editorial".
   - Subtitle: "Índice de autoridade executiva e evolução contínua da voz no LinkedIn".
   - Current Level Badge: Large "Nível M3 — Autoridade Reconhecida" chip with golden amber border (#e8a55a) and pulsing teal sync indicator.

2. Top Bento Row (Maturity Compass):
   - Card 1: "Índice Geral de Maturidade": Circular radial gauge showing "74/100" with +8 pts vs previous month.
   - Card 2: "Jornada de 5 Níveis (M1 a M5)": Horizontal step progression track:
     - M1: Fundação (Completed - checkmark)
     - M2: Consistência (Completed - checkmark)
     - M3: Autoridade (Active - glowing ring in coral #cf7a5e)
     - M4: Alavanca & Inbound (Upcoming)
     - M5: Lenda & Thought Leader (Locked)
   - Card 3: "Consistência Semanal": 4/4 semanas consecutivas cumprindo a cadência recomendada (100% de consistência).

3. Radar / Breakdown de 5 Pilares de Autoridade:
   - Visual comparison bars or pentagon breakdown:
     - Cadência Editorial: 85/100 (Excelente)
     - Força de Hook & Dwell Time: 78/100 (Acima da média do setor)
     - Densidade de Histórias Próprias: 92/100 (Excepcional)
     - Conformidade com Gate RF-03 (Sem jargões/clichês): 88/100
     - Conversão Social em DMs & Oportunidades: 62/100 (Em desenvolvimento)

4. "Recomendações do Coach de Maturidade para Atingir M4":
   - 3 actionable milestone task cards:
     - Task 1: "Publicar 2 posts no formato Lição Contrária nas próximas duas semanas (+4 pts)" with CTA "Criar no Concierge".
     - Task 2: "Comentar com perguntas abertas em 10 perfis de decisores ICP (+3 pts)" with CTA "Ver Leads em Aquecimento".
     - Task 3: "Alcançar 70% de leitura profunda (>90s) num rascunho de cabeceira (+5 pts)".

5. "Histórico de Conquistas & Marcos Desbloqueados":
   - Grid of achievement badges: "Primeiro Post >10k Impressões", "Semana 100% no Gate RF-03", "10 Decision-Makers Conectados", "50 Histórias Mapeadas no Banco".
```

---

### Prompt 13: Subscrição, Planos & Upgrade (BillingPage)

```text
Design the "Subscription, Plans & Billing Upgrade" screen for "Ghost Profile".
Theme: Anthropic / Claude Design System (Warm Obsidian #141311 background, #1c1b19 and #211f1d containers, warm coral #ffb59d/#cf7a5e primary, teal #77d7ca highlights, elegant Newsreader typography).

Screen Sections:
1. Header:
   - Title: "Planos & Subscrição Executiva".
   - Subtitle: "Potência ilimitada de inteligência editorial, agentes de ghostwriting e social CRM para decisores".
   - Billing Toggle: "Faturação Mensal" vs "Faturação Anual (-20% Desconto / 2 meses grátis)" with active coral pill.

2. Three Tier Pricing Cards:
   - Card 1: "Free Starter" (0€ / mês)
     - Target: Início da jornada de liderança.
     - 15k tokens IA/mês, 5 histórias no banco, calendário básico.
     - Button: "Plano Atual" (disabled / outlined).
   - Card 2: "Pro Executive (P2)" (49€ / mês ou 39€/mês no anual) — HIGHLIGHTED CARD with glowing coral border (#cf7a5e) and "Mais Recomendado" badge:
     - Target: Fundadores, Diretores e Consultores de Alto Valor.
     - 120k tokens Claude 3.7 Sonnet, Histórias ilimitadas, Ghost Protocol OAuth, Social CRM para 250 leads, Gate RF-03 integrado.
     - Button: "Fazer Upgrade para Pro" (primary coral button).
   - Card 3: "Enterprise / C-Suite" (149€ / mês)
     - Target: C-Levels, Porta-vozes e Equipas de Comunicação Executiva.
     - 500k tokens IA, Multi-workspaces, Assistente Concierge com voz clonada, Suporte prioritário 24/7, SLA 99.9%.
     - Button: "Contactar Especialista / Upgrade".

3. "Recarga de Créditos de Inteligência (Add-ons)":
   - Quota usage preview with progress bar (68.400 / 100.000 tokens).
   - 3 instant token booster cards:
     - Pack Mini: +25.000 tokens (9€)
     - Pack Pro: +75.000 tokens (19€ — Popular)
     - Pack Master: +200.000 tokens (39€)

4. "Histórico de Faturas & Métodos de Pagamento":
   - Active payment method: Visa ending in 4242 with expiry date.
   - Clean tabular list of recent invoices with date, plan, amount, status badge ("Pago" in teal), and invoice PDF download icon.
   - Cancel subscription link in muted text with confirmation safeguard.
```

---

### Prompt 14: Consola de Administração & Governança de Equipa (AdminPage)

```text
Design the "Enterprise Administration & Team Governance" screen for "Ghost Profile".
Theme: Anthropic / Claude Design System (Warm Obsidian #141311 background, #1c1b19 card containers, borders in #363432, coral accents #cf7a5e, security teal #77d7ca, Space Mono for compliance logs).

Screen Sections:
1. Header:
   - Title: "Consola de Administração & Governança".
   - Subtitle: "Gestão multi-utilizador, controlo de acessos, quotas de inteligência por equipa e registo de conformidade".
   - Workspace Switcher: Dropdown showing "ScaleUp SA (Tech Executive Workspace)" with 6 active members.
   - Action: "+ Convidar Membro" primary button.

2. Top Metric Tiles (Team Health):
   - Tile 1: "Membros Ativos": 6 utilizadores (2 Owners, 3 Editores, 1 Ghostwriter).
   - Tile 2: "Consumo Total de IA da Equipa": 342.100 / 500.000 tokens (68%).
   - Tile 3: "Regras NDA Aplicadas": 48 substituições automáticas nas últimas 24h.
   - Tile 4: "Status do Protocolo Ghost": 100% de conformidade / Edge Vault encriptado.

3. "Membros da Organização & Papéis de Acesso":
   - Search & filter bar by role / name.
   - Interactive table:
     - Member: Avatar, Full Name, Email, LinkedIn profile link.
     - Papel (Role): Dropdown selector ("Owner", "Editor Executivo", "Ghostwriter", "Viewer / Revisor").
     - Consumo Individual: Tokens utilizados no ciclo.
     - Última Atividade: "Há 12 min", "Ontem às 18:40", etc.
     - Ações: Revogar acesso, transferir posse, editar permissões.

4. "Políticas de Segurança & Quotas Globais":
   - Toggle: "Exigir Validação do Gate RF-03 antes de qualquer agendamento" (Checked).
   - Toggle: "Bloquear exportação de dados brutos sem anonimização de clientes" (Checked).
   - Input: Limite máximo de tokens por utilizador mensal (ex: 50.000 tokens).

5. "Registo de Auditoria & Compliance (Audit Log)":
   - Monospace log stream (#0f0e0c terminal container) with timestamp, actor, event, and IP/edge signature:
     - `[2026-09-11 14:22:01] luciano@... | REDACTION_APPLIED | Term: 'Cliente Alpha' replaced on Draft #12`
     - `[2026-09-11 11:05:43] ana.silva@... | MEMBER_INVITED | Role: Editor | Status: Pending`
     - `[2026-09-11 08:30:12] SYSTEM | OAUTH_REFRESH | LinkedIn token refreshed successfully via Supabase Vault`
```

---

## 💡 Dicas para Obter o Melhor Resultado no Google Stitch

1. **Cole primeiro o [DESIGN SYSTEM CONTEXT]**: O Stitch entende perfeitamente os tokens hexadecimais, nomes de fontes e valores de border-radius.
2. **Peça variações**: Você pode pedir: *"Provide both Desktop and Mobile layout variations for this screen"*.
3. **Mantenha a coerência**: Quando gerar a próxima tela no Stitch, mencione: *"Keep the exact same layout, header, color palette (#181715, #cc785c) and typography as the previous screen"*.


