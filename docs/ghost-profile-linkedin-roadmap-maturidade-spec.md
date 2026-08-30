# Spec — Roadmap de Maturidade ("Escala Ghost")

Peça central que o relatório de mercado identificou como espaço aberto:
nenhum concorrente traduz os critérios reais de Top Voice em progresso
visível dentro de um produto. Isto amarra o `ProfileAudit`, o calendário
editorial, o banco de histórias e o CRM de contactos num único fio.

## Decisão que precisa de confirmação antes de codificar

A LinkedIn Developer Platform não dá a terceiros acesso a métricas de
performance de perfil pessoal (impressões, alcance) fora do programa de
parceiros para Company Pages. É por isso que Shield e Inlytics, que
mostram esses números, o fazem por extensão que lê o próprio ecrã de
analytics do utilizador, não pela API oficial — exatamente o que o
ADR-004 deste projeto exclui.

Proposta: a Escala Ghost usa só dados que o Ghost Profile já possui de
forma legítima (cadência de publicação, score de auditoria, diversidade
de histórias, atividade no CRM) mais um campo opcional de SSI
autorreportado, que o utilizador cola manualmente a partir do seu
próprio LinkedIn. Nunca finge medir alcance real. Isto não é limitação,
é o argumento de segurança do produto aplicado também aqui: diagnóstico
honesto, sem prometer o que a API não entrega.

Se isto não for aceitável, a alternativa é negociar acesso ao programa
de parceiros do LinkedIn antes de desenhar o resto — mas isso é um
processo de meses, não uma tarefa de sprint.

## Os 5 níveis

| Nível | Nome | Critério de entrada |
|-------|------|---------------------|
| 0 | Fundação | Workspace criado, persona e `VoiceConfig` preenchidos, `IntegrationConnection` com `status: "connected"` |
| 1 | Perfil robusto | `ProfileAudit` mais recente com `completenessScore >= 70` |
| 2 | Conteúdo consistente | Nas últimas 6 semanas, taxa de `CalendarEntry` com `status: "published"` dentro do prazo >= 70% da cadência esperada por `VoiceConfig.volume` |
| 3 | Autoridade temática | Pelo menos 3 dos 4 tipos de `preferredHook` usados nos últimos posts publicados; pelo menos 1 `StoryBankItem` usado por mês nos últimos 3 meses; pelo menos 1 contacto de prioridade alta com `lastInteractionAt` nos últimos 60 dias; reauditoria com `completenessScore >= 85` há menos de 90 dias |
| 4 | Elegível para Top Voice | Nível 3 sustentado por 6 meses consecutivos (não só o snapshot atual); SSI autorreportado >= 65 (opcional, mas mostrado se preenchido); checklist marca "formulário de auto-nomeação submetido" |

O nível 4 nunca promete o badge. O texto da UI tem de dizer explicitamente
que a elegibilidade é pelos critérios públicos do LinkedIn e a decisão
final não é do produto nem garantida por ele — mentir aqui destrói
exatamente a confiança que é o diferencial do projeto.

## Entidades novas no domínio

```ts
// entities/maturity.ts
export const MaturityLevelSchema = z.enum([
  "foundation", "solid_profile", "consistent_content",
  "topical_authority", "top_voice_eligible",
]);

export const MaturitySnapshotSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  level: MaturityLevelSchema,
  computedAt: z.string().datetime(),
  criteriaMet: z.array(z.string()), // ids dos critérios satisfeitos, para a checklist
  criteriaMissing: z.array(z.string()),
  selfReportedSSI: z.number().min(0).max(100).nullable().default(null),
});
```

`MaturitySnapshot` é histórico, não se sobrescreve — é o que permite
verificar "sustentado por 6 meses" no nível 4 sem reconstruir o passado
a partir de dados atuais.

## Módulo de cálculo (packages/domain/src/maturity/)

Segue o mesmo padrão do `gate`: função pura, versionada, testável sem
mocks pesados.

```ts
export const MATURITY_VERSION = "0.1.0";

export interface MaturityInput {
  workspace: Pick<Workspace, "voice">;
  integration: Pick<IntegrationConnection, "status"> | null;
  latestAudit: Pick<ProfileAudit, "completenessScore" | "createdAt"> | null;
  recentAudits: Pick<ProfileAudit, "completenessScore" | "createdAt">[]; // últimos 90 dias
  recentCalendarEntries: Pick<CalendarEntry, "status" | "scheduledFor" | "weekKey">[]; // últimas 6 semanas
  recentPublishedHooks: string[]; // preferredHook usados nos últimos ContentItem publicados
  recentStoryUsage: { usedAt: string }[]; // últimos 3 meses
  highPriorityContacts: Pick<Contact, "lastInteractionAt">[];
  levelHistory: Pick<MaturitySnapshot, "level" | "computedAt">[]; // para checar sustentação de 6 meses
  selfReportedSSI: number | null;
}

export function computeMaturity(input: MaturityInput): {
  level: MaturityLevel;
  criteriaMet: string[];
  criteriaMissing: string[];
};
```

Corre sob pedido (utilizador abre o ecrã de progresso) e também numa
cadência semanal, gravando um novo `MaturitySnapshot` só quando o nível
muda ou passam 30 dias desde o último snapshot — não a cada view, para
não poluir o histórico.

## Onde aparece na UI

- Novo ecrã "Progresso" (ou secção no Dashboard): nível atual, barra até
  ao próximo nível, checklist dos critérios em falta com um CTA direto
  para a ação que falta (ex.: "Publica mais 2 posts esta semana",
  "Corre uma nova auditoria", "Adiciona 1 contacto de prioridade alta").
- Nunca mostra o nível 4 como "quase lá, falta pouco" de forma
  motivacional vazia — mostra os critérios exatos, porque é isso que o
  relatório de mercado diz que falta na concorrência (guias vagos sem
  ligação a produto).

## Ordem de implementação sugerida

1. `MaturitySnapshot` no domain + `computeMaturity` pura com testes
   (TDD, como o resto do projeto já faz para o gate).
2. Job/rotina que recalcula e grava snapshot (local-store: nova tabela
   `maturity_snapshots`, RLS como as outras).
3. Ecrã de Progresso no desktop, consumindo `computeMaturity` via store.
4. Só depois disto: decidir se vale a pena pedir ao utilizador o SSI
   manualmente logo de início ou só a partir do nível 3.

## Definition of Done

Mesmo DoD do resto do projeto: teste associado a cada critério do
`computeMaturity` (um teste por critério, não só um teste "nível 3
completo"), schema com RLS testado positivo/negativo para
`maturity_snapshots`, e nada na UI que prometa o badge de Top Voice.
