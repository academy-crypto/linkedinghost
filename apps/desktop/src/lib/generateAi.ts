import { AiGateway, MockProvider, type ProviderFactory } from "@ghost/ai-gateway";
import { runGate, type ContentItem, type ContentGateResult, type RedactionRule, type StoryBankItem, type VoiceConfig, type Workspace } from "@ghost/domain";
import type { AppStore } from "./store";
import { generateWithAiBridge } from "./aiBridge";

/**
 * Gera um rascunho usando o AiGateway (T6.4.1).
 *
 * R5 (IA real): quando `accessToken` da sessão Supabase é fornecido, tenta
 * primeiro a Edge Function `ai-gateway` (bridge). A Edge Function é a única
 * com a chave do provedor (PLR §4 — nunca no bundle). Se o ambiente não está
 * configurado, sem sessão ou a Edge Function falha (quota/401/rede), cai para
 * o caminho local (AiGateway + MockProvider/demo) — nunca bloqueia o ecrã.
 *
 * O fluxo:
 * 1. (R5) Verifica VITE_SUPABASE_URL + token; se presentes, chama a Edge Function
 * 2. Verifica quota (AiGateway.check antes do primeiro token) no caminho local
 * 3. Executa o provedor de IA
 * 4. Constrói um ContentItem com source="ai_generated" e aiRunId
 * 5. Corre o gate de validação
 * 6. Aplica a quota (já feita pelo gateway)
 * 7. Devolve o draft (item + gate + correções)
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
 * @param accessToken — token de sessão Supabase (RF-01); se presente, tenta a
 *   Edge Function ai-gateway (R5) antes do caminho local.
 */
export async function generateDraftWithAI(
  store: AppStore,
  workspace: Workspace,
  input: GenerateAiInput,
  providerFactory: ProviderFactory = () => new MockProvider(),
  accessToken?: string,
): Promise<GenerateAiResult> {
  // Preparar variáveis do prompt (partilhadas pelos dois caminhos).
  const storyText = input.story
    ? `${input.story.title}\nContexto: ${input.story.context}\nFacto: ${input.story.fact}`
    : input.topic;
  const keywordsText = input.keywords.join(", ");
  const redactionText = (input.redactionRules ?? [])
    .filter((r) => r.isActive)
    .map((r) => `${r.forbiddenTerm} → ${r.substituteTerm}`)
    .join("; ");
  const variables = {
    topic: input.topic,
    story: storyText,
    keywords: keywordsText,
    redaction: redactionText || "—",
  };
  const idempotencyKey = `gen-${input.workspaceId}-${input.topic}-${Date.now()}`;

  // R5: IA real via Edge Function — só quando há sessão autenticada.
  if (accessToken) {
    const bridge = await generateWithAiBridge({
      accessToken,
      workspaceId: input.workspaceId,
      operation: "generate_content",
      variables,
      idempotencyKey,
    });
    if (bridge.status === "ok") {
      return buildDraftResult(input, bridge.text, bridge.runId);
    }
    // "offline" / "error" (quota, 401, rede...) → caminho local demo.
  }

  // Caminho local (AiGateway + MockProvider/provedor injetado).
  const gateway = new AiGateway(
    providerFactory,
    store, // AiRunStore
    store, // QuotaLoader
  );

  const result = await gateway.run(workspace, {
    operation: "generate_content",
    variables,
    idempotencyKey,
  });

  return buildDraftResult(input, result.text, result.run.id);
}

/** Constrói o ContentItem a partir do texto gerado e corre o gate. */
function buildDraftResult(input: GenerateAiInput, text: string, aiRunId: string): GenerateAiResult {
  const now = new Date().toISOString();
  const item: ContentItem = {
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    type: "post",
    status: "draft",
    topic: input.topic,
    structure: undefined,
    body: text,
    hashtags: [],
    cta: "",
    keywordsUsed: input.keywords,
    storyBankItemId: null,
    source: "ai_generated",
    aiRunId,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };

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