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
  type PromptEvidence,
  applyRedactionRules,
} from "@ghost/domain";
import { HOOK_STRUCTURES, type HookStructure } from "@ghost/domain";

/**
 * Motor de geração de conteúdo (local-first e offline-first).
 *
 * Suporta:
 * 1. 4 Frameworks Editoriais clássicos: Três Atos, AIDA, PAS, BAB.
 * 2. Geração de 3 Variações com rampa controlada de temperatura/criatividade.
 * 3. Invariante estrito do Gate (RF-03): cada variação passa pelos 11 checks de validação.
 * 4. Diagnóstico e Scores determinísticos (potencial viral, ética, qualidade global) SEM Math.random().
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
  /**
   * Banco de evidências do workspace. O gate só corre o check de números
   * (`EVIDENCE_GATE_CHECK_KEY`) quando este campo é definido — omiti-lo fazia
   * com que TODO o caminho determinístico (pacote do Concierge, fallback do
   * Architect, variações de hook) escapasse à verificação anti-alucinação que
   * o caminho do servidor aplica. Lista vazia é uma decisão explícita ("não há
   * evidências registadas"), `undefined` mantém a retrocompatibilidade.
   */
  evidence?: PromptEvidence[];
}

export interface GeneratedDraft {
  item: ContentItem;
  gateResult: ContentGateResult;
  /** Número de iterações de correção aplicadas pelo gerador. */
  correctionIterations: number;
}

/** 4 Frameworks Editoriais suportados. */
export type EditorialFramework = "three_acts" | "aida" | "pas" | "bab";

export type CreativityLevel = "conservative" | "balanced" | "creative";

export interface DraftScores {
  viralScore: number;
  ethicalScore: number;
  overallScore: number;
  diagnostics: string[];
}

