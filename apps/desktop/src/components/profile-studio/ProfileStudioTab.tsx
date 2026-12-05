import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  Monitor,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Upload,
} from "lucide-react";
import {
  CAREER_LEVEL_LABELS,
  type ContentItem,
  type KeywordProfile,
  type Profile,
  type ProfileSectionKey,
  type RedactionRule,
  type StoryBankItem,
  type Workspace,
  type WorkspaceEvidence,
} from "@ghost/domain";
import { useAppStore } from "../../lib/appState";
import { mensagemDeErro } from "../../lib/copy";
import { parseLinkedInExportFile, redactStudioProfileImport } from "../../lib/linkedinCsvImport";
import { applyProfilePatch, emptyProfileFor } from "../../lib/profileMerge";
import {
  buildProfileUpdateDossierMarkdown,
  computeStudioScore,
  evaluateSectionDeterministic,
  generateSectionProposals,
  hashSectionContent,
  runSectionAiAudit,
  type StudioProposalItem,
} from "../../lib/profileStudioAudit";
import MilestoneCelebration from "../MilestoneCelebration";
import { useToast } from "../ToastProvider";
import LinkedInMirror from "./LinkedInMirror";
import SectionAuditInspector from "./SectionAuditInspector";
import type { VoiceDrawerSubTab } from "./VoiceIdentityDrawer";

const VOLUME_SHORT_LABELS: Record<string, string> = {
  low: "1x/sem",
  medium: "2x/sem",
  high: "3+x/sem",
};

export interface ProfileStudioTabProps {
  ws: Workspace;
  canManageSettings: boolean;
  activeRulesCount: number;
  rules: RedactionRule[];
  evidenceList: WorkspaceEvidence[];
  keywordProfile: KeywordProfile | null;
  onOpenCalibrationDrawer: (subTab: VoiceDrawerSubTab) => void;
  onEvidenceAnchored: (ev: WorkspaceEvidence) => void;
}

/**
 * Orquestrador da Aba 1 ("Perfil & Estúdio") em Definições & Governança.
 * Substitui o antigo formulário monolítico por um estúdio de ensaio fiel ao
 * LinkedIn + inspetor de auditoria por secção.
 */
