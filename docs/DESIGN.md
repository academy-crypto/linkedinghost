---
name: Editorial Instrument
description: Sistema de design editorial sóbrio e de precisão operacional para o Ghost Profile — papel quente de arquivo, tinta carvão e ardósia profunda para autoria executiva e publicação resiliente.
colors:
  canvas: "#F9F8F6"
  surface: "#FFFFFF"
  surface-low: "#F3F1EC"
  border: "#E6E4DF"
  ink: "#141413"
  muted: "#57554F"
  muted-soft: "#85827A"
  accent: "#1E3A5F"
  accent-hover: "#162C49"
  on-accent: "#FFFFFF"
  dark-canvas: "#111110"
  dark-surface: "#191917"
  dark-border: "#2A2926"
  dark-ink: "#F5F4F0"
  dark-muted: "#A09D96"
  dark-accent: "#60A5FA"
  success: "#1F6F4A"
  warning: "#9A6700"
  error: "#B42318"
  info: "#25588A"
  persuade-canvas: "#FAF9F5"
  persuade-surface: "#EFE9DE"
  persuade-surface-low: "#F5F0E8"
  persuade-border: "#E2DAD0"
  persuade-border-strong: "#CFC5B8"
  persuade-body: "#3D3D3A"
  persuade-muted: "#6C6A64"
  persuade-accent: "#A5543A"
  persuade-accent-hover: "#8C452E"
  persuade-accent-dark: "#CC785C"
  persuade-accent-soft: "#E0A184"
  persuade-accent-tag: "#F3C4AE"
  persuade-dark-canvas: "#181715"
  persuade-dark-surface: "#252320"
  persuade-dark-border: "#33302C"
  persuade-dark-border-strong: "#4A463F"
  persuade-dark-console: "#121110"
  persuade-dark-text: "#D6D2CA"
typography:
  display:
    fontFamily: "\"Source Serif 4\", \"Libre Caslon Text\", Georgia, serif"
    fontSize: "2rem"
    fontWeight: 500
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "\"Source Serif 4\", \"Libre Caslon Text\", Georgia, serif"
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "\"Hanken Grotesk\", system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "\"Hanken Grotesk\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "0em"
  label:
    fontFamily: "\"Hanken Grotesk\", system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.01em"
  mono:
    fontFamily: "\"JetBrains Mono\", ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
    fontFeature: "\"tnum\" 1"
  persuade-body:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.65
    letterSpacing: "0em"
  persuade-display:
    fontFamily: "\"Source Serif 4\", Georgia, serif"
    fontSize: "clamp(2.125rem, 4.4vw, 3.5rem)"
    fontWeight: 400
    lineHeight: 1.07
    letterSpacing: "-0.025em"
  persuade-headline:
    fontFamily: "\"Source Serif 4\", Georgia, serif"
    fontSize: "clamp(1.625rem, 3vw, 2.625rem)"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  persuade-subhead:
    fontFamily: "\"Source Serif 4\", Georgia, serif"
    fontSize: "1.375rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  persuade-lead:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "clamp(1.125rem, 1.3vw, 1.25rem)"
    fontWeight: 400
    lineHeight: 1.55
  persuade-small:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  persuade-caption:
    fontFamily: "\"JetBrains Mono\", ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  pill: "9999px"
spacing:
  xxs: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.on-accent}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "36px"
  surface-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "24px"
  surface-recessed:
    backgroundColor: "{colors.surface-low}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "16px"
  text-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
    height: "38px"
  badge-neutral:
    backgroundColor: "{colors.surface-low}"
    textColor: "{colors.muted}"
    typography: "{typography.mono}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
---

# Design System: Ghost Profile — Editorial Instrument

## Overview

**Creative North Star: "Editorial Instrument"**

O sistema visual do **Ghost Profile** junta a clareza de uma mesa editorial de papel quente à precisão silenciosa de um instrumento de publicação. O ecrã foi concebido para escrita estratégica prolongada, revisão de evidências, aprovação em lote (Modo Concierge) e controlo rigoroso de fila de publicação — nunca para entretenimento visual ou marketing ruidoso.

