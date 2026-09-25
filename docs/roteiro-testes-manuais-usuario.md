# Roteiro de Testes Manuais do Utilizador — Ghost Profile LinkedIn

> **Objetivo:** guiar um utilizador a testar **cada função implementada** da plataforma,
> ponta a ponta, desde o login até aos fluxos de billing e administração.
>
> **Como usar:** executa cada cenário por ordem (alguns dependem dos anteriores), marca
> ✅/⚠️/❌ e regista o que observaste. Um teste só passa se o comportamento for
> **exatamente** o descrito — dados "parecidos" ou fabricados contam como falha.
>
> **Regra de ouro desta release:** todo o número, texto ou métrica apresentado na UI
> tem de ter uma **fonte real** por trás. Se algo parecer "demasiado perfeito" ou
> idêntico em todas as contas, desconfia — é exatamente a classe de defeito que esta
> release veio corrigir.
>
> **Legenda:** **[NOVO]** = função implementada nesta release (Plano A: central de
> notificações e boas-vindas; Plano C: dashboard honesto; RBAC: admin ancorado em
> `isPlatformAdmin`). Sem marca = teste de regressão de área estável.

---

## 🚀 0. Preparação do Ambiente

1. **Arrancar a app**:
   ```bash
   pnpm dev
   ```
2. **Abrir no navegador** o URL indicado (habitualmente `http://localhost:5173`).
3. **Sessão**:
   - Com credenciais reais no `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`):
     usar o login Supabase.
   - Ambiente isolado: modo demo (`VITE_DEMO_MODE=true`).
4. **Abrir DevTools** (F12) na consola — vários testes pedem para observar erros ou
   chamar a API diretamente.

---

## 🆕 Cenário A — Boas-vindas & Modal de Onboarding (Plano A)

**Objetivo:** validar que o modal de boas-vindas aparece **uma única vez** por workspace
e que o fecho é **registado no servidor** (não só no browser).

### A.1 — Primeira entrada

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| A.1.1 | Cria um workspace novo (conta nova) e faz login | Aparece o modal "Bem-vindo ao Ghost Profile" sobre o dashboard, com backdrop escuro | ☐ |
| A.1.2 | Clica em "Continuar" no passo 1 | Vai para o passo 2 com 3 opções: Abrir Concierge, Abrir Banco de Histórias, Ir para o Dashboard | ☐ |
| A.1.3 | Clica numa das 3 opções (ex.: Banco de Histórias) | O modal fecha e a app navega para essa página | ☐ |

### A.2 — Não repetir (a prova mais importante)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| A.2.1 | Faz **logout e login again** | O modal **NÃO aparece** — foi registado no servidor que foste "welcomed" | ☐ |
| A.2.2 | Recarrega a página (F5) com sessão ativa | O modal **não aparece** | ☐ |
| A.2.3 | Abre o modal (noutra conta), prime **Escape** | Fecha e fica registado como welcomed | ☐ |
| A.2.4 | Abre o modal, clica no **backdrop** (área escura) | Fecha e fica registado como welcomed | ☐ |

> 🔴 **Sinal de falha (A.2.1/A.2.2):** se o modal **reaparecer** a cada login ou F5, o
> `mark_welcomed` não está a gravar no servidor — defeito P1. Reporta imediatamente.

---

## 🆕 Cenário B — Central de Notificações (Plano A)

**Objetivo:** validar o sino de notificações — leitura, badge, marcação e o facto de
serem **pessoais** (por `user_id`, nunca por workspace).

### B.1 — O sino e o painel

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| B.1.1 | Olha a Sidebar (expandida) | O ícone de sino é visível **junto à identidade do workspace**, em baixo | ☐ |
| B.1.2 | Sem notificações por ler | O badge **não aparece** | ☐ |
| B.1.3 | Clica no sino | Abre o painel; se vazio, mostra "Sem notificações" | ☐ |
| B.1.4 | Clica fora do painel | O painel fecha | ☐ |

### B.2 — Marcar como lida + navegação

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| B.2.1 | Com notificações por ler, abre o painel | O badge mostra a contagem correta de **não lidas** | ☐ |
| B.2.2 | Clica numa notificação | Fica marcada como lida (ponto desaparece), o badge **decrementa** e a app navega para a página do `link_page` ("admin", "billing" ou "concierge") | ☐ |
| B.2.3 | Recarrega a página (F5) | As notificações lidas **continuam lidas** — estão no servidor, não na memória | ☐ |
| B.2.4 | Volta a abrir o painel | As lidas aparecem sem destaque; o badge só conta as não lidas | ☐ |

