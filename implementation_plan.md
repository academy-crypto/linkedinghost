# Plano de Implementação: Correção de Pendências, Integração de Contactos ao CRM e Auditoria de Novas Features

Este plano responde ao `/goal` definido pelo utilizador, estruturado em três eixos complementares:
1. **Correção de Pendências Imediatas**: Estabilização do timeout do teste do Concierge, atualização dos contadores na Landing Page (migrações e testes) e harmonização de tom ("Tu").
2. **Implementação e Integração dos Contactos no CRM**: Elevação do `ContactsPage` a componente moderno de alta fidelidade integrado no módulo de CRM, incorporando o Protocolo de Parasitagem Ética, Tiers de relacionamento, alertas de inatividade de 7 dias e conexão bidirecional com o pipeline de Leads.
3. **Auditoria e Mapeamento de Features Incompletas**: Diagnóstico detalhado de conformidade com o documento `novas-features.md`.

---

## 1. Correções de Pendências e Estabilidade

### [MODIFY] `apps/desktop/src/ConciergePage.test.tsx`
- **Problema**: Na linha 154, `screen.findByText(/Aprovar pacote em bloco/, undefined, { timeout: 4000 })` falhou por timeout intermitente durante a execução de `pnpm -r test` sob concorrência total da máquina.
- **Solução**: Aumentar o timeout explícito para `10000` (10s) para garantir determinismo e resiliência contra lentidão transitória de I/O no Windows.

### [MODIFY] `apps/desktop/src/LandingPage.tsx` e `apps/desktop/src/LandingPage.test.tsx`
- **Problema**: Contadores hardcoded com números obsoletos ("435 testes" e "28/28 migrações") quando o repositório possui atualmente 565 testes e 48 migrações em `supabase/migrations/`.
- **Solução**:
  - Em `LandingPage.tsx`:
    - `Testes automatizados`: `to: "565"`
    - `Migrações em produção`: `to: "48", suf: "/48"`
  - Em `LandingPage.test.tsx`: atualizar asserções de snapshot/texto correspondentes (`"565"` e `"48/48"`).

### [MODIFY] `apps/desktop/src/BillingPage.tsx`
- **Problema**: Três toasts nas linhas 412, 437 e 460 utilizavam o imperativo formal "Adicione (...) o seu comprovativo".
- **Solução**: Harmonizar para "Adiciona este pacote no formulário abaixo ao submeteres o teu comprovativo.", mantendo coerência absoluta com o tom "Tu" adotado em toda a aplicação.

---

## 2. Implementação e Integração da Gestão de Contactos ao CRM

### Contexto de Produto (`novas-features.md:40-46` e Domínio RF-4.1 / RF-4.2)
Atualmente, `ContactsPage.tsx` continha apenas um CRUD básico de 162 linhas, sem visual consistente e sem rota na barra lateral. Por outro lado, `LeadsPage.tsx` implementava o pipeline de captação (leads/oportunidades).

O documento `novas-features.md` estabelece a evolução do CRM de simples agenda para um **Pipeline de Relacionamento**:
- **Tiers 1, 2 e 3** (Tier 1 Elite, Tier 2 Nicho, Tier 3 Suporte/Relação Forte).
- **Fases da Parasitagem Ética**: `observing` → `commenting` → `connect_requested` → `connected` → `relationship`.
- **Regra dos 14 dias de comentário** (`approachGuard` no `@ghost/domain`): Bloqueio de convites precipitados a contactos Tier 1/2 antes de acumular 14 dias de presença consistente nos seus posts.
- **Alerta de Inatividade de 7 dias**: Identificação visual de contactos prioritários sem interação recente.
- **Sugestão de Próxima Ação**: Integração nativa com `suggestNextAction` de `lib/networkingSuggestions.ts`.
- **Ponte Contacto → Lead**: Capacidade de promover um contacto de relacionamento estratégico para o pipeline de oportunidades comerciais com 1 clique.

### Arquitetura de Implementação
1. **Unificação na Interface do CRM**:
   - `LeadsPage.tsx` passará a operar como o centro unificado de **CRM Executivo**, com dois separadores de topo fluídos:
     - **Oportunidades (Pipeline de Leads)**: O funil Kanban/Tabela existente.
     - **Rede & Contactos (Parasitagem Ética & Relacionamento)**: A gestão estratégica de contactos executivos.
   - Sincronização de navegação: Se o estado global `page` for `"contacts"`, o CRM abre diretamente no separador de Contactos. Se for `"leads"`, abre no separador de Oportunidades.
   - Manutenção de `ContactsPage.tsx` como componente modularizado e atualizado ou integração nativa, garantindo que o switch de renderização no `App.tsx` funcione perfeitamente em ambos os cenários.
2. **Interface de Contactos de Alto Nível**:
   - Visual moderno seguindo o design system do Ghost Profile (tokens `surface`, `primary`, tipografia Outfit/Inter, cartões estruturados).
   - Indicadores de Tier (Tier 1 Elite, Tier 2 Nicho, Tier 3 Suporte) com paleta semântica.
   - Badge da fase de conexão e status do `approachGuard` (ex.: "Aguarde 14 dias de comentários" vs "Pronto para conexão").
   - Alerta visual de inatividade (>7 dias sem interação em contactos Tier 1/2).
   - Botão para registar interação rápida (Comentário feito, DM enviada, Reunião) atualizando `lastInteractionAt` e `commentActivityStartedAt`.
   - Botão para "Converter em Lead" (gerando registo no funil de vendas sem perda de histórico).

---

## 3. Análise e Mapeamento de Features Incompletas (`novas-features.md`)

Após a execução das correções e integração, será gerado um relatório de auditoria e arquitetura detalhando:
1. **Motor Universal vs Camada de Dados por Utilizador** (Topic DNA e Onboarding dinâmico).
2. **Motor 1→7** (Transformação de experiências em 7 formatos de post).
3. **Fluxos de Geração em Tempo Real** (Comentários com 2 ângulos opostos e Posts com famílias distintas de hook).
4. **Sistema de Rastreamento de Preferências**.
5. **Módulos Órfãos** (Interview STAR, Document-forge, Art-director).

---

## Plano de Verificação

### Testes Automatizados
- Execução de `pnpm -r typecheck` para garantir zero erros de TypeScript.
- Execução de `pnpm lint` para garantir zero erros de linting.
- Execução de `pnpm -r test` para comprovar que todos os 565+ testes passam sem falhas ou timeouts intermitentes.
- Criação e execução de testes dedicados para a integração de Contactos no CRM.

### Verificação Manual
- Verificação visual dos contadores na Landing Page.
- Navegação entre Leads e Contactos no CRM, validação do `approachGuard` e conversão de contacto em lead.