O modo padrão é **Light Editorial**: um fundo de papel quente (`{colors.canvas}`) combinado com painéis brancos limpos (`{colors.surface}`), zonas rebaixadas de apoio (`{colors.surface-low}`), fios estruturais finos (`{colors.border}`), tinta carvão (`{colors.ink}`) e um único acento institucional em **Deep Slate Blue** (`{colors.accent}`). Existe um modo **Dark Studio** opcional (ativado via classe `.dark` para leitura noturna e revisão prolongada), mantendo exatamente a mesma hierarquia estrutural e contraste contido.

**Key Characteristics:**
- **Papel quente como base padrão:** O canvas `{colors.canvas}` elimina o branco clínico e reduz fadiga em sessões longas de edição TipTap e revisão Concierge.
- **Autoridade sem ruído:** Tipografia serif editorial reservada a títulos de secção e cabeçalhos de rascunho; sans-serif operacional para controlos; monospace tabular para datas, quotas, contadores e logs de tentativa (`publish_attempts`).
- **Disciplina estrutural:** Sem sombras decorativas, sem brilhos, sem gradientes e no máximo um nível de cartão por região.
- **Acessibilidade de teclado sem atrito:** Anéis `:focus-visible` isolados em `@layer base` apenas para controlos discretos, nunca invadindo caixas de edição de texto, e anulação integral de movimento sob `prefers-reduced-motion`.

## Colors

A paleta opera com um único acento primário de marca em **Light Editorial** e uma variante calibrada para **Dark Studio** (`.dark`), acompanhados de uma escala neutra quente e quatro tons semânticos sóbrios de alto contraste.

### Primary
- **Deep Slate Blue** (`{colors.accent}` — `#1E3A5F`): Ação primária (publicar após confirmação RF-05, aprovar lote Concierge, guardar alteração crítica), estado selecionado de navegação ativa e foco de controlo primário no modo claro.
- **Deep Slate Blue Hover** (`{colors.accent-hover}` — `#162C49`): Estado `:hover` e `:active` de ações primárias em modo claro.
- **Studio Sky Blue** (`{colors.dark-accent}` — `#60A5FA`): Acento equivalente no modo `.dark`, calibrado para legibilidade AA/AAA sobre `{colors.dark-canvas}` e `{colors.dark-surface}`.
- **On Accent** (`{colors.on-accent}` — `#FFFFFF`): Texto e ícones sobre fundos `{colors.accent}`.

### Neutral
- **Warm Paper Canvas** (`{colors.canvas}` — `#F9F8F6`): Fundo base da aplicação e áreas envolventes em Light Editorial.
- **Pure Sheet Surface** (`{colors.surface}` — `#FFFFFF`): Folha ativa de escrita, painéis operacionais principais, campos de formulário e popovers.
- **Recessed Paper** (`{colors.surface-low}` — `#F3F1EC`): Barras laterais, áreas de pré-visualização secundária, fundos de cabeçalhos de tabela e estados rebaixados.
- **Hairline Border** (`{colors.border}` — `#E6E4DF`): Linhas divisórias de 1px, contornos de painéis e separadores de lista.
- **Charcoal Ink** (`{colors.ink}` — `#141413`): Títulos, texto corrido do editor e etiquetas primárias.
- **Slate Stone Muted** (`{colors.muted}` — `#57554F`): Metadados legíveis, descrições auxiliares e legendas secundárias.
- **Subtle Ash** (`{colors.muted-soft}` — `#85827A`): Placeholders, marcas temporais secundárias e ícones inativos.
- **Dark Studio Tokens (`.dark`):** Canvas `{colors.dark-canvas}` (`#111110`), Surface `{colors.dark-surface}` (`#191917`), Border `{colors.dark-border}` (`#2A2926`), Ink `{colors.dark-ink}` (`#F5F4F0`) e Muted `{colors.dark-muted}` (`#A09D96`).

