// Import de VALOR de `@ghost/domain` proibido a partir daqui — é uma regra, não
// um estilo de código.
//
// Este ficheiro (e o `prompts.ts`) é carregado pela Edge Function `ai-gateway`
// sob Deno, onde `@ghost/domain` NÃO resolve em runtime: o pacote não está no
// JSR (não há entrada em supabase/functions/deno.json) e o `dist/` do domínio
// está no .gitignore, portanto não existe num deploy feito a partir do
// repositório. Até à Fase 2 isto nunca foi um problema porque o único import de
// `@ghost/domain` nestes ficheiros era `import type`, que é apagado na
// transpilação e nunca chega a ser resolvido. Manter essa propriedade é o que
// permite que o mesmo código sirva o build Node (tsup) e o runtime Deno, sem
// duas variantes do mesmo prompt que inevitavelmente divergiriam.
//
// Consequência aceite e deliberada: o texto do bloco de perfil e a mensagem do
// gate de evidência são construídos aqui em código, e não importados do
// domínio. O domínio continua a ser a fonte de verdade das REGRAS que decidem
// (o gate corre com `evidence` em packages/domain/src/gate/gate.ts); o que se
// duplica é a formulação da mensagem, cuja paridade com
// `unsupportedNumbersMessage` é verificada por teste — não por confiança.

import type { PersonaType, PromptEvidence } from "@ghost/domain";

/**
 * Perfil editorial do utilizador, já normalizado a partir do que está na BD.
 * Estrutura de dados simples (sem zod, sem classes) precisamente para poder
 * atravessar a fronteira Deno/Node sem trazer dependências atrás — é o que
 * obriga a validar as linhas aqui em vez de reutilizar os schemas do domínio.
 */
export interface PromptReferenceDoc {
  title: string;
  category: string;
  summary: string;
  url?: string | null;
}

export interface ProfileContextInput {
  /** Nível de carreira P1–P5 (esqueleto P1–P5 cruzado com o nicho livre). */
  persona: PersonaType;
  /** Nicho / Topic DNA. */
  niche: string;
  /** Tom de voz dominante. */
  tone: string;
  /** Público alvo prioritário. */
  audience: string;
  /** Idioma do conteúdo (ex.: "pt-PT"). */
  language: string;
  /** Frases e enquadramentos banidos. */
  bannedFramings: string[];
  /** Temas fora de limites (VoiceConfig.offLimitsTopics). */
  outsideTopics: string[];
  /** Banco de evidências injetável no prompt. */
  evidence: PromptEvidence[];
  /** Documentos de referência ativos para grounding terminológico e de posicionamento. */
  references?: PromptReferenceDoc[];
}

/** Rótulos do nível de carreira. Espelha `CAREER_LEVEL_LABELS` do domínio. */
const CAREER_LEVEL_LABELS: Record<PersonaType, string> = {
  P1: "Início de carreira",
  P2: "Gestor de nível médio",
  P3: "Diretor / especialista sénior",
  P4: "C-level / fundador / marca",
  P5: "Porta-voz institucional",
};

/**
 * Regra de integridade factual. Só entra no system quando há evidências: sem
 * banco de evidências, "usa só números registados" seria uma instrução
 * impossível de cumprir e o modelo ou a ignorava ou ficava travado.
 */
export const EVIDENCE_INTEGRITY_RULE = `Integridade factual: só podes afirmar números que constem do Banco de evidências acima, com essa origem e ordem de grandeza. Se precisares de um dado que não está lá, escreve o desenvolvimento sem número: nunca estimes, arredondes para outro valor nem inventes uma fonte.`;

/** Texto usado quando não há perfil configurado (nunca um bloco vazio). */
export const NEUTRAL_PROFILE_CONTEXT = `Tom de voz: definido pelo utilizador conforme o perfil da conta.`;

const PROFILE_BLOCK_HEADER =
  "Perfil editorial deste utilizador (dados do workspace, aplica-os a tudo o que escreveres):";

