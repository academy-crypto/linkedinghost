import { AiGateway, MockProvider, type ProviderFactory } from "@ghost/ai-gateway";
import { runGate, type ContentItem, type ContentGateResult, type RedactionRule, type StoryBankItem, type VoiceConfig, type Workspace } from "@ghost/domain";
import { generateFirstDraft } from "@ghost/content-engine";
import { generateWithAiBridge } from "./aiBridge";
import { refreshWorkspaceQuota } from "./authService";
import type { AppStore } from "./store";

/**
 * Gera um rascunho usando a IA Real via ai-gateway (Fase 4).
 *
 * Se `accessToken` estiver disponível, invoca a Edge Function real `ai-gateway`
 * através de `generateWithAiBridge`.
 * Se falhar (falta de quota, offline, erro de rede), faz fallback explícito e
 * transparente para o gerador determinístico local (`generateFirstDraft`).
 * Se não houver token mas for passado um providerFactory (em testes unitários),
 * corre o AiGateway localmente.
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
  source: "ai" | "deterministic";
  fallbackReason?: string;
}

/**
 * Cria o rascunho via ai-gateway (ou fallback determinístico local).
 * @param store — AppStore (MemoryStore) que implementa AiRunStore + QuotaLoader
 * @param workspace — workspace ativo
 * @param input — dados do tópico e voz
 * @param providerFactory — opcional; factory para testes
 * @param accessToken — JWT da sessão Supabase para chamada à Edge Function
 */
export async function generateDraftWithAI(
  store: AppStore,
  workspace: Workspace,
  input: GenerateAiInput,
  providerFactory: ProviderFactory = () => new MockProvider(),
  accessToken?: string,
): Promise<GenerateAiResult> {
  // Preparar variáveis do prompt comuns
  const storyText = input.story
    ? `${input.story.title}\nContexto: ${input.story.context}\nFacto: ${input.story.fact}`
    : input.topic;
  const keywordsText = input.keywords.join(", ");
  const redactionText = (input.redactionRules ?? [])
    .filter((r) => r.isActive)
    .map((r) => `${r.forbiddenTerm} → ${r.substituteTerm}`)
    .join("; ");

  // 1. Caminho Principal: Chamada à Edge Function ai-gateway se houver accessToken
  if (accessToken) {
    const bridgeRes = await generateWithAiBridge({
      accessToken,
      workspaceId: workspace.id,
      operation: "generate_content",
      variables: {
        topic: input.topic,
        story: storyText,
        keywords: keywordsText,
        redaction: redactionText || "—",
      },
    });

    if (bridgeRes.status === "ok") {
      const now = new Date().toISOString();
      const item: ContentItem = {
        id: crypto.randomUUID(),
        workspaceId: input.workspaceId,
        type: "post",
        status: "draft",
        topic: input.topic,
        structure: undefined,
        body: bridgeRes.text,
        hashtags: [],
        cta: "",
        keywordsUsed: input.keywords,
        storyBankItemId: null,
        source: "ai_generated",
        aiRunId: bridgeRes.runId,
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

      // Sincronizar quota consumida no servidor em segundo plano
      void refreshWorkspaceQuota(workspace.id);

      return {
        item,
        gateResult,
        correctionIterations: 0,
        source: "ai",
      };
    }

    // Se falhou (sem quota, rede indisponível, etc.), faz fallback explícito pro gerador determinístico
    const safeStory = input.story ?? {
      title: input.topic,
      context: input.topic,
      fact: input.topic,
      categories: ["learning" as const],
    };
    const offline = generateFirstDraft({
      ...input,
      story: {
        ...safeStory,
        categories: safeStory.categories ?? ["learning" as const],
      },
    });
    return {
      item: offline.item,
      gateResult: offline.gateResult,
      correctionIterations: 0,
      source: "deterministic",
      fallbackReason:
        bridgeRes.status === "error"
          ? bridgeRes.message
          : `Servidor de IA offline (${bridgeRes.reason})`,
    };
  }

  // 2. Caminho de Testes / Injeção Explícita de Provedor
  const gateway = new AiGateway(
    providerFactory,
    store, // AiRunStore
    store, // QuotaLoader
  );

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
    source: "ai",
  };
}