### Semantic (Light & Status Indicators)
- **Success** (`{colors.success}` — `#1F6F4A`): Content Gate e Evidence Gate aprovados, publicação concluída, token OAuth válido.
- **Warning** (`{colors.warning}` — `#9A6700`): Token próximo da expiração, aviso de repetição de história no Story Bank, quota de créditos baixa.
- **Error** (`{colors.error}` — `#B42318`): Falha de publicação, violação de `RedactionRule`, recusa do Content Gate ou erro de validação.
- **Info** (`{colors.info}` — `#25588A`): Estados informativos neutros, itens em fila agendada e sincronização em curso.

### Named Rules
**The One-Ink Accent Rule.** O acento `{colors.accent}` (`#1E3A5F` / `{colors.dark-accent}` `#60A5FA`) reserva-se exclusivamente à ação principal da vista e ao indicador de estado ativo. Nunca é usado como preenchimento decorativo de cartões, banners promocionais ou fundos de métricas.

## Typography

**Display & Editorial Font:** `"Source Serif 4"`, `"Libre Caslon Text"`, `Georgia, serif`  
**Operational UI Font:** `"Hanken Grotesk"`, `system-ui, -apple-system, sans-serif`  
**Data, Counters & Logs Font:** `"JetBrains Mono"`, `ui-monospace, monospace` (sempre com `font-variant-numeric: tabular-nums`)

**Character:** A serif editorial dá peso autoral aos cabeçalhos de página e à leitura dos rascunhos, enquanto a sans-serif geométrico-humanista assegura escaneamento rápido em menus, tabelas e controlos. O monospace tabular garante alinhamento perfeito em contagens de caracteres por plataforma (ex. 3.000 chars no LinkedIn), timestamps de agenda e logs de entrega.

### Hierarchy
- **Display** (`500`, `2rem` / `32px`, `line-height: 1.15`, `-0.02em`): Títulos principais de ecrã e cabeçalhos de auditoria ou modo Concierge — Source Serif 4 / Libre Caslon Text.
- **Headline** (`500`, `1.5rem` / `24px`, `line-height: 1.25`, `-0.015em`): Subsecções editoriais, títulos de rascunho e painéis de diagnóstico — Source Serif 4 / Libre Caslon Text.
- **Title** (`600`, `1.0625rem` / `17px`, `line-height: 1.35`, `-0.01em`): Cabeçalhos de painel operacional, barras de ferramenta e títulos de diálogo — Hanken Grotesk.
- **Body** (`400`, `0.9375rem` / `15px`, `line-height: 1.55`, largura máxima `65–72ch` em texto corrido): Corpo do editor TipTap, notas de CRM, descrições de regras e leitura longa — Hanken Grotesk.
- **Label** (`500`, `0.8125rem` / `13px`, `line-height: 1.4`): Botões, etiquetas de formulário, itens de navegação e seletores — Hanken Grotesk.
- **Mono / Data** (`400`, `0.8125rem` / `13px`, `line-height: 1.5`, `tabular-nums`): Contadores de caracteres, créditos, datas ISO/locais, códigos de erro de API, `client_operation_id` e chaves MCP — JetBrains Mono.

### Named Rules
**The Tabular Instrument Rule.** Todos os contadores (caracteres, créditos, scores SSI, contagens de publicação), timestamps e registos de `publish_attempts` utilizam obrigatoriamente `JetBrains Mono` com `font-variant-numeric: tabular-nums` para evitar saltos horizontais e permitir comparação vertical imediata.

## Layout

O layout privilegia leitura confortável e densidade operacional previsível sobre grelhas decorativas:

- **Unidade base:** `4px` (`{spacing.xxs}` `4px`, `{spacing.xs}` `8px`, `{spacing.sm}` `12px`, `{spacing.md}` `16px`, `{spacing.lg}` `24px`, `{spacing.xl}` `32px`, `{spacing.xxl}` `48px`).
- **Estrutura de shell:** Barra lateral fixa de navegação (`240px` em desktop, recolhida para drawer em `< 1024px`) sobre `{colors.surface-low}`, ladeando a área principal sobre `{colors.canvas}`.
- **Largura de conteúdo:** Máximo de `1200px` para vistas tabulares (Calendário, Posts/Insights, CRM) e coluna de leitura/escrita restrita a `680px–760px` no editor e no Modo Concierge, acompanhada de painel lateral de pré-visualização/gates (`360px–400px`) em ecrãs largos.
- **Responsividade:** Abaixo de `768px`, painéis divididos (editor + preview / Content Gate) empilham verticalmente com separadores em aba; barras de ação crítica (aprovar/publicar RF-05) permanecem acessíveis sem rolagem excessiva.

## Elevation & Depth

Este sistema é **plano por defeito e baseado em contraste tonal + hairlines de 1px** (`{colors.border}` / `{colors.dark-border}`). Não utiliza sombras ambientes, brilhos difusos (`glow`), nem translucidez decorativa (`backdrop-blur`).

- **Nível 0 (Canvas):** `{colors.canvas}` (`#F9F8F6`) ou `{colors.dark-canvas}` (`#111110`).
- **Nível 1 (Folha / Painel):** `{colors.surface}` (`#FFFFFF`) ou `{colors.dark-surface}` (`#191917`) delimitado por borda sólida de `1px` em `{colors.border}`.
- **Nível 2 (Superfície de Apoio / Rebaixada):** `{colors.surface-low}` (`#F3F1EC`) usada para navegação lateral, blocos de citação de evidência ou cabeçalhos de tabela — sem borda dupla nem sombra.
- **Sobreposições funcionais (Modais / Dropdowns):** Borda de `1px` `{colors.border}` + sombra técnica mínima estritamente para separação de z-index (`0 4px 12px rgba(20, 20, 19, 0.08)` no claro; `0 4px 16px rgba(0, 0, 0, 0.36)` no escuro).

### Named Rules
**The Single-Card Ceiling Rule.** É proibido aninhar cartões dentro de cartões. Dentro de um painel `{component.surface-panel}`, novas subdivisões estruturais usam apenas linhas divisórias de `1px` (`{colors.border}`), espaçamento vertical ou uma faixa rebaixada `{colors.surface-low}` sem borda própria.

## Shapes

- **Escala de raios contida:** `{rounded.xs}` (`4px`) para badges, tags e itens de menu; `{rounded.sm}` (`6px`) para botões, inputs e seletores; `{rounded.md}` (`8px`) para painéis de conteúdo e diálogo; `{rounded.lg}` (`10px`) apenas para contentores modais maiores; `{rounded.pill}` (`9999px`) reservado a avatares circulares e indicadores mínimos de estado.
- **Bordas explícitas:** `1px solid` com `{colors.border}` (ou `{colors.dark-border}` em `.dark`) substitui qualquer recurso a sombras pesadas para definir fronteiras entre áreas de trabalho.

## Components

### Buttons
- **Shape:** Cantos ligeiramente arredondados (`{rounded.sm}`, `6px`), altura padrão `36px`, padding `8px 16px`.
- **Primary:** Fundo `{colors.accent}` (`#1E3A5F`), texto `{colors.on-accent}` (`#FFFFFF`), tipografia `{typography.label}`. Hover para `{colors.accent-hover}` (`#162C49`). Reservado à ação conclusiva do fluxo (ex. "Confirmar e publicar" no passo RF-05).
- **Secondary / Ghost:** Fundo `{colors.surface}` com borda `1px solid {colors.border}` e texto `{colors.ink}` (ou fundo transparente em ações auxiliares de barra).
- **Destructive:** Texto ou contorno `{colors.error}` (`#B42318`); fundo sólido `{colors.error}` apenas em confirmação modal irreversível.
- **Focus & Keyboard Discipline (herdada do CogSend):** Declarar `:focus-visible` obrigatoriamente dentro de `@layer base` (para que utilitários Tailwind em `@layer utilities` nunca sejam vencidos por CSS não em camadas), aplicando `outline: 2px solid` (em `{colors.accent}` ou `{colors.ink}`) com `outline-offset: 2px` em botões, links, `select`, `summary`, `[role='button']` e `[role='tab']`. Aplicar `cursor: pointer` em controlos ativos e `cursor: default` em `:disabled`.