### B.3 — Notificação de boas-vindas (membro novo)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| B.3.1 | Convida um membro novo por email (Definições) e ele aceita | Esse membro recebe uma notificação "Bem-vindo ao Ghost Profile" no sino dele | ☐ |
| B.3.2 | O novo membro clica na notificação | Navega para a página do **Concierge** | ☐ |

> 🔴 **Sinal de falha:** se não aparecer notificação de boas-vindas a um membro novo,
> o trigger `trg_new_member_welcome` pode não ter disparado. Reporta.

---

## 🆕 Cenário C — Dashboard Honesto (Plano C)

**Objetivo:** validar que o dashboard mostra valores **reais** — créditos, plano,
tendência semanal, meta e checklist — em vez de números fabricados.

### C.1 — Métricas reais

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| C.1.1 | Abre o Dashboard | Aparece o saldo de créditos real. **Não** mostra tokens nem cotas antigas | ☐ |
| C.1.2 | Submete um pedido de upgrade que seja aprovado (ver Cenário E) e volta ao Dashboard | O saldo **muda** de acordo com o plano aprovado; o pill do plano também muda | ☐ |
| C.1.3 | Compara o saldo do Dashboard com o de "Planos & Upgrade" | **Têm de ser idênticos** — ambas as páginas usam a mesma fonte (`getCreditBalance`) | ☐ |
| C.1.4 | Verifica a **meta semanal** | A meta **escala com o plano** (free ≠ silver). Não é um "5" fixo | ☐ |
| C.1.5 | Sem publicações esta semana mas com algumas na passada | A tendência mostra **"−N vs anterior"** (negativo) — nunca "+0" ou "+" falso | ☐ |

### C.2 — Checklist de otimizações (condicional)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| C.2.1 | Workspace **sem perfil** preenchido | Mostra o estado vazio com CTA "Preencher agora" — sem checks verdes falsos | ☐ |
| C.2.2 | Perfil criado mas com campos vazios | Os checks aparecem a **cinza** (não verdes) — reflete o estado real | ☐ |
| C.2.3 | Preenche headline (>20 chars), summary (>100 chars), ≥3 skills | Os checks ficam **verdes** um a um, conforme cada condição é satisfeita | ☐ |
| C.2.4 | Corre uma auditoria de perfil com weaknesses detetadas | O 4.º check ("sem weaknesses") fica cinza; ao resolver, fica verde | ☐ |

### C.3 — ProfileBusinessCard

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| C.3.1 | Sem perfil no workspace | O cartão mostra **estado vazio** com CTA "Preencher agora" | ☐ |
| C.3.2 | Com perfil preenchido | O cartão mostra headline/summary/skills **reais** | ☐ |

### C.4 — Gate editorial sem checks fabricados

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| C.4.1 | Abre um item de conteúdo no Dashboard e clica em **"Editar"** | O gate apresentado **não** pode ter 4 checks verdes aprovados sem ter havido avaliação real. Se não houver gate real, apresenta-se vazio (checks `[]`) | ☐ |
| C.4.2 | Corre o `runGate` real sobre o texto | Só então o gate apresenta checks aprovados/reprovados conforme avaliação efetiva | ☐ |

---

## 🆕 Cenário D — Administração & RBAC (admin ancorado em `isPlatformAdmin`)

**Objetivo:** validar que a rota de Administração exige `platform_admin` (registo na
tabela `platform_admins`) — **não** basta ser `owner` do workspace.

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| D.1.1 | Sendo **owner mas não platform_admin**, abre o menu de perfil | A entrada **"Administração" não aparece** | ☐ |
| D.1.2 | Sendo owner não-admin, força a navegação para a página `admin` (consola: `useAppStore.getState().setPage('admin')`) | A página **não** renderiza — fica em branco ou redireciona | ☐ |
| D.1.3 | Sendo **platform_admin** | A entrada aparece no menu e a página renderiza | ☐ |
| D.1.4 | Como platform_admin, abre a página | Vês pedidos de billing pendentes de **todos** os workspaces | ☐ |
| D.1.5 | Como platform_admin no Dashboard, com pedidos pendentes | Aparece o **badge de pendentes** (fase opcional — só se houver pendentes) | ☐ |

---

## 🆕 Cenário E — Planos, Créditos & Pedidos de Pagamento (Plano A)