function cleanList(values: readonly string[] | undefined | null): string[] {
  const out: string[] = [];
  for (const raw of values ?? []) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value.length > 0 && !out.includes(value)) out.push(value);
  }
  return out;
}

function cleanText(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Campos efetivamente presentes no bloco (testes e diagnóstico). */
export function populatedProfileFields(context: ProfileContextInput): string[] {
  const populated: string[] = [];
  if (CAREER_LEVEL_LABELS[context.persona]) populated.push("careerLevel");
  if (cleanText(context.niche)) populated.push("niche");
  if (cleanText(context.tone)) populated.push("tone");
  if (cleanText(context.audience)) populated.push("audience");
  if (cleanList(context.bannedFramings).length > 0) populated.push("bannedFramings");
  if (cleanList(context.outsideTopics).length > 0) populated.push("outsideTopics");
  if (usableEvidence(context.evidence).length > 0) populated.push("evidence");
  if ((context.references ?? []).some((r) => cleanText(r.title).length > 0)) {
    populated.push("references");
  }
  return populated;
}

/** Evidências utilizáveis: as que têm claim (uma sem claim não injeta nada). */
function usableEvidence(evidence: readonly PromptEvidence[] | undefined): PromptEvidence[] {
  return (evidence ?? []).filter((e) => cleanText(e?.claim).length > 0);
}

/**
 * Constrói o bloco de personalização que entra no system do prompt.
 *
 * O nível de carreira aparece como rótulo legível + código (P1–P5): o código é
 * a etiqueta que o produto usa, mas sozinho não significa nada para o modelo;
 * o rótulo é o que lhe dá sentido. O nível cruza com o nicho, que é campo
 * livre — é essa combinação ("P3 + segurança corporativa") que o motor
 * universal não conseguia exprimir antes desta fase.
 */
export function profileBlock(context: ProfileContextInput): string {
  const lines: string[] = [];
  const levelLabel = CAREER_LEVEL_LABELS[context.persona];
  if (levelLabel) lines.push(`Nível de carreira: ${levelLabel} (${context.persona}).`);

  const niche = cleanText(context.niche);
  if (niche) lines.push(`Nicho / Topic DNA: ${niche}.`);

  const tone = cleanText(context.tone);
  if (tone) lines.push(`Tom de voz: ${tone}.`);

  const audience = cleanText(context.audience);
  if (audience) lines.push(`Público alvo prioritário: ${audience}.`);

  const language = cleanText(context.language);
  if (language) lines.push(`Idioma do conteúdo: ${language}.`);

  const banned = cleanList(context.bannedFramings);
  if (banned.length > 0) {
    lines.push(
      `Frases e enquadramentos banidos (nunca usar, nem em paráfrase): ${banned.join("; ")}.`,
    );
  }

  const outside = cleanList(context.outsideTopics);
  if (outside.length > 0) lines.push(`Temas fora de limites: ${outside.join("; ")}.`);

  const evidence = usableEvidence(context.evidence);
  if (evidence.length > 0) {
    lines.push(
      "Banco de evidências (os ÚNICOS números que podes citar; cada um com a sua fonte):",
    );
    for (const item of evidence) {
      const parts = [cleanText(item.claim)];
      const number = cleanText(item.number ?? undefined);
      if (number) parts.push(`número autorizado: ${number}`);
      parts.push(`fonte: ${cleanText(item.source)}`);
      const date = cleanText(item.date);
      if (date) parts.push(`data: ${date}`);
      lines.push(`- ${parts.join(" | ")}.`);
    }
  }

  const references = (context.references ?? []).filter((r) => cleanText(r.title).length > 0);
  if (references.length > 0) {
    lines.push(
      "Documentos de referência do workspace (alinha terminologia, posicionamento e diretrizes com estes guias; nunca inventes números fora do Banco de evidências):",
    );
    for (const ref of references) {
      const category = cleanText(ref.category) || "Indústria";
      const title = cleanText(ref.title);
      const summary = cleanText(ref.summary);
      lines.push(`- [${category}] ${title}${summary ? `: ${summary}` : ""}.`);
    }
  }

  if (lines.length === 0) return NEUTRAL_PROFILE_CONTEXT;
  return `${PROFILE_BLOCK_HEADER}\n${lines.join("\n")}`;
}

// ─────────────────────────────────────────────────────────────────────────
// Normalização das linhas da BD.
//
// Vive aqui (e não num módulo do domínio) porque não pode arrastar zod para o
// runtime Deno. As regras que aplica são as mesmas do domínio — limites de
// comprimento e forma — com uma diferença de comportamento deliberada: uma
// linha inválida é DESCARTADA em vez de validada como erro fatal. Uma voz
// malformada não pode impedir um utilizador de gerar conteúdo; uma evidência
// sem fonte não pode entrar na lista que autoriza números, porque é exatamente
// isso que o gate existe para recusar.
// ─────────────────────────────────────────────────────────────────────────

/** Linha de `workspaces` como sai do PostgREST (snake_case). */
export interface WorkspaceProfileRow {
  persona?: unknown;
  voice?: unknown;
  profile?: unknown;
}

/** Linha de `workspace_evidence` como sai do PostgREST. */
export interface WorkspaceEvidenceRow {
  claim?: unknown;
  number?: unknown;
  source?: unknown;
  occurred_on?: unknown;
}

/** Linha de `reference_documents` como sai do PostgREST. */
export interface WorkspaceReferenceRow {
  title?: unknown;
  description?: unknown;
  content_type?: unknown;
  file_url?: unknown;
  is_active?: unknown;
}

const REFERENCE_CATEGORY_LABELS: Record<string, string> = {
  branding: "Branding",
  seo: "SEO",
  industry: "Indústria",
  voice: "Voz",
};

function normalizeReferences(rows: readonly WorkspaceReferenceRow[]): PromptReferenceDoc[] {
  const out: PromptReferenceDoc[] = [];
  for (const row of rows) {
    if (row?.is_active === false) continue;
    const title = str(row?.title, 200);
    if (!title) continue;
    const rawType = str(row?.content_type, 32).toLowerCase();
    const category = REFERENCE_CATEGORY_LABELS[rawType] ?? "Indústria";
    const summary = str(row?.description, 600);
    const url = str(row?.file_url, 500) || null;
    out.push({ title, category, summary, url });
    if (out.length >= 10) break;
  }
  return out;
}

export interface WorkspacePromptProfile {
  /** Contexto já normalizado para `buildMessages`. */
  context: ProfileContextInput;
  /** Evidências para o gate de números sem fonte. */
  evidence: PromptEvidence[];
  /**
   * Avisos de leitura. Não abortam a geração, mas são devolvidos ao chamador
   * para registo: uma configuração ignorada em silêncio é pior do que um
   * aviso, porque o utilizador não descobre que a voz dele não foi aplicada.
   */
  warnings: string[];
}

const PERSONAS = new Set<string>(["P1", "P2", "P3", "P4", "P5"]);

const VOICE_LANGUAGES = new Set<string>(["pt-PT", "pt-BR", "en-US"]);
const VOICE_VOLUMES = new Set<string>(["low", "medium", "high"]);

function str(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function stringList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const raw of value) {
    const item = str(raw, maxLen);
    if (item.length > 0 && !out.includes(item)) out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Normaliza a coluna `voice` (JSONB). Devolve null se não for objeto. */
function normalizeVoice(raw: unknown, warnings: string[]): {
  tone: string;
  audience: string;
  language: string;
  outsideTopics: string[];
} {
  const fallback = { tone: "", audience: "", language: "pt-PT", outsideTopics: [] as string[] };
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push("voice na BD não é um objeto — usada a voz por omissão");
    return fallback;
  }
  const voice = raw as Record<string, unknown>;
  const language = str(voice.language, 10);
  const volume = str(voice.volume, 10);
  return {
    tone: str(voice.tone, 80),
    audience: str(voice.audience, 200),
    language: VOICE_LANGUAGES.has(language) ? language : "pt-PT",
    outsideTopics: stringList(voice.offLimitsTopics, 50, 120),
  };
}

/** Normaliza a coluna `profile` (JSONB). Devolve valores vazios se não for objeto. */
function normalizeProfile(raw: unknown, warnings: string[]): {
  niche: string;
  audiencePriority: string;
  bannedFramings: string[];
  vocabulary: string[];
} {
  const empty = { niche: "", audiencePriority: "", bannedFramings: [] as string[], vocabulary: [] as string[] };
  if (raw === null || raw === undefined) return empty;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    warnings.push("profile na BD não é um objeto — usado o perfil por omissão");
    return empty;
  }
  const profile = raw as Record<string, unknown>;
  return {
    niche: str(profile.niche, 200),
    audiencePriority: str(profile.audiencePriority, 300),
    bannedFramings: stringList(profile.bannedFramings, 50, 120),
    vocabulary: stringList(profile.vocabulary, 50, 120),
  };
}