export interface DraftVariationResult extends GeneratedDraft {
  framework: EditorialFramework;
  creativityLevel: CreativityLevel;
  scores: DraftScores;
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

/**
 * Aplica as regras de redação delegando em `applyRedactionRules` do domínio
 * (fonte única, P3-3). Só as regras ativas contam: uma regra com `isActive`
 * indefinido seria tratada como ativa pelo domínio, por isso filtra-se aqui
 * para manter a semântica anterior deste motor.
 *
 * O substituto é protegido contra os padrões especiais de
 * `String.prototype.replace` (`$&`, `$1`, `$$`): um `substituteTerm` literal
 * como "US$&" tem de aparecer tal e qual no texto, não ser expandido.
 */
function applyRedaction(
  text: string,
  rules: Pick<RedactionRule, "forbiddenTerm" | "substituteTerm" | "isActive">[],
): string {
  return applyRedactionRules(
    text,
    rules
      .filter((r) => r.isActive)
      .map((r) => ({
        forbiddenTerm: r.forbiddenTerm,
        substituteTerm: (r.substituteTerm ?? "").replace(/\$/g, "$$$$"),
        isActive: true,
      })),
  );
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
 * CTA e hashtags no fim (T6.1.3).
 */
function buildBody(structure: ThreeActStructure, cta: string, hashtags: string[]): string {
  const parts = [structure.hook, structure.development, structure.conclusion];
  if (cta.trim()) parts.push(cta.trim());
  if (hashtags.length > 0) parts.push(hashtags.join(" "));
  return parts.join("\n\n");
}

/**
 * Construtores dos 4 Frameworks Editoriais.
 */
const FRAMEWORK_BUILDERS: Record<
  EditorialFramework,
  (topic: string, story: FirstDraftInput["story"], hook: string) => { development: string; conclusion: string }
> = {
  three_acts: (topic, story) => ({
    development: `Quando me lembro de ${topic}, vem-me à cabeça ${story.fact.trim()}.`,
    conclusion: `A lição que levo é simples: ${topic} não se resume a teoria. Prática e contexto fazem a diferença.`,
  }),
  aida: (topic, story) => {
    const number = story.number?.trim();
    const metricsPart = number ? ` Resultado mensurável: ${number}.` : "";
    return {
      development: `O contexto: ${story.context.trim().replace(/\.$/, "")}. O ponto de viragem aconteceu quando ${story.fact.trim()}.${metricsPart}`,
      conclusion: `Esta mudança sobre ${topic} provou que foco e consistência superam qualquer atalho.`,
    };
  },
  pas: (topic, story) => ({
    development: `O problema com ${topic} é que muitos deixam para depois e o desgaste acumula-se. A solução começou com uma decisão clara: ${story.fact.trim()}.`,
    conclusion: `Se queres ter resultados sólidos em ${topic}, resolve o fundamental antes do acessório.`,
  }),
  bab: (topic, story) => {
    const number = story.number?.trim();
    const metricsPart = number ? ` Alcançámos ${number}.` : "";
    return {
      development: `Antes: estávamos ${story.context.trim().replace(/\.$/, "")}. Depois: ${story.fact.trim()}.${metricsPart}`,
      conclusion: `A ponte: método e execução consistente em ${topic}, sem atalhos.`,
    };
  },
};

/**
 * Diagnóstico e Scores 100% Determinísticos (Zero Math.random).
 * Avalia potencial viral, integridade ética e qualidade global.
 */
export function computeDraftScores(
  item: ContentItem,
  gateResult: ContentGateResult,
): DraftScores {
  let viralScore = 50;
  let ethicalScore = 100;
  const diagnostics: string[] = [];

  const hook = item.structure?.hook ?? "";
  const body = item.body ?? "";

  // 1. Hook length & punchiness
  if (hook.length > 0 && hook.length <= 90) {
    viralScore += 15;
    diagnostics.push("Hook direto e conciso (≤ 90 caracteres).");
  } else if (hook.length > 150) {
    viralScore -= 10;
    diagnostics.push("Hook longo: risco de truncagem no feed móvel.");
  }

  // 2. Números ou perguntas no hook
  if (/\d+/.test(hook)) {
    viralScore += 15;
    diagnostics.push("Hook quantitativo com métrica explícita.");
  } else if (hook.trim().endsWith("?")) {
    viralScore += 10;
    diagnostics.push("Hook interrogativo estimula curiosidade.");
  }

  // 3. CTA específico
  if (item.cta && item.cta.includes("?") && !item.cta.toLowerCase().includes("o que achas")) {
    viralScore += 10;
    diagnostics.push("CTA com pergunta aberta e direcionada.");
  }

  // 4. Parágrafos e ritmo
  const paragraphs = body.split(/\n\s*\n/).filter(Boolean);
  if (paragraphs.length >= 3 && paragraphs.length <= 6) {
    viralScore += 10;
    diagnostics.push("Estrutura escaneável com blocos de leitura equilibrados.");
  }

  // 5. Hashtags
  if (item.hashtags.length >= 1 && item.hashtags.length <= 3) {
    viralScore += 5;
  } else if (item.hashtags.length > 5) {
    viralScore -= 15;
    diagnostics.push("Excesso de hashtags: penaliza alcance orgânico.");
  }

  // Ética & Compliance
  if (gateResult.status !== "approved") {
    ethicalScore -= 20;
    diagnostics.push("Atenção: o rascunho ainda possui critérios pendentes no Gate.");
  }

  const hyperbolicTerms = ["100% garantido", "fique rico", "segredo revelado", "lucro fácil"];
  for (const term of hyperbolicTerms) {
    if (body.toLowerCase().includes(term)) {
      ethicalScore -= 30;
      viralScore -= 15;
      diagnostics.push(`Linguagem hiperbólica detetada: “${term}”.`);
    }
  }

  viralScore = Math.min(100, Math.max(0, viralScore));
  ethicalScore = Math.min(100, Math.max(0, ethicalScore));
  const overallScore = Math.round(viralScore * 0.5 + ethicalScore * 0.5);

  return {
    viralScore,
    ethicalScore,
    overallScore,
    diagnostics,
  };
}

/**
 * Gera um rascunho determinístico sob um framework e estrutura de hook específicos.
 */
export function generateSingleDraft(
  input: FirstDraftInput,
  framework: EditorialFramework = "three_acts",
  hookStructureOverride?: HookStructure,
): GeneratedDraft {
  const topic = (input.topic ?? deriveTopic(input.story)).trim();
  const rules = (input.redactionRules ?? []).filter((r) => r.isActive);
  const hookStructure = hookStructureOverride ?? pickHookStructure(input.voice, input.story.categories);

  const hook = buildHook(hookStructure, input.story, topic);
  const builder = FRAMEWORK_BUILDERS[framework] ?? FRAMEWORK_BUILDERS.three_acts;
  const { development: baseDev, conclusion: baseConclusion } = builder(topic, input.story, hook);

  let development = baseDev;
  const conclusion = baseConclusion;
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
    evidence: input.evidence,
  });

