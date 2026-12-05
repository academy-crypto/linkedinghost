import { detectHookStructure } from "../gate/hooks.js";
import type { ContentVolume } from "../entities/workspace.js";
import type { Workspace } from "../entities/workspace.js";
import type { ProfileAudit } from "../entities/audit.js";
import type { ContentItem } from "../entities/content.js";
import type { StoryBankItem } from "../entities/story.js";
import type { Contact } from "../entities/contact.js";
import type { MaturitySnapshot } from "../entities/maturity.js";
import type {
  MaturityLevel,
  MaturityCriterionKey,
  MaturityCheck,
  MaturityRecommendation,
} from "../entities/maturity.js";import { MaturityLevelSchema } from "../entities/maturity.js";

/** Versão desta implementação do computeMaturity. Persistida em cada MaturitySnapshot (maturityVersion). */
export const MATURITY_VERSION = "0.2.0";

/**
 * Cadência alvo por volume (decisão de produto — não vem de fonte externa).
 * Confirmado na ronda v0.2: low=1, medium=2, high=3 posts/semana.
 */
export const VOLUME_TARGET_POSTS_PER_WEEK: Record<ContentVolume, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

const SIX_WEEKS_MS = 42 * 24 * 60 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;

/** Verdadeiro se `iso` está dentro da janela `windowMs` antes de `nowMs`. */
function withinWindowMs(iso: string, nowMs: number, windowMs: number): boolean {
  const t = new Date(iso).getTime();
  return t >= nowMs - windowMs && t <= nowMs;
}

/**
 * Entrada para o cálculo de maturidade. O computeMaturity é puro: recebe
 * apenas os dados de que precisa (Pick<> das entidades) e um instante de
 * referência opcional (`now`) para os critérios temporais.
 */
export interface MaturityInput {
  workspace: Pick<Workspace, "persona" | "voice">;
  latestAudit: Pick<ProfileAudit, "completenessScore" | "createdAt"> | null;
  /** Auditorias dos últimos 90 dias (para reauditoria ≥85). */
  recentAudits: Pick<ProfileAudit, "completenessScore" | "createdAt">[];
  /** ContentItems publicados (status "published") dos últimos 90 dias. */
  recentPublishedContent: Pick<ContentItem, "type" | "body" | "publishedAt">[];
  /** Histórias com uso registado (lastUsedAt) nos últimos 90 dias. */
  recentlyUsedStories: Pick<StoryBankItem, "id" | "lastUsedAt">[];
  /** Contactos de prioridade alta/critical (para interação recente). */
  activeHighPriorityContacts: Pick<Contact, "priority" | "lastInteractionAt">[];
  selfReportedSSI: MaturitySnapshot["selfReportedSSI"];
  selfNominationSubmitted: MaturitySnapshot["selfNominationSubmitted"];
  /** Snapshots anteriores para calcular peakLevelAchieved sem regressão punitiva. */
  previousSnapshots?: Pick<MaturitySnapshot, "level" | "computedAt">[];
  /** Nível máximo já conquistado previamente (alternativa a previousSnapshots). */
  previousPeakLevel?: MaturityLevel;
  /** Data ISO até à qual a conta está em Modo Pausa / Férias (congela o nível conquistado). */
  pausedUntil?: string | null;
  /** Última atividade editorial ou de relacionamento conhecida (ISO). */
  lastActivityAt?: string | null;
  /** Instante de referência (ISO) — default agora. Permite testes determinísticos. */
  now?: string;
}

/** Resultado do cálculo: nível atingido + todos os checks + critérios met/falta + métricas contínuas. */
export interface MaturityResult {
  level: MaturityLevel;
  /** Nível calculado estritamente pela janela rolante atual (sem congelamento de pausa). */
  currentPaceLevel?: MaturityLevel;
  /** Maior nível já conquistado pelo utilizador (nunca regride em pausas). */
  peakLevelAchieved?: MaturityLevel;
  /** Verdadeiro se o Modo Pausa / Férias está ativo em `now`. */
  isPaused?: boolean;
  /** Dias desde a última atividade editorial/networking conhecida, ou null. */
  daysSinceLastActivity?: number | null;
  /** Verdadeiro se ausente ≥ 14 dias e fora do modo pausa (aciona boas-vindas sem culpa). */
  needsWelcomeBack?: boolean;
  checks: MaturityCheck[];
  criteriaMet: MaturityCriterionKey[];
  criteriaMissing: MaturityCriterionKey[];
  /** Métricas contínuas (não-binárias) para KPIs visuais (v0.3). */
  metrics?: MaturityMetrics;
}

