import { PERSONA_PRESETS, type ContentItem, type PersonaType } from "@ghost/domain";

export type ToneStyle =
  | "thought_leader"
  | "contrarian"
  | "analytical"
  | "storyteller"
  | "tactical";

export interface ToneOption {
  id: ToneStyle;
  label: string;
  voiceDirective: string;
  hint: string;
}

export const TONE_OPTIONS: readonly ToneOption[] = [
  {
    id: "thought_leader",
    label: "Líder de Opinião",
    voiceDirective: "autoritativo, claro e orientado a teses executivas",
    hint: "Posição firme e visão estratégica",
  },
  {
    id: "contrarian",
    label: "Perspetiva Contrária",
    voiceDirective: "provocador construtivo, desafia o senso comum com argumentos",
    hint: "Desmonta consensos fáceis com critério",
  },
  {
    id: "analytical",
    label: "Analítico",
    voiceDirective: "objetivo, estruturado e focado em factos",
    hint: "Raciocínio causal e rigor operacional",
  },
  {
    id: "storyteller",
    label: "Narrativo",
    voiceDirective: "baseado em experiência real, direto e envolvente",
    hint: "Situação real vivida e lição prática",
  },
  {
    id: "tactical",
    label: "Guia Prático",
    voiceDirective: "pragmático, estruturado por passos e aplicável de imediato",
    hint: "Execução clara sem teoria abstrata",
  },
] as const;

export const AUDIENCE_OPTIONS: readonly string[] = [
  "Investidores & C-Level",
  "Fundadores & CEOs",
  "Líderes Técnicos & Produto",
  "Decisores B2B & Enterprise",
  "Equipa & Pares do Setor",
];

export const PERSONA_SELECT_OPTIONS: ReadonlyArray<{ id: PersonaType; label: string }> = (
  Object.keys(PERSONA_PRESETS) as PersonaType[]
).map((key) => ({
  id: key,
  label: `${key} — ${PERSONA_PRESETS[key].label}`,
}));

export function resolveToneStyle(voiceTone?: string): ToneStyle {
  const lower = (voiceTone ?? "").toLowerCase();
  if (lower.includes("provocador") || lower.includes("contrári") || lower.includes("contra")) {
    return "contrarian";
  }
  if (lower.includes("objetivo") || lower.includes("analít") || lower.includes("dado")) {
    return "analytical";
  }
  if (lower.includes("experiência") || lower.includes("histór") || lower.includes("narrativ")) {
    return "storyteller";
  }
  if (lower.includes("pragmát") || lower.includes("prático") || lower.includes("direto")) {
    return "tactical";
  }
  return "thought_leader";
}

export function resolveAudienceOption(voiceAudience?: string): string {
  const clean = (voiceAudience ?? "").trim();
  if (!clean) return AUDIENCE_OPTIONS[0]!;
  const matched = AUDIENCE_OPTIONS.find(
    (opt) => opt.toLowerCase() === clean.toLowerCase(),
  );
  return matched ?? clean;
}

export function extractArchitectCta(body: string, base?: ContentItem): string {
  if (base && base.body === body && base.cta?.trim()) {
    return base.cta.trim().slice(0, 300);
  }
  const lines = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const lastLine = lines[lines.length - 1] ?? "";
  return lastLine.includes("?") ? lastLine.slice(0, 300) : "";
}

/**
 * Constrói ContentItem canónico para avaliação real no Gate.
 * Importante: deixa `structure: undefined` para `runGate` aplicar `deriveActs(paragraphs)`
 * em vez de fabricar três atos artificiais quando o texto tem apenas 1 linha.
 */
export function buildArchitectContentItem(params: {
  body: string;
  workspaceId: string;
  coreIdea: string;
  base?: ContentItem;
  defaultKeywords: string[];
  storyBankItemId?: string | null;
}): ContentItem {
  const { body, workspaceId, coreIdea, base, defaultKeywords, storyBankItemId } = params;
  const now = new Date().toISOString();
  const sameWorkspaceBase = base && base.workspaceId === workspaceId ? base : undefined;

  return {
    id: sameWorkspaceBase?.id ?? crypto.randomUUID(),
    workspaceId,
    type: "post",
    status: "draft",
    topic: (coreIdea.trim() || sameWorkspaceBase?.topic || "Publicação Executiva Arquiteto").slice(0, 300),
    structure: undefined,
    body,
    hashtags: body.match(/#[\p{L}\p{N}_]+/gu)?.map((t) => t.slice(0, 60)) ?? [],
    cta: extractArchitectCta(body, sameWorkspaceBase),
    keywordsUsed: sameWorkspaceBase?.keywordsUsed?.length
      ? sameWorkspaceBase.keywordsUsed
      : defaultKeywords,
    storyBankItemId:
      storyBankItemId !== undefined
        ? storyBankItemId
        : (sameWorkspaceBase?.storyBankItemId ?? null),
    source: sameWorkspaceBase && sameWorkspaceBase.body === body ? sameWorkspaceBase.source : "user_written",
    aiRunId: sameWorkspaceBase?.aiRunId ?? null,
    lastGateResultId: null,
    scheduledFor: null,
    publishedAt: null,
    createdAt: sameWorkspaceBase?.createdAt ?? now,
    updatedAt: now,
  };
}

export function buildThreeActTemplate(topic?: string): string {
  const hint = topic?.trim() || "uma decisão operacional recente";
  return [
    `O erro silencioso que vimos ao lidar com ${hint}:`,
    "A maioria das equipas tenta acelerar o resultado antes de alinhar o critério de decisão.",
    "Quando simplificámos o processo em três pontos claros, o bloqueio desapareceu sem aumentar custos.",
    "Como é que a tua equipa resolve este equilíbrio hoje?",
  ].join("\n\n");
}