### Inputs & Rich Editor Fields
- **Style:** Fundo `{colors.surface}`, texto `{colors.ink}`, borda `1px solid {colors.border}`, raio `{rounded.sm}` (`6px`), altura `38px` para inputs de linha única e tipografia `{typography.body}`.
- **No Global Focus Ring on Text Entry (herdada do CogSend):** `textarea:focus-visible`, `input:not([type]):focus-visible` e inputs textuais (`text`, `search`, `url`, `email`, `password`, `number`, `date`, `time`, `datetime-local`, `month`, `week`, `tel`) devem ter `outline-style: none` na regra base em `@layer base`. A indicação de foco em campos de texto e no editor TipTap faz-se exclusivamente por transição limpa da cor de borda para `{colors.accent}` (ou `{colors.dark-accent}` em `.dark`), nunca por caixas de outline pretas ou halos difusos.

### Cards / Panels
- **Corner Style:** `{rounded.md}` (`8px`).
- **Background:** `{colors.surface}` (`#FFFFFF`) sobre `{colors.canvas}` (`#F9F8F6`).
- **Border & Shadow:** Borda `1px solid {colors.border}`, zero sombra em repouso.
- **Internal Padding:** `{spacing.lg}` (`24px`) em painéis principais; `{spacing.md}` (`16px`) em painéis compactos.
- **Densidade:** Máximo 1 nível de card (The Single-Card Ceiling Rule). Dados operacionais múltiplos (ex. lista de `publish_attempts`, contactos do CRM, créditos) apresentam-se em listas ou tabelas densas com divisores de `1px`, nunca em mosaicos de mini-cartões.

### Badges & Gate Status Indicators
- **Style:** Badges sóbrios e contidos (`{rounded.xs}`, `4px`, padding `2px 8px`, tipografia `{typography.mono}` ou `{typography.label}` a `12px`).
- **Treatment:** Fundo neutro `{colors.surface-low}` com texto `{colors.muted}` por defeito; nos estados de gate ou entrega (`Approved`, `Warning`, `Failed`, `Scheduled`), usar apenas texto semântico (`{colors.success}`, `{colors.warning}`, `{colors.error}`, `{colors.info}`) com fundo tintado sutil de baixa saturação (≤10% opacidade) e borda fina — nunca pílulas neon, gradientes ou ícones pulsantes.

### Navigation & Platform Composer Tabs
- **Sidebar / Top Header:** Navegação limpa em `{colors.surface-low}` com texto `{colors.muted}` em repouso e `{colors.ink}` + indicador lateral discreto `{colors.accent}` no item ativo.
- **Multi-Platform Tabs (Composer):** Separadores horizontais por canal (LinkedIn, X, Threads, Bluesky, Mastodon) com contador de caracteres em `{typography.mono}` (`tabular-nums`) e indicação clara de override vs. rascunho base.

### Motion & Reduced Motion Discipline (herdada do CogSend)
- Transições funcionais curtas (`120ms–180ms`, `ease-out`) apenas em mudança de estado de cor, borda ou abertura de popover.
- Bloco obrigatório em `@layer base`: sob `@media (prefers-reduced-motion: reduce)`, forçar `animation-duration: 0.01ms !important` e `transition-duration: 0.01ms !important` em `*`, `*::before` e `*::after`.

## Do's and Don'ts

Regras de governação visual e de **bloqueio obrigatório em Pull Request (Anti-AI-Slop PR Gate)**: qualquer PR que viole uma proibição abaixo deve ser bloqueado em revisão antes do merge.