**Objetivo:** validar o fluxo completo de pedidos de upgrade **e** as notificações
in-app e por email que ele dispara (nos dois sentidos).

### E.1 — Submeter um pedido

**Pré-condição:** estar num plano inferior (ex.: free).

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| E.1.1 | Vai a "Planos & Upgrade", escolhe um plano (ex.: silver), preenche método de pagamento + referência | O pedido é criado com estado **pending** | ☐ |
| E.1.2 | — | Aparece uma notificação **no sino dos platform_admins**: "Novo pedido de pagamento pendente", mencionando workspace, plano e valor | ☐ |
| E.1.3 | O platform_admin clica nessa notificação | Navega para a página de **Administração** | ☐ |
| E.1.4 | Consulta o saldo de créditos | O saldo **não** mudou — o pedido ainda está pending | ☐ |

### E.2 — Decisão do admin

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| E.2.1 | Como platform_admin, aprova o pedido em Administração | O estado passa a **approved** | ☐ |
| E.2.2 | — | O **solicitante** recebe "Pedido de pagamento aprovado" com `link_page` = billing | ☐ |
| E.2.3 | Como solicitante, volta ao Dashboard | O saldo **aumentou** conforme o plano; o pill do plano mudou | ☐ |
| E.2.4 | Repete com **rejeição** | O solicitante recebe "Pedido de pagamento rejeitado"; o saldo **não** muda | ☐ |

> 🔴 **Sinais de falha:** saldo que não muda após aprovação, ou notificação de decisão
> que não chega ao solicitante (mesmo que a de submissão chegue ao admin). Reporta.

---

## 🆕 Cenário F — Emails Transacionais (Brevo → Resend)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| F.1.1 | Aciona uma publicação com sucesso | Chega um email "✅ Publicado" ao email da **sessão autenticada** — nunca a endereço arbitrário | ☐ |
| F.1.2 | Aciona uma falha de publicação | Chega "❌ Falha na publicação" com o erro real | ☐ |
| F.1.3 | Aciona um evento de billing (submissão/decisão) | O admin ou solicitante recebe email com plano, valor e referência **corretos** | ☐ |
| F.1.4 | Verifica o remetente | É o remetente configurado da plataforma | ☐ |

---

## 🆕 Cenário G — Segurança: verificações negativas (Plano A)

**Estes testes têm de FALHAR do lado do cliente.** São os mais importantes para
confirmar que não há brechas de RLS.

Executa na **consola do browser** (F12), com a sessão ativa:

| # | Comando | Comportamento esperado (negativo) | Status |
|---|---|---|---|
| G.1.1 | `supabase.from('user_notifications').insert({user_id:'<outro-id>',type:'welcome',title:'x',body:'y'})` | **Recusado** — RLS sem policy de INSERT para autenticados | ☐ |
| G.1.2 | `supabase.from('user_notifications').select('*').eq('user_id','<outro-id>')` | Devolve **0 linhas** — só vês as tuas notificações | ☐ |
| G.1.3 | `supabase.from('user_notifications').update({title:'hackeado'}).eq('id','<id-da-tua>')` | **Recusado** — só podes atualizar `read_at` | ☐ |
| G.1.4 | `supabase.rpc('mark_welcomed',{p_workspace_id:'<workspace-de-outro>'})` | **Recusado** — a RPC filtra por `auth.uid()` | ☐ |
| G.1.5 | Tentar ler dados de billing de outro workspace via client | **Recusado** — isolamento por workspace | ☐ |

> Para G.1.1/G.1.3, o objeto `supabase` pode não estar exposto globalmente; se for o
> caso, usa a aba **Network** do DevTools e reproduz via fetch direto à REST API com
> a anon key, ou pede ao programador um snippet de teste.

---

## 🆕 Cenário O — Onboarding: um clique por escolha, preenchimento assistido, linguagem

**Objetivo:** provar as correções de 2026-09-24 ao Passo 1
(`docs/ghost-profile-linkedin-plano-onboarding-preenchimento-2026-09-24.md`):
escolher um perfil **é uma decisão**, não um campo em branco; a partir dela dois
campos deixam de exigir escrita; e os rótulos se leem em português corrente.

> **Este cenário é o critério de aceitação que nenhum teste automatizado fecha.**
> A Fase B pedia explicitamente «alguém fora da equipa técnica — idealmente o
> perfil-alvo real, um executivo ocupado — a preencher o onboarding sem ajuda».
> Executa-o assim: entrega o browser a essa pessoa, não digas nada, e limita-te a
> apontar onde ela hesita. A lista abaixo é o que observar, não uma pista a ler
> em voz alta.

