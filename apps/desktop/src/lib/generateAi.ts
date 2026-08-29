import { AiGateway, MockProvider, type ProviderFactory } from "@ghost/ai-gateway";
import { runGate, type ContentItem, type ContentGateResult, type RedactionRule, type StoryBankItem, type VoiceConfig, type Workspace } from "@ghost/domain";
import type { AppStore } from "./store";

/**
 * Gera um rascunho usando o AiGateway (T6.4.1).
 *
 * O AiGateway é construído com um provedor injetável. Por omissão usa
 * MockProvider (demo/sem chave). Quando houver um provedor real configurado
 * no server-side, injeta-se a factory correspondente.
 *
 * O fluxo:
 * 1. Verifica quota (AiGateway.check antes do primeiro token)
 * 2. Executa o provedor de IA
 * 3. Constrói um ContentItem com source="ai_generated" e aiRunId
 * 4. Corre o gate de validação
 * 5. Aplica a quota (já feita pelo gateway)
 * 6. Devolve o draft (item + gate + correções)
 */

export interface GenerateAiInput {
  workspaceId: string;
  topic: string;
  story?: Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories">;
  keywords: string[];
  voice: VoiceConfig;
  redactionRules?: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[];
}

export interface GenerateAiResult {
  item: ContentItem;
  gateResult: ContentGateResult;
  correctionIterations: number;
}

/**
 * Cria o rascunho via AiGateway.
 * @param store — AppStore (MemoryStore) que implementa AiRunStore + QuotaLoader
 * @param providerFactory — opcional; default MockProvider
 */
export async function generateDraftWithAI(
  store: AppStore,
  workspace: Workspace,
  input: GenerateAiInput,
  providerFactory: ProviderFactory = () => new MockProvider(),
): Promise<GenerateAiResult> {
  // Construir o gateway com os adaptadores da store.
  const gateway = new AiGateway(
    providerFactory,
    store, // AiRunStore
    store, // QuotaLoader
  );

  // Preparar variáveis do prompt.
  const storyText = input.story
    ? `${input.story.title}\nContexto: ${input.story.context}\nFacto: ${input.story.fact}`
    : input.topic;
  const keywordsText = input.keywords.join(", ");
  const redactionText = (input.redactionRules ?? [])
    .filter((r) => r.isActive)
    .map((r) => `${r.forbiddenTerm} → ${r.substituteTerm}`)
    .join("; ");

  const result = await gateway.run(workspace, {
    operation: "generate_content",
    variables: {
      topic: input.topic,
      story: storyText,
      keywords: keywordsText,
      redaction: redactionText || "—",
    },
    idempotencyKey: `gen-${input.workspaceId}-${input.topic}-${Date.now()}`,
  });

  // Construir ContentItem com o texto da IA.
  const now = new Date().toISOString();
  const item: ContentItem = {
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    type: "post",
    status: "draft",
    topic: input.topic,
    structure: undefined,
    body: result.text,
    hashtags: [],
    cta: "",
    keywordsUsed: input.keywords,
    storyBankItemId: null,
    source: "ai_generated",
    aiRunId: result.run.id,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  // Correr o gate.
  const gateResult = runGate({
    content: item,
    keywordProfile: { priorityKeywords: input.keywords },
    redactionRules: (input.redactionRules ?? []).filter((r) => r.isActive),
    language: input.voice.language ?? "pt-PT",
  });

  return {
    item,
    gateResult,
    correctionIterations: 0,
  };
}