/** Métricas contínuas extraídas do cálculo (KPIs não-binários, v0.3). */
export interface MaturityMetrics {
  /** Score da auditoria mais recente (0–100), ou null se nunca auditou. */
  auditScore: number | null;
  /** Número de posts publicados nas últimas 6 semanas. */
  postsPublished6Weeks: number;
  /** Número esperado de posts no período (alvo × 6). */
  postsExpected6Weeks: number;
  /** Número de tipos de abertura distintos detetados. */
  hookTypesCount: number;
  /** Número de formatos de conteúdo distintos publicados. */
  formatTypesCount: number;
  /** Se existe pelo menos uma história usada nos últimos 90 dias. */
  hasStoriesUsedRecently: boolean;
  /** Número de contactos de prioridade alta/critical com interação recente. */
  highPriorityContactsActive: number;
  /** Score da melhor reauditoria nos últimos 90 dias, ou null. */
  reauditScore: number | null;
  selfReportedSSI: MaturitySnapshot["selfReportedSSI"];
}

/** Critérios exigidos por nível (cumulativos — um nível exige todos os anteriores). */
const LEVEL_CRITERIA: Record<MaturityLevel, MaturityCriterionKey[]> = {
  foundation: ["workspace_configured", "voice_configured"],
  solid_profile: ["workspace_configured", "voice_configured", "audit_completeness_70"],
  consistent_content: [
    "workspace_configured",
    "voice_configured",
    "audit_completeness_70",
    "cadence_met_6_weeks",
  ],
  topical_authority: [
    "workspace_configured",
    "voice_configured",
    "audit_completeness_70",
    "cadence_met_6_weeks",
    "hook_diversity_3_of_4",
    "format_diversity_2_types",
    "stories_used_recently",
    "high_priority_contact_active",
    "audit_reaudit_85_90d",
  ],
  top_voice_eligible: [
    "workspace_configured",
    "voice_configured",
    "audit_completeness_70",
    "cadence_met_6_weeks",
    "hook_diversity_3_of_4",
    "format_diversity_2_types",
    "stories_used_recently",
    "high_priority_contact_active",
    "audit_reaudit_85_90d",
    "self_nomination_submitted",
  ],
};

export const LEVEL_ORDER = MaturityLevelSchema.options;

function fail(key: MaturityCriterionKey, message: string): MaturityCheck {
  return { key, passed: false, message };
}
function pass(key: MaturityCriterionKey, message: string): MaturityCheck {
  return { key, passed: true, message };
}

/**
 * Calcula o nível de maturidade da conta (Escala Ghost).
 * Função pura e versionada (padrão do gate): um teste por critério.
 */