/**
 * Normaliza a data para `YYYY-MM-DD`. O PostgREST devolve `date` como
 * `"2026-03-31"`, mas uma linha vinda de outro caminho pode trazer
 * `"2026-03-31T00:00:00.000Z"`; sem normalizar, a evidência inteira seria
 * descartada por causa do formato.
 */
export function normalizeEvidenceDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

/**
 * Evidências: uma linha inválida é descartada, nunca substituída por nada.
 * `source` e `date` são obrigatórios porque uma evidência sem fonte não
 * defende nenhuma afirmação — é precisamente o que o gate tem de recusar.
 */
function normalizeEvidence(
  rows: readonly WorkspaceEvidenceRow[],
  warnings: string[],
): PromptEvidence[] {
  const out: PromptEvidence[] = [];
  let dropped = 0;
  for (const row of rows) {
    const date = normalizeEvidenceDate(row?.occurred_on);
    const claim = str(row?.claim, 500);
    const source = str(row?.source, 300);
    if (!date || claim.length === 0 || source.length === 0) {
      dropped++;
      continue;
    }
    const number = str(row?.number, 120);
    out.push({ claim, number: number.length > 0 ? number : null, source, date });
  }
  if (dropped > 0) {
    warnings.push(
      `${dropped} evidência(s) ignorada(s) por forma inválida (sem fonte, sem claim ou data ilegível)`,
    );
  }
  return out;
}

