import {
  buildRedactionRegExp,
  findUnsupportedNumbers,
  LINKEDIN_PROFILE_LIMITS,
  validateWriting,
  type KeywordProfile,
  type PersonaType,
  type Profile,
  type ProfileSectionKey,
  type ProfileSectionStatus,
  type RedactionRule,
  type SectionAuditResult,
  type Workspace,
  type WorkspaceEvidence,
} from "@ghost/domain";
import { generateWithAiBridge } from "./aiBridge";
import { refreshWorkspaceQuota } from "./authService";

export interface StudioSectionMeta {
  key: ProfileSectionKey;
  label: string;
  level: 1 | 2;
  weight: number;
  maxChars?: number;
  hint: string;
}

export const STUDIO_SECTIONS: readonly StudioSectionMeta[] = [
  {
    key: "hero",
    label: "Cabeçalho & Capa",
    level: 1,
    weight: 22,
    maxChars: LINKEDIN_PROFILE_LIMITS.headline,
    hint: "Capa, foto, nome, headline (≤220) e proposta visível nos 80 primeiros caracteres.",
  },
  {
    key: "about",
    label: "Sobre & Competências-chave",
    level: 1,
    weight: 23,
    maxChars: LINKEDIN_PROFILE_LIMITS.summary,
    hint: "Gancho forte antes do corte «ver mais», narrativa em 3 atos e prova real.",
  },
  {
    key: "services",
    label: "Serviços",
    level: 1,
    weight: 10,
    hint: "Oferta clara para decisores e consultoria estratégica.",
  },
  {
    key: "featured",
    label: "Em Destaque",
    level: 1,
    weight: 10,
    hint: "Até 3 ativos âncora (publicação, estudo de caso ou ligação).",
  },
  {
    key: "experience",
    label: "Experiência",
    level: 2,
    weight: 12,
    maxChars: LINKEDIN_PROFILE_LIMITS.experienceDescription,
    hint: "Verbo de impacto, contexto operacional e resultados ancorados.",
  },
  {
    key: "education",
    label: "Formação Académica",
    level: 2,
    weight: 4,
    hint: "Credenciais académicas relevantes para autoridade no setor.",
  },
  {
    key: "certifications",
    label: "Licenças & Certificados",
    level: 2,
    weight: 4,
    hint: "Certificações verificáveis alinhadas ao posicionamento.",
  },
  {
    key: "projects",
    label: "Projetos",
    level: 2,
    weight: 4,
    hint: "Iniciativas concretas que comprovam execução.",
  },
  {
    key: "skills",
    label: "Competências",
    level: 2,
    weight: 4,
    hint: "10+ competências alinhadas às palavras-chave prioritárias.",
  },
  {
    key: "recommendations",
    label: "Recomendações",
    level: 2,
    weight: 3,
    hint: "Prova social qualificada de pares, clientes ou chefias.",
  },
  {
    key: "languages",
    label: "Idiomas",
    level: 2,
    weight: 2,
    hint: "Idiomas com nível de proficiência.",
  },
  {
    key: "activity",
    label: "Atividade no Feed",
    level: 2,
    weight: 2,
    hint: "Coerência entre o perfil e as últimas publicações do workspace.",
  },
] as const;

export interface StudioEvaluationContext {
  redactionRules: RedactionRule[];
  evidence: WorkspaceEvidence[];
  keywordProfile: KeywordProfile | null;
  persona?: PersonaType;
  recentPostsCount?: number;
}

export interface DeterministicCheckItem {
  id: string;
  label: string;
  passed: boolean;
  blocking: boolean;
  detail: string;
}

export interface SectionDeterministicEvaluation {
  sectionKey: ProfileSectionKey;
  charCount: number;
  maxChars?: number;
  checks: DeterministicCheckItem[];
  ndaHits: string[];
  unsupportedNumbers: string[];
  matchedKeywords: string[];
  allPassed: boolean;
}

export interface StudioProposalItem {
  angle: "Executivo" | "Técnico & Evidência" | "Narrativo";
  title: string;
  text: string;
  rationale: string;
}

