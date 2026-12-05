import { Fragment, useEffect, useMemo, useState } from "react";
import { buildAvatarCandidates } from "../../lib/avatarFallback";
import {
  Award,
  BadgeCheck,
  BookOpen,
  Briefcase,
  FolderGit2,
  Globe,
  GraduationCap,
  Layers,
  MessageSquareQuote,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  LINKEDIN_PROFILE_LIMITS,
  type ContentItem,
  type ExperienceItem,
  type Profile,
  type ProfileCertificationItem,
  type ProfileEducationItem,
  type ProfileFeaturedItem,
  type ProfileLanguageDetail,
  type ProfileProjectItem,
  type ProfileRecommendationItem,
  type ProfileSectionKey,
  type ProfileSectionStatus,
  type ProfileServiceItem,
  type RedactionRule,
  type WorkspaceEvidence,
} from "@ghost/domain";
import {
  findNdaHitsInText,
  resolveSectionStatus,
  STUDIO_SECTIONS,
} from "../../lib/profileStudioAudit";
import { findUnsupportedNumbers } from "@ghost/domain";

const STATUS_BADGE: Record<ProfileSectionStatus, { label: string; cls: string }> = {
  empty: {
    label: "Por preencher",
    cls: "border-outline-variant bg-surface-container-low text-on-surface-variant",
  },
  draft: {
    label: "Em ensaio",
    cls: "border-outline-variant bg-surface text-on-surface",
  },
  needs_changes: {
    label: "Requer ajustes",
    cls: "border-warning/40 bg-warning/10 text-warning",
  },
  ai_approved: {
    label: "Aprovada pela IA",
    cls: "border-success/40 bg-success/10 text-success",
  },
  applied_linkedin: {
    label: "Aplicada no LinkedIn",
    cls: "border-primary/40 bg-primary/10 text-primary",
  },
  locally_modified: {
    label: "Alterada localmente",
    cls: "border-warning/40 bg-warning/10 text-warning",
  },
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GP";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function XrayHighlight({
  text,
  rules,
  evidence,
  enabled,
}: {
  text: string;
  rules: RedactionRule[];
  evidence: WorkspaceEvidence[];
  enabled: boolean;
}) {
  if (!enabled || !text) return <>{text}</>;
  const ndaHits = findNdaHitsInText(text, rules);
  const unsupported = findUnsupportedNumbers(text, evidence);
  const tokens = [...ndaHits, ...unsupported].filter(Boolean);
  if (tokens.length === 0) return <>{text}</>;

  const escaped = tokens
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .sort((a, b) => b.length - a.length);
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(re);

  return (
    <>
      {parts.map((part, idx) => {
        const isNda = ndaHits.some((h) => h.toLowerCase() === part.toLowerCase());
        const isUnsupported =
          !isNda && unsupported.some((u) => part.toLowerCase().includes(u.toLowerCase()));
        if (isNda) {
          return (
            <mark
              key={idx}
              className="rounded-xs bg-error/20 px-1 text-error underline decoration-error"
              title="Termo protegido pelo Escudo NDA"
            >
              {part}
            </mark>
          );
        }
        if (isUnsupported) {
          return (
            <mark
              key={idx}
              className="rounded-xs bg-warning/20 px-1 text-warning underline decoration-warning"
              title="Métrica sem fonte no Banco de Evidências"
            >
              {part}
            </mark>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </>
  );
}

export interface LinkedInMirrorProps {
  profile: Profile;
  fallbackAvatarUrl?: string;
  selectedSection: ProfileSectionKey;
  onSelectSection: (section: ProfileSectionKey) => void;
  onChangeProfile: (updater: (prev: Profile) => Profile) => void;
  previewMode: "desktop" | "mobile";
  xrayEnabled: boolean;
  canManageSettings: boolean;
  redactionRules: RedactionRule[];
  evidence: WorkspaceEvidence[];
  recentPosts: ContentItem[];
  onTransformToStory: (seed: { title: string; context: string; fact: string }) => Promise<void>;
}

/**
 * Espelho visual fiel à anatomia de leitura do LinkedIn em modo Operate
 * (Editorial Instrument), sem ruído publicitário nem recomendações de terceiros.
 */
export default function LinkedInMirror({
  profile,
  fallbackAvatarUrl,
  selectedSection,
  onSelectSection,
  onChangeProfile,
  previewMode,
  xrayEnabled,
  canManageSettings,
  redactionRules,
  evidence,
  recentPosts,
  onTransformToStory,
}: LinkedInMirrorProps) {
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [unlockedEmptySections, setUnlockedEmptySections] = useState<ProfileSectionKey[]>([]);
  const [newSkillInput, setNewSkillInput] = useState("");
  const [newTopSkillInput, setNewTopSkillInput] = useState("");
  const [avatarIdx, setAvatarIdx] = useState(0);
  const [bannerError, setBannerError] = useState(false);

  const studio = profile.studioData ?? {};
  const avatarCandidates = useMemo(
    () => buildAvatarCandidates(profile.photoUrl, fallbackAvatarUrl),
    [profile.photoUrl, fallbackAvatarUrl],
  );
  const avatarCandidatesKey = avatarCandidates.join("|");
  useEffect(() => {
    setAvatarIdx(0);
  }, [avatarCandidatesKey]);
  useEffect(() => {
    setBannerError(false);
  }, [studio.bannerUrl]);
  const activeAvatarUrl = avatarCandidates[avatarIdx] ?? null;
  const foldLimit =
    previewMode === "mobile"
      ? LINKEDIN_PROFILE_LIMITS.summaryFoldMobile
      : LINKEDIN_PROFILE_LIMITS.summaryFoldDesktop;

  const updateStudio = (patch: Partial<NonNullable<Profile["studioData"]>>) => {
    onChangeProfile((prev) => ({
      ...prev,
      studioData: {
        ...(prev.studioData ?? {}),
        ...patch,
      },
    }));
  };

  const sectionCardClass = (key: ProfileSectionKey) =>
    `rounded-lg border bg-surface transition-colors motion-reduce:transition-none ${
      selectedSection === key
        ? "border-primary ring-1 ring-primary/30"
        : "border-outline-variant hover:border-outline"
    }`;

  const renderSectionHeader = (
    key: ProfileSectionKey,
    title: string,
    icon?: React.ReactNode,
  ) => {
    const status = resolveSectionStatus(key, profile, recentPosts.length);
    const badge = STATUS_BADGE[status];
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-5 py-3">
        <button
          type="button"
          onClick={() => onSelectSection(key)}
          className="flex items-center gap-2 text-left font-serif text-lg font-medium text-on-surface hover:text-primary"
        >
          {icon}
          <span>{title}</span>
        </button>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${badge.cls}`}
          >
            {badge.label}
          </span>
          <button
            type="button"
            onClick={() => onSelectSection(key)}
            className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors motion-reduce:transition-none ${
              selectedSection === key
                ? "bg-primary/10 text-primary"
                : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
            }`}
          >
            {selectedSection === key ? "Em inspeção" : "Auditar"}
          </button>
        </div>
      </div>
    );
  };

  const headlineLen = (profile.headline ?? "").length;
  const summaryText = profile.summary ?? "";
  const summaryBeforeFold = summaryText.slice(0, foldLimit);
  const summaryAfterFold = summaryText.slice(foldLimit);
  const topSkills = studio.topSkills ?? [];
  const services = studio.services ?? [];
  const featured = studio.featured ?? [];
  const education = studio.education ?? [];
  const certifications = studio.certifications ?? [];
  const projects = studio.projects ?? [];
  const recommendations = studio.recommendations ?? [];
  const languagesDetailed =
    studio.languagesDetailed && studio.languagesDetailed.length > 0
      ? studio.languagesDetailed
      : profile.languages.map((name) => ({ name, proficiency: "Profissional" }));

  const isLevel2Visible = (key: ProfileSectionKey): boolean => {
    if (selectedSection === key || unlockedEmptySections.includes(key)) return true;
    switch (key) {
      case "activity":
        return recentPosts.length > 0;
      case "experience":
        return profile.experience.length > 0;
      case "education":
        return education.length > 0;
      case "certifications":
        return certifications.length > 0;
      case "projects":
        return projects.length > 0;
      case "skills":
        return profile.skills.length > 0;
      case "recommendations":
        return recommendations.length > 0;
      case "languages":
        return languagesDetailed.length > 0;
      default:
        return true;
    }
  };

  const hiddenLevel2Sections = STUDIO_SECTIONS.filter(
    (s) => s.level === 2 && !isLevel2Visible(s.key),
  );

  const handleBannerFile = (file: File | undefined) => {
    if (!file || !canManageSettings) return;
    if (file.size > 150 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateStudio({ bannerUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const addExperience = () => {
    const next: ExperienceItem = {
      title: "",
      company: "",
      location: profile.location ?? "",
      startDate: "2024-01",
      endDate: "",
      description: "",
      isCurrent: true,
    };
    onChangeProfile((prev) => ({ ...prev, experience: [next, ...prev.experience] }));
    onSelectSection("experience");
  };

  const addService = () => {
    const next: ProfileServiceItem = { title: "", description: "" };
    updateStudio({ services: [...services, next] });
    onSelectSection("services");
  };

  const addFeatured = () => {
    const next: ProfileFeaturedItem = {
      id: crypto.randomUUID(),
      kind: "link",
      title: "",
      description: "",
      url: "",
    };
    updateStudio({ featured: [...featured, next] });
    onSelectSection("featured");
  };

  const addEducation = () => {
    const next: ProfileEducationItem = { school: "", degree: "", startDate: "", endDate: "" };
    updateStudio({ education: [...education, next] });
    onSelectSection("education");
  };

  const addCertification = () => {
    const next: ProfileCertificationItem = { name: "", issuer: "", issueDate: "" };
    updateStudio({ certifications: [...certifications, next] });
    onSelectSection("certifications");
  };

  const addProject = () => {
    const next: ProfileProjectItem = { name: "", description: "", startDate: "" };
    updateStudio({ projects: [...projects, next] });
    onSelectSection("projects");
  };

  const addRecommendation = () => {
    const next: ProfileRecommendationItem = {
      authorName: "",
      authorHeadline: "",
      direction: "received",
      text: "",
    };
    updateStudio({ recommendations: [...recommendations, next] });
    onSelectSection("recommendations");
  };

  const addLanguage = () => {
    const next: ProfileLanguageDetail = { name: "", proficiency: "Profissional" };
    const updated = [...languagesDetailed, next];
    onChangeProfile((prev) => ({
      ...prev,
      languages: updated.map((l) => l.name).filter(Boolean),
      studioData: { ...(prev.studioData ?? {}), languagesDetailed: updated },
    }));
    onSelectSection("languages");
  };

  const revealSection = (key: ProfileSectionKey) => {
    setUnlockedEmptySections((prev) => (prev.includes(key) ? prev : [...prev, key]));
    onSelectSection(key);
    setAddMenuOpen(false);
    if (key === "experience" && profile.experience.length === 0) addExperience();
    else if (key === "education" && education.length === 0) addEducation();
    else if (key === "certifications" && certifications.length === 0) addCertification();
    else if (key === "projects" && projects.length === 0) addProject();
    else if (key === "recommendations" && recommendations.length === 0) addRecommendation();
    else if (key === "languages" && languagesDetailed.length === 0) addLanguage();
  };

  return (
    <div
      data-testid="linkedin-mirror"
      className={`mx-auto space-y-5 transition-colors motion-reduce:transition-none ${
        previewMode === "mobile" ? "max-w-[400px]" : "w-full"
      }`}
    >
      {/* NÍVEL 1 — CORE ACIMA DA DOBRA */}
      <section
        aria-label="Cabeçalho e Capa do Perfil LinkedIn"
        data-testid="mirror-section-hero"
        onClick={() => onSelectSection("hero")}
        className={sectionCardClass("hero")}
      >
        {renderSectionHeader("hero", "Cabeçalho, Capa & Posicionamento")}

        {/* Banner 4:1 fiel ao LinkedIn */}
        <div className="relative aspect-[4/1] w-full overflow-hidden border-b border-outline-variant bg-surface-container-high">
          {studio.bannerUrl && !bannerError ? (
            <img
              src={studio.bannerUrl}
              alt="Capa do perfil LinkedIn"
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-end bg-gradient-to-r from-[#121923] via-[#1E3A5F] to-[#16273B] px-6 text-right text-white">
              <p className="max-w-md font-serif text-sm font-medium leading-snug sm:text-base">
                {studio.bannerHeadline?.trim() ||
                  "Escreve aqui a frase de posicionamento da tua capa LinkedIn"}
              </p>
            </div>
          )}

          {/* Zona segura do avatar (quando ativada) */}
          {showSafeZone && (
            <div
              aria-label="Zona segura onde a foto de perfil sobrepõe a capa"
              className="pointer-events-none absolute bottom-0 left-4 h-20 w-28 rounded-t-lg border-2 border-dashed border-warning bg-warning/20 flex items-center justify-center"
            >
              <span className="rounded bg-surface/90 px-1.5 py-0.5 text-xs font-medium text-warning">
                Zona do avatar
              </span>
            </div>
          )}

          {canManageSettings && (
            <div className="absolute right-3 top-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowSafeZone((v) => !v);
                }}
                className="rounded-md border border-white/25 bg-black/55 px-2.5 py-1 text-xs font-medium text-white hover:bg-black/75"
              >
                {showSafeZone ? "Ocultar zona segura" : "Zona segura"}
              </button>
              <label className="cursor-pointer rounded-md border border-white/25 bg-black/55 px-2.5 py-1 text-xs font-medium text-white hover:bg-black/75">
                Capa
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => handleBannerFile(e.target.files?.[0])}
                />
              </label>
            </div>
          )}
        </div>

        {/* Avatar + Identidade + Coluna lateral URL Pública & Idioma */}
        <div className="p-5 space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <div className="-mt-14 relative z-10 h-24 w-24 shrink-0 overflow-hidden rounded-full border-4 border-surface bg-surface-container-low flex items-center justify-center">
                {activeAvatarUrl ? (
                  <img
                    src={activeAvatarUrl}
                    alt={profile.fullName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarIdx((i) => i + 1)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="font-serif text-xl font-semibold text-primary">
                    {initialsOf(profile.fullName)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <input
                    aria-label="Nome completo no perfil"
                    disabled={!canManageSettings}
                    value={profile.fullName}
                    maxLength={200}
                    onChange={(e) =>
                      onChangeProfile((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    className="min-w-0 bg-transparent font-serif text-xl font-semibold text-on-surface focus:outline-none focus:underline disabled:opacity-75"
                  />
                  <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                </div>
                <p className="text-xs text-on-surface-variant">
                  {[profile.industry, profile.location].filter(Boolean).join(" · ") ||
                    "Setor e localização por definir"}
                </p>
              </div>
            </div>

            {/* Cartão lateral URL Pública & Idioma (espelho da coluna direita do print) */}
            <div className="rounded-md border border-outline-variant bg-surface-container-low px-3 py-2 text-xs space-y-1">
              <div className="flex items-center gap-1.5 text-on-surface-variant">
                <Globe className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>Idioma do perfil:</span>
                <strong className="text-on-surface">
                  {studio.profileLanguage || "Português"}
                </strong>
              </div>
              <p className="font-mono text-xs text-on-surface-variant truncate max-w-[240px]">
                {studio.customPublicUrl ||
                  profile.linkedinProfileUrl ||
                  "linkedin.com/in/o-teu-perfil"}
              </p>
            </div>
          </div>

          {/* Editor de Frase da Capa + Headline + Localização/Setor/CTA */}
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="studio-headline-input"
                  className="text-xs font-medium text-on-surface"
                >
                  Headline (título abaixo do nome)
                </label>
                <span
                  className={`font-mono text-xs tabular-nums ${
                    headlineLen > LINKEDIN_PROFILE_LIMITS.headline
                      ? "text-error font-semibold"
                      : "text-on-surface-variant"
                  }`}
                >
                  {headlineLen}/{LINKEDIN_PROFILE_LIMITS.headline}
                </span>
              </div>
              <textarea
                id="studio-headline-input"
                rows={2}
                disabled={!canManageSettings}
                value={profile.headline ?? ""}
                onChange={(e) =>
                  onChangeProfile((prev) => ({ ...prev, headline: e.target.value }))
                }
                placeholder="Ex.: Security Operations Manager | Governação de Risco & Continuidade Operacional"
                className="w-full rounded-md border border-outline/40 bg-surface-container-low px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
              />
              {xrayEnabled && profile.headline && (
                <p
                  data-testid="xray-headline-preview"
                  className="mt-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 py-2 text-xs leading-relaxed"
                >
                  <XrayHighlight
                    text={profile.headline}
                    rules={redactionRules}
                    evidence={evidence}
                    enabled={xrayEnabled}
                  />
                </p>
              )}
              <p className="mt-1 text-xs text-on-surface-variant">
                Primeiros 80 caracteres visíveis em comentários:{" "}
                <span className="font-medium text-on-surface">
                  «{(profile.headline ?? "").slice(0, 80) || "—"}»
                </span>
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="studio-banner-headline"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  Frase da Capa (Banner)
                </label>
                <input
                  id="studio-banner-headline"
                  type="text"
                  maxLength={220}
                  disabled={!canManageSettings}
                  value={studio.bannerHeadline ?? ""}
                  onChange={(e) => updateStudio({ bannerHeadline: e.target.value })}
                  placeholder="Ex.: O risco que não aparece nos relatórios é o mais perigoso."
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-linkedin-url"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  URL pública do LinkedIn
                </label>
                <input
                  id="studio-linkedin-url"
                  type="url"
                  maxLength={300}
                  disabled={!canManageSettings}
                  value={studio.customPublicUrl ?? profile.linkedinProfileUrl ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    onChangeProfile((prev) => ({
                      ...prev,
                      linkedinProfileUrl: v.trim() || undefined,
                      studioData: { ...(prev.studioData ?? {}), customPublicUrl: v },
                    }));
                  }}
                  placeholder="https://www.linkedin.com/in/luciano-amos"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-industry-input"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  Setor / Indústria
                </label>
                <input
                  id="studio-industry-input"
                  type="text"
                  maxLength={200}
                  disabled={!canManageSettings}
                  value={profile.industry ?? ""}
                  onChange={(e) =>
                    onChangeProfile((prev) => ({ ...prev, industry: e.target.value }))
                  }
                  placeholder="Ex.: Segurança Corporativa"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-location-input"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  Localização
                </label>
                <input
                  id="studio-location-input"
                  type="text"
                  maxLength={200}
                  disabled={!canManageSettings}
                  value={profile.location ?? ""}
                  onChange={(e) =>
                    onChangeProfile((prev) => ({ ...prev, location: e.target.value }))
                  }
                  placeholder="Ex.: Luanda, Angola"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-cta-label"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  Texto da ligação CTA (Hero)
                </label>
                <input
                  id="studio-cta-label"
                  type="text"
                  maxLength={80}
                  disabled={!canManageSettings}
                  value={studio.ctaLabel ?? ""}
                  onChange={(e) => updateStudio({ ctaLabel: e.target.value })}
                  placeholder="Ex.: Agendar diagnóstico executivo"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="studio-cta-url"
                  className="mb-1 block text-xs font-medium text-on-surface"
                >
                  URL da ligação CTA
                </label>
                <input
                  id="studio-cta-url"
                  type="url"
                  maxLength={1000}
                  disabled={!canManageSettings}
                  value={studio.ctaUrl ?? ""}
                  onChange={(e) => updateStudio({ ctaUrl: e.target.value })}
                  placeholder="https://..."
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 font-mono text-xs text-on-surface focus:border-primary disabled:opacity-60"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SOBRE + PRINCIPAIS COMPETÊNCIAS TOP 5 */}
      <section
        aria-label="Sobre e Principais Competências"
        data-testid="mirror-section-about"
        onClick={() => onSelectSection("about")}
        className={sectionCardClass("about")}
      >
        {renderSectionHeader("about", "Sobre")}
        <div className="p-5 space-y-4">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="studio-about-input" className="text-xs font-medium text-on-surface">
                Narrativa em primeira pessoa
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  summaryText.length > LINKEDIN_PROFILE_LIMITS.summary
                    ? "text-error font-semibold"
                    : "text-on-surface-variant"
                }`}
              >
                {summaryText.length}/{LINKEDIN_PROFILE_LIMITS.summary}
              </span>
            </div>
            <textarea
              id="studio-about-input"
              rows={6}
              disabled={!canManageSettings}
              value={summaryText}
              onChange={(e) => onChangeProfile((prev) => ({ ...prev, summary: e.target.value }))}
              placeholder="Abre com uma tese ou facto concreto nos primeiros 210 caracteres, explica o teu método com evidência e fecha com um convite direto."
              className="w-full rounded-md border border-outline/40 bg-surface-container-low px-3 py-2.5 text-sm leading-relaxed text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
            />
          </div>

          {/* Simulação do corte real "...ver mais" */}
          <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between text-on-surface-variant">
              <span>
                Pré-visualização do corte ({previewMode === "mobile" ? "Mobile · 210" : "Desktop · 265"}{" "}
                caracteres)
              </span>
              <span className="font-mono tabular-nums">
                {Math.min(summaryText.length, foldLimit)}/{foldLimit}
              </span>
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-on-surface">
              {summaryBeforeFold ? (
                <XrayHighlight
                  text={summaryBeforeFold}
                  rules={redactionRules}
                  evidence={evidence}
                  enabled={xrayEnabled}
                />
              ) : (
                <span className="text-on-surface-variant">
                  Ainda sem texto antes da dobra «...ver mais».
                </span>
              )}
              {summaryAfterFold.length > 0 && (
                <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
                  ...ver mais
                </span>
              )}
            </p>
            {xrayEnabled && summaryAfterFold.length > 0 && (
              <p className="whitespace-pre-line border-t border-dashed border-outline-variant pt-2 text-xs leading-relaxed text-on-surface-variant">
                <XrayHighlight
                  text={summaryAfterFold}
                  rules={redactionRules}
                  evidence={evidence}
                  enabled={xrayEnabled}
                />
              </p>
            )}
          </div>

          {/* Sub-bloco Principais Competências (Top 5 dentro do Sobre) */}
          <div className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-on-surface">
                Principais competências (até 5 no cartão Sobre)
              </span>
              <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                {topSkills.length}/5
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {topSkills.map((sk) => (
                <span
                  key={sk}
                  className="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface"
                >
                  <span>{sk}</span>
                  {canManageSettings && (
                    <button
                      type="button"
                      aria-label={`Remover competência principal ${sk}`}
                      onClick={() =>
                        updateStudio({ topSkills: topSkills.filter((item) => item !== sk) })
                      }
                      className="text-on-surface-variant hover:text-error"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
            {canManageSettings && topSkills.length < 5 && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Adicionar competência principal"
                  value={newTopSkillInput}
                  onChange={(e) => setNewTopSkillInput(e.target.value)}
                  placeholder="Ex.: Gestão de Risco"
                  className="h-[34px] flex-1 rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newTopSkillInput.trim();
                    if (!clean || topSkills.includes(clean)) return;
                    updateStudio({ topSkills: [...topSkills, clean].slice(0, 5) });
                    setNewTopSkillInput("");
                  }}
                  className="h-[34px] rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  Adicionar
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SERVIÇOS */}
      <section
        aria-label="Serviços"
        data-testid="mirror-section-services"
        onClick={() => onSelectSection("services")}
        className={sectionCardClass("services")}
      >
        {renderSectionHeader("services", "Serviços", <Briefcase className="h-4 w-4 text-primary" />)}
        <div className="p-5 space-y-3">
          {services.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              Ideal para consultores, fundadores ou especialistas que prestam assessoria.
            </p>
          ) : (
            <div className="space-y-3">
              {services.map((srv, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-outline-variant bg-surface-container-low p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      disabled={!canManageSettings}
                      value={srv.title}
                      onChange={(e) =>
                        updateStudio({
                          services: services.map((s, i) =>
                            i === idx ? { ...s, title: e.target.value } : s,
                          ),
                        })
                      }
                      placeholder="Nome do serviço (ex.: Auditoria de Segurança Corporativa)"
                      className="h-[34px] flex-1 rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface focus:border-primary"
                    />
                    {canManageSettings && (
                      <button
                        type="button"
                        aria-label="Remover serviço"
                        onClick={() =>
                          updateStudio({ services: services.filter((_, i) => i !== idx) })
                        }
                        className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-md text-on-surface-variant hover:text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    disabled={!canManageSettings}
                    value={srv.description ?? ""}
                    onChange={(e) =>
                      updateStudio({
                        services: services.map((s, i) =>
                          i === idx ? { ...s, description: e.target.value } : s,
                        ),
                      })
                    }
                    placeholder="Breve descrição do resultado entregue..."
                    className="w-full rounded-md border border-outline/40 bg-surface px-2.5 py-1.5 text-xs text-on-surface focus:border-primary"
                  />
                </div>
              ))}
            </div>
          )}
          {canManageSettings && services.length < LINKEDIN_PROFILE_LIMITS.servicesMax && (
            <button
              type="button"
              onClick={addService}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface hover:bg-surface-container"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar serviço</span>
            </button>
          )}
        </div>
      </section>

      {/* EM DESTAQUE (FEATURED) */}
      <section
        aria-label="Em Destaque"
        data-testid="mirror-section-featured"
        onClick={() => onSelectSection("featured")}
        className={sectionCardClass("featured")}
      >
        {renderSectionHeader("featured", "Em Destaque", <Layers className="h-4 w-4 text-primary" />)}
        <div className="p-5 space-y-3">
          {featured.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              Destaca até 3 ativos âncora (publicação de referência, documento ou página de
              contacto).
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {featured.map((item) => (
                <div
                  key={item.id}
                  className="rounded-md border border-outline-variant bg-surface-container-low p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <select
                      disabled={!canManageSettings}
                      value={item.kind}
                      onChange={(e) =>
                        updateStudio({
                          featured: featured.map((f) =>
                            f.id === item.id
                              ? { ...f, kind: e.target.value as ProfileFeaturedItem["kind"] }
                              : f,
                          ),
                        })
                      }
                      className="h-[30px] rounded border border-outline/40 bg-surface px-2 text-xs text-on-surface"
                    >
                      <option value="post">Publicação</option>
                      <option value="document">Documento / Caso</option>
                      <option value="link">Ligação externa</option>
                    </select>
                    {canManageSettings && (
                      <button
                        type="button"
                        aria-label="Remover item em destaque"
                        onClick={() =>
                          updateStudio({ featured: featured.filter((f) => f.id !== item.id) })
                        }
                        className="text-on-surface-variant hover:text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={item.title}
                    onChange={(e) =>
                      updateStudio({
                        featured: featured.map((f) =>
                          f.id === item.id ? { ...f, title: e.target.value } : f,
                        ),
                      })
                    }
                    placeholder="Título do destaque"
                    className="h-[34px] w-full rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                  />
                  <input
                    type="url"
                    disabled={!canManageSettings}
                    value={item.url ?? ""}
                    onChange={(e) =>
                      updateStudio({
                        featured: featured.map((f) =>
                          f.id === item.id ? { ...f, url: e.target.value } : f,
                        ),
                      })
                    }
                    placeholder="https://..."
                    className="h-[34px] w-full rounded-md border border-outline/40 bg-surface px-2.5 font-mono text-xs text-on-surface"
                  />
                </div>
              ))}
            </div>
          )}
          {canManageSettings && featured.length < LINKEDIN_PROFILE_LIMITS.featuredMax && (
            <button
              type="button"
              onClick={addFeatured}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface hover:bg-surface-container"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar destaque</span>
            </button>
          )}
        </div>
      </section>

      {/* NÍVEL 2 — PROVA DE AUTORIDADE (PROGRESSIVE DISCLOSURE) */}
      {isLevel2Visible("activity") && (
        <section
          aria-label="Atividade no Feed"
          data-testid="mirror-section-activity"
          onClick={() => onSelectSection("activity")}
          className={sectionCardClass("activity")}
        >
          {renderSectionHeader("activity", "Atividade no Feed")}
          <div className="p-5 space-y-2.5">
            {recentPosts.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                As tuas últimas publicações no Ghost Profile aparecerão aqui para validar coerência
                com o perfil.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {recentPosts.slice(0, 2).map((post) => (
                  <div
                    key={post.id}
                    className="rounded-md border border-outline-variant bg-surface-container-low p-3 text-xs space-y-1"
                  >
                    <p className="font-medium text-on-surface line-clamp-1">
                      {post.topic || post.structure?.hook || "Publicação do workspace"}
                    </p>
                    <p className="text-on-surface-variant line-clamp-3">{post.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("experience") && (
        <section
          aria-label="Experiência Profissional"
          data-testid="mirror-section-experience"
          onClick={() => onSelectSection("experience")}
          className={sectionCardClass("experience")}
        >
          {renderSectionHeader("experience", "Experiência")}
          <div className="p-5 space-y-3">
            {profile.experience.map((exp, idx) => (
              <div
                key={idx}
                className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-2.5"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={exp.title}
                    onChange={(e) =>
                      onChangeProfile((prev) => ({
                        ...prev,
                        experience: prev.experience.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      }))
                    }
                    placeholder="Cargo"
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                  />
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={exp.company}
                    onChange={(e) =>
                      onChangeProfile((prev) => ({
                        ...prev,
                        experience: prev.experience.map((item, i) =>
                          i === idx ? { ...item, company: e.target.value } : item,
                        ),
                      }))
                    }
                    placeholder="Organização"
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                  />
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={exp.startDate}
                    onChange={(e) =>
                      onChangeProfile((prev) => ({
                        ...prev,
                        experience: prev.experience.map((item, i) =>
                          i === idx ? { ...item, startDate: e.target.value } : item,
                        ),
                      }))
                    }
                    placeholder="Início (ex.: 2023-01)"
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 font-mono text-xs text-on-surface"
                  />
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={exp.endDate ?? ""}
                    onChange={(e) =>
                      onChangeProfile((prev) => ({
                        ...prev,
                        experience: prev.experience.map((item, i) =>
                          i === idx
                            ? { ...item, endDate: e.target.value, isCurrent: !e.target.value.trim() }
                            : item,
                        ),
                      }))
                    }
                    placeholder="Fim (vazio = Atual)"
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 font-mono text-xs text-on-surface"
                  />
                </div>
                <textarea
                  rows={3}
                  disabled={!canManageSettings}
                  value={exp.description ?? ""}
                  onChange={(e) =>
                    onChangeProfile((prev) => ({
                      ...prev,
                      experience: prev.experience.map((item, i) =>
                        i === idx ? { ...item, description: e.target.value } : item,
                      ),
                    }))
                  }
                  placeholder="Contexto, decisões e resultados ancorados..."
                  className="w-full rounded-md border border-outline/40 bg-surface px-2.5 py-1.5 text-xs text-on-surface"
                />
                {xrayEnabled && exp.description && (
                  <p className="rounded bg-surface px-2.5 py-1.5 text-xs">
                    <XrayHighlight
                      text={exp.description}
                      rules={redactionRules}
                      evidence={evidence}
                      enabled={xrayEnabled}
                    />
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!canManageSettings || !exp.title.trim()}
                    onClick={() =>
                      void onTransformToStory({
                        title: `${exp.title} · ${exp.company}`.slice(0, 120),
                        context: `Experiência como ${exp.title} em ${exp.company}`,
                        fact: exp.description?.trim() || `${exp.title} (${exp.startDate})`,
                      })
                    }
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 text-xs font-medium text-on-surface hover:border-primary hover:text-primary disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Transformar em História</span>
                  </button>
                  {canManageSettings && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeProfile((prev) => ({
                          ...prev,
                          experience: prev.experience.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-xs text-on-surface-variant hover:text-error"
                    >
                      Remover cargo
                    </button>
                  )}
                </div>
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addExperience}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface hover:bg-surface-container"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar experiência</span>
              </button>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("education") && (
        <section
          aria-label="Formação Académica"
          data-testid="mirror-section-education"
          onClick={() => onSelectSection("education")}
          className={sectionCardClass("education")}
        >
          {renderSectionHeader(
            "education",
            "Formação Académica",
            <GraduationCap className="h-4 w-4 text-primary" />,
          )}
          <div className="p-5 space-y-3">
            {education.map((ed, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-md border border-outline-variant bg-surface-container-low p-3 sm:grid-cols-2"
              >
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={ed.school}
                  onChange={(e) =>
                    updateStudio({
                      education: education.map((item, i) =>
                        i === idx ? { ...item, school: e.target.value } : item,
                      ),
                    })
                  }
                  placeholder="Instituição de ensino"
                  className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                />
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={ed.degree ?? ""}
                  onChange={(e) =>
                    updateStudio({
                      education: education.map((item, i) =>
                        i === idx ? { ...item, degree: e.target.value } : item,
                      ),
                    })
                  }
                  placeholder="Grau / Curso"
                  className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                />
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addEducation}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar formação</span>
              </button>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("certifications") && (
        <section
          aria-label="Licenças e Certificados"
          data-testid="mirror-section-certifications"
          onClick={() => onSelectSection("certifications")}
          className={sectionCardClass("certifications")}
        >
          {renderSectionHeader(
            "certifications",
            "Licenças & Certificados",
            <Award className="h-4 w-4 text-primary" />,
          )}
          <div className="p-5 space-y-3">
            {certifications.map((cert, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-md border border-outline-variant bg-surface-container-low p-3 sm:grid-cols-3"
              >
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={cert.name}
                  onChange={(e) =>
                    updateStudio({
                      certifications: certifications.map((c, i) =>
                        i === idx ? { ...c, name: e.target.value } : c,
                      ),
                    })
                  }
                  placeholder="Nome da certificação"
                  className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                />
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={cert.issuer}
                  onChange={(e) =>
                    updateStudio({
                      certifications: certifications.map((c, i) =>
                        i === idx ? { ...c, issuer: e.target.value } : c,
                      ),
                    })
                  }
                  placeholder="Organização emissora"
                  className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                />
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={cert.issueDate ?? ""}
                  onChange={(e) =>
                    updateStudio({
                      certifications: certifications.map((c, i) =>
                        i === idx ? { ...c, issueDate: e.target.value } : c,
                      ),
                    })
                  }
                  placeholder="Ano / Emissão"
                  className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 font-mono text-xs text-on-surface"
                />
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addCertification}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar certificado</span>
              </button>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("projects") && (
        <section
          aria-label="Projetos"
          data-testid="mirror-section-projects"
          onClick={() => onSelectSection("projects")}
          className={sectionCardClass("projects")}
        >
          {renderSectionHeader("projects", "Projetos", <FolderGit2 className="h-4 w-4 text-primary" />)}
          <div className="p-5 space-y-3">
            {projects.map((proj, idx) => (
              <div
                key={idx}
                className="rounded-md border border-outline-variant bg-surface-container-low p-3 space-y-2"
              >
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={proj.name}
                  onChange={(e) =>
                    updateStudio({
                      projects: projects.map((p, i) =>
                        i === idx ? { ...p, name: e.target.value } : p,
                      ),
                    })
                  }
                  placeholder="Nome do projeto"
                  className="h-[34px] w-full rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                />
                <textarea
                  rows={2}
                  disabled={!canManageSettings}
                  value={proj.description ?? ""}
                  onChange={(e) =>
                    updateStudio({
                      projects: projects.map((p, i) =>
                        i === idx ? { ...p, description: e.target.value } : p,
                      ),
                    })
                  }
                  placeholder="Impacto e contexto..."
                  className="w-full rounded-md border border-outline/40 bg-surface px-2.5 py-1.5 text-xs text-on-surface"
                />
                <button
                  type="button"
                  disabled={!canManageSettings || !proj.name.trim()}
                  onClick={() =>
                    void onTransformToStory({
                      title: proj.name.slice(0, 120),
                      context: `Projeto: ${proj.name}`,
                      fact: proj.description?.trim() || proj.name,
                    })
                  }
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-2.5 text-xs font-medium text-on-surface hover:border-primary hover:text-primary disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Transformar em História</span>
                </button>
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addProject}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar projeto</span>
              </button>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("skills") && (
        <section
          aria-label="Competências"
          data-testid="mirror-section-skills"
          onClick={() => onSelectSection("skills")}
          className={sectionCardClass("skills")}
        >
          {renderSectionHeader("skills", "Competências", <BookOpen className="h-4 w-4 text-primary" />)}
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {profile.skills.map((sk) => (
                <span
                  key={sk}
                  className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs text-on-surface"
                >
                  <span>{sk}</span>
                  {canManageSettings && (
                    <button
                      type="button"
                      aria-label={`Remover competência ${sk}`}
                      onClick={() =>
                        onChangeProfile((prev) => ({
                          ...prev,
                          skills: prev.skills.filter((s) => s !== sk),
                        }))
                      }
                      className="text-on-surface-variant hover:text-error"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
            {canManageSettings && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="Adicionar competência"
                  value={newSkillInput}
                  onChange={(e) => setNewSkillInput(e.target.value)}
                  placeholder="Ex.: Auditoria de Risco"
                  className="h-[36px] flex-1 rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newSkillInput.trim();
                    if (!clean || profile.skills.includes(clean)) return;
                    onChangeProfile((prev) => ({ ...prev, skills: [...prev.skills, clean] }));
                    setNewSkillInput("");
                  }}
                  className="h-[36px] rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
                >
                  Adicionar
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("recommendations") && (
        <section
          aria-label="Recomendações"
          data-testid="mirror-section-recommendations"
          onClick={() => onSelectSection("recommendations")}
          className={sectionCardClass("recommendations")}
        >
          {renderSectionHeader(
            "recommendations",
            "Recomendações",
            <MessageSquareQuote className="h-4 w-4 text-primary" />,
          )}
          <div className="p-5 space-y-3">
            {recommendations.map((rec, idx) => (
              <div
                key={idx}
                className="rounded-md border border-outline-variant bg-surface-container-low p-3 space-y-2"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    disabled={!canManageSettings}
                    value={rec.authorName}
                    onChange={(e) =>
                      updateStudio({
                        recommendations: recommendations.map((r, i) =>
                          i === idx ? { ...r, authorName: e.target.value } : r,
                        ),
                      })
                    }
                    placeholder="Nome de quem recomenda"
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs font-medium text-on-surface"
                  />
                  <select
                    disabled={!canManageSettings}
                    value={rec.direction}
                    onChange={(e) =>
                      updateStudio({
                        recommendations: recommendations.map((r, i) =>
                          i === idx
                            ? { ...r, direction: e.target.value as "received" | "given" }
                            : r,
                        ),
                      })
                    }
                    className="h-[34px] rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                  >
                    <option value="received">Recebida</option>
                    <option value="given">Concedida</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  disabled={!canManageSettings}
                  value={rec.text}
                  onChange={(e) =>
                    updateStudio({
                      recommendations: recommendations.map((r, i) =>
                        i === idx ? { ...r, text: e.target.value } : r,
                      ),
                    })
                  }
                  placeholder="Texto da recomendação..."
                  className="w-full rounded-md border border-outline/40 bg-surface px-2.5 py-1.5 text-xs text-on-surface"
                />
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addRecommendation}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar recomendação</span>
              </button>
            )}
          </div>
        </section>
      )}

      {isLevel2Visible("languages") && (
        <section
          aria-label="Idiomas"
          data-testid="mirror-section-languages"
          onClick={() => onSelectSection("languages")}
          className={sectionCardClass("languages")}
        >
          {renderSectionHeader("languages", "Idiomas", <Globe className="h-4 w-4 text-primary" />)}
          <div className="p-5 space-y-3">
            {languagesDetailed.map((lang, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={lang.name}
                  onChange={(e) => {
                    const updated = languagesDetailed.map((l, i) =>
                      i === idx ? { ...l, name: e.target.value } : l,
                    );
                    onChangeProfile((prev) => ({
                      ...prev,
                      languages: updated.map((l) => l.name).filter(Boolean),
                      studioData: { ...(prev.studioData ?? {}), languagesDetailed: updated },
                    }));
                  }}
                  placeholder="Idioma (ex.: Português)"
                  className="h-[34px] flex-1 rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                />
                <input
                  type="text"
                  disabled={!canManageSettings}
                  value={lang.proficiency}
                  onChange={(e) => {
                    const updated = languagesDetailed.map((l, i) =>
                      i === idx ? { ...l, proficiency: e.target.value } : l,
                    );
                    updateStudio({ languagesDetailed: updated });
                  }}
                  placeholder="Proficiência (ex.: Nativo)"
                  className="h-[34px] w-44 rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface"
                />
              </div>
            ))}
            {canManageSettings && (
              <button
                type="button"
                onClick={addLanguage}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar idioma</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Progressive Disclosure: + Adicionar secção de perfil */}
      {hiddenLevel2Sections.length > 0 && (
        <div className="rounded-lg border border-dashed border-outline-variant bg-surface-container-low p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-on-surface">
                Secções adicionais do LinkedIn ({hiddenLevel2Sections.length} disponíveis)
              </p>
              <p className="text-xs text-on-surface-variant">
                Adiciona apenas as áreas que queres ensaiar e auditar para reforçar autoridade.
              </p>
            </div>
            <button
              type="button"
              data-testid="add-profile-section-btn"
              onClick={() => setAddMenuOpen((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3.5 text-xs font-medium text-primary hover:bg-primary/15"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Adicionar secção de perfil</span>
            </button>
          </div>
          {addMenuOpen && (
            <div className="flex flex-wrap gap-2 pt-1">
              {hiddenLevel2Sections.map((sec) => (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => revealSection(sec.key)}
                  className="min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:border-primary hover:text-primary"
                >
                  + {sec.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {xrayEnabled && (
        <div className="flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs text-on-surface-variant">
          <ShieldAlert className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <span>
            Raio-X ativo: <strong className="text-error">vermelho</strong> assinala termos NDA;{" "}
            <strong className="text-warning">âmbar</strong> assinala números sem evidência registada.
          </span>
        </div>
      )}
    </div>
  );
}