### Passos

1. Sai da sessão e limpa o `localStorage` (chave `ghost.onboarding.v1:<uid>`), ou
   usa uma conta sem workspace. Entra com o **perfil completo à vista**.
2. Preenche só o **Nome da conta**. Não toques em mais nada.

### O que observar

**Linguagem (Fase B)** — enquanto preenche, regista qualquer campo em que a pessoa
**parou de ler ou pediu explicação**:

- [ ] A pergunta sobre os cartões lê-se **«Como preferes ser visto no LinkedIn?»** —
  ninguém deve ter de adivinhar o que é uma «lente editorial».
- [ ] Nenhum rótulo contém: *Topic DNA*, *calor literário*, *Objetivos Editoriais*,
  *Blindagem*, *Enquadramentos banidos*, *Facto ou Ponto de Viragem*.
- [ ] O SSI aparece como **«SSI do LinkedIn — Social Selling Index»**; se a pessoa
  perguntar o que é o SSI *antes* de chegar ao parágrafo pequeno, o rótulo ainda
  não chegou lá — anota.
- [ ] «Área em que és referência» e «Público Prioritário» têm etiqueta **Opcional**:
  a pessoa não deve perder tempo neles à primeira passagem.

**Headline editável no Passo 1 (correção de 2026-09-25)**

- [ ] Existe um campo **«Headline do LinkedIn»** no Passo 1, e escreves nele.
- [ ] **Não** há nenhum botão/link chamado «Editar Perfil LinkedIn». O que existe
  chama-se «Abrir o perfil no LinkedIn» e diz explicitamente que a headline se
  edita aqui. (Antes: o cartão chamava-se "Editar" e levava-te para fora da app.)
- [ ] O contador por baixo diz `x/300` — é o limite real do perfil, não um número
  decorativo.
- [ ] Importas o `Profile.csv` → a **headline** vai para o campo da headline. O
  campo «Nome da Conta / Marca Pessoal» **não** se enche com a frase do LinkedIn
  (antes enchia, se o nome estivesse vazio).
- [ ] Escreves um termo confidencial na headline (ex. o nome da tua empresa) e
  completas o wizard → a headline **guardada** é a censurada. Verifica em
  Definições → Editar perfil.
- [ ] **Recalibração não destrói:** entra no wizard por Definições → «Recalibrar»,
  não mudes nada, gera. Depois abre o perfil: a tua headline, o About, as
  competências e o selo «Importado do LinkedIn» têm de continuar lá. (Isto era
  um defeito de perda de dados: cada passagem pelo wizard reescrevia o perfil a
  partir do zero.)
- [ ] Apagas a headline que veio do import e gera: a faixa de proteção **não**
  pode dizer que protegeu o «título do perfil» — esse campo não chegou ao perfil.

**Escolha do perfil (achado 3.1)**

- [ ] Antes de clicar, **nenhum** cartão está aceso (e a linha à direita diz
  «Nenhum perfil escolhido»). Na versão anterior, dois cartões acendiam-se sozinhos.
- [ ] Clica **Tech Founder / C-Level**. Só esse cartão fica com a moldura e o visto.
- [ ] O cartão mesmo ao lado — **Venture Capital & Investor** — tem de continuar
  **desligado**. Os dois são o mesmo nível de carreira, e era isso que os acendia
  em pares. *(Se isto falhar, é o defeito original; reporta.)*
- [ ] A linha à direita passa a dizer «Perfil: Tech Founder / C-Level» — nunca um
  código tipo «P4».
- [ ] Clica agora **Venture Capital & Investor**: a seleção move-se, continua a ser
  **um** cartão.

**Preenchimento assistido (Fase A)**

- [ ] Logo depois de escolher, **«Para quem escreves?»** já tem texto
  («investidores, parceiros e liderança de mercado») e o botão
  **«Continuar para Proteção (Passo 2)» fica ativo** — sem a pessoa ter escrito
  uma palavra no campo obrigatório.
- [ ] A linha de tom mostra o texto sugerido e o campo por baixo tem uma nota
  **«Público sugerido pelo perfil que escolheste»**. Esta nota tem de existir: sem
  ela não se distingue sugestão de texto próprio.
- [ ] **Troca de perfil → a sugestão acompanha.** Vai a *Operator & Culture
  Builder*; o público passa a «gestores e líderes de equipa em empresas em
  crescimento». Se ficou o texto de P4, a Fase A está partida.
