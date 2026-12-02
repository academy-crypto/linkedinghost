import { AiGateway, type ProviderFactory } from "@ghost/ai-gateway";
import type { ProfileContextInput } from "@ghost/ai-gateway";
import { applyRedactionRules, runGate, type ContentItem, type ContentGateResult, type PromptEvidence, type RedactionRule, type StoryBankItem, type VoiceConfig, type Workspace } from "@ghost/domain";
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
  story?: Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories"> & {
    id?: string;
  };
  keywords: string[];
  voice: VoiceConfig;
  redactionRules?: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[];
}

function extractCtaFromBody(body: string): string {
  const lines = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const last = lines[lines.length - 1] ?? "";
  return last.includes("?") ? last.slice(0, 300) : "";
}

function extractTagsFromBody(body: string): string[] {
  const matches = body.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return [...new Set(matches.map((t) => t.slice(0, 60)))];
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
  providerFactory?: ProviderFactory,
  accessToken?: string,
): Promise<GenerateAiResult> {
  // Preparar variáveis do prompt comuns (inclui tom e público escolhidos na sessão)
  const baseStory = input.story
    ? input.story.context.trim() === input.story.fact.trim()
      ? `${input.story.title}\n${input.story.fact}`
      : `${input.story.title}\nContexto: ${input.story.context}\nFacto: ${input.story.fact}`
    : input.topic;
  const voiceDirectives: string[] = [];
  if (input.voice.tone && input.voice.tone !== workspace.voice.tone) {
    voiceDirectives.push(`Tom solicitado: ${input.voice.tone}`);
  }
  if (input.voice.audience && input.voice.audience !== workspace.voice.audience) {
    voiceDirectives.push(`Público-alvo: ${input.voice.audience}`);
  }
  const storyText = voiceDirectives.length > 0
    ? `${baseStory}\n\n[${voiceDirectives.join(" · ")}]`
    : baseStory;
  const keywordsText = input.keywords.join(", ");
  const activeRedactionRules = (input.redactionRules ?? []).filter((r) => r.isActive !== false);
  const safeTopic = applyRedactionRules(input.topic, activeRedactionRules);
  const safeStoryText = applyRedactionRules(storyText, activeRedactionRules);
  const safeKeywordsText = applyRedactionRules(keywordsText, activeRedactionRules);
  const safeSubstitutes = [
    ...new Set(
      activeRedactionRules
        .map((r) => r.substituteTerm.trim())
        .filter((s) => s.length > 0),
    ),
  ];
  const redactionText =
    activeRedactionRules.length > 0
      ? safeSubstitutes.length > 0
        ? `Termos confidenciais sanitizados antes do envio. Preserva apenas substitutos seguros (${safeSubstitutes.join(", ")}) e nunca menciones nomes reais confidenciais.`
        : "Termos confidenciais sanitizados antes do envio. Nunca menciones nomes reais de clientes ou empregadores."
      : "—";

  // FASE 2: o banco de evidências do workspace alimenta o gate de números. O
  // SERVIDOR faz esta mesma verificação por conta própria (não confia no
  // cliente); aqui é repetida para que o caminho offline, o fallback
  // determinístico e a UI local concordem com o servidor em vez de existirem
  // duas verdades sobre o mesmo rascunho. Uma evidência por ler não pode
  // partir a geração — daí a degradação para lista vazia com aviso.
  let evidence: PromptEvidence[] = [];
  try {
    evidence = (await store.listEvidence(workspace.id)).map((e) => ({
      claim: e.claim,
      number: e.number,
      source: e.source,
      date: e.date,
    }));
  } catch (err) {
    console.warn("[generateAi] banco de evidências indisponível — gate corre sem ele:", err);
  }

  let referenceDocs: Array<{ title: string; category: string; summary: string; url?: string | null }> = [];
  try {
    const categoryLabels: Record<string, string> = {
      branding: "Branding",
      seo: "SEO",
      industry: "Indústria",
      voice: "Voz",
    };
    const docs = await store.listReferenceDocuments(workspace.id);
    referenceDocs = docs
      .filter((d) => d.isActive !== false && d.title.trim().length > 0)
      .slice(0, 10)
      .map((d) => ({
        title: applyRedactionRules(d.title.trim(), activeRedactionRules),
        category: categoryLabels[d.contentType] ?? "Indústria",
        summary: applyRedactionRules((d.description ?? "").trim().slice(0, 600), activeRedactionRules),
        url: d.fileUrl,
      }));
  } catch (err) {
    console.warn("[generateAi] biblioteca de referência indisponível — segue sem guias:", err);
  }

  // FASE 2: perfil editorial para o prompt. No caminho do servidor é ele que
  // monta o bloco a partir da BD (o cliente não o pode forjar); no caminho
  // local/offline é este objeto que mantém o prompt equivalente.
  const profileContext: ProfileContextInput = {
    persona: workspace.persona,
    niche: applyRedactionRules(workspace.profile?.niche ?? "", activeRedactionRules),
    tone: applyRedactionRules(workspace.voice.tone, activeRedactionRules),
    audience: applyRedactionRules(
      workspace.profile?.audiencePriority || workspace.voice.audience,
      activeRedactionRules,
    ),
    language: workspace.voice.language,
    bannedFramings: [
      ...(workspace.profile?.bannedFramings ?? []),
      ...(workspace.profile?.vocabulary ?? []),
    ].map((item) => applyRedactionRules(item, activeRedactionRules)),
    outsideTopics: workspace.voice.offLimitsTopics.map((item) =>
      applyRedactionRules(item, activeRedactionRules),
    ),
    evidence: evidence.map((item) => ({
      ...item,
      claim: applyRedactionRules(item.claim, activeRedactionRules),
      source: applyRedactionRules(item.source, activeRedactionRules),
    })),
    references: referenceDocs,
  };

  // 1. Caminho Principal: Chamada à Edge Function ai-gateway se houver accessToken
  if (accessToken) {
    const bridgeRes = await generateWithAiBridge({
      accessToken,
      workspaceId: workspace.id,
      operation: "generate_content",
      variables: {
        topic: safeTopic,
        story: safeStoryText,
        keywords: safeKeywordsText,
        redaction: redactionText,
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
        hashtags: extractTagsFromBody(bridgeRes.text),
        cta: extractCtaFromBody(bridgeRes.text),
        keywordsUsed: input.keywords,
        storyBankItemId: input.story?.id ?? null,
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
        evidence,
      });

      // Avisos de perfil (voz/evidência malformada na BD): a geração fez-se,
      // mas o perfil foi parcialmente ignorado. Fica registado em vez de
      // desaparecer — falhar em silêncio na personalização é indistinguível de
      // "a personalização não existe", que era exatamente o problema da Fase 2.
      if (bridgeRes.profileWarnings?.length) {
        console.warn("[generateAi] avisos de perfil do servidor:", bridgeRes.profileWarnings);
      }

      // Sincronizar quota consumida no servidor em segundo plano
      void refreshWorkspaceQuota(workspace.id);

      return {
        item,
        gateResult,
        correctionIterations: 0,
        source: "ai",
      };
    }

    // Recusa determinística do servidor (Fase 2): o texto afirmava números sem
    // evidência registada. NÃO é indisponibilidade — apresentar isto como
    // "servidor offline" seria mentir ao utilizador sobre o que aconteceu e
    // esconder-lhe a ação que resolve o problema (registar a fonte). Faz-se o
    // fallback para não deixar o utilizador sem rascunho, mas dizendo a verdade.
    if (bridgeRes.status === "error" && bridgeRes.code === "unsupported_evidence") {
      const safeStoryBlocked = input.story ?? {
        title: input.topic,
        context: input.topic,
        fact: input.topic,
        categories: ["learning" as const],
      };
      const offlineBlocked = generateFirstDraft({
        ...input,
        story: {
          ...safeStoryBlocked,
          categories: safeStoryBlocked.categories ?? ["learning" as const],
        },
        // P3-3: o fallback também passa pelo gate de evidência (lista vazia =
        // verificação ativa e nenhum número autorizado, nunca `undefined`).
        evidence,
      });
      return {
        item: offlineBlocked.item,
        gateResult: offlineBlocked.gateResult,
        correctionIterations: 0,
        source: "deterministic",
        fallbackReason: `O servidor recusou o texto gerado porque citava números sem evidência registada (${bridgeRes.unsupportedNumbers?.join(", ") ?? "—"}). Este rascunho foi escrito sem IA. Regista a fonte no banco de evidências e volta a gerar.`,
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
      // P3-3: idem — evidência explícita em todos os fallbacks.
      evidence,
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

  // 2. Sem accessToken e sem providerFactory explícito (modo demo/offline no browser):
  // NUNCA executar MockProvider — usar o gerador determinístico local limpo.
  if (!providerFactory) {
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
      evidence,
    });
    return {
      item: offline.item,
      gateResult: offline.gateResult,
      correctionIterations: 0,
      source: "deterministic",
      fallbackReason: "Sessão sem ligação ativa à IA na cloud (modo offline/demo). Rascunho estruturado localmente.",
    };
  }

  // 3. Caminho de Testes / Injeção Explícita de Provedor
  const gateway = new AiGateway(
    providerFactory,
    store, // AiRunStore
    store, // QuotaLoader
  );

  // `profileContext` entra como campo próprio (não em `variables`), pelo mesmo
  // motivo que no servidor: `variables` é texto livre do cliente e não é o
  // sítio de onde a personalização pode depender.
  const result = await gateway.run(
    workspace,
    {
      operation: "generate_content",
      variables: {
        topic: safeTopic,
        story: safeStoryText,
        keywords: safeKeywordsText,
        redaction: redactionText,
      },
      idempotencyKey: `gen-${input.workspaceId}-${safeTopic}-${Date.now()}`,
    },
    { profile: profileContext },
  );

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
    evidence,
  });

  return {
    item,
    gateResult,
    correctionIterations: 0,
    source: "ai",
  };
}