export interface StudioAuditResponse {
  result: SectionAuditResult;
  source: "ai" | "deterministic";
}

export interface StudioProposalsResponse {
  proposals: StudioProposalItem[];
  source: "ai" | "deterministic";
  runId: string;
}

export function getSectionMeta(sectionKey: ProfileSectionKey): StudioSectionMeta {
  return STUDIO_SECTIONS.find((s) => s.key === sectionKey) ?? STUDIO_SECTIONS[0]!;
}

/**
 * Extrai o texto canónico de cada secção para visualização, hashing,
 * auditoria e cópia direta (1 clique) para o LinkedIn.
 */
export function extractSectionText(
  sectionKey: ProfileSectionKey,
  profile: Profile,
  recentPostsTitles: string[] = [],
): string {
  const s = profile.studioData ?? {};
  switch (sectionKey) {
    case "hero":
      return [
        s.bannerHeadline?.trim() ? `Capa: ${s.bannerHeadline.trim()}` : "",
        profile.headline?.trim() ?? "",
        [profile.industry, profile.location].filter(Boolean).join(" · "),
        s.ctaLabel?.trim() && s.ctaUrl?.trim() ? `${s.ctaLabel.trim()}: ${s.ctaUrl.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    case "about":
      return profile.summary?.trim() ?? "";
    case "services":
      return (s.services ?? [])
        .map((item) => (item.description ? `${item.title}: ${item.description}` : item.title))
        .join("\n");
    case "featured":
      return (s.featured ?? [])
        .map((item) =>
          [item.title, item.description, item.url].filter(Boolean).join(" — "),
        )
        .join("\n");
    case "experience":
      return profile.experience
        .map((exp) =>
          [
            `${exp.title} · ${exp.company}`,
            `${exp.startDate} – ${exp.isCurrent || !exp.endDate ? "Atual" : exp.endDate}`,
            exp.description ?? "",
          ]
            .filter(Boolean)
            .join("\n"),
        )
        .join("\n\n");
    case "education":
      return (s.education ?? [])
        .map((ed) =>
          [
            ed.school,
            [ed.degree, ed.fieldOfStudy].filter(Boolean).join(" · "),
            ed.description ?? "",
          ]
            .filter(Boolean)
            .join("\n"),
        )
        .join("\n\n");
    case "certifications":
      return (s.certifications ?? [])
        .map((c) => `${c.name} (${c.issuer}${c.issueDate ? `, ${c.issueDate}` : ""})`)
        .join("\n");
    case "projects":
      return (s.projects ?? [])
        .map((p) => [p.name, p.description ?? "", p.url ?? ""].filter(Boolean).join("\n"))
        .join("\n\n");
    case "skills":
      return profile.skills.join(", ");
    case "recommendations":
      return (s.recommendations ?? [])
        .map((r) => `${r.authorName}: ${r.text}`)
        .join("\n\n");
    case "languages": {
      const detailed = s.languagesDetailed ?? [];
      if (detailed.length > 0) {
        return detailed.map((l) => `${l.name} (${l.proficiency})`).join("\n");
      }
      return profile.languages.join(", ");
    }
    case "activity":
      return recentPostsTitles.join("\n");
  }
}

/** Hash determinístico FNV-1a para detetar edições após aprovação/aplicação. */
export function hashSectionContent(
  sectionKey: ProfileSectionKey,
  profile: Profile,
): string {
  const raw =
    sectionKey === "hero"
      ? JSON.stringify({
          fullName: profile.fullName,
          headline: profile.headline ?? "",
          industry: profile.industry ?? "",
          location: profile.location ?? "",
          photoUrl: profile.photoUrl ?? "",
          bannerUrl: profile.studioData?.bannerUrl ?? "",
          bannerHeadline: profile.studioData?.bannerHeadline ?? "",
          ctaLabel: profile.studioData?.ctaLabel ?? "",
          ctaUrl: profile.studioData?.ctaUrl ?? "",
        })
      : sectionKey === "about"
        ? JSON.stringify({
            summary: profile.summary ?? "",
            topSkills: profile.studioData?.topSkills ?? [],
          })
        : extractSectionText(sectionKey, profile);

  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a_${(hash >>> 0).toString(16)}`;
}

export function resolveSectionStatus(
  sectionKey: ProfileSectionKey,
  profile: Profile,
  recentPostsCount = 0,
): ProfileSectionStatus {
  const saved = profile.studioData?.sectionStates?.[sectionKey];
  const text = extractSectionText(sectionKey, profile);
  const hasContent =
    sectionKey === "activity"
      ? recentPostsCount > 0
      : sectionKey === "hero"
        ? Boolean(profile.headline?.trim() || profile.studioData?.bannerHeadline?.trim())
        : text.trim().length > 0;

  if (!hasContent) return "empty";
  if (!saved) return "draft";

  if (
    (saved.status === "ai_approved" || saved.status === "applied_linkedin") &&
    saved.contentHash &&
    saved.contentHash !== hashSectionContent(sectionKey, profile)
  ) {
    return "locally_modified";
  }

  return saved.status;
}

export function findNdaHitsInText(text: string, rules: RedactionRule[]): string[] {
  if (!text.trim()) return [];
  const hits: string[] = [];
  for (const rule of rules) {
    if (rule.isActive === false) continue;
    const re = buildRedactionRegExp(rule.forbiddenTerm, false);
    if (re && re.test(text)) {
      hits.push(rule.forbiddenTerm);
    }
  }
  return hits;
}

/**
 * Avaliação determinística local (0 créditos, instantânea) para qualquer
 * secção do Estúdio de Perfil.
 */
export function evaluateSectionDeterministic(
  sectionKey: ProfileSectionKey,
  profile: Profile,
  ctx: StudioEvaluationContext,
): SectionDeterministicEvaluation {
  const meta = getSectionMeta(sectionKey);
  const text =
    sectionKey === "hero"
      ? (profile.headline ?? "")
      : extractSectionText(sectionKey, profile);
  const fullInspectionText = extractSectionText(sectionKey, profile);

  const checks: DeterministicCheckItem[] = [];
  const ndaHits = findNdaHitsInText(fullInspectionText, ctx.redactionRules);
  const unsupportedNumbers = findUnsupportedNumbers(fullInspectionText, ctx.evidence);

  const allKeywords = [
    ...(ctx.keywordProfile?.priorityKeywords ?? []),
    ...(ctx.keywordProfile?.differentiationKeywords ?? []),
  ]
    .map((k) => k.trim())
    .filter(Boolean);

  const lowerFull = fullInspectionText.toLowerCase();
  const matchedKeywords = allKeywords.filter((k) => lowerFull.includes(k.toLowerCase()));

  // 1. Escudo NDA
  checks.push({
    id: "nda",
    label: "Escudo NDA",
    passed: ndaHits.length === 0,
    blocking: true,
    detail:
      ndaHits.length === 0
        ? "Zero termos confidenciais detetados."
        : `Termos confidenciais detetados: ${ndaHits.join(", ")}.`,
  });

  // 2. Evidence Gate (métricas reais ancoradas)
  checks.push({
    id: "evidence",
    label: "Banco de Evidências",
    passed: unsupportedNumbers.length === 0,
    blocking: false,
    detail:
      unsupportedNumbers.length === 0
        ? "Todas as métricas estão ancoradas."
        : `Métricas sem fonte registada: ${unsupportedNumbers.join(", ")}.`,
  });

  // 3. Regras de escrita / anti-clichê
  const writingViolations =
    sectionKey === "skills" || sectionKey === "languages" || sectionKey === "activity"
      ? []
      : validateWriting(fullInspectionText, "post").filter((v) => v.blocking);
  checks.push({
    id: "writing",
    label: "Estilo editorial",
    passed: writingViolations.length === 0,
    blocking: false,
    detail:
      writingViolations.length === 0
        ? "Sem palavras banidas nem clichês artificiais."
        : writingViolations.map((v) => v.message).slice(0, 2).join("; "),
  });

  // 4. Regras específicas por secção (limites reais do LinkedIn e cortes de leitura)
  if (sectionKey === "hero") {
    const headline = (profile.headline ?? "").trim();
    const withinLimit = headline.length > 0 && headline.length <= LINKEDIN_PROFILE_LIMITS.headline;
    checks.push({
      id: "linkedin_limit",
      label: "Limite LinkedIn (220 caracteres)",
      passed: withinLimit,
      blocking: true,
      detail:
        headline.length === 0
          ? "Define uma headline clara com função, nicho e valor."
          : withinLimit
            ? `${headline.length}/${LINKEDIN_PROFILE_LIMITS.headline} caracteres.`
            : `Excede o limite real do LinkedIn (${headline.length}/${LINKEDIN_PROFILE_LIMITS.headline}).`,
    });

    const first80 = headline.slice(0, LINKEDIN_PROFILE_LIMITS.headlineFeedCutoff).toLowerCase();
    const hasEarlyKeyword =
      allKeywords.length === 0 || allKeywords.some((k) => first80.includes(k.toLowerCase()));
    checks.push({
      id: "feed_cutoff",
      label: "Visibilidade no feed (80 caracteres)",
      passed: headline.length >= 25 && hasEarlyKeyword,
      blocking: false,
      detail:
        headline.length < 25
          ? "Headline demasiado curta para comunicar autoridade."
          : hasEarlyKeyword
            ? "Proposta e palavra-chave visíveis antes do corte dos comentários."
            : "Move uma palavra-chave prioritária para os primeiros 80 caracteres.",
    });
  } else if (sectionKey === "about") {
    const summary = (profile.summary ?? "").trim();
    const withinLimit = summary.length >= 120 && summary.length <= LINKEDIN_PROFILE_LIMITS.summary;
    checks.push({
      id: "linkedin_limit",
      label: "Limite e densidade do Sobre",
      passed: withinLimit,
      blocking: summary.length > LINKEDIN_PROFILE_LIMITS.summary,
      detail:
        summary.length === 0
          ? "Escreve o Sobre em 1.ª pessoa com contexto, método e convite claro."
          : summary.length > LINKEDIN_PROFILE_LIMITS.summary
            ? `Excede os ${LINKEDIN_PROFILE_LIMITS.summary} caracteres do LinkedIn (${summary.length}).`
            : summary.length < 120
              ? "Texto curto: desenvolve contexto, resultado e chamada à ação."
              : `${summary.length}/${LINKEDIN_PROFILE_LIMITS.summary} caracteres.`,
    });

    const beforeFold = summary.slice(0, LINKEDIN_PROFILE_LIMITS.summaryFoldMobile).trim();
    const hasStrongOpening = beforeFold.length >= 80;
    checks.push({
      id: "fold_hook",
      label: "Gancho antes do «ver mais»",
      passed: hasStrongOpening,
      blocking: false,
      detail: hasStrongOpening
        ? "As primeiras 2–3 linhas preenchem a dobra inicial."
        : "Abre com uma tese ou impacto forte nos primeiros 210 caracteres.",
    });
  } else if (sectionKey === "experience") {
    const tooLong = profile.experience.some(
      (e) => (e.description ?? "").length > LINKEDIN_PROFILE_LIMITS.experienceDescription,
    );
    const hasDescribed = profile.experience.some((e) => (e.description ?? "").trim().length >= 50);
    checks.push({
      id: "experience_depth",
      label: "Experiência com impacto",
      passed: hasDescribed && !tooLong,
      blocking: tooLong,
      detail: tooLong
        ? `Uma ou mais descrições ultrapassam ${LINKEDIN_PROFILE_LIMITS.experienceDescription} caracteres.`
        : hasDescribed
          ? `${profile.experience.length} cargo(s) documentado(s).`
          : "Adiciona descrições concretas de responsabilidades e resultados.",
    });
  } else if (sectionKey === "skills") {
    checks.push({
      id: "skills_count",
      label: "Cobertura de competências",
      passed: profile.skills.length >= 10,
      blocking: false,
      detail:
        profile.skills.length >= 10
          ? `${profile.skills.length} competências registadas.`
          : `Tens ${profile.skills.length}/10 competências recomendadas.`,
    });
  }

  // 5. Keywords quando aplicável
  if (
    allKeywords.length > 0 &&
    (sectionKey === "hero" || sectionKey === "about" || sectionKey === "skills")
  ) {
    checks.push({
      id: "keywords",
      label: "Palavras-chave do posicionamento",
      passed: matchedKeywords.length >= 1,
      blocking: false,
      detail:
        matchedKeywords.length >= 1
          ? `Presentes: ${matchedKeywords.slice(0, 4).join(", ")}.`
          : "Nenhuma palavra-chave prioritária encontrada nesta secção.",
    });
  }

  const charCount =
    sectionKey === "experience"
      ? profile.experience.reduce((acc, e) => acc + (e.description?.length ?? 0), 0)
      : text.length;

  return {
    sectionKey,
    charCount,
    maxChars: meta.maxChars,
    checks,
    ndaHits,
    unsupportedNumbers,
    matchedKeywords,
    allPassed: checks.every((c) => c.passed),
  };
}

export interface StudioGlobalScore {
  totalScore: number;
  rawScore: number;
  endowedFloorApplied: boolean;
  coreApprovedCount: number;
  coreTotal: number;
  totalApprovedCount: number;
  totalSections: number;
}

/**
 * Calcula a pontuação global (65% Nível 1 Core + 35% Nível 2 Autoridade)
 * com Progresso Concedido (mínimo 25% se já houve importação ou onboarding).
 */
export function computeStudioScore(
  profile: Profile,
  ctx: StudioEvaluationContext,
): StudioGlobalScore {
  let weighted = 0;
  let coreApprovedCount = 0;
  let coreTotal = 0;
  let totalApprovedCount = 0;

  for (const meta of STUDIO_SECTIONS) {
    if (meta.level === 1) coreTotal += 1;
    const status = resolveSectionStatus(meta.key, profile, ctx.recentPostsCount ?? 0);
    const savedScore = profile.studioData?.sectionStates?.[meta.key]?.score;

    let ratio = 0;
    if (status === "ai_approved" || status === "applied_linkedin") {
      ratio = savedScore !== undefined ? Math.max(0.85, savedScore / 100) : 1;
      totalApprovedCount += 1;
      if (meta.level === 1) coreApprovedCount += 1;
    } else if (status === "locally_modified") {
      ratio = 0.7;
    } else if (status === "needs_changes") {
      ratio = savedScore !== undefined ? Math.max(0.35, savedScore / 100) : 0.45;
    } else if (status === "draft") {
      const det = evaluateSectionDeterministic(meta.key, profile, ctx);
      const passedCount = det.checks.filter((c) => c.passed).length;
      ratio = det.checks.length > 0 ? 0.35 + 0.35 * (passedCount / det.checks.length) : 0.4;
    } else if (meta.key === "activity" && (ctx.recentPostsCount ?? 0) > 0) {
      ratio = 0.85;
    }

    weighted += meta.weight * ratio;
  }

  const rawScore = Math.min(100, Math.round(weighted));
  const hasSeed =
    profile.profileDataSource === "csv_import" ||
    Boolean(profile.headline?.trim()) ||
    Boolean(profile.summary?.trim());
  const endowedFloorApplied = hasSeed && rawScore < 25;
  const totalScore = endowedFloorApplied ? 25 : rawScore;

  return {
    totalScore,
    rawScore,
    endowedFloorApplied,
    coreApprovedCount,
    coreTotal,
    totalApprovedCount,
    totalSections: STUDIO_SECTIONS.length,
  };
}

function buildProfileSnapshotSummary(profile: Profile): string {
  return [
    `Nome: ${profile.fullName}`,
    profile.headline ? `Headline: ${profile.headline}` : "",
    profile.industry ? `Setor: ${profile.industry}` : "",
    profile.location ? `Localização: ${profile.location}` : "",
    profile.skills.length > 0 ? `Competências: ${profile.skills.slice(0, 10).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function buildDeterministicAuditFallback(
  sectionKey: ProfileSectionKey,
  profile: Profile,
  det: SectionDeterministicEvaluation,
): SectionAuditResult {
  const passed = det.checks.filter((c) => c.passed);
  const failed = det.checks.filter((c) => !c.passed);
  const ratio = det.checks.length > 0 ? passed.length / det.checks.length : 0.5;
  const isEmpty = extractSectionText(sectionKey, profile).trim().length === 0;
  const score = isEmpty ? 15 : Math.round(40 + ratio * 55);

  return {
    score,
    verdict: !isEmpty && failed.length === 0 ? "approved" : "needs_changes",
    summary: isEmpty
      ? "Secção ainda por preencher. Adiciona conteúdo base antes da auditoria final."
      : failed.length === 0
        ? "Secção consistente nos limites do LinkedIn, sem falhas de confidencialidade ou estilo."
        : `Detetados ${failed.length} ponto(s) de melhoria antes de aprovar para o LinkedIn.`,
    criteria: det.checks.slice(0, 4).map((c) => ({
      criterion: c.label,
      score: c.passed ? 92 : 48,
      feedback: c.detail,
    })),
    issues: failed.slice(0, 3).map((c) => ({
      problem: c.label,
      why: c.detail,
      fix:
        c.id === "evidence"
          ? "Ancora cada número no Banco de Evidências ou remove valores sem fonte."
          : c.id === "nda"
            ? "Substitui o termo confidencial pela regra segura do Escudo NDA."
            : "Ajusta o texto diretamente no espelho do perfil e volta a validar.",
    })),
    strengths: passed.slice(0, 3).map((c) => `${c.label}: ${c.detail}`),
    aiRunId: null,
    auditedAt: new Date().toISOString(),
  };
}

function buildDeterministicProposalsFallback(
  sectionKey: ProfileSectionKey,
  profile: Profile,
  ctx: StudioEvaluationContext,
): StudioProposalItem[] {
  const kw = ctx.keywordProfile?.priorityKeywords.slice(0, 2).join(" & ") || "Liderança & Execução";
  const industry = profile.industry?.trim() || "Operações e Estratégia";

  if (sectionKey === "hero") {
    return [
      {
        angle: "Executivo",
        title: "Posicionamento direto com foco em decisão",
        text: `${profile.headline?.split("|")[0]?.trim() || "Líder Executivo"} | ${kw} em ${industry}`,
        rationale: "Coloca cargo e palavras-chave prioritárias nos primeiros 80 caracteres visíveis no feed.",
      },
      {
        angle: "Técnico & Evidência",
        title: "Autoridade operacional com nicho explícito",
        text: `Especialista em ${kw} para ${industry} · Estruturas previsíveis e governação de risco`,
        rationale: "Destaca especialidade prática sem recorrer a clichês promocionais.",
      },
      {
        angle: "Narrativo",
        title: "Proposta orientada ao problema que resolves",
        text: `Ajudo equipas de ${industry} a transformar ${kw} em vantagem competitiva sustentável`,
        rationale: "Comunica diretamente a transformação entregue a decisores e pares.",
      },
    ];
  }

  const baseSummary =
    profile.summary?.trim() ||
    `Trabalho na interseção entre ${kw} e ${industry}, alinhando estratégia com execução no terreno.`;

  return [
    {
      angle: "Executivo",
      title: "Abertura de tese forte antes do «ver mais»",
      text: `Decisões críticas em ${industry} raramente falham por falta de plano; falham por desalinhamento na execução.\n\n${baseSummary}\n\nSe trabalhas em ${kw}, envia mensagem direta para trocarmos notas práticas.`,
      rationale: "Garante gancho de leitura antes do corte aos 210–265 caracteres e termina com CTA direto.",
    },
    {
      angle: "Técnico & Evidência",
      title: "Estrutura em 3 atos com foco em método",
      text: `O meu trabalho foca-se em tornar operações de ${industry} mais previsíveis e auditáveis.\n\nAtuo sobretudo em ${kw}, combinando governança clara com processos que funcionam sob pressão.\n\nDisponível para dialogar com líderes que enfrentam desafios semelhantes.`,
      rationale: "Organiza contexto, método e convite de contacto dentro do limite de 2600 caracteres.",
    },
    {
      angle: "Narrativo",
      title: "Primeira pessoa próxima e autêntica",
      text: `Ao longo da minha trajetória em ${industry}, aprendi que consistência vale mais do que urgência.\n\nHoje dedico-me a ${kw}, apoiando equipas a tomar decisões mais claras.\n\nConecta-te comigo se este tema também faz parte do teu dia a dia.`,
      rationale: "Reforça voz autoral humana alinhada ao estilo editorial.",
    },
  ];
}

export async function runSectionAiAudit(
  workspace: Workspace,
  profile: Profile,
  sectionKey: ProfileSectionKey,
  ctx: StudioEvaluationContext,
  accessToken?: string,
): Promise<StudioAuditResponse> {
  const meta = getSectionMeta(sectionKey);
  const det = evaluateSectionDeterministic(sectionKey, profile, ctx);
  const sectionContent = extractSectionText(sectionKey, profile);

  if (!accessToken) {
    return {
      result: buildDeterministicAuditFallback(sectionKey, profile, det),
      source: "deterministic",
    };
  }

  const deterministicChecksText = det.checks
    .map((c) => `- [${c.passed ? "OK" : "FALHA"}] ${c.label}: ${c.detail}`)
    .join("\n");

  const res = await generateWithAiBridge({
    accessToken,
    workspaceId: workspace.id,
    operation: "audit_profile_section",
    variables: {
      sectionKey,
      sectionLabel: meta.label,
      sectionContent: sectionContent || "(secção vazia)",
      deterministicChecks: deterministicChecksText,
      profileSnapshot: buildProfileSnapshotSummary(profile),
    },
    idempotencyKey: crypto.randomUUID(),
  });

  if (res.status !== "ok") {
    return {
      result: buildDeterministicAuditFallback(sectionKey, profile, det),
      source: "deterministic",
    };
  }

  void refreshWorkspaceQuota(workspace.id);
  const parsed = extractJsonObject(res.text);
  if (!parsed || typeof parsed.score !== "number") {
    return {
      result: {
        ...buildDeterministicAuditFallback(sectionKey, profile, det),
        aiRunId: res.runId,
      },
      source: "ai",
    };
  }

  const criteriaRaw = Array.isArray(parsed.criteria) ? parsed.criteria : [];
  const issuesRaw = Array.isArray(parsed.issues) ? parsed.issues : [];
  const strengthsRaw = Array.isArray(parsed.strengths) ? parsed.strengths : [];

  return {
    source: "ai",
    result: {
      score: Math.max(0, Math.min(100, Math.round(parsed.score))),
      verdict: parsed.verdict === "approved" && det.ndaHits.length === 0 ? "approved" : "needs_changes",
      summary: typeof parsed.summary === "string" ? parsed.summary : "Auditoria concluída.",
      criteria: criteriaRaw
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
        .slice(0, 4)
        .map((c) => ({
          criterion: String(c.criterion ?? "Critério"),
          score: typeof c.score === "number" ? Math.max(0, Math.min(100, Math.round(c.score))) : 70,
          feedback: String(c.feedback ?? ""),
        })),
      issues: issuesRaw
        .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object"))
        .slice(0, 3)
        .map((i) => ({
          problem: String(i.problem ?? "Ajuste recomendado"),
          why: String(i.why ?? ""),
          fix: String(i.fix ?? ""),
        })),
      strengths: strengthsRaw
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .slice(0, 3),
      aiRunId: res.runId,
      auditedAt: new Date().toISOString(),
    },
  };
}

export async function generateSectionProposals(
  workspace: Workspace,
  profile: Profile,
  sectionKey: ProfileSectionKey,
  ctx: StudioEvaluationContext,
  accessToken?: string,
): Promise<StudioProposalsResponse> {
  const meta = getSectionMeta(sectionKey);
  const det = evaluateSectionDeterministic(sectionKey, profile, ctx);
  const sectionContent = extractSectionText(sectionKey, profile);

  if (!accessToken) {
    return {
      proposals: buildDeterministicProposalsFallback(sectionKey, profile, ctx),
      source: "deterministic",
      runId: `offline-${Date.now()}`,
    };
  }

  const deterministicChecksText = det.checks
    .map((c) => `- [${c.passed ? "OK" : "FALHA"}] ${c.label}: ${c.detail}`)
    .join("\n");

  const res = await generateWithAiBridge({
    accessToken,
    workspaceId: workspace.id,
    operation: "generate_section_proposals",
    variables: {
      sectionKey,
      sectionLabel: meta.label,
      sectionContent: sectionContent || "(secção vazia)",
      deterministicChecks: deterministicChecksText,
      profileSnapshot: buildProfileSnapshotSummary(profile),
    },
    idempotencyKey: crypto.randomUUID(),
  });

  if (res.status !== "ok") {
    return {
      proposals: buildDeterministicProposalsFallback(sectionKey, profile, ctx),
      source: "deterministic",
      runId: `offline-${Date.now()}`,
    };
  }

  void refreshWorkspaceQuota(workspace.id);
  const parsed = extractJsonObject(res.text);
  const list = parsed && Array.isArray(parsed.proposals) ? parsed.proposals : [];
  if (list.length === 0) {
    return {
      proposals: buildDeterministicProposalsFallback(sectionKey, profile, ctx),
      source: "deterministic",
      runId: res.runId,
    };
  }

  const normalized: StudioProposalItem[] = list
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
    .slice(0, 3)
    .map((p, idx) => {
      const defaultAngles: StudioProposalItem["angle"][] = [
        "Executivo",
        "Técnico & Evidência",
        "Narrativo",
      ];
      const angle =
        p.angle === "Executivo" || p.angle === "Técnico & Evidência" || p.angle === "Narrativo"
          ? p.angle
          : defaultAngles[idx] ?? "Executivo";
      return {
        angle,
        title: String(p.title ?? `Proposta ${idx + 1}`),
        text: String(p.text ?? ""),
        rationale: String(p.rationale ?? ""),
      };
    })
    .filter((p) => p.text.trim().length > 0);

  return {
    proposals:
      normalized.length > 0
        ? normalized
        : buildDeterministicProposalsFallback(sectionKey, profile, ctx),
    source: normalized.length > 0 ? "ai" : "deterministic",
    runId: res.runId,
  };
}

/**
 * Gera um Dossiê de Atualização do Perfil LinkedIn em Markdown com checklist
 * ordenada e textos prontos a copiar.
 */
export function buildProfileUpdateDossierMarkdown(profile: Profile): string {
  const lines: string[] = [
    `# Dossiê de Atualização LinkedIn — ${profile.fullName}`,
    "",
    `Atualizado em: ${new Date().toISOString().slice(0, 10)}`,
    "",
    "## Checklist de Aplicação Manual (Zero Scraping)",
    "",
  ];

  for (const meta of STUDIO_SECTIONS) {
    const status = resolveSectionStatus(meta.key, profile);
    const mark = status === "applied_linkedin" ? "[x]" : "[ ]";
    lines.push(`- ${mark} **${meta.label}** (${status})`);
  }

  lines.push("", "---", "");

  for (const meta of STUDIO_SECTIONS) {
    const text = extractSectionText(meta.key, profile);
    if (!text.trim()) continue;
    lines.push(`## ${meta.label}`, "", text, "");
  }

  return lines.join("\n");
}