- [ ] **O que a pessoa escreve manda.** Apaga o público e escreve uma frase tua;
  depois troca três ou quatro vezes de perfil. O teu texto **não pode** ser
  substituído, e a nota «sugerido» desaparece.
- [ ] **Afinares o tom é possível:** o campo de texto aceita escrita livre e o que
  escrever também não é substituído por trocas de perfil. Os quatro botões ficam
  desligados quando o tom é uma sugestão do perfil — é esperado, e é por isso que
  existe o campo.
- [ ] **F5 a meio do Passo 1:** o cartão escolhido, o nome e o texto ficam; o
  cartão continua o único aceso.

**SSI no próprio campo (achado 5.1)**

- [ ] Escreve **62,5** / **150** no SSI: o erro aparece **debaixo do campo, no
  Passo 1**, com a razão, e o «Continuar» desativa com a nota «Corrige o SSI para
  poderes continuar». Nada disto devia ter de esperar até ao Passo 3.
- [ ] Deixa o SSI **vazio**: não é erro, o botão continua ativo (é opcional).
- [ ] Escreve **82**: o aviso desaparece.
- [ ] **Os saltos de navegação no topo** («2. Proteção & Redação»,
  «3. História & Rascunho») também têm de recusar o salto com um SSI inválido.
  Corrigir só o botão grande deixa a mesma porta aberta pelo lado — foi um dos
  defeitos apanhado durante esta correção.

**Proteção de dados confirmada (achado 3.2)**

- [ ] Completa o Passo 2 (termo proibido, ex. `Nome Da Tua Empresa`) e o Passo 3
  com uma história **que mencione esse termo**, e gera.
- [ ] No ecrã do rascunho tem de aparecer uma faixa **«Proteção verificada»** que
  cite o termo e diga o que aconteceu — inclusive **sem** ter importado o CSV.
  (Antes, a mensagem só existia no caminho do import, e mesmo assim nunca era
  visível: renderizava-se no Passo 1, já desmontado.)
- [ ] Confirma que o corpo do post **não** contém o termo proibido. Se contiver,
  a faixa tem de dizer «ainda aparece no rascunho» — e **não** «proteção
  verificada». Uma confirmação automática seria pior do que não ter nada.
- [ ] Repete com o campo «Substituto» vazio: a mensagem continua verdadeira (não
  promete substituição que não existe).

### Critério de passagem deste cenário

Zero hesitações de linguagem **e** zero cartões acesos em par. As hesitações não
resolvem-se aqui: são matéria para a próxima revisão de copy (a Fase B tinha esta
lista como única forma de ser validada).

---

## 🧱 Cenário 1 — Onboarding e Auditoria de Perfil (regressão)

**Objetivo:** a auditoria é calculada com fórmula real de completude (0–100), persiste
no Supabase (`profile_audits`) e sobrevive a recarregamentos.

### Passos

1. Navegue para o ecrã de **Onboarding** (workspace novo, ou limpe o `localStorage`
   no DevTools).
2. Preencha o formulário:

| Campo | O que escrever / selecionar | Por que testar |
|---|---|---|
| **Nome Completo** | `Dra. Sofia Martins` | Validação do perfil de utilizador |
| **Headline / Título** | `Head of AI & Engenharia de Dados \| Escalando Produtos SaaS B2B \| Top Voice` | >= 40 caracteres para pontuação máxima |
| **Sobre / Resumo** | `Lidero equipas técnicas e de inteligência artificial há mais de uma década. Implementei pipelines escaláveis e arquiteturas modernas de microserviços. Acredito que o foco em dados e métricas claras permite entregar soluções seguras e com alto impacto de negócio.` | >= 100 caracteres |
| **Competências** | 10: `Python`, `TypeScript`, `PostgreSQL`, `Machine Learning`, `Cloud Architecture`, `Liderança`, `Agile`, `Data Science`, `Docker`, `CI/CD` | 10+ competências dão pontos no motor |
| **Experiência** | 1 experiência com descrição > 50 caracteres | Valida o cálculo da secção experiência |
| **Idiomas** | `Português`, `Inglês` | Valida pontuação de idiomas |

3. Clique em **"Concluir Onboarding & Auditar Perfil"**.

### O que observar

