# Spec v0.2 — Roadmap de Maturidade ("Escala Ghost")

Revista depois do code-review (eixos Standards + Spec) sobre a v0.1.
Cada secção diz o que mudou e porquê. Não repete o que já estava certo
na v0.1 (armazenamento em Supabase/RLS confirmado; reauditoria ≥85 em
90 dias sem conflito).

## Correções à v0.1 (por ordem de gravidade)

1. **Três critérios usavam campos que não existem.** `Contact` não tem
   prioridade (só `tags`); `StoryBankItem` não tem log mensal de uso (só
   `reuseCount`/`lastUsedAt`); a cadência tentava usar `publishedAt` em
   `CalendarEntry`, que não existe ali — existe em `ContentItem`, que é a
   fonte correta. Corrigido abaixo, exceto o de `Contact`, que precisa de
   um campo novo (ver secção "Extensão de domínio necessária").
2. **"Nível 3 sustentado por 6 meses" era inventado.** A fonte diz que o
   badge, uma vez concedido, dura ≥6 meses — não que é preciso 6 meses de
   desempenho sustentado para ficar elegível. Removido. Nível 4 agora
   exige o nível 3 no momento do cálculo, sem duração fabricada; se
   quiseres uma exigência de sustentação, é decisão de produto a tomar
   à parte, não requisito de mercado.
3. **Nível 0 estava refém do LinkedIn.** O PRD trata a ligação ao
   LinkedIn como fase posterior, não MVP. Tirei `IntegrationConnection`
   dos critérios de entrada; o estado da ligação passa a aparecer como
   informação à parte no ecrã de Progresso, não bloqueia nível nenhum.
4. **Diversidade de formato (post/artigo/carrossel), que eu tinha
   dito ser impossível na minha resposta anterior, afinal existe.**
   `ContentItem.type` já cobre isto. Corrigido: entra como critério do
   nível 3.
5. **`computeMaturity` devolvia tipo anónimo; critérios eram
   `string[]` sem tipo.** Corrigido com o mesmo padrão do `gate`:
   enum de chaves + `MaturityCheck[]` + tipo `MaturityResult` nomeado.
   Resolve também a queixa de "critérios dispersos por três sítios":
   agora há uma única fonte, o enum `MaturityCriterionKeySchema`.
6. **`selfReportedSSI` era campo avulso.** Passa a seguir o mesmo
   padrão `Pick<>` das outras entidades.
7. **Faltava campo para a auto-nomeação e `updatedAt`.** Adicionados
   ao schema.
8. **DoD omitia `progress-log.md`/`README.md` e revisão de segurança
   específica para `selfReportedSSI`.** Corrigido no DoD final.

## O que fica de fora desta versão, com o motivo

- **Coaching por IA que lê métricas e recomenda ações** (a maior
  omissão apontada pelo eixo Spec): entra como `MaturityRecommendation`
  determinístico nesta versão (mapa critério em falta → ação
  recomendada), não IA de verdade. Isso depende do `ai-gateway` ter um
  provedor real, que hoje é só `MockProvider` — já identificado antes
  como pendente. Não vou fingir que resolvo isto sem essa peça.
- **Qualidade das interações** (comentários recebidos, profundidade):
  não há nenhum dado no domínio sobre engagement recebido em posts
  publicados (isso exigiria ou API de analytics, que não temos, ou
  input manual, que ainda não desenhei). Fica para v0.3.

## Extensão de domínio necessária (pequena, mas real)

```ts
// entities/contact.ts — adicionar
export const ContactPrioritySchema = z.enum(["standard", "high", "critical"]);
// no ContactSchema:
priority: ContactPrioritySchema.default("standard"),
```

Sem isto, o critério "contacto de prioridade alta ativo" do nível 3 não
tem onde se apoiar. É a única alteração de schema fora do módulo de
maturidade. Confirma se entra nesta ronda ou se o nível 3 arranca sem
esse critério até `Contact.priority` existir.

## Entidades (corrigidas)