export function computeMaturity(input: MaturityInput): MaturityResult {
  const nowMs = new Date(input.now ?? new Date().toISOString()).getTime();
  const checks: MaturityCheck[] = [];

  // ── Nível 0 ─────────────────────────────────────────────────────────
  // workspace_configured: a conta existe.
  checks.push(
    input.workspace
      ? pass("workspace_configured", "Conta criada.")
      : fail("workspace_configured", "Cria a tua conta para começar."),
  );

  // voice_configured: tom e público preenchidos.
  const tone = input.workspace?.voice.tone.trim() ?? "";
  const audience = input.workspace?.voice.audience.trim() ?? "";
  checks.push(
    tone.length > 0 && audience.length > 0
      ? pass("voice_configured", "Tom de voz e público-alvo definidos.")
      : fail("voice_configured", "Define o tom de voz e o público-alvo da conta."),
  );

  // ── Nível 1 ─────────────────────────────────────────────────────────
  const auditOk = input.latestAudit !== null && input.latestAudit.completenessScore >= 70;
  checks.push(
    auditOk
      ? pass("audit_completeness_70", `Auditoria mais recente ≥ 70 (${input.latestAudit?.completenessScore}).`)
      : fail("audit_completeness_70", "A auditoria mais recente ainda não atinge 70 pontos."),
  );

  const pausedUntilMs = input.pausedUntil ? new Date(input.pausedUntil).getTime() : NaN;
  const isPaused = Number.isFinite(pausedUntilMs) && pausedUntilMs > nowMs;
  const isPostPauseGrace =
    !isPaused &&
    Number.isFinite(pausedUntilMs) &&
    pausedUntilMs <= nowMs &&
    nowMs - pausedUntilMs <= FOURTEEN_DAYS_MS;

  // ── Nível 2 ─────────────────────────────────────────────────────────
  const volume = input.workspace?.voice.volume ?? "medium";
  const weeklyTarget = VOLUME_TARGET_POSTS_PER_WEEK[volume];
  const expected = weeklyTarget * 6;
  const cadenceWindowMs = isPostPauseGrace ? SIX_WEEKS_MS + FOURTEEN_DAYS_MS : SIX_WEEKS_MS;
  const publishedInWindow = input.recentPublishedContent.filter(
    (c) => c.publishedAt && withinWindowMs(c.publishedAt, nowMs, cadenceWindowMs),
  ).length;
  const cadenceMet = publishedInWindow >= Math.ceil(expected * 0.7);
  checks.push(
    cadenceMet
      ? pass(
          "cadence_met_6_weeks",
          `${publishedInWindow} de ${expected} publicações esperadas nas últimas 6 semanas.`,
        )
      : fail(
          "cadence_met_6_weeks",
          `Publica pelo menos ${Math.ceil(expected * 0.7)} posts nas últimas 6 semanas (alvo ${weeklyTarget}/semana).`,
        ),
  );

  // ── Nível 3 ─────────────────────────────────────────────────────────
  // hook_diversity_3_of_4: ≥3 tipos de hook distintos nos posts publicados.
  const hookTypes = new Set<string>();
  for (const c of input.recentPublishedContent) {
    const s = detectHookStructure(c.body);
    if (s) hookTypes.add(s);
  }
  checks.push(
    hookTypes.size >= 3
      ? pass("hook_diversity_3_of_4", `Usa ${hookTypes.size} tipos de abertura diferentes.`)
      : fail("hook_diversity_3_of_4", "Usa pelo menos 3 tipos de abertura (número, história, pergunta, contradição ou polarização)."),
  );

  // format_diversity_2_types: ≥2 formatos distintos.
  const formats = new Set(input.recentPublishedContent.map((c) => c.type));
  checks.push(
    formats.size >= 2
      ? pass("format_diversity_2_types", `Publica em ${formats.size} formatos (post/artigo/carrossel).`)
      : fail("format_diversity_2_types", "Publica em pelo menos 2 formatos (post, artigo ou carrossel)."),
  );

  // stories_used_recently: pelo menos 1 história usada nos últimos 90 dias.
  const storyUsedRecently = input.recentlyUsedStories.some(
    (s) => s.lastUsedAt && withinWindowMs(s.lastUsedAt, nowMs, NINETY_DAYS_MS),
  );
  checks.push(
    storyUsedRecently
      ? pass("stories_used_recently", "Uma história do banco foi usada recentemente.")
      : fail("stories_used_recently", "Usa uma história do teu banco no próximo post."),
  );

  // high_priority_contact_active: contacto de prioridade alta/critical com
  // interação nos últimos 60 dias.
  const highContactActive = input.activeHighPriorityContacts.some(
    (c) =>
      (c.priority === "high") &&
      c.lastInteractionAt !== null &&
      withinWindowMs(c.lastInteractionAt, nowMs, SIXTY_DAYS_MS),
  );
  checks.push(
    highContactActive
      ? pass("high_priority_contact_active", "Contacto de prioridade alta ativo nos últimos 60 dias.")
      : fail("high_priority_contact_active", "Regista uma interação recente com um contacto de prioridade alta."),
  );

  // audit_reaudit_85_90d: reauditoria ≥85 nos últimos 90 dias.
  const reauditOk = input.recentAudits.some(
    (a) => a.completenessScore >= 85 && withinWindowMs(a.createdAt, nowMs, NINETY_DAYS_MS),
  );
  checks.push(
    reauditOk
      ? pass("audit_reaudit_85_90d", "Reauditoria ≥85 nos últimos 90 dias.")
      : fail("audit_reaudit_85_90d", "Corre uma reauditoria do perfil para atingir 85 pontos."),
  );

  // ── Nível 4 ─────────────────────────────────────────────────────────
  checks.push(
    input.selfNominationSubmitted
      ? pass("self_nomination_submitted", "Formulário de auto-nomeação submetido.")
      : fail("self_nomination_submitted", "Marca o formulário de auto-nomeação como submetido."),
  );

  const passedKeys = new Set(checks.filter((c) => c.passed).map((c) => c.key));
  let currentPaceLevel: MaturityLevel = "foundation";
  for (const lvl of LEVEL_ORDER) {
    if (LEVEL_CRITERIA[lvl].every((k) => passedKeys.has(k))) currentPaceLevel = lvl;
  }

  let peakIdx = LEVEL_ORDER.indexOf(currentPaceLevel);
  if (input.previousPeakLevel) {
    const idx = LEVEL_ORDER.indexOf(input.previousPeakLevel);
    if (idx > peakIdx) peakIdx = idx;
  }
  if (input.previousSnapshots) {
    for (const snap of input.previousSnapshots) {
      const idx = LEVEL_ORDER.indexOf(snap.level);
      if (idx > peakIdx) peakIdx = idx;
    }
  }
  const peakLevelAchieved: MaturityLevel = LEVEL_ORDER[peakIdx] ?? currentPaceLevel;

  const level: MaturityLevel = isPaused || isPostPauseGrace ? peakLevelAchieved : currentPaceLevel;

  // Deteta última atividade conhecida para boas-vindas sem culpa após 14+ dias
  const activityTimestamps: number[] = [];
  if (input.lastActivityAt) {
    const t = new Date(input.lastActivityAt).getTime();
    if (Number.isFinite(t)) activityTimestamps.push(t);
  }
  for (const c of input.recentPublishedContent) {
    if (c.publishedAt) {
      const t = new Date(c.publishedAt).getTime();
      if (Number.isFinite(t)) activityTimestamps.push(t);
    }
  }
  for (const s of input.recentlyUsedStories) {
    if (s.lastUsedAt) {
      const t = new Date(s.lastUsedAt).getTime();
      if (Number.isFinite(t)) activityTimestamps.push(t);
    }
  }
  for (const ct of input.activeHighPriorityContacts) {
    if (ct.lastInteractionAt) {
      const t = new Date(ct.lastInteractionAt).getTime();
      if (Number.isFinite(t)) activityTimestamps.push(t);
    }
  }
  const latestActivityMs =
    activityTimestamps.length > 0 ? Math.max(...activityTimestamps) : null;
  const daysSinceLastActivity =
    latestActivityMs !== null
      ? Math.max(0, Math.floor((nowMs - latestActivityMs) / (24 * 60 * 60 * 1000)))
      : null;
  const needsWelcomeBack =
    daysSinceLastActivity !== null && daysSinceLastActivity >= 14 && !isPaused;

  // Métricas contínuas (KPIs não-binários, v0.3) — recolhidas dos cálculos acima.
  const bestReaudit = input.recentAudits
    .filter((a) => withinWindowMs(a.createdAt, nowMs, NINETY_DAYS_MS))
    .reduce<number | null>((best, a) => (best === null || a.completenessScore > best ? a.completenessScore : best), null);
  const metrics: MaturityMetrics = {
    auditScore: input.latestAudit?.completenessScore ?? null,
    postsPublished6Weeks: publishedInWindow,
    postsExpected6Weeks: expected,
    hookTypesCount: hookTypes.size,
    formatTypesCount: formats.size,
    hasStoriesUsedRecently: storyUsedRecently,
    highPriorityContactsActive: input.activeHighPriorityContacts.filter(
      (c) =>
        (c.priority === "high") &&
        c.lastInteractionAt !== null &&
        withinWindowMs(c.lastInteractionAt, nowMs, SIXTY_DAYS_MS),
    ).length,
    reauditScore: bestReaudit,
    selfReportedSSI: input.selfReportedSSI,
  };

  return {
    level,
    currentPaceLevel,
    peakLevelAchieved,
    isPaused,
    daysSinceLastActivity,
    needsWelcomeBack,
    checks,
    criteriaMet: checks.filter((c) => c.passed).map((c) => c.key),
    criteriaMissing: checks.filter((c) => !c.passed).map((c) => c.key),
    metrics,
  };
}