- [ ] O sistema apresenta o score de completude calculado (ex.: **80–95**).
- [ ] São apresentados os **Pontos Fortes** (headline, summary, skills, idiomas).
- [ ] **Persistência (F5):** prima F5 — a aplicação mantém o workspace e a auditoria
  hidratados da nuvem. (Antes a auditoria ficava só em RAM e desaparecia no reload.)
- [ ] **Integração com o Dashboard (Cenário C):** o profile preenchido deve refletir-se
  nos checks do checklist (C.2.3) e no ProfileBusinessCard (C.3.2).

---

## 🧱 Cenário 2 — The Architect (regressão)

**Objetivo:** o ecrã Architect reflete a pontuação **real** da auditoria no gauge
radial, sem scores falsos hardcoded.

### Passos

1. No menu lateral, clique em **"The Architect"**.
2. Observe o card lateral direito: **"Impacto Estimado no SSI"**.

### O que observar

**Caso A — com auditoria realizada (Cenário 1):**

- [ ] **Score radial:** o anel SVG preenche proporcionalmente ao score real (ex.: 85%),
  com o texto central `85 / 100`.
- [ ] **Título do indicador:** `"Perfil Otimizado"` (>= 80) ou `"Oportunidades no Perfil"` (< 80).
- [ ] **Métricas do SSI** (Dwell Time, Potencial de Comentários, Viralidade) refletindo
  o score — não textos fixos.
- [ ] **Corrigido:** não apresenta mais o anel travado em `strokeDasharray="82, 100"`
  independentemente do score.

**Caso B — workspace novo sem auditoria:**

- [ ] Score central `"— / 100"`, anel zerado (`0, 100`), rótulo `"Sem Auditoria Ativa"`,
  Dwell Time `"Pendente de auditoria"`.
- [ ] **Corrigido:** nunca mais exibe o score fictício `82` como fallback.

---

## 🧱 Cenário 3 — Concierge: Geração em Pacote (regressão)

**Objetivo:** fluxo de criação de lotes, validação prévia de créditos e inserção em
bloco no calendário.

### Passos

1. No menu lateral, clique em **"Editorial Concierge"**.
2. Na secção **Geração em Pacote**, configure:

| Campo | Valor |
|---|---|
| **Tema Estratégico** | `Como evitar que a equipa técnica sofra de burnout em sprints de lançamento crítico` |
| **Pilar Temático** | `Liderança & Cultura` ou `Engenharia` |
| **Tom Editorial** | `Analítico` ou `Thought Leader` |
| **Quantidade** | `3 Posts` |

3. Clique em **"Gerar Pacote Estratégico"**.

### O que observar

- [ ] **Validação prévia de créditos:** se o saldo for insuficiente, bloqueia de
  imediato com mensagem clara (não gera e falha a meio).
- [ ] **Feedback de progresso:** o botão entra em loading.
- [ ] **Rascunhos:** 3 cards numerados (`#1`, `#2`, `#3`), cada um com gancho, corpo e
  CTA — textos distintos entre si, sem templates congelados.
- [ ] **"Aprovar Todos & Agendar":** valida cada item contra o Content Gate e mostra
  toast *"3 publicações aprovadas e integradas no calendário"*.
- [ ] **Saldo:** depois de aprovar, o saldo de créditos **diminuiu** (confirma no
  Dashboard — Cenário C).

---

## 🧱 Cenário 4 — Concierge: Chat, Variações de Hook e Inserção Individual (regressão)

### Passos

1. Ainda no **Concierge**, no painel de chat assistente, digite:
   > *"Sugere um post sobre a importância de testes automatizados em sistemas de missão crítica."*
2. Prima `Enter`.
3. No rodapé da proposta, use **"Variação de Hook"** e **"Inserir no Calendário"**.

### O que observar

- [ ] **Variação de Hook:** cada clique gera uma abertura **distinta** (provocadora,
  baseada em dados, contrária) — prova que o motor não repete templates.
- [ ] **Inserir no Calendário:** a publicação fica `scheduled` com `weekKey` coerente
  (terça ou quinta às 09:30) e há notificação de confirmação.

---

## 🧱 Cenário 5 — Calendário Editorial e Sincronização (regressão)

### Passos

1. Aceda a **"Calendário editorial"**.
2. Navegue pelas semanas (`< Semana Anterior`, `Semana Seguinte >`).

### O que observar

- [ ] As publicações dos Cenários 3 e 4 constam nos dias/horários corretos.
- [ ] Ao clicar numa entrada, o modal de detalhes mostra o texto completo, o gancho e o
  estado (`Agendado`).