### Do:
- **Do** manter Light Editorial (`#F9F8F6` / `#FFFFFF` / `#1E3A5F`) como tema padrão e suportar Dark Studio (`.dark`: `#111110` / `#191917` / `#60A5FA`) através de tokens semânticos consistentes.
- **Do** usar `Source Serif 4` / `Libre Caslon Text` em cabeçalhos editoriais, `Hanken Grotesk` na UI operacional e `JetBrains Mono` com `tabular-nums` em todos os contadores, datas, quotas e logs.
- **Do** manter `:focus-visible` e `@media (prefers-reduced-motion: reduce)` dentro de `@layer base`, preservando `outline-style: none` nos campos de texto e foco por alteração de borda.
- **Do** apresentar métricas, histórico de publicações, Story Bank e CRM em tabelas estruturadas, listas com divisores `1px` ou blocos de leitura concisos.
- **Do** escrever microcopy direta, factual e orientada à ação (ex.: `"Confirmar publicação no LinkedIn"`, `"2 regras de redação ativas"`, `"Falha 429 — tentativa 2/5 agendada"`).

### Don't (Regras Anti-AI-Slop de Bloqueio em PR):
- **Don't use glows, gradients, or glassmorphism:** Proibido usar `box-shadow` luminoso (incluindo classes legadas como `.warm-glow`), gradientes lineares/radiais em fundos ou botões, textos em gradiente ou efeitos `backdrop-blur` decorativos.
- **Don't ship KPI card soup:** Proibido preencher ecrãs com grelhas de 3 a 6 cartões individuais de KPI com ícones em caixa colorida, setas decorativas ou números soltos sem contexto tabular/temporal.
- **Don't ship generic AI copy:** Proibido usar texto de enchimento típico de ferramentas de IA (ex.: *"Potencialize a sua presença"*, *"Desbloqueie o poder da IA"*, *"Transforme ideias em autoridade"*, *"Magia editorial"*) ou emojis decorativos em títulos, menus, botões e badges.
- **Don't exceed one card level:** Proibido aninhar cartões dentro de cartões (`card` dentro de `card`). Subdivisões dentro de um painel usam apenas linhas `1px` (`#E6E4DF`) ou faixas `#F3F1EC` sem borda externa.
- **Don't use loud or flashy badges:** Proibido usar pílulas saturadas, badges animados (`animate-pulse`), etiquetas `"AI POWERED"` ou chips excessivamente arredondados para estados técnicos.
- **Don't break focus isolation:** Proibido mover regras `:focus-visible` para fora de `@layer base` ou aplicar o anel de foco global em `input[type="text"]`, `textarea` ou no editor TipTap.

## Superfície Pública (Persuade vs. Operate)

O Ghost Profile separa intencionalmente duas superfícies com papéis distintos:

- **Operate (App autenticada — `apps/desktop/src/styles.css`):** segue os tokens principais de *Editorial Instrument* (`#F9F8F6` / `#FFFFFF` / `#1E3A5F` em Light Editorial e `#111110` / `#191917` / `#60A5FA` em Dark Studio), com `Source Serif 4`, `Hanken Grotesk`, `JetBrains Mono` e escala de raios `4px–10px`.
- **Persuade (Landing pública pré-login — `apps/desktop/src/landing.css`, isolada sob `.landing`):** página editorial de aquisição com paleta terracota quente (`{colors.persuade-canvas}` `#FAF9F5`, `{colors.persuade-surface}` `#EFE9DE`, `{colors.persuade-accent}` `#A5543A`, faixa escura técnica `{colors.persuade-dark-canvas}` `#181715` / `{colors.persuade-dark-border}` `#33302C` / `{colors.persuade-accent-dark}` `#CC785C`), corpo em `Schibsted Grotesk` (`{typography.persuade-body}`) combinado com `Source Serif 4` e `JetBrains Mono`, escala tipográfica fluida via `clamp()` e raio `{rounded.xl}` (`12px`) em painéis e cartões públicos. Todos os estilos vivem estritamente sob `.landing` para não contaminar o shell operacional.
