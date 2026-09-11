# Plano de Implementação: Editorial Concierge (Warm Obsidian Editorial)

Reconstrução e enriquecimento do módulo de **Editorial Concierge** em [`ConciergePage.tsx`](file:///c:/Dev/linkedinghost-master/apps/desktop/src/ConciergePage.tsx) com base nas especificações do Google Stitch (`stitch_anthropic_claude_design_system (cocierg)/`) e nos padrões do design system **Warm Obsidian Editorial** (Anthropic Claude style).

---

## 🎯 Visão Geral & Objetivos

1. **Transformar a experiência do Concierge**:
   - De um painel estático para um **Copiloto Conversacional Editorial Imersivo** (Ghostwriting, Estratégia & Teses, Auditoria de Hooks).
   - Preservar integralmente o motor existente de **Geração de Pacote Mensal em Bloco** (`generateConciergePackage` de `@ghost/concierge`) via alternador ou aba dedicada.
2. **Design Humanista & Tipografia Anthropic Claude**:
   - Paleta cromática: `surface` (`#141311`), `surface-container` (`#211f1d`), `primary` (`#ffb59d`), `primary-container` (`#cf7a5e`), `tertiary` teal (`#77d7ca`), e acentos âmbar (`#e8a55a`).
   - Fontes: `Newsreader` (serif editorial) para títulos e rascunhos, `Plus Jakarta Sans` para prosa e UI, e `Space Mono` para metadados e badges de raciocínio.
3. **Interatividade & Persistência Local**:
   - Integração com o Banco de Histórias real (`store.listStories`) e persona do Workspace.
   - Ação de **Inserir no Calendário Editorial** que persiste o rascunho diretamente na tabela de `calendar` do SQLite local.
   - Simulação e integração com `AiGateway` para respostas ricas do copiloto e geração contextual.

---

## 📐 Arquitetura da Tela

```mermaid
graph TD
    A[ConciergePage] --> B[Top Context Bar]
    A --> C[Alternador: Modo Conversacional / Pacote Mensal]
    
    subgraph Modo Conversacional
        C --> D[Editorial Welcome Card]
        D --> D1[Starter Chips: Ideação / Refinamento / Auditoria]
        C --> E[Chat Stream]
        E --> E1[User Turns]
        E --> E2[Concierge Turns]
        E2 --> E2a[Collapsible Thought Stream: Raciocínio & Contexto]
        E2 --> E2b[Editorial Prose Response]
        E2 --> E2c[Post Draft Artifact Card]
        E2c --> E2d[Ações: Inserir no Calendário / Abrir no Architect / Copiar]
        C --> F[Floating Bottom Prompt Composer]
        F --> F1[Mode Selector: Ghostwriting / Estratégia / Auditoria]
        F --> F2[Attached Story Indicator]
        F --> F3[Textarea + Send Action]
    end

    subgraph Pacote Mensal em Bloco
        C --> G[4x Bento Metrics: Auditoria, Aprovados, Falhas Gate, Temas]
        G --> H[Auditoria da Estratégia]
        G --> I[Calendário Sugerido]
        G --> J[Rascunhos com Gate RF-03]
    end
```

---

## 🛠️ Alterações Propostas

### Frontend Desktop (`@ghost/desktop`)

#### [MODIFY] [`ConciergePage.tsx`](file:///c:/Dev/linkedinghost-master/apps/desktop/src/ConciergePage.tsx)
- Reestruturação completa em React + Tailwind CSS:
  1. **Top Context Bar**:
     - Título "Editorial Concierge" com badge Ghostwriter.
     - Indicador com ping animado: `Claude 3.7 Sonnet • 1.4k tkns`.
     - Botões de alternância: `Chat Conversacional` vs `Pacote em Bloco`.
     - Botão `Nova Sessão` e `Histórico`.
  2. **Welcome Greeting Card**:
     - Saudação personalizada ao utilizador com a persona ativa vinculada (P1, P2 ou configurada no workspace) e total de histórias do banco.
     - 3 Starter prompt chips interativos para preenchimento rápido.
  3. **Feed de Mensagens Conversacionais**:
     - Balões do utilizador com carimbo de tempo.
     - Resposta do Concierge com bloco retrátil `<details>` de raciocínio da IA (*Raciocínio Concierge & Contexto Recuperado*).
     - **Post Draft Artifact Card**:
       - Tipografia Newsreader, contagem de palavras, pontuação viral (ex: 88/100).
       - Gancho em destaque, desenvolvimento de tensão e lição contrária.
       - Botão **Inserir no Calendário Editorial** que invoca `appState.store.createCalendarEntry` com toast de confirmação.
       - Botão **Abrir no Architect** que salva no rascunho de trabalho e navega para o Architect.
       - Botões de variação de gancho e cópia para área de transferência.
  4. **Docked Prompt Composer**:
     - Seletor de Modo: *Ghostwriting*, *Estratégia & Teses*, *Auditoria de Hook*.
     - Seletor de Histórias do Banco: dropdown rápido para anexar uma história específica do usuário ao prompt.
     - Textarea responsivo com atalho Enter / Shift+Enter.
  5. **Visualização do Pacote Mensal em Bloco**:
     - Mantém os cards do pacote mensal com auditoria, pontuações de integridade, lista de calendário e rascunhos avaliados pelo Gate RF-03, agora no design system Warm Obsidian.

---

## 🧪 Plano de Verificação

### 1. Verificação Estática
- `pnpm --filter @ghost/desktop run typecheck`: garantir 0 erros de compilação TypeScript com `noUncheckedIndexedAccess`.

### 2. Suíte de Testes Automatizados
- `pnpm --filter @ghost/concierge run test`: garantir que os testes de `@ghost/concierge` continuam verdes.
- `pnpm --filter @ghost/desktop run test`: garantir que os 117 testes do desktop passam sem regressões.
- `pnpm test`: executar a suíte inteira do monorepo (423 testes).

### 3. Validação Funcional
- Envio de mensagens no chat do Concierge com geração de rascunhos em tempo real.
- Inserção de rascunho no calendário com persistência verificada.
- Alternância fluida entre o Modo Conversacional e a visualização do Pacote Mensal em Bloco.