/** Ação e destino (CTA) por critério em falta — mapa fixo (V1 determinística). */
const RECOMMENDATIONS: Record<MaturityCriterionKey, { action: string; ctaHref: string }> = {
  workspace_configured: { action: "Cria e configura a tua conta.", ctaHref: "/onboarding" },
  voice_configured: { action: "Define o tom de voz e o público-alvo nas Definições.", ctaHref: "/settings" },
  audit_completeness_70: { action: "Corre uma nova auditoria do perfil para atingir 70 pontos.", ctaHref: "/dashboard" },
  cadence_met_6_weeks: { action: "Publica com regularidade nas próximas semanas (alvo por volume de conta).", ctaHref: "/calendar" },
  hook_diversity_3_of_4: { action: "Usa aberturas diferentes nos próximos posts (número, história, pergunta, contradição ou polarização).", ctaHref: "/calendar" },
  format_diversity_2_types: { action: "Publica em pelo menos 2 formatos (post, artigo ou carrossel).", ctaHref: "/calendar" },
  stories_used_recently: { action: "Usa uma história do teu banco no próximo post.", ctaHref: "/stories" },
  high_priority_contact_active: { action: "Regista uma interação recente com um contacto de prioridade alta.", ctaHref: "/contacts" },
  audit_reaudit_85_90d: { action: "Corre uma reauditoria do perfil para atingir 85 pontos.", ctaHref: "/dashboard" },
  self_nomination_submitted: { action: "Marca o formulário de auto-nomeação como submetido.", ctaHref: "/progress" },
};

/**
 * Devolve uma recomendação acionável por critério em falta.
 * V2 (com ai-gateway real): personalizar e priorizar a mensagem.
 */
export function deriveRecommendations(result: MaturityResult): MaturityRecommendation[] {
  return result.criteriaMissing.map((key) => ({
    criterionKey: key,
    action: RECOMMENDATIONS[key].action,
    ctaHref: RECOMMENDATIONS[key].ctaHref,
  }));
}