```ts
// entities/maturity.ts

export const MaturityLevelSchema = z.enum([
  "foundation", "solid_profile", "consistent_content",
  "topical_authority", "top_voice_eligible",
]);
export type MaturityLevel = z.infer<typeof MaturityLevelSchema>;

/** Única fonte de verdade dos critérios — resolve a dispersão apontada no review. */
export const MaturityCriterionKeySchema = z.enum([
  "workspace_configured",        // nível 0
  "voice_configured",            // nível 0
  "audit_completeness_70",       // nível 1
  "cadence_met_6_weeks",         // nível 2
  "hook_diversity_3_of_4",       // nível 3
  "format_diversity_2_types",    // nível 3
  "stories_used_recently",       // nível 3
  "high_priority_contact_active",// nível 3 (depende da extensão de domínio)
  "audit_reaudit_85_90d",        // nível 3
  "self_nomination_submitted",   // nível 4
]);
export type MaturityCriterionKey = z.infer<typeof MaturityCriterionKeySchema>;

export const MaturityCheckSchema = z.object({
  key: MaturityCriterionKeySchema,
  passed: z.boolean(),
  message: z.string().max(300),
});
export type MaturityCheck = z.infer<typeof MaturityCheckSchema>;

export const MaturitySnapshotSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  level: MaturityLevelSchema,
  checks: z.array(MaturityCheckSchema),
  selfReportedSSI: z.number().min(0).max(100).nullable().default(null),
  selfNominationSubmitted: z.boolean().default(false),
  computedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MaturitySnapshot = z.infer<typeof MaturitySnapshotSchema>;
```

## Módulo de cálculo (packages/domain/src/maturity/), padrão do `gate`

```ts
export const MATURITY_VERSION = "0.2.0";

export const VOLUME_TARGET_POSTS_PER_WEEK: Record<ContentVolume, number> = {
  low: 1, medium: 2, high: 3,
}; // decisão de produto, não vem de nenhuma fonte — confirma os números

export interface MaturityInput {
  workspace: Pick<Workspace, "persona" | "voice">;
  latestAudit: Pick<ProfileAudit, "completenessScore" | "createdAt"> | null;
  recentAudits: Pick<ProfileAudit, "completenessScore" | "createdAt">[]; // 90 dias
  recentPublishedContent: Pick<ContentItem, "type" | "body" | "publishedAt">[]; // 90 dias
  recentlyUsedStories: Pick<StoryBankItem, "id" | "lastUsedAt">[]; // 90 dias
  activeHighPriorityContacts: Pick<Contact, "priority" | "lastInteractionAt">[];
  selfReportedSSI: Pick<MaturitySnapshot, "selfReportedSSI">["selfReportedSSI"];
  selfNominationSubmitted: Pick<MaturitySnapshot, "selfNominationSubmitted">["selfNominationSubmitted"];
}

export interface MaturityResult {
  level: MaturityLevel;
  checks: MaturityCheck[];
  criteriaMet: MaturityCriterionKey[];   // derivado dos checks, não input solto
  criteriaMissing: MaturityCriterionKey[];
}

export function computeMaturity(input: MaturityInput): MaturityResult;
```

A diversidade de hooks usa `detectHookStructure(item.body)` já existente
em `gate/hooks.ts` sobre `recentPublishedContent`, não um campo novo.

## Módulo de recomendações (novo, resolve a omissão maior)

```ts
export const MaturityRecommendationSchema = z.object({
  criterionKey: MaturityCriterionKeySchema,
  action: z.string().max(300), // texto acionável, não genérico
  ctaHref: z.string().max(300).optional(), // ecrã/ação direta
});
export type MaturityRecommendation = z.infer<typeof MaturityRecommendationSchema>;

/** V1 determinístico: mapa fixo critério→ação. V2 (com ai-gateway real)
 *  prioriza e personaliza a mensagem em vez de usar o texto fixo. */
export function deriveRecommendations(result: MaturityResult): MaturityRecommendation[];
```

## DoD (alinhado com o da Fase 6, agora completo)

- Teste unitário por critério (um teste por chave do
  `MaturityCriterionKeySchema`, não um teste "nível 3 completo").
- Migration Supabase para `maturity_snapshots` com RLS testado
  positivo e negativo (como as outras tabelas do projeto).
- Revisão de segurança específica: `selfReportedSSI` é dado que o
  utilizador insere sobre si próprio: mesmo isolamento por
  `workspace_id`, sem exposição em nenhum endpoint público.
- Atualizar `docs/progress-log.md` e a tabela de fases do `README.md`.
- Nenhum texto na UI promete o badge de Top Voice — só elegibilidade
  pelos critérios públicos.

## Decisões que preciso que confirmes antes de codificar

1. `Contact.priority` entra nesta ronda ou o critério de nível 3 fica
   de fora até essa extensão existir?
2. Os números de `VOLUME_TARGET_POSTS_PER_WEEK` (1/2/3 por semana) são
   um chute meu, não vêm de nenhuma fonte — confirmas ou ajustas?
3. Nível 4 sem exigência de duração sustentada, como está agora, ou
   queres definir um número (e assumir que é escolha do produto, não
   requisito de mercado)?
