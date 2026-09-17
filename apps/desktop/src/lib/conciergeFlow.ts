import type {
  ContentGateResult,
  ContentItem,
  HookStructure,
  StoryCategory,
  VoiceConfig,
  RedactionRule,
  StoryBankItem,
} from "@ghost/domain";
import {
  computeDraftScores,
  generateSingleDraft,
  type DraftScores,
  type FirstDraftInput,
  type GeneratedDraft,
} from "@ghost/content-engine";
import type { PromptEvidence } from "@ghost/domain";

/**
 * Proveniência real de um rascunho do chat. Sem isto, `artifactToContentItem`
 * gravava SEMPRE `template_offline` + `aiRunId: null` — inclusive para texto
 * vindo do `ai-gateway`, que chega com um runId verdadeiro. O resultado era uma
 * trilha de auditoria que dizia "offline" sobre conteúdo gerado por IA.
 */
export interface DraftProvenance {
  source: ContentItem["source"];
  /** runId do `ai-gateway` quando `source === "ai_generated"`. */
  aiRunId?: string | null;
  /** Keywords efetivamente injetadas no prompt (alimentam o gate no re-run). */
  keywordsUsed?: string[];
  /** História anexada no chat — é a chave que liga rascunho e tema. */
  storyBankItemId?: string | null;
}

/**
 * Fluxo do Concierge — helpers puros (testáveis sem DOM) para as ações do
 * chat e do pacote em bloco. Extrai das closures da página para que as
 * costuras "rascunho → ContentItem" e "variações de hook reais" tenham
 * testes unitários próprios (auditoria 09/15, Blocos 3 e 4).
 */

/**
 * FIXTURE-01: `viralScore` é `null` em rascunhos de exemplo do chat (não há
 * medição) e número real nas variações geradas pelo motor local.
 */
export interface DraftArtifact {
  title: string;
  format: string;
  viralScore: number | null;
  /**
   * Estado real do gate RF-03 quando o rascunho passou por `generateSingleDraft`
   * (variações de hook). Fica `undefined` no texto de exemplo do chat, que não
   * corre gate até ser persistido.
   */
  gateStatus?: ContentGateResult["status"];
  hook: string;
  body: string[];
  cta: string;
  tags: string[];
  rawText: string;
  /**
   * Origem real do texto. Ausente = motor local/texto de exemplo; presente e
   * com `source: "ai_generated"` = veio do `ai-gateway` e o runId tem de
   * sobreviver à persistência.
   */
  provenance?: DraftProvenance;
}

/**
 * Converte um rascunho do chat em ContentItem canónico, em `status: "draft"`.
 * A proveniência (`source`, `aiRunId`, keywords, história) vem do artefacto ou
 * do parâmetro explícito; sem ela assume-se `template_offline`, que é o caso do
 * motor local e do texto de exemplo. O gate é corrido em separado pelo chamador
 * (RF-03: nada "pronto" sem gate).
 */