/**
 * Constrói o perfil de prompt a partir das linhas lidas da BD.
 * Puro de propósito: recebe linhas e devolve contexto — quem fala com a BD é a
 * Edge Function. É isto que permite testar o comportamento (incluindo dados
 * corrompidos) sem Deno nem base de dados.
 */
export function workspacePromptProfile(
  row: WorkspaceProfileRow | null | undefined,
  evidenceRows: readonly WorkspaceEvidenceRow[] | null | undefined,
  referenceRows?: readonly WorkspaceReferenceRow[] | null | undefined,
): WorkspacePromptProfile {
  const warnings: string[] = [];

  const personaRaw = row?.persona;
  const persona: PersonaType =
    typeof personaRaw === "string" && PERSONAS.has(personaRaw) ? (personaRaw as PersonaType) : "P2";
  if (personaRaw !== undefined && persona !== personaRaw) {
    warnings.push(`persona inválida na BD ("${String(personaRaw)}") — assumido ${persona}`);
  }

  const voice = normalizeVoice(row?.voice, warnings);
  const profile = normalizeProfile(row?.profile, warnings);
  const evidence = normalizeEvidence(evidenceRows ?? [], warnings);
  const references = normalizeReferences(referenceRows ?? []);

  // Público: a prioridade do perfil editorial manda; a descrição genérica da
  // voz é o fallback — é o que uma conta configurada antes da Fase 2 tem.
  const audience = profile.audiencePriority || voice.audience;

  return {
    context: {
      persona,
      niche: profile.niche,
      tone: voice.tone,
      audience,
      language: voice.language,
      bannedFramings: [...profile.bannedFramings, ...profile.vocabulary],
      outsideTopics: voice.outsideTopics,
      evidence,
      references,
    },
    evidence,
    warnings,
  };
}