export default function ProfileStudioTab({
  ws,
  canManageSettings,
  activeRulesCount,
  rules,
  evidenceList,
  keywordProfile,
  onOpenCalibrationDrawer,
  onEvidenceAnchored,
}: ProfileStudioTabProps) {
  const store = useAppStore((s) => s.store);
  const user = useAppStore((s) => s.user);
  const toast = useToast();

  const [profile, setProfile] = useState<Profile>(() =>
    emptyProfileFor(ws, { fullName: user?.name || ws.name, photoUrl: user?.avatarUrl }),
  );
  const [recentPosts, setRecentPosts] = useState<ContentItem[]>([]);
  const [selectedSection, setSelectedSection] = useState<ProfileSectionKey>("hero");
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [xrayEnabled, setXrayEnabled] = useState(false);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [generatingProposals, setGeneratingProposals] = useState(false);
  const [proposalsBySection, setProposalsBySection] = useState<
    Partial<Record<ProfileSectionKey, StudioProposalItem[]>>
  >({});
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wsDefaultsRef = useRef(ws);
  wsDefaultsRef.current = ws;
  const userAvatarRef = useRef(user?.avatarUrl);
  userAvatarRef.current = user?.avatarUrl;
  const userNameRef = useRef(user?.name);
  userNameRef.current = user?.name;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [loaded, contents] = await Promise.all([
        store.getProfile(ws.id),
        store.listContent(ws.id),
      ]);
      if (cancelled) return;
      if (loaded) {
        setProfile(loaded);
      } else {
        setProfile(
          emptyProfileFor(wsDefaultsRef.current, {
            fullName: userNameRef.current || wsDefaultsRef.current.name,
            photoUrl: userAvatarRef.current,
          }),
        );
      }
      setRecentPosts(contents.slice(0, 3));
      setProfileDirty(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [store, ws.id]);

  const evalContext = useMemo(
    () => ({
      redactionRules: rules,
      evidence: evidenceList,
      keywordProfile,
      persona: ws.persona,
      recentPostsCount: recentPosts.length,
    }),
    [rules, evidenceList, keywordProfile, ws.persona, recentPosts.length],
  );

  const deterministic = useMemo(
    () => evaluateSectionDeterministic(selectedSection, profile, evalContext),
    [selectedSection, profile, evalContext],
  );

  const globalScore = useMemo(
    () => computeStudioScore(profile, evalContext),
    [profile, evalContext],
  );

  const persistProfile = async (
    nextProfile: Profile,
    source: "manual" | "csv_import" = "manual",
    silent = false,
  ) => {
    if (!canManageSettings) return;
    setSavingProfile(true);
    try {
      const base = emptyProfileFor(ws, { fullName: user?.name || ws.name, photoUrl: user?.avatarUrl });
      const merged = applyProfilePatch(
        nextProfile,
        base,
        {
          fullName: nextProfile.fullName,
          photoUrl: nextProfile.photoUrl,
          linkedinProfileUrl: nextProfile.linkedinProfileUrl,
          headline: nextProfile.headline,
          summary: nextProfile.summary,
          industry: nextProfile.industry,
          location: nextProfile.location,
          experience: nextProfile.experience,
          skills: nextProfile.skills,
          languages: nextProfile.languages,
          studioData: nextProfile.studioData,
        },
        source,
      );
      await store.saveProfile(merged);
      setProfile(merged);
      setProfileDirty(false);
      if (!silent) toast.success("Alterações do perfil guardadas.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar o perfil."));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleProfileChange = (updater: (prev: Profile) => Profile) => {
    setProfile((prev) => updater(prev));
    setProfileDirty(true);
  };

  const handleImportLinkedInFile = async (file: File | undefined) => {
    if (!file || !canManageSettings) return;
    const parsed = await parseLinkedInExportFile(file);
    if (!parsed.ok) {
      toast.error(parsed.error);
      return;
    }

    const { redacted, redactedSections } = redactStudioProfileImport(parsed, rules);
    const nextProfile: Profile = {
      ...profile,
      fullName: redacted.fullName || profile.fullName,
      headline: redacted.headline ?? profile.headline,
      summary: redacted.summary ?? profile.summary,
      industry: redacted.industry ?? profile.industry,
      location: redacted.location ?? profile.location,
      experience:
        redacted.experience && redacted.experience.length > 0
          ? redacted.experience
          : profile.experience,
      skills: redacted.skills && redacted.skills.length > 0 ? redacted.skills : profile.skills,
      languages:
        redacted.languages && redacted.languages.length > 0
          ? redacted.languages
          : profile.languages,
      studioData: {
        ...(profile.studioData ?? {}),
        ...(redacted.education ? { education: redacted.education } : {}),
        ...(redacted.certifications ? { certifications: redacted.certifications } : {}),
        ...(redacted.projects ? { projects: redacted.projects } : {}),
        ...(redacted.recommendations ? { recommendations: redacted.recommendations } : {}),
        ...(redacted.languagesDetailed
          ? { languagesDetailed: redacted.languagesDetailed }
          : {}),
      },
    };

    await persistProfile(nextProfile, "csv_import", true);
    const infoParts = [
      `Importado (${redacted.importedFiles.join(", ")})`,
      redacted.discardedFields.length > 0
        ? `PII descartada: ${redacted.discardedFields.join(", ")}`
        : "",
      redactedSections.length > 0
        ? `Escudo NDA aplicado em: ${redactedSections.join(", ")}`
        : "",
    ].filter(Boolean);
    const summaryMsg = infoParts.join(" · ");
    setImportFeedback(summaryMsg);
    toast.success("Dados do LinkedIn importados e sanitizados no Estúdio.");
  };

  const handleRunAudit = async () => {
    if (!canManageSettings || auditing) return;
    setAuditing(true);
    try {
      const res = await runSectionAiAudit(
        ws,
        profile,
        selectedSection,
        evalContext,
        user?.accessToken,
      );
      const nextStatus =
        res.result.verdict === "approved" && deterministic.ndaHits.length === 0
          ? "ai_approved"
          : "needs_changes";
      const nextProfile: Profile = {
        ...profile,
        studioData: {
          ...(profile.studioData ?? {}),
          sectionStates: {
            ...(profile.studioData?.sectionStates ?? {}),
            [selectedSection]: {
              ...(profile.studioData?.sectionStates?.[selectedSection] ?? {}),
              status: nextStatus,
              score: res.result.score,
              lastAudit: res.result,
              contentHash: hashSectionContent(selectedSection, profile),
            },
          },
        },
      };
      await persistProfile(nextProfile, "manual", true);
      toast.success(
        res.source === "ai"
          ? "Auditoria da secção concluída."
          : "Auditoria determinística da secção concluída.",
      );
    } finally {
      setAuditing(false);
    }
  };

  const handleGenerateProposals = async () => {
    if (!canManageSettings || generatingProposals) return;
    setGeneratingProposals(true);
    try {
      const res = await generateSectionProposals(
        ws,
        profile,
        selectedSection,
        evalContext,
        user?.accessToken,
      );
      setProposalsBySection((prev) => ({
        ...prev,
        [selectedSection]: res.proposals,
      }));
      toast.success("3 propostas geradas no teu tom editorial.");
    } finally {
      setGeneratingProposals(false);
    }
  };

  const handleApplyAndApprove = (proposedText?: string) => {
    if (!canManageSettings) return;
    let updated: Profile = { ...profile };
    if (proposedText) {
      if (selectedSection === "hero") {
        updated = { ...updated, headline: proposedText.slice(0, 300) };
      } else if (selectedSection === "about") {
        updated = { ...updated, summary: proposedText.slice(0, 5000) };
      }
    }
    const hash = hashSectionContent(selectedSection, updated);
    const prevState = updated.studioData?.sectionStates?.[selectedSection];
    updated = {
      ...updated,
      studioData: {
        ...(updated.studioData ?? {}),
        sectionStates: {
          ...(updated.studioData?.sectionStates ?? {}),
          [selectedSection]: {
            ...prevState,
            status: "ai_approved",
            score: Math.max(prevState?.score ?? 0, 90),
            approvedAt: new Date().toISOString(),
            contentHash: hash,
          },
        },
      },
    };
    setProposalsBySection((prev) => ({ ...prev, [selectedSection]: [] }));
    void persistProfile(updated, "manual", true);
    toast.success("Secção aprovada e pronta a copiar para o LinkedIn.");
  };

  const handleToggleAppliedLinkedIn = (applied: boolean) => {
    if (!canManageSettings) return;
    const hash = hashSectionContent(selectedSection, profile);
    const prevState = profile.studioData?.sectionStates?.[selectedSection];
    const updated: Profile = {
      ...profile,
      studioData: {
        ...(profile.studioData ?? {}),
        sectionStates: {
          ...(profile.studioData?.sectionStates ?? {}),
          [selectedSection]: {
            ...prevState,
            status: applied ? "applied_linkedin" : "ai_approved",
            appliedAt: applied ? new Date().toISOString() : undefined,
            contentHash: hash,
          },
        },
      },
    };
    void persistProfile(updated, "manual", true);
    toast.success(
      applied
        ? "Secção marcada como aplicada no LinkedIn."
        : "Secção mantida como aprovada em ensaio.",
    );
  };

  const handleAnchorMetric = async (metric: string) => {
    if (!canManageSettings) return;
    try {
      const created = await store.createEvidence({
        workspaceId: ws.id,
        claim: `Resultado citado na secção ${selectedSection}`,
        number: metric,
        source: "Perfil Executivo (ancorado no Estúdio)",
        date: new Date().toISOString().slice(0, 10),
      });
      onEvidenceAnchored(created);
      toast.success(`Métrica ${metric} ancorada no Banco de Evidências.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível ancorar a métrica."));
    }
  };

  const handleCopySection = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Texto copiado. Cola diretamente no LinkedIn.");
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  const handleTransformToStory = async (seed: {
    title: string;
    context: string;
    fact: string;
  }) => {
    if (!canManageSettings) return;
    try {
      const now = new Date().toISOString();
      const item: StoryBankItem = {
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        title: seed.title,
        context: seed.context,
        fact: seed.fact,
        categories: ["learning"],
        reuseCount: 0,
        lastUsedAt: null,
        sensitive: false,
        createdAt: now,
        updatedAt: now,
      };
      await store.createStory(item);
      toast.success("História criada no Acervo Editorial.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível criar história a partir do perfil."));
    }
  };

  const handleExportDossier = () => {
    const md = buildProfileUpdateDossierMarkdown(profile);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dossie-linkedin-${ws.name.toLowerCase().replace(/\s+/g, "-") || "perfil"}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Dossiê de atualização exportado.");
  };

  const personaLabel = CAREER_LEVEL_LABELS[ws.persona] ?? ws.persona;
  const kwCount =
    (keywordProfile?.priorityKeywords.length ?? 0) +
    (keywordProfile?.differentiationKeywords.length ?? 0);

  return (
    <div className="space-y-5" data-testid="profile-studio-tab">
      {/* Faixa compacta de Calibração (chips clicáveis -> abrem o Drawer no separador certo) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenCalibrationDrawer("identity")}
            className="min-h-[32px] rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface hover:border-primary"
          >
            {personaLabel}
          </button>
          <button
            type="button"
            onClick={() => onOpenCalibrationDrawer("identity")}
            className="min-h-[32px] rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface hover:border-primary"
          >
            Tom: {ws.voice.tone || "Neutro"}
          </button>
          <button
            type="button"
            onClick={() => onOpenCalibrationDrawer("cadence")}
            className="min-h-[32px] rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface hover:border-primary"
          >
            {ws.voice.language ?? "pt-PT"} · {VOLUME_SHORT_LABELS[ws.voice.volume] ?? "2x/sem"}
          </button>
          <button
            type="button"
            onClick={() => onOpenCalibrationDrawer("keywords")}
            className="min-h-[32px] rounded-md border border-outline-variant bg-surface-container-low px-2.5 font-mono text-xs tabular-nums text-on-surface hover:border-primary"
          >
            {kwCount} keywords
          </button>
          <button
            type="button"
            onClick={() => onOpenCalibrationDrawer("evidence")}
            className="min-h-[32px] rounded-md border border-outline-variant bg-surface-container-low px-2.5 font-mono text-xs tabular-nums text-on-surface hover:border-primary"
          >
            {evidenceList.length} evidências
          </button>
          <span className="inline-flex min-h-[32px] items-center rounded-md border border-success/30 bg-success/10 px-2.5 font-mono text-xs tabular-nums text-success">
            NDA: {activeRulesCount}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.csv"
            aria-label="Importar export oficial do LinkedIn"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleImportLinkedInFile(file);
            }}
          />
          {canManageSettings && (
            <button
              type="button"
              data-testid="import-linkedin-zip-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Importar LinkedIn (ZIP/CSV)</span>
            </button>
          )}
          <button
            type="button"
            data-testid="open-voice-drawer-btn"
            onClick={() => onOpenCalibrationDrawer("identity")}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3.5 text-xs font-medium text-primary hover:bg-primary/15"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Calibrar Voz &amp; Identidade</span>
          </button>
        </div>
      </div>

      {importFeedback && (
        <div
          role="status"
          className="rounded-md border border-success/30 bg-success/10 px-4 py-2.5 text-xs text-on-surface"
        >
          {importFeedback}
        </div>
      )}

      {/* Celebração única quando o Core ou Perfil completo fica aprovado */}
      {globalScore.coreApprovedCount >= globalScore.coreTotal && (
        <MilestoneCelebration
          workspaceId={ws.id}
          milestoneKey="studio_core_approved"
          icon="award"
          title="Secções Core do Perfil Aprovadas"
          description="Cabeçalho, Sobre, Serviços e Em Destaque validados. Exporta o Dossiê para aplicar no LinkedIn."
        />
      )}

      {/* Barra do Estúdio: Score, Progresso Concedido, Viewport Toggle, Raio-X, Guardar & Dossiê */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-outline-variant bg-surface-container px-4 py-3.5">
        <div className="min-w-[220px] flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-on-surface">
              Estúdio de Ensaio LinkedIn ·{" "}
              <strong className="font-mono tabular-nums text-primary">
                {globalScore.totalScore}/100
              </strong>
            </span>
            <span className="font-mono tabular-nums text-on-surface-variant">
              {globalScore.totalApprovedCount}/{globalScore.totalSections} secções aprovadas
              {globalScore.endowedFloorApplied ? " · Base inicial carregada" : ""}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Progresso de aprovação do perfil no Estúdio"
            aria-valuenow={globalScore.totalScore}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-surface-container-high"
          >
            <div
              className="h-full rounded-full bg-primary transition-colors motion-reduce:transition-none"
              style={{ width: `${globalScore.totalScore}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Modo de pré-visualização"
            className="inline-flex rounded-md border border-outline-variant bg-surface-container-low p-0.5"
          >
            <button
              type="button"
              aria-pressed={previewMode === "desktop"}
              onClick={() => setPreviewMode("desktop")}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded px-2.5 text-xs font-medium ${
                previewMode === "desktop"
                  ? "bg-surface text-on-surface shadow-xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              aria-pressed={previewMode === "mobile"}
              onClick={() => setPreviewMode("mobile")}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded px-2.5 text-xs font-medium ${
                previewMode === "mobile"
                  ? "bg-surface text-on-surface shadow-xs"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mobile</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="toggle-xray-btn"
            aria-pressed={xrayEnabled}
            onClick={() => setXrayEnabled((v) => !v)}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${
              xrayEnabled
                ? "border-primary bg-primary/10 text-primary"
                : "border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Raio-X NDA &amp; Evidências</span>
          </button>

          <button
            type="button"
            onClick={handleExportDossier}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar Dossiê</span>
          </button>

          {canManageSettings && profileDirty && (
            <button
              type="button"
              disabled={savingProfile}
              onClick={() => void persistProfile(profile, "manual")}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingProfile ? "A guardar..." : "Guardar perfil"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Palco principal: ~68% Espelho LinkedIn + ~32% Inspetor sticky */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-8">
          <LinkedInMirror
            profile={profile}
            fallbackAvatarUrl={user?.demo ? undefined : user?.avatarUrl}
            selectedSection={selectedSection}
            onSelectSection={setSelectedSection}
            onChangeProfile={handleProfileChange}
            previewMode={previewMode}
            xrayEnabled={xrayEnabled}
            canManageSettings={canManageSettings}
            redactionRules={rules}
            evidence={evidenceList}
            recentPosts={recentPosts}
            onTransformToStory={handleTransformToStory}
          />
        </div>

        <div className="lg:col-span-4">
          <SectionAuditInspector
            profile={profile}
            selectedSection={selectedSection}
            onSelectSection={setSelectedSection}
            deterministic={deterministic}
            lastAudit={profile.studioData?.sectionStates?.[selectedSection]?.lastAudit}
            auditing={auditing}
            generatingProposals={generatingProposals}
            proposals={proposalsBySection[selectedSection] ?? []}
            onRunAudit={handleRunAudit}
            onGenerateProposals={handleGenerateProposals}
            onApplyAndApprove={handleApplyAndApprove}
            onToggleAppliedLinkedIn={handleToggleAppliedLinkedIn}
            onAnchorMetric={handleAnchorMetric}
            onCopySection={handleCopySection}
            canManageSettings={canManageSettings}
            recentPostsCount={recentPosts.length}
            previewMode={previewMode}
          />
        </div>
      </div>
    </div>
  );
}
