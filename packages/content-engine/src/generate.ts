import {
  runGate,
  type ContentGateResult,
  type ContentItem,
  type GateCheck,
  type RedactionRule,
  type StoryBankItem,
  type VoiceConfig,
  type ThreeActStructure,
  type StoryCategory,
} from "@ghost/domain";
import { HOOK_STRUCTURES, type HookStructure } from "@ghost/domain";

/**
 * Motor de geração OFFLINE (MVP local-first, Fase 1).
 * Sem chamadas de IA (a IA segura é a Fase 3): monta um post determinístico
 * a partir da história, keywords e voz da conta, e corre o gate de validação
 * antes de o apresentar. Nunca marca como pronto sem gate aprovado (RF-03).
 */

export interface FirstDraftInput {
  workspaceId: string;
  story: Pick<StoryBankItem, "title" | "context" | "fact" | "number" | "categories">;
  keywords: string[];
  voice: VoiceConfig;
  /** Regras ativas — usadas para substituir termos proibidos no texto. */
  redactionRules?: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[];
  /** Tema explícito; se omisso, derivado da história. */
  topic?: string;
}

export interface GeneratedDraft {
  item: ContentItem;
  gateResult: ContentGateResult;
  /** Número de iterações de correção aplicadas pelo gerador. */
  correctionIterations: number;
}

/** Escolhe a estrutura de hook: preferência da voz ou derivada da categoria. */
function pickHookStructure(voice: VoiceConfig, categories: StoryCategory[]): HookStructure {
  if (voice.preferredHook) return voice.preferredHook;
  if (categories.includes("win")) return "number_result";
  if (categories.includes("learning") || categories.includes("failure")) return "story_open";
  if (categories.includes("team") || categories.includes("decision")) return "question_challenge";
  if (categories.includes("vision") || categories.includes("brand")) return "polarizing_statement";
  return "contradiction";
}

/** Constrói o hook conforme a estrutura escolhida. */
function buildHook(
  structure: HookStructure,
  story: FirstDraftInput["story"],
  topic: string,
): string {
  const number = story.number?.trim();
  switch (structure) {
    case "contradiction":
      // Sem travessões (BANNED_PUNCTUATION) nem transições proibidas.
      return `Achava que ${topic} era simples. Na verdade, é onde aprendi mais sobre mim.`;
    case "number_result":
      return number
        ? `Este número mudou a minha perspetiva sobre ${topic}: ${number}.`
        : `O resultado que me fez repensar ${topic} veio de onde menos esperava.`;
    case "story_open":
      return `Há algum tempo estava ${story.context.trim().replace(/\.$/, "")}. Nesse contexto percebi ${topic}.`;
    case "question_challenge":
      return `Porque é que tanta gente ainda ignora ${topic}?`;
    case "polarizing_statement":
      return `A maioria ainda pensa que ${topic} é só intuição. O dado mostra o contrário.`;
  }
}

/** Constrói o CTA (pergunta específica — check do gate). */
function buildCta(categories: StoryCategory[]): string {
  if (categories.includes("vision") || categories.includes("brand")) {
    return "Concordas? Ou discordas? O que mudarias na tua estratégia?";
  }
  if (categories.includes("win")) {
    return "Concordas? O que mudarias na tua abordagem depois de ler isto?";
  }
  if (categories.includes("learning") || categories.includes("failure")) {
    return "Já te aconteceu algo parecido? O que fizeste de diferente?";
  }
  return "Concordas? O que farias no meu lugar?";
}

/** Deriva o tema a partir da história quando não é fornecido. */
function deriveTopic(story: FirstDraftInput["story"]): string {
  return story.title.trim();
}