export function artifactToContentItem(
  artifact: DraftArtifact,
  workspaceId: string,
  provenance: DraftProvenance | undefined = artifact.provenance,
): ContentItem {
  const now = new Date().toISOString();
  const development = artifact.body.join("\n\n").trim() || artifact.rawText.slice(0, 400);
  const conclusion = (artifact.cta.trim() || development).slice(0, 500) || ".";
  return {
    id: crypto.randomUUID(),
    workspaceId,
    type: "post",
    status: "draft",
    topic: artifact.title.slice(0, 300),
    structure: {
      hook: artifact.hook.slice(0, 300) || artifact.title.slice(0, 300),
      development: development.slice(0, 4000),
      conclusion,
    },
    body: artifact.rawText,
    hashtags: artifact.tags.map((t) => t.slice(0, 60)),
    cta: artifact.cta.slice(0, 300),
    keywordsUsed: provenance?.keywordsUsed ?? [],
    storyBankItemId: provenance?.storyBankItemId ?? null,
    source: provenance?.source ?? "template_offline",
    aiRunId: provenance?.aiRunId ?? null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Fallback quando o pedido de variação não tem história anexada: usa o próprio
 * rascunho como matéria-prima do motor (continua a ser geração real a partir
 * do texto em ecrã, não um texto fixo repetido).
 */
export function storyFromArtifact(
  artifact: DraftArtifact,
): Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories"> {
  const first = artifact.body[0] ?? artifact.hook;
  const last = artifact.body[artifact.body.length - 1] ?? artifact.hook;
  return {
    title: artifact.title,
    context: first,
    fact: last,
    number: undefined,
    categories: ["win"] as StoryCategory[],
  };
}

type StoryInput = FirstDraftInput["story"];

const HOOK_VARIATIONS: Array<{ structure: HookStructure; label: string }> = [
  { structure: "number_result", label: "Número & Resultado" },
  { structure: "question_challenge", label: "Pergunta Provocatória" },
  { structure: "contradiction", label: "Contradição" },
];

export interface HookVariation {
  label: string;
  /** Estrutura de hook usada pelo motor — permite mostrar a origem. */
  structure: HookStructure;
  draft: GeneratedDraft;
  scores: DraftScores;
}

/**
 * Variações de hook REAIS geradas pelo motor local determinístico: a mesma
 * história processada sob três estruturas de hook distintas (corrige o botão
 * que devolvia sempre o mesmo rascunho canned — auditoria 09/15, ponto 6).
 */
export function buildHookVariations(input: {
  workspaceId: string;
  story: StoryInput;
  keywords: string[];
  voice: VoiceConfig;
  redactionRules?: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[];
  /** Encaminhado ao gate: sem isto as variações escapavam ao check de números. */
  evidence?: PromptEvidence[];
}): HookVariation[] {
  return HOOK_VARIATIONS.map(({ structure, label }) => {
    const draft = generateSingleDraft(
      {
        workspaceId: input.workspaceId,
        story: input.story,
        keywords: input.keywords,
        voice: input.voice,
        redactionRules: input.redactionRules,
        evidence: input.evidence,
      },
      "three_acts",
      structure,
    );
    return { label, structure, draft, scores: computeDraftScores(draft.item, draft.gateResult) };
  });
}

/** Gera as variações e mapeia para o formato dos cartões do chat. */
export function hookVariationArtifacts(input: Parameters<typeof buildHookVariations>[0]): DraftArtifact[] {
  return buildHookVariations(input).map(variationToArtifact);
}

export function variationToArtifact(v: HookVariation): DraftArtifact {
  const { item } = v.draft;
  // generateSingleDraft preenche sempre a estrutura; mantemos o acesso
  // narrowing (sem `!`) para respeitar noUncheckedIndexedAccess/optional.
  const structure = item.structure ?? {
    hook: item.topic,
    development: item.body,
    conclusion: item.cta ?? "",
  };
  return {
    title: `Variação de Hook · ${v.label}`,
    format: "Motor local (template offline)",
    // Score determinístico REAL do motor (não número inventado — FIXTURE-01).
    viralScore: v.scores.viralScore,
    // FIXTURE-01/honestidade: estado real do gate RF-03 nesta variação
    // (generateSingleDraft pode sair do loop de correção com gate falhado).
    gateStatus: v.draft.gateResult.status,
    hook: structure.hook,
    body: [structure.development, structure.conclusion],
    cta: item.cta ?? "",
    tags: item.hashtags,
    rawText: item.body,
    // Motor local determinístico: é mesmo `template_offline`, e as keywords
    // usadas sobrevivem para o gate concordar quando o rascunho for persistido.
    provenance: {
      source: "template_offline",
      aiRunId: null,
      keywordsUsed: item.keywordsUsed,
      storyBankItemId: item.storyBankItemId,
    },
  };
}