- [ ] **Persistência (F5):** o calendário carrega via `hydrateFromCloud()` sem perda.
- [ ] Tenta publicar a mesma entrada a partir de dois separadores: **só uma** execução
  deve ter sucesso (claim atómico — sem publicações duplicadas).

---

## 🧱 Cenário 6 — Billing, Créditos e Idempotência (regressão)

**Objetivo:** o consumo de IA deduz créditos corretamente e as transações são
idempotentes.

### Passos

1. Aceda a **"Planos & Upgrade"** (pelo menu de perfil).
2. Observe o saldo e o histórico.

### O que observar

- [ ] **Saldo atualizado:** reflete as deduções das gerações do Concierge.
- [ ] **Histórico:** cada linha tem data, operação (`concierge_package`,
  `generate_content`, …) e quantidade de créditos.
- [ ] **Idempotência:** cada transação tem um `clientOperationId` único — retentativas
  de rede **não** deduzem duas vezes.
- [ ] **Paridade:** o saldo aqui é **idêntico** ao do Dashboard (C.1.3).

---

## 🧱 Cenário 7 — Rede & Growth: Contactos e Leads (regressão)

### Contactos

- [ ] **Alcançável:** "Contactos & Rede" abre pela Sidebar (antes era órfã de navegação).
- [ ] Criar contacto: email inválido (ex.: `abc`) ou URL inválida é sinalizada no input.
- [ ] **Approach guard:** tentar passar um contacto a `connect_requested` antes do
  prazo de 14 dias é **bloqueado** com mensagem — é restrição de sistema, não sugestão.
- [ ] Registar interação (comentário/DM/reunião) atualiza a atividade do contacto.

### Leads

- [ ] Copiar gancho de um lead **não selecionado** copia o **desse** lead, não o do
  drawer aberto.
- [ ] Promover contacto a lead cria o lead com mapeamento de tier correto.
- [ ] Timeline e métricas do lead são dados reais — sem eventos hardcoded nem índices
  de afinidade fixos.

---

## 🧱 Cenário 8 — LinkedIn & Reconexão (regressão)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| 8.1.1 | Liga a conta LinkedIn em Definições | OAuth conclui; a conexão fica `"connected"` | ☐ |
| 8.1.2 | Publica com sucesso | Recebe notificação/email de "Publicado" | ☐ |
| 8.1.3 | Simula uma falha | Recebe "Falha na publicação" com erro claro | ☐ |

> ⚠️ **Aviso de token (Open Permissions):** o token do LinkedIn **expira aos 60 dias**
> sem renovação automática. Quando expirar, a app deve mostrar uma mensagem clara a
> pedir **reconexão** (código `reauth_required`) — **não** a mensagem genérica
> "não foi possível confirmar o token". Se vires a mensagem genérica, é este caso:
> reconecta a conta e reporta a mensagem confusa.

---

## 🧱 Cenário 9 — Convites e Membros (regressão)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| 9.1.1 | Convida um email novo em Definições | O convite fica **pending** e o email chega | ☐ |
| 9.1.2 | O convidado aceita | É adicionado a `workspace_members` e recebe a notificação de boas-vindas (B.3.1) | ☐ |
| 9.1.3 | Convida um email que **já é membro** | Bloqueia com "já é membro" — sem duplicados | ☐ |
| 9.1.4 | Revoga um convite pendente | Fica **revoked** e deixa de ser aceitável | ☐ |

---

## 🧱 Cenário 10 — Modo Demo / Offline (regressão)

| # | Ação | Comportamento esperado | Status |
|---|---|---|---|
| 10.1.1 | Modo demo ativo | A app funciona sem backend; sem erros de rede; ações de servidor desativadas graciosamente | ☐ |
| 10.2.2 | Trabalha offline e volta online | O outbox faz sync das escritas pendentes; os dados aparecem na UI | ☐ |

---

## 📊 Tabela Resumo de Validação Rápida

