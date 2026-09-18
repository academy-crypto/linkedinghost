# Roteiro de Testes Manuais do Utilizador — Ghost Profile LinkedIn

Este guia fornece uma rotina prática e detalhada de testes manuais ponta a ponta para validar todas as implementações e correções recentes no sistema (Concierge, Profile Audit, Architect, Calendário e Persistência Cloud).

---

## 🚀 1. Preparação do Ambiente

Antes de iniciar os testes, certifique-se de que a aplicação está a correr localmente:

1. **Terminal**:
   ```bash
   pnpm dev
   ```
2. **Aceder no Navegador**:
   - Abra o URL indicado (habitualmente `http://localhost:5173` ou `http://localhost:3080`).
3. **Modo de Sessão**:
   - Se já tiver credenciais configuradas no `.env` (`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`), use o seu login Supabase.
   - Caso esteja a testar em ambiente isolado, utilize o botão ou credenciais do modo demo (`VITE_DEMO_MODE=true`).

---

## 📋 Cenário 1: Onboarding e Auditoria de Perfil (Profile Audit)

**Objetivo**: Validar que a auditoria é calculada com fórmula real de completude (0–100), persiste no Supabase (`profile_audits`) e sobrevive a recarregamentos de página (F5).

### Passos de Execução:
1. Navegue para o ecrã de **Onboarding** (caso já tenha workspace, aceda a partir do perfil ou limpe o `localStorage` no DevTools).
2. Preencha o formulário com dados de teste ricos:

| Campo | O que escrever / selecionar | Por que testar |
|---|---|---|
| **Nome Completo** | `Dra. Sofia Martins` | Validação do perfil de utilizador |
| **Headline / Título** | `Head of AI & Engenharia de Dados \| Escalando Produtos SaaS B2B \| Top Voice` | Deve ter >= 40 caracteres para pontuação máxima |
| **Sobre / Resumo** | `Lidero equipas técnicas e de inteligência artificial há mais de uma década. Implementei pipelines escaláveis e arquiteturas modernas de microserviços. Acredito que o foco em dados e métricas claras permite entregar soluções seguras e com alto impacto de negócio.` | Deve ter >= 100 caracteres |
| **Competências** | Adicione 10 competências: `Python`, `TypeScript`, `PostgreSQL`, `Machine Learning`, `Cloud Architecture`, `Liderança`, `Agile`, `Data Science`, `Docker`, `CI/CD` | 10+ competências garantem 15 pontos no motor |
| **Experiência** | Adicione 1 experiência com descrição longa (>50 caracteres) | Valida o cálculo da secção experiência |
| **Idiomas** | `Português`, `Inglês` | Valida pontuação de idiomas |

3. Clique em **"Concluir Onboarding & Auditar Perfil"**.

### O que observar (Checklist de Validação):
- [ ] O sistema apresenta o score de completude calculado (ex: entre **80 e 95**, baseado nos dados inseridos).
- [ ] São apresentados os **Pontos Fortes** identificados (ex: `headline`, `summary`, `skills`, `idiomas`).
- [ ] **Teste de Persistência (F5)**: Prima `F5` / Recarregar no navegador.
  - **Esperado**: A aplicação mantém o workspace e a auditoria no estado hidratado da nuvem.
  - **Erro Antigo Corrigido**: Antes, a auditoria ficava apenas na memória RAM (`MemoryStore`) e desaparecia no reload.

---

## 🏛️ Cenário 2: The Architect (Score do SSI e Gauge Dinâmico)

**Objetivo**: Confirmar que o ecrã Architect reflete a pontuação real da auditoria, dinamicamente no gauge radial SVG e nos textos analíticos, sem scores falsos hardcoded.

### Passos de Execução:
1. No menu lateral, clique em **"The Architect"** (`/architect`).
2. Observe o card lateral direito: **"Impacto Estimado no SSI"**.

### O que observar:

#### Caso A: Com a auditoria realizada no Cenário 1
- [ ] **Score Radial**: O anel SVG azul/laranja preenche proporcionalmente ao score real (ex: 85%), e o texto central exibe `85 / 100`.
- [ ] **Título do Indicador**: Exibe `"Perfil Otimizado"` (se >= 80) ou `"Oportunidades no Perfil"` (se < 80).
- [ ] **Métricas do SSI**:
  - *Dwell Time*: `"Alto (89% retenção > 3s)"` (se >= 80) ou `"Moderado"`.
  - *Potencial de Comentários*: `"Top 5% B2B"`.
  - *Viralidade Orgânica*: `"Focada em Decisores"`.
  - *Rodapé*: `"Otimizado"`.
- [ ] **Erro Antigo Corrigido**: Não apresenta mais o anel travado em `strokeDasharray="82, 100"` independentemente do score real.

#### Caso B: Workspace novo sem auditoria
- [ ] Se o workspace não possuir auditoria concluída:
  - O score central exibe `" — / 100"`.
  - O anel SVG fica totalmente zerado (`0, 100`).
  - O rótulo exibe `"Sem Auditoria Ativa"`.
  - O Dwell Time exibe `"Pendente de auditoria"`.
- [ ] **Erro Antigo Corrigido**: Nunca mais exibe o score fictício `82` como fallback.

---

## 🤖 Cenário 3: Concierge — Geração em Pacote (Batch) e Aprovação

**Objetivo**: Testar o fluxo de criação de lotes de publicações, validação prévia de créditos (preflight check), e inserção segura em bloco no calendário.

### Passos de Execução:
1. No menu lateral, clique em **"Concierge"** (`/concierge`).
2. Localize a secção de **Geração em Pacote (Batch Generator)**.
3. Configure os parâmetros do teste:

| Campo | O que preencher / selecionar |
|---|---|
| **Tema Estratégico** | `Como evitar que a equipa técnica sofra de burnout em sprints de lançamento crítico` |
| **Pilar Temático** | Selecione `Liderança & Cultura` ou `Engenharia` |
| **Tom Editorial** | Selecione `Analítico` ou `Thought Leader` |
| **Quantidade de Posts** | Selecione `3 Posts` |

4. Clique no botão **"Gerar Pacote Estratégico"**.

### O que observar:
- [ ] **Validação Prévia de Créditos**: O sistema verifica se o workspace possui créditos suficientes antes de iniciar a geração. Se o saldo for insuficiente, bloqueia imediatamente com mensagem clara de aviso.
- [ ] **Feedback de Progresso**: O botão entra em loading ("A gerar 3 publicações...").
- [ ] **Apresentação dos Rascunhos**:
  - São renderizados os 3 rascunhos propostos em cards individuais numerados (`#1`, `#2`, `#3`).
  - Cada card apresenta: Gancho (Hook), Corpo com dados estruturados e CTA estratégico.
  - Cada card exibe a semana sugerida para publicação.
- [ ] **Aprovar Todos em Bloco**:
  - Clique no botão **"Aprovar Todos & Agendar"**.
  - O sistema valida individualmente cada item contra as regras do Content Gate (RF-03).
  - Surge a notificação Toast de sucesso: *"3 publicações aprovadas e integradas no calendário"*.

---

## 💬 Cenário 4: Concierge — Chat, Variações de Hook e Inserção Individual

**Objetivo**: Testar as ações rápidas contextuais do chat assistente e o motor de geração de ganchos (hooks).

### Passos de Execução:
1. Ainda no **Concierge**, observe o painel de chat assistente à direita.
2. No campo de mensagem do chat, digite:
   > *"Sugere um post sobre a importância de testes automatizados em sistemas de missão crítica."*
3. Prima `Enter` ou clique no ícone de envio.
4. O Concierge responderá com uma proposta estruturada de publicação.
5. No rodapé da mensagem da proposta, localize os botões de ação:
   - **"Variação de Hook"**
   - **"Inserir no Calendário"**

### O que observar:
- [ ] **Ação "Variação de Hook"**:
  - Clique no botão uma vez: o assistente sugere uma nova alternativa de abertura (ex: contrária, provocadora ou baseada em dados).
  - Clique novamente: gera um gancho distinto, comprovando que o motor não está a repetir templates estáticos congelados.
- [ ] **Ação "Inserir no Calendário"**:
  - Clique em **"Inserir no Calendário"**.
  - A publicação é salva no estado `scheduled` com uma `weekKey` calculada coerente para os próximos dias (ex: terça ou quinta-feira às 09:30).
  - Notificação de confirmação apresentada.

---

## 📅 Cenário 5: Calendário Editorial e Sincronização

**Objetivo**: Verificar se as publicações aprovadas e agendadas no Concierge estão visíveis na grelha do calendário e se persistem no backend.

### Passos de Execução:
1. No menu lateral, aceda a **"Calendário"** (`/calendar`).
2. Navegue pelas semanas através dos seletores de navegação (`< Semana Anterior`, `Semana Seguinte >`).

### O que observar:
- [ ] As publicações geradas nos Cenários 3 e 4 constam nos respetivos dias e horários da semana.
- [ ] Ao clicar numa entrada do calendário, o modal de detalhes exibe o texto completo gerado pelo Concierge, o gancho e o estado (`Agendado`).
- [ ] **Teste de Persistência (F5)**:
  - Faça `F5` / Reload.
  - O calendário carrega os registos via `hydrateFromCloud()` sem perda de itens.

---

## 💳 Cenário 6: Faturação & Dedução de Créditos

**Objetivo**: Verificar se o consumo de operações com IA reduziu os créditos adequadamente e se as transações foram registadas de forma idempotente.

### Passos de Execução:
1. Aceda a **"Faturação & Créditos"** (`/billing`).
2. Observe o painel de saldo e a tabela de histórico.

### O que observar:
- [ ] **Saldo Atualizado**: O saldo reflete as deduções correspondentes às gerações realizadas no Concierge.
- [ ] **Histórico de Transações**:
  - A tabela exibe as linhas de débito com data, operação (ex: `concierge_package` ou `generate_content`) e quantidade de créditos.
  - Cada transação possui um identificador único de operação (`clientOperationId`), garantindo proteção contra deduções duplicadas no caso de retentativas de rede.

---

## 📊 Tabela Resumo de Validação Rápida

| Módulo | Operação Testada | Resultado Esperado | Status |
|---|---|---|:---:|
| **Profile Audit** | Onboarding & Cálculo de Score | Score real (0-100) persiste na cloud e resiste a F5 | [ ] |
| **Architect** | Radial Dial & Cards de SSI | Anel dinâmico proporcional ao score; "—" quando nulo | [ ] |
| **Concierge** | Batch Generation (3 posts) | 3 posts distintos com validação prévia de créditos | [ ] |
| **Concierge** | Aprovação em Bloco | Salva posts + gates aprovados + entradas de calendário | [ ] |
| **Concierge** | Ação "Variação de Hook" | Gera aberturas variadas sem textos canned repetidos | [ ] |
| **Calendário** | Visualização pós-Concierge | Entradas agendadas com semana e horário corretos | [ ] |
| **Billing** | Histórico de Créditos | Débitos registados com idempotência | [ ] |
