# Plano de Implementação: Reconstrução do Módulo de Progresso & Maturidade Editorial

Reconstrução da interface de **Progresso & Maturidade Editorial** (`apps/desktop/src/ProgressPage.tsx`) com base no design Stitch localizado em `stitch_anthropic_claude_design_system (progress)/`, adotando a estética **Warm Obsidian Editorial** (Anthropic Claude style) e mantendo a integridade total da lógica de domínio, hooks, contratos e suíte de testes.

## Diretrizes do Design System & Artefato Stitch
1. **Paleta Warm Obsidian**:
   - Backgrounds: `#141311` (canvas), `#181715`, `#1c1b19` (cards), `#211f1d` (containers elevados).
   - Destaques: Terracotta Coral (`#cf7a5e`, `#ffb59d`), Âmbar (`#e8a55a`), Teal (`#77d7ca`), Bordas sutis (`#2e2b27`).
   - Tipografia: Serif (`Newsreader`) nos títulos e métricas centrais, Humanist Sans (`Plus Jakarta Sans`) nos corpos, Monospace (`Space Mono`) em metadados, chips e tags.
2. **Componentes-Chave do Ecrã**:
   - **Header Executivo**: Breadcrumb `Autoridade Executiva / Crescimento Contínuo`, título Newsreader, badge de Nível dinâmico com pontuação e telemetria de sincronização com o Supabase.
   - **Maturity Compass (Bento Grid)**:
     1. *Score Gauge Radial*: SVG dinâmico com arco em gradiente (coral/âmbar/teal), score numérico central `/100`, badge de status e projeção para o próximo nível.
     2. *Jornada de 5 Níveis*: Track visual de M1 a M5 (`foundation`, `solid_profile`, `consistent_content`, `topical_authority`, `top_voice_eligible`), destacando os níveis concluídos, o nível atual ("Em Vigor") e os próximos níveis bloqueados.
     3. *Cadência Semanal*: Indicador de cumprimento e visualizador em 4 blocos de semanas (W-3, W-2, W-1, ATUAL).
   - **Análise Dimensional de Autoridade (5 Pilares)**:
     - Barras de progresso com gradientes elegantes e diagnósticos contextuais para os 5 pilares: Cadência Editorial, Retenção & Auditoria, Diversidade de Formatos, Densidade de Histórias e Conversão Social/Contactos.
   - **Checklist de Critérios da Escala Ghost**:
     - Lista auditável de critérios com ícones de validação, explicações operacionais e status.
   - **Recomendações do Coach de Maturidade (com IA)**:
     - Cards acionáveis de prioridade com impacto em pontos (+3, +4, +5 pts), explicações táticas e CTAs integrados para as páginas correspondentes. Suporte à geração via IA ou modo determinístico.
   - **Histórico de Conquistas & Snapshots de Evolução**:
     - Badges de marcos alcançados e linha do tempo dos snapshots gravados.
   - **Dados Opcionais & Auto-avaliação (SSI)**:
     - Input de SSI autorreportado (0-100) com validação estrita (rejeição de decimais), checkbox de auto-nomeação e botão "Recalcular Maturidade".

---

## Proposed Changes

### [apps/desktop]

#### [MODIFY] [ProgressPage.tsx](file:///c:/Dev/linkedinghost-master/apps/desktop/src/ProgressPage.tsx)
- Reestruturar o layout completo do ecrã para incorporar o Bento Grid de maturidade, o gauge radial SVG, os 5 pilares analíticos, o coach com cartões de prioridade e os dados de auto-avaliação.
- Preservar integralmente todos os handlers: `recalc`, `handleCoaching`, `parseSsi`, `useToast`, `useAppStore`.
- Manter acessibilidade e labels para testes (`aria-label`, `role="progressbar"`, `role="status"`).

---

## Verification Plan

### Automated Tests
- Executar typecheck no pacote desktop:
  ```powershell
  pnpm --filter @ghost/desktop run typecheck
  ```
- Executar os testes unitários do desktop:
  ```powershell
  pnpm --filter @ghost/desktop run test
  ```
- Executar todos os testes do monorepo:
  ```powershell
  pnpm test
  ```

### Manual Verification
- Visualizar os cálculos e renderização dos 5 níveis, gauge radial proporcional ao score, métricas contínuas e cartões de coaching.