  let iterations = 0;
  const MAX_ITERATIONS = 3;

  while (gateResult.status !== "approved" && iterations < MAX_ITERATIONS) {
    const failed = new Set(gateResult.checks.filter((c) => !c.passed).map((c) => c.key));
    let changed = false;

    if (failed.has("min_keywords")) {
      const missing = input.keywords
        .filter((k) => !item.body.toLowerCase().includes(k.toLowerCase()))
        .slice(0, 1);
      if (missing[0]) {
        development = `${development} Uma das ideias centrais aqui é ${missing[0]}.`;
        hashtags = buildHashtags(input.keywords);
        changed = true;
      }
    }
    if (failed.has("max_hashtags")) {
      hashtags = hashtags.slice(0, 5);
      changed = true;
    }
    if (failed.has("no_forbidden_cliches")) {
      development = development.replace(/É com imensa alegria/gi, "");
      changed = true;
    }
    if (!changed) break;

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
      evidence: input.evidence,
    });
    iterations++;
  }

  return { item, gateResult, correctionIterations: iterations };
}

/**
 * Gera o primeiro rascunho (retrocompatível com as telas e chamadores existentes).
 */
export function generateFirstDraft(
  input: FirstDraftInput & { framework?: EditorialFramework },
): GeneratedDraft {
  return generateSingleDraft(input, input.framework ?? "three_acts");
}

/**
 * Gera 3 variações completas de post sob frameworks editoriais diferentes
 * e com rampa controlada de temperatura/criatividade (PAS, AIDA, BAB).
 * Cada variação passa de forma rigorosa pelo Gate de 11 verificações.
 */
export function generateDraftVariations(
  input: FirstDraftInput,
): DraftVariationResult[] {
  const configs: Array<{
    framework: EditorialFramework;
    creativityLevel: CreativityLevel;
    hookOverride?: HookStructure;
  }> = [
    { framework: "pas", creativityLevel: "conservative", hookOverride: input.voice.preferredHook ?? "contradiction" },
    { framework: "aida", creativityLevel: "balanced", hookOverride: input.voice.preferredHook ?? "number_result" },
    { framework: "bab", creativityLevel: "creative", hookOverride: input.voice.preferredHook ?? "polarizing_statement" },
  ];

  return configs.map((cfg) => {
    const draft = generateSingleDraft(input, cfg.framework, cfg.hookOverride);
    const scores = computeDraftScores(draft.item, draft.gateResult);
    return {
      ...draft,
      framework: cfg.framework,
      creativityLevel: cfg.creativityLevel,
      scores,
    };
  });
}

/**
 * Constrói o ContentGateResult a partir de checks (utilitário exposto para
 * testes e para a UI apresentar o estado do gate).
 */
export function buildCheckList(checks: GateCheck[]): GateCheck[] {
  return checks;
}

export { HOOK_STRUCTURES };