/** Aplica as regras de redação: substitui termos proibidos por substitutos. */
function applyRedaction(
  text: string,
  rules: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[],
): string {
  let out = text;
  for (const rule of rules) {
    if (!rule.isActive || !rule.forbiddenTerm.trim()) continue;
    const re = new RegExp(rule.forbiddenTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    out = out.replace(re, rule.substituteTerm.trim());
  }
  return out;
}

/** Gera hashtags a partir das keywords (máx. 3, alinhado com o limite de 5). */
function buildHashtags(keywords: string[]): string[] {
  const tags = keywords
    .map((k) => {
      const clean = k.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
      return clean ? `#${clean}` : null;
    })
    .filter((t): t is string => t !== null);
  return [...new Set(tags)].slice(0, 3);
}

/**
 * Monta o corpo final apresentado: hook + desenvolvimento + conclusão, com
 * CTA e hashtags no fim (T6.1.3). As telas (Onboarding/Dashboard/Concierge/
 * Calendar) renderizam só `item.body`, por isso o CTA e as hashtags têm de
 * estar lá para chegar ao utilizador — o gate valida-os nos campos próprios.
 */
function buildBody(structure: ThreeActStructure, cta: string, hashtags: string[]): string {
  const parts = [structure.hook, structure.development, structure.conclusion];
  if (cta.trim()) parts.push(cta.trim());
  if (hashtags.length > 0) parts.push(hashtags.join(" "));
  return parts.join("\n\n");
}

/**
 * Gera o primeiro rascunho (Jornada 1) e valida pelo gate.
 * Se o gate falhar, aplica correções iterativas limitadas (injetar keywords,
 * reduzir hashtags) e revalida. Devolve sempre o resultado final, aprovado
 * ou não, para o utilizador ver o motivo.
 */
export function generateFirstDraft(input: FirstDraftInput): GeneratedDraft {
  const topic = (input.topic ?? deriveTopic(input.story)).trim();
  const rules = (input.redactionRules ?? []).filter((r) => r.isActive);
  const structure = pickHookStructure(input.voice, input.story.categories);

  const hook = buildHook(structure, input.story, topic);
  let development = `Quando me lembro de ${topic}, vem-me à cabeça ${input.story.fact.trim()}.`;
  const conclusion = `A lição que levo é simples: ${topic} não se resume a teoria. Prática e contexto fazem a diferença.`;
  const cta = buildCta(input.story.categories);
  let hashtags = buildHashtags(input.keywords);
  const keywordsUsed = input.keywords;

  const now = new Date().toISOString();
  const baseItem = (): ContentItem => ({
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    type: "post",
    status: "draft",
    topic,
    structure: { hook, development, conclusion } satisfies ThreeActStructure,
    body: buildBody({ hook, development, conclusion }, cta, hashtags),
    hashtags,
    cta,
    keywordsUsed,
    storyBankItemId: null,
    source: "template_offline",
    aiRunId: null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  let item = baseItem();
  // Aplica redação no corpo e no hook antes da primeira validação.
  item = {
    ...item,
    body: applyRedaction(item.body, rules),
    structure: {
      hook: applyRedaction(item.structure!.hook, rules),
      development: applyRedaction(item.structure!.development, rules),
      conclusion: applyRedaction(item.structure!.conclusion, rules),
    },
    cta: applyRedaction(item.cta ?? "", rules),
  };

  let gateResult = runGate({
    content: item,
    keywordProfile: { priorityKeywords: input.keywords },
    redactionRules: rules,
    language: input.voice.language ?? "pt-PT",
  });

  let iterations = 0;
  const MAX_ITERATIONS = 3;

  // Correções iterativas: garante keywords mínimas e hashtags dentro do limite.
  while (gateResult.status !== "approved" && iterations < MAX_ITERATIONS) {
    const failed = new Set(gateResult.checks.filter((c) => !c.passed).map((c) => c.key));
    let changed = false;

    if (failed.has("min_keywords")) {
      const missing = input.keywords
        .filter((k) => !item.body.toLowerCase().includes(k.toLowerCase()))
        .slice(0, 1);
      if (missing[0]) {
        development = `${development} Uma das ideias centrais aqui é ${missing[0]}.`;
        // Recalcula hashtags a partir das keywords agora presentes (T6.1.3):
        // se keywords vieram vazias e o gate exigir ≥2, o body fica sem
        // hashtags — regenerar mantém o corpo coerente com as keywords usadas.
        hashtags = buildHashtags(input.keywords);
        changed = true;
      }
    }
    if (failed.has("max_hashtags")) {
      hashtags = hashtags.slice(0, 5);
      changed = true;
    }
    if (failed.has("no_forbidden_cliches")) {
      // Substitui o cliché mais comum (lista do domínio) — heurística simples.
      development = development.replace(/É com imensa alegria/gi, "");
      changed = true;
    }
    if (!changed) break;

    // Reconstrução SEMPRE re-aplica a redação (o loop pode ter injetado texto).
    const newDevelopment = applyRedaction(development, rules);
    item = {
      ...item,
      body: applyRedaction(
        buildBody(
          { hook: item.structure!.hook, development: newDevelopment, conclusion: item.structure!.conclusion },
          item.cta ?? "",
          hashtags,
        ),
        rules,
      ),
      structure: {
        hook: item.structure!.hook,
        development: newDevelopment,
        conclusion: item.structure!.conclusion,
      },
    };
    gateResult = runGate({
      content: item,
      keywordProfile: { priorityKeywords: input.keywords },
      redactionRules: rules,
      language: input.voice.language ?? "pt-PT",
    });
    iterations++;
  }

  return { item, gateResult, correctionIterations: iterations };
}

/**
 * Constrói o ContentGateResult a partir de checks (utilitário exposto para
 * testes e para a UI apresentar o estado do gate).
 */
export function buildCheckList(checks: GateCheck[]): GateCheck[] {
  return checks;
}

export { HOOK_STRUCTURES };
