# Plano de Implementação: Definições & Governança (Warm Obsidian Editorial)

Reconstrução e alinhamento do módulo de **Definições & Governança** em [`SettingsPage.tsx`](file:///c:/Dev/linkedinghost-master/apps/desktop/src/SettingsPage.tsx) com base nas especificações do Google Stitch (`stitch_anthropic_claude_design_system (Settings)/`) e no design system **Warm Obsidian Editorial** (Anthropic Claude style).

---

## 🎯 Visão Geral & Objetivos

1. **Governança & Identidade Executiva de Nível Corporativo**:
   - Integrar o cabeçalho executivo com status de sincronização `Sincronizado via Supabase Vault · Edge Enclave` e indicador pulsante teal (`#77d7ca`).
   - Reconstruir a secção de **Conexão LinkedIn & Identidade Executiva** com avatar, selo *OAuth 2.0 Ativo*, permissões granulares de webhook/escopos (`r_liteprofile`, `w_member_social`, `r_organization_social`) e botões de teste e reconexão.
2. **Tabela Interativa de Regras de Redação & NDA (Sanitização Automática)**:
   - Apresentação tabular refinada em tons escuros obsidianos (`#1c1b19`, `#211f1d`), destacando o termo proibido de entrada (em tom suave de alerta) e o substituto seguro de saída (em tom teal/terciário).
   - Alternadores switch modernos estilo iOS/Claude para ativar/desativar cada regra em tempo real, além de edição e exclusão rápida.
   - Formulário embutido de adição rápida de novas regras de confidencialidade.
3. **Banner de Recalibração de Onboarding & Persona**:
   - Card em gradiente sutil de terracota (`from-surface-container-high to-surface-container` com anel coral) para permitir ao utilizador recalibrar a sua persona e história âncora sem perda de dados históricos.
4. **Motor de IA, Provedores de Inferência & Quotas**:
   - Painel bifurcado com visualização do consumo da quota mensal de tokens (barra em terracota `#cf7a5e`), saldo de créditos e seletor de modelos (*Claude 3.7 Sonnet Anthropic Enterprise* vs *Motor Local Offline Determinístico*).
   - Aviso de proteção com cifragem AES-256 e conformidade com cláusula Zero-Training.
5. **Configurações de Conta, Keywords SEO & Biblioteca de Referência**:
   - Preservação de todos os contratos existentes (T6.2.1, T6.2.3, T6.2.4) para edição de tom de voz, público-alvo, palavras-chave prioritárias/diferenciação e documentos de referência.
6. **Barra Fixa/Inferior de Ações**:
   - Botão para *Restaurar Parâmetros Recomendados* e botão primário *Guardar Alterações de Governança* com feedback em tempo real.

---

## 📐 Estrutura Visual da Página

```mermaid
graph TD
    A[SettingsPage: Definições & Governança] --> B[Header: Supabase Vault / Edge Enclave Status]
    A --> C[Secção 1: Conexão LinkedIn & Identidade Executiva]
    C --> C1[Avatar + Status OAuth 2.0 + Token Refresh]
    C --> C2[3x Permissões: Profile / Posts / Telemetria]
    A --> D[Secção 2: Regras de Proteção de Dados & NDA]
    D --> D1[Tabela Interativa: Termo Proibido -> Substituto Seguro]
    D --> D2[Switches de Ativação + Formulário Rápido de Adição]
    A --> E[Secção 3: Banner de Recalibração Onboarding & Persona]
    A --> F[Secção 4: Motor de IA, Provedores & Quotas]
    F --> F1[Card de Quota Mensal de Tokens + Faturação]
    F --> F2[Seletor de Provedor: Claude 3.7 vs Local Offline]
    A --> G[Secção 5: Perfil, Keywords SEO & Biblioteca de Referência]
    A --> H[Bottom Actions Bar: Guardar / Descartar]
```

---

## 🛠️ Alterações Propostas

### Frontend Desktop (`@ghost/desktop`)

#### [MODIFY] [`SettingsPage.tsx`](file:///c:/Dev/linkedinghost-master/apps/desktop/src/SettingsPage.tsx)
- Reorganizar e estilizar todos os formulários e seções:
  1. **Header de Governança**:
     - Título Newsreader `Definições & Governança` e subtítulo com chip animado `Sincronizado via Supabase Vault · Edge Enclave`.
  2. **Card Conexão LinkedIn**:
     - Status OAuth 2.0, avatar do perfil, persona atual e contagem de conexões.
     - Grade com os 3 escopos de permissão com checks verdes em teal.
     - Botões *Testar Sincronização* (com toast feedback) e *Reconectar*.
  3. **Tabela de Sanitização NDA / RedactionRule**:
     - Exibição de regras com badges para termos proibidos e termos seguros substitutos.
     - Switch de alternância ativado/desativado persistido no SQLite local.
     - Inputs para cadastrar rapidamente novas regras.
  4. **Card de Recalibração de Onboarding**:
     - Exibição dos dados atuais de persona e tom de voz com botão que aciona `useOnboardingStore.preloadFromWorkspace` e transiciona para o Onboarding.
  5. **Motor de IA & Provedores**:
     - Barra de progresso da quota de tokens (`aiQuotaUsedTokens / aiQuotaMonthlyTokens`).
     - Seletor de provedor de inferência (Claude 3.7 Sonnet com zero-data retention).
  6. **Keywords SEO & Biblioteca**:
     - Gestão contínua de palavras-chave prioritárias e de diferenciação.
     - Lista e cadastro de links para manuais e referências editoriais.
  7. **Barra Inferior de Salvamento**:
     - Botão *Guardar Alterações de Governança* que persiste simultaneamente as alterações da conta e keywords.

---

## 🧪 Plano de Verificação

### 1. Verificação Estática
- `pnpm --filter @ghost/desktop run typecheck`: garantir 0 erros de compilação TypeScript com tipagem estrita.

### 2. Suíte de Testes Automatizados
- `pnpm --filter @ghost/desktop run test`: garantir que os 117 testes do desktop continuam passando com 100% de sucesso.
- `pnpm test`: executar a suíte completa de todos os pacotes do monorepo (423 testes).

### 3. Validação Funcional
- Adição, alternância e remoção de regras de redação.
- Edição de campos de perfil e gravação das alterações.
- Verificação visual dos componentes no navegador e layout responsivo.