| Módulo | Operação | Resultado esperado | Status |
|---|---|---|:---:|
| **Boas-vindas** [NOVO] | Modal aparece 1× e não repe | Registado no servidor; resiste a logout/F5 | [ ] |
| **Notificações** [NOVO] | Sino, badge, marcar lida | Por `user_id`; lidas persistem após F5 | [ ] |
| **Notificações** [NOVO] | Membro novo → notificação | Trigger de welcome dispara | [ ] |
| **Dashboard** [NOVO] | Créditos/plano/tendência reais | Paridade com Billing; meta escala com plano | [ ] |
| **Dashboard** [NOVO] | Checklist condicional | Cinza com perfil vazio; verde ao preencher | [ ] |
| **Dashboard** [NOVO] | Gate sem checks fabricados | Checks `[]` até avaliação real | [ ] |
| **RBAC** [NOVO] | Admin exige `isPlatformAdmin` | Owner não-admin não acede | [ ] |
| **Billing** [NOVO] | Pedido → notificações | Admin é notificado na submissão; solicitante na decisão | [ ] |
| **Emails** [NOVO] | Brevo → Resend | Chegam ao destinatário certo, com dados reais | [ ] |
| **Segurança** [NOVO] | RLS negativo | Inserts/reads de outros recusados | [ ] |
| **Onboarding** [NOVO] | Escolher perfil | **Um** cartão aceso, nunca o par da mesma persona | [ ] |
| **Onboarding** [NOVO] | Fecho de confiança | **Alguém fora da equipa técnica** preenche sem ajuda e não hesita nos rótulos (Cenário O) | [ ] |
| **Onboarding** [NOVO] | Preenchimento assistido | Perfil escolhido preenche Tom e Público; texto próprio nunca é substituído; troca de perfil atualiza a sugestão | [ ] |
| **Onboarding** [NOVO] | SSI inválido | Erro no próprio campo, no Passo 1; o salto pela navegação também bloqueia | [ ] |
| **Onboarding** [NOVO] | Headline | Edita-se **aqui**, não no LinkedIn; o import preenche a headline, não o nome | [ ] |
| **Onboarding** [NOVO] | Recalibrar | Não apaga headline, About, competências nem proveniência do import | [ ] |
| **Onboarding** [NOVO] | Proteção de dados | Faixa «Proteção verificada» no ecrã do rascunho, mesmo sem CSV; se o termo sobreviver, di-lo; não nomeia campos apagados | [ ] |
| **Profile Audit** | Onboarding & score | Score real persiste na cloud, resiste a F5 | [ ] |
| **Architect** | Gauge radial dinâmico | Proporcional ao score; "—" quando nulo | [ ] |
| **Concierge** | Batch (3 posts) | 3 posts distintos com validação prévia de créditos | [ ] |
| **Concierge** | Aprovar em bloco | Gates aprovados + entradas de calendário | [ ] |
| **Concierge** | Variação de Hook | Aberturas variadas sem templates repetidos | [ ] |
| **Calendário** | Pós-Concierge | Entradas nos dias corretos; claim atómico | [ ] |
| **Billing** | Histórico de créditos | Débitos idempotentes por `clientOperationId` | [ ] |
| **Rede** | Contactos alcançáveis | Sidebar leva à página; guard de 14 dias bloqueia | [ ] |
| **LinkedIn** | Reconexão ao expirar | Mensagem clara de reconectar, não genérica | [ ] |

---

## 📝 Resultado final

- **Total de testes executados:** ______
- **Passaram (✅):** ______
- **Parciais (⚠️):** ______
- **Falharam (❌):** ______

### Como reportar uma falha

Para cada ❌ ou ⚠️, regista:

1. **Número do teste** (ex.: C.1.5)
2. **O que fizeste** — passos exatos
3. **O que esperavas** vs **o que aconteceu**
4. **Evidência** — print, ou erro da Consola (F12) / aba Network
5. **Dados suspeitos** — se vês números, textos ou eventos que parecem **fabricados**
   (iguais para todos os utilizadores, ou que não correspondem à realidade), assinala.

### Prioridades

- 🔴 **P1 — bloqueia a feature:** modal a repetir, notificações que não aparecem,
  saldo que não atualiza após aprovação, página inalcançável.
- 🟠 **P2 — experiência degradada:** dados fabricados a parecer reais, mensagens
  confusas, validações em falta.
- 🟡 **P3 — polimento:** copy inconsistente, layout em ecrãs estreitos.

### Avisos para quem executa

- **Não uses dados de produção reais** nos testes de billing — cria pedidos com
  referências óbvias (ex.: `TESTE-001`) e remove-os no fim.
- As notificações (Cenário B e E) são as que mais facilmente parecem passar sem
  funcionar: uma notificação pode aparecer por razões erradas. Confirma sempre que o
  **tipo** e o **destinatário** estão corretos.
- Os testes da secção **G (segurança)** são os únicos em que o esperado é a operação
  ser **recusada** — se alguma passar, é uma brecha.
