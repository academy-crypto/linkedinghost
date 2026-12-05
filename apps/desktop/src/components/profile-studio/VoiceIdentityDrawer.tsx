import { useEffect, useId, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Clock,
  ExternalLink,
  Hash,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type {
  EditorialDay,
  PersonaType,
  PublishingWindow,
  ReferenceDocument,
  VoiceConfig,
  WorkspaceEvidence,
} from "@ghost/domain";
import {
  CAREER_LEVEL_LABELS,
  COMMON_WORKSPACE_TIMEZONES,
  MIN_KEYWORDS,
} from "@ghost/domain";

export type VoiceDrawerSubTab = "identity" | "cadence" | "keywords" | "evidence";

const SUB_TABS: Array<{ id: VoiceDrawerSubTab; label: string }> = [
  { id: "identity", label: "Identidade & Voz" },
  { id: "cadence", label: "Cadência & Fuso" },
  { id: "keywords", label: "Keywords & Referência" },
  { id: "evidence", label: "Factos & Evidências" },
];

const PERSONA_OPTIONS: Array<{ value: PersonaType; label: string }> = (
  ["P1", "P2", "P3", "P4", "P5"] as const
).map((value) => ({
  value,
  label: CAREER_LEVEL_LABELS[value],
}));

const TONE_PRESETS = [
  "Direto e executivo",
  "Analítico com dados",
  "Próximo e narrativo",
  "Institucional sóbrio",
];

const LANGUAGE_OPTIONS: Array<{ value: VoiceConfig["language"]; label: string }> = [
  { value: "pt-PT", label: "Português Europeu (pt-PT)" },
  { value: "pt-BR", label: "Português do Brasil (pt-BR)" },
  { value: "en-US", label: "Inglês (en-US)" },
];

// Alinhado com VOLUME_TARGET_POSTS_PER_WEEK em @ghost/domain (1 / 2 / 3+)
const VOLUME_OPTIONS: Array<{ value: VoiceConfig["volume"]; label: string }> = [
  { value: "low", label: "Baixa · 1 publicação por semana" },
  { value: "medium", label: "Média · 2 publicações por semana" },
  { value: "high", label: "Alta · 3+ publicações por semana" },
];

export type HookStyleOption = NonNullable<VoiceConfig["preferredHook"]>;
const HOOK_OPTIONS: Array<{ value: "" | HookStyleOption; label: string }> = [
  { value: "", label: "Automático (variado por tema)" },
  { value: "contradiction", label: "Contradição direta" },
  { value: "number_result", label: "Número com resultado" },
  { value: "story_open", label: "Abertura com história" },
  { value: "question_challenge", label: "Pergunta-desafio" },
  { value: "polarizing_statement", label: "Afirmação de posição" },
];

const EDITORIAL_DAY_LABELS: Record<EditorialDay, string> = {
  mon: "Segunda-feira",
  tue: "Terça-feira",
  wed: "Quarta-feira",
  thu: "Quinta-feira",
  fri: "Sexta-feira",
  sat: "Sábado",
  sun: "Domingo",
};

const REFERENCE_CATEGORY_LABELS: Record<ReferenceDocument["contentType"], string> = {
  branding: "Branding",
  seo: "SEO",
  industry: "Indústria",
  voice: "Voz Editorial",
};

const B2B_WINDOWS_PRESET: PublishingWindow[] = [
  { day: "tue", time: "08:30" },
  { day: "thu", time: "08:30" },
];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "textarea:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

export interface VoiceIdentityDrawerProps {
  open: boolean;
  initialSubTab: VoiceDrawerSubTab;
  onClose: () => void;
  canManageSettings: boolean;
  // Identidade & Voz
  name: string;
  setName: (v: string) => void;
  nameError: string | null;
  setNameError: (v: string | null) => void;
  persona: PersonaType;
  setPersona: (v: PersonaType) => void;
  tone: string;
  setTone: (v: string) => void;
  audience: string;
  setAudience: (v: string) => void;
  language: VoiceConfig["language"];
  setLanguage: (v: VoiceConfig["language"]) => void;
  volume: VoiceConfig["volume"];
  setVolume: (v: VoiceConfig["volume"]) => void;
  preferredHook: "" | HookStyleOption;
  setPreferredHook: (v: "" | HookStyleOption) => void;
  niche: string;
  setNiche: (v: string) => void;
  bannedFramings: string;
  setBannedFramings: (v: string) => void;
  offLimitsTopics: string;
  setOffLimitsTopics: (v: string) => void;
  vocabulary: string;
  setVocabulary: (v: string) => void;
  // Cadência & Fuso
  timezone: string;
  setTimezone: (v: string) => void;
  publishingWindows: PublishingWindow[];
  setPublishingWindows: (v: PublishingWindow[]) => void;
  newWindowDay: EditorialDay;
  setNewWindowDay: (v: EditorialDay) => void;
  newWindowTime: string;
  setNewWindowTime: (v: string) => void;
  onAddPublishingWindow: () => void;
  onRemovePublishingWindow: (day: EditorialDay, time: string) => void;
  // Keywords
  priorityKeywords: string;
  setPriorityKeywords: (v: string) => void;
  differentiationKeywords: string;
  setDifferentiationKeywords: (v: string) => void;
  parsedPriorityKwCount: number;
  // Referência
  refDocs: ReferenceDocument[];
  refTitle: string;
  setRefTitle: (v: string) => void;
  refCategory: ReferenceDocument["contentType"];
  setRefCategory: (v: ReferenceDocument["contentType"]) => void;
  refUrl: string;
  setRefUrl: (v: string) => void;
  refDescription: string;
  setRefDescription: (v: string) => void;
  refFormError: string | null;
  savingRef: boolean;
  removingRefDocId: string | null;
  onAddReferenceDoc: () => Promise<void>;
  onRequestRemoveReferenceDoc: (doc: ReferenceDocument) => void;
  // Evidências
  evidenceList: WorkspaceEvidence[];
  evClaim: string;
  setEvClaim: (v: string) => void;
  evNumber: string;
  setEvNumber: (v: string) => void;
  evSource: string;
  setEvSource: (v: string) => void;
  evDate: string;
  setEvDate: (v: string) => void;
  savingEvidence: boolean;
  removingEvidenceId: string | null;
  onAddEvidence: () => Promise<void>;
  onRequestRemoveEvidence: (ev: WorkspaceEvidence) => void;
  // Ações de gravação unificadas
  hasUnsavedCalibration: boolean;
  savingCalibration: boolean;
  onSaveCalibration: () => Promise<void>;
  onDiscardCalibration: () => void;
}

/**
 * Drawer lateral sob demanda para calibrar Identidade, Voice DNA, Cadência,
 * Keywords, Biblioteca de Referência e Banco de Evidências, mantendo o palco
 * principal de Definições livre para o Estúdio de Perfil.
 */
export default function VoiceIdentityDrawer(props: VoiceIdentityDrawerProps) {
  const {
    open,
    initialSubTab,
    onClose,
    canManageSettings,
    name,
    setName,
    nameError,
    setNameError,
    persona,
    setPersona,
    tone,
    setTone,
    audience,
    setAudience,
    language,
    setLanguage,
    volume,
    setVolume,
    preferredHook,
    setPreferredHook,
    niche,
    setNiche,
    bannedFramings,
    setBannedFramings,
    offLimitsTopics,
    setOffLimitsTopics,
    vocabulary,
    setVocabulary,
    timezone,
    setTimezone,
    publishingWindows,
    setPublishingWindows,
    newWindowDay,
    setNewWindowDay,
    newWindowTime,
    setNewWindowTime,
    onAddPublishingWindow,
    onRemovePublishingWindow,
    priorityKeywords,
    setPriorityKeywords,
    differentiationKeywords,
    setDifferentiationKeywords,
    parsedPriorityKwCount,
    refDocs,
    refTitle,
    setRefTitle,
    refCategory,
    setRefCategory,
    refUrl,
    setRefUrl,
    refDescription,
    setRefDescription,
    refFormError,
    savingRef,
    removingRefDocId,
    onAddReferenceDoc,
    onRequestRemoveReferenceDoc,
    evidenceList,
    evClaim,
    setEvClaim,
    evNumber,
    setEvNumber,
    evSource,
    setEvSource,
    evDate,
    setEvDate,
    savingEvidence,
    removingEvidenceId,
    onAddEvidence,
    onRequestRemoveEvidence,
    hasUnsavedCalibration,
    savingCalibration,
    onSaveCalibration,
    onDiscardCalibration,
  } = props;

  const [subTab, setSubTab] = useState<VoiceDrawerSubTab>(initialSubTab);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const subTabRefs = useRef<Partial<Record<VoiceDrawerSubTab, HTMLButtonElement | null>>>({});
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setSubTab(initialSubTab);
    }
  }, [open, initialSubTab]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      if (!panelRef.current) return;
      const focusables = getFocusableElements(panelRef.current);
      const firstInput = focusables.find(
        (el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT",
      );
      (firstInput ?? focusables[0] ?? panelRef.current).focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) prev.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !panelRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !panelRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleSubTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (index + 1) % SUB_TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + SUB_TABS.length) % SUB_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SUB_TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const target = SUB_TABS[next]!;
    setSubTab(target.id);
    subTabRefs.current[target.id]?.focus();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="voice-identity-drawer"
    >
      <div
        className="absolute inset-0 bg-black/55"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-outline-variant bg-surface-container text-on-surface shadow-2xl"
      >
        {/* Cabeçalho do Drawer */}
        <header className="flex items-start justify-between gap-4 border-b border-outline-variant px-6 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="font-serif text-xl font-medium text-on-surface">
                Calibrar Voz &amp; Identidade Editorial
              </h2>
              <p className="mt-0.5 text-xs text-on-surface-variant">
                Estes parâmetros calibram tanto a auditoria do perfil como a geração de rascunhos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar calibração de voz e identidade"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-outline-variant bg-surface text-on-surface-variant transition-colors hover:text-on-surface motion-reduce:transition-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Sub-separadores */}
        <div
          role="tablist"
          aria-label="Secções de calibração editorial"
          className="flex items-center gap-1 overflow-x-auto border-b border-outline-variant bg-surface-container-low px-6 py-1"
        >
          {SUB_TABS.map((t, index) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  subTabRefs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                id={`drawer-tab-${t.id}`}
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-controls={`drawer-panel-${t.id}`}
                onClick={() => setSubTab(t.id)}
                onKeyDown={(e) => handleSubTabKeyDown(e, index)}
                className={`min-h-[40px] whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-primary text-primary font-semibold"
                    : "border-transparent text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {subTab === "identity" && (
            <div
              id="drawer-panel-identity"
              role="tabpanel"
              aria-labelledby="drawer-tab-identity"
              className="grid grid-cols-1 gap-4 md:grid-cols-2"
            >
              <div>
                <label
                  htmlFor="settings-workspace-name"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Nome do Workspace
                </label>
                <input
                  id="settings-workspace-name"
                  type="text"
                  maxLength={120}
                  disabled={!canManageSettings}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={nameError ? "settings-name-error" : undefined}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                />
                {nameError && (
                  <p id="settings-name-error" role="alert" className="mt-1 text-xs text-error">
                    {nameError}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="settings-workspace-persona"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Perfil Editorial
                </label>
                <select
                  id="settings-workspace-persona"
                  disabled={!canManageSettings}
                  value={persona}
                  onChange={(e) => setPersona(e.target.value as PersonaType)}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                >
                  {PERSONA_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="settings-voice-tone"
                    className="block text-xs font-medium text-on-surface"
                  >
                    Tom de Voz
                  </label>
                  {tone.length > 60 && (
                    <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                      {tone.length}/80
                    </span>
                  )}
                </div>
                <input
                  id="settings-voice-tone"
                  type="text"
                  maxLength={80}
                  disabled={!canManageSettings}
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  placeholder="Ex.: Direto, sóbrio e baseado em evidência"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
                {canManageSettings && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {TONE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTone(preset)}
                        className={`rounded-md border px-2.5 py-1 text-xs transition-colors motion-reduce:transition-none ${
                          tone.trim().toLowerCase() === preset.toLowerCase()
                            ? "border-primary bg-primary/10 font-medium text-primary"
                            : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="settings-voice-audience"
                    className="block text-xs font-medium text-on-surface"
                  >
                    Público-Alvo
                  </label>
                  {audience.length > 160 && (
                    <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                      {audience.length}/200
                    </span>
                  )}
                </div>
                <input
                  id="settings-voice-audience"
                  type="text"
                  maxLength={200}
                  disabled={!canManageSettings}
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  placeholder="Ex.: Fundadores, diretores técnicos e líderes de produto"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-voice-language"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Idioma das Publicações
                </label>
                <select
                  id="settings-voice-language"
                  disabled={!canManageSettings}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as VoiceConfig["language"])}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                >
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-profile-niche"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Área / Tema Principal
                </label>
                <input
                  id="settings-profile-niche"
                  type="text"
                  value={niche}
                  onChange={(e) => setNiche(e.target.value)}
                  maxLength={200}
                  disabled={!canManageSettings}
                  placeholder="Ex.: Cibersegurança, FinTech B2B, Engenharia de Produto"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="settings-voice-preferred-hook"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Estilo de Abertura Preferido (opcional)
                </label>
                <select
                  id="settings-voice-preferred-hook"
                  disabled={!canManageSettings}
                  value={preferredHook}
                  onChange={(e) => setPreferredHook(e.target.value as "" | HookStyleOption)}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                >
                  {HOOK_OPTIONS.map((opt) => (
                    <option key={opt.value || "auto"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="settings-profile-banned-framings"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Expressões a evitar (uma por linha)
                </label>
                <textarea
                  id="settings-profile-banned-framings"
                  rows={3}
                  disabled={!canManageSettings}
                  value={bannedFramings}
                  onChange={(e) => setBannedFramings(e.target.value)}
                  placeholder={"Ex.: Tenho o prazer de anunciar\nNeste post vou partilhar 5 lições"}
                  className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-voice-off-limits"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Temas fora de âmbito (um por linha)
                </label>
                <textarea
                  id="settings-voice-off-limits"
                  rows={3}
                  disabled={!canManageSettings}
                  value={offLimitsTopics}
                  onChange={(e) => setOffLimitsTopics(e.target.value)}
                  placeholder={"Ex.: Política partidária\nConcorrentes diretos"}
                  className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="settings-profile-vocabulary"
                  className="mb-1.5 block text-xs font-medium text-on-surface"
                >
                  Vocabulário proibido ou jargão a evitar (um por linha)
                </label>
                <textarea
                  id="settings-profile-vocabulary"
                  rows={2}
                  disabled={!canManageSettings}
                  value={vocabulary}
                  onChange={(e) => setVocabulary(e.target.value)}
                  placeholder={"Ex.: sinergia\ndisruptivo"}
                  className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                />
              </div>
            </div>
          )}

          {subTab === "cadence" && (
            <div
              id="drawer-panel-cadence"
              role="tabpanel"
              aria-labelledby="drawer-tab-cadence"
              className="space-y-5"
            >
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="settings-voice-volume"
                    className="mb-1.5 block text-xs font-medium text-on-surface"
                  >
                    Cadência Semanal
                  </label>
                  <select
                    id="settings-voice-volume"
                    disabled={!canManageSettings}
                    value={volume}
                    onChange={(e) => setVolume(e.target.value as VoiceConfig["volume"])}
                    className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                  >
                    {VOLUME_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="settings-workspace-timezone"
                    className="mb-1.5 block text-xs font-medium text-on-surface"
                  >
                    Fuso horário do workspace
                  </label>
                  <select
                    id="settings-workspace-timezone"
                    disabled={!canManageSettings}
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-sm text-on-surface focus:border-primary disabled:opacity-60"
                  >
                    {COMMON_WORKSPACE_TIMEZONES.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3 border-t border-outline-variant pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-on-surface">Janelas Editoriais</h3>
                  </div>
                  <button
                    type="button"
                    disabled={!canManageSettings}
                    onClick={() => setPublishingWindows(B2B_WINDOWS_PRESET)}
                    className="min-h-[36px] rounded-md border border-outline-variant bg-surface-container-low px-3 py-1 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-60 motion-reduce:transition-none"
                  >
                    Preset B2B (Ter/Qui 08:30)
                  </button>
                </div>

                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="min-w-[160px] flex-1">
                    <label
                      htmlFor="settings-window-day"
                      className="mb-1.5 block text-xs font-medium text-on-surface"
                    >
                      Dia preferencial
                    </label>
                    <select
                      id="settings-window-day"
                      disabled={!canManageSettings}
                      value={newWindowDay}
                      onChange={(e) => setNewWindowDay(e.target.value as EditorialDay)}
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                    >
                      {(Object.entries(EDITORIAL_DAY_LABELS) as Array<[EditorialDay, string]>).map(
                        ([dayKey, dayLabel]) => (
                          <option key={dayKey} value={dayKey}>
                            {dayLabel}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <div className="w-28 shrink-0">
                    <label
                      htmlFor="settings-window-time"
                      className="mb-1.5 block text-xs font-medium text-on-surface"
                    >
                      Hora
                    </label>
                    <input
                      id="settings-window-time"
                      type="time"
                      disabled={!canManageSettings}
                      value={newWindowTime}
                      onChange={(e) => setNewWindowTime(e.target.value)}
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-2 font-mono text-xs text-on-surface focus:border-primary disabled:opacity-60"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!canManageSettings}
                    onClick={onAddPublishingWindow}
                    className="h-[38px] shrink-0 rounded-md border border-outline-variant bg-surface px-3.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-60 motion-reduce:transition-none"
                  >
                    Adicionar janela
                  </button>
                </div>

                {publishingWindows.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {publishingWindows.map((win) => (
                      <span
                        key={`${win.day}-${win.time}`}
                        data-testid={`publishing-window-${win.day}-${win.time}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs text-on-surface"
                      >
                        <span>
                          {EDITORIAL_DAY_LABELS[win.day]} ·{" "}
                          <strong className="font-mono tabular-nums">{win.time}</strong>
                        </span>
                        {canManageSettings && (
                          <button
                            type="button"
                            onClick={() => onRemovePublishingWindow(win.day, win.time)}
                            aria-label={`Remover janela ${EDITORIAL_DAY_LABELS[win.day]} às ${win.time}`}
                            className="text-on-surface-variant transition-colors hover:text-error motion-reduce:transition-none"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === "keywords" && (
            <div
              id="drawer-panel-keywords"
              role="tabpanel"
              aria-labelledby="drawer-tab-keywords"
              className="space-y-6"
            >
              <section className="space-y-4">
                <div className="flex items-center gap-2">
                  <Hash className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                  <h3 className="font-serif text-base font-medium text-on-surface">
                    Palavras-Chave de Posicionamento
                  </h3>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label
                      htmlFor="priority-keywords-input"
                      className="mb-1.5 block text-xs font-medium text-on-surface"
                    >
                      Palavras-chave prioritárias (separadas por vírgula)
                    </label>
                    <input
                      id="priority-keywords-input"
                      disabled={!canManageSettings}
                      value={priorityKeywords}
                      onChange={(e) => setPriorityKeywords(e.target.value)}
                      placeholder="liderança, engenharia, inovação"
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                    />
                    {parsedPriorityKwCount < MIN_KEYWORDS && (
                      <p className="mt-1.5 text-xs text-warning">
                        Define pelo menos {MIN_KEYWORDS} palavras-chave prioritárias para que os
                        rascunhos e o perfil passem no validador editorial.
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="diff-keywords-input"
                      className="mb-1.5 block text-xs font-medium text-on-surface"
                    >
                      Palavras-chave de diferenciação
                    </label>
                    <input
                      id="diff-keywords-input"
                      disabled={!canManageSettings}
                      value={differentiationKeywords}
                      onChange={(e) => setDifferentiationKeywords(e.target.value)}
                      placeholder="escala de equipas, eficiência operacional"
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                    />
                  </div>
                </div>
              </section>

              <section className="space-y-4 border-t border-outline-variant pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                    <h3 className="font-serif text-base font-medium text-on-surface">
                      Biblioteca de Referência Editorial
                    </h3>
                  </div>
                  <span className="rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs tabular-nums text-on-surface-variant">
                    {refDocs.filter((d) => d.isActive !== false).length} guia(s) ativo(s)
                  </span>
                </div>

                {refDocs.length > 0 && (
                  <div className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface-container-low">
                    {refDocs.map((doc) => (
                      <div
                        key={doc.id}
                        data-testid={`reference-doc-${doc.id}`}
                        className="flex items-start justify-between gap-3 p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-on-surface">{doc.title}</span>
                            <span className="rounded-xs border border-outline-variant bg-surface px-2 py-0.5 text-xs text-on-surface-variant">
                              {REFERENCE_CATEGORY_LABELS[doc.contentType] ?? doc.contentType}
                            </span>
                          </div>
                          {doc.description && (
                            <p className="line-clamp-2 text-on-surface-variant">{doc.description}</p>
                          )}
                          <a
                            href={doc.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 break-all font-mono text-xs text-primary hover:underline"
                          >
                            <span>{doc.fileUrl}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        </div>
                        {canManageSettings && (
                          <button
                            type="button"
                            disabled={removingRefDocId === doc.id}
                            onClick={() => onRequestRemoveReferenceDoc(doc)}
                            aria-label={`Remover documento ${doc.title}`}
                            className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-error/10 hover:text-error disabled:opacity-60 motion-reduce:transition-none"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void onAddReferenceDoc();
                  }}
                  className="space-y-3"
                >
                  {refFormError && (
                    <div
                      role="alert"
                      className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
                    >
                      {refFormError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div>
                      <label
                        htmlFor="reference-title-input"
                        className="mb-1 block text-xs font-medium text-on-surface"
                      >
                        Título do guia
                      </label>
                      <input
                        id="reference-title-input"
                        type="text"
                        maxLength={200}
                        disabled={!canManageSettings}
                        value={refTitle}
                        onChange={(e) => setRefTitle(e.target.value)}
                        placeholder="Ex.: Manual de Marca 2026"
                        className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reference-category-select"
                        className="mb-1 block text-xs font-medium text-on-surface"
                      >
                        Categoria
                      </label>
                      <select
                        id="reference-category-select"
                        disabled={!canManageSettings}
                        value={refCategory}
                        onChange={(e) =>
                          setRefCategory(e.target.value as ReferenceDocument["contentType"])
                        }
                        className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary disabled:opacity-60"
                      >
                        <option value="branding">Branding</option>
                        <option value="seo">SEO &amp; Termos</option>
                        <option value="industry">Indústria</option>
                        <option value="voice">Guia de Voz</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="reference-url-input"
                        className="mb-1 block text-xs font-medium text-on-surface"
                      >
                        URL de referência
                      </label>
                      <input
                        id="reference-url-input"
                        type="url"
                        maxLength={2000}
                        disabled={!canManageSettings}
                        value={refUrl}
                        onChange={(e) => setRefUrl(e.target.value)}
                        placeholder="https://docs.empresa.pt/guia-marca"
                        className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="reference-description-input"
                        className="mb-1 block text-xs font-medium text-on-surface"
                      >
                        Diretrizes e resumo editorial
                      </label>
                      <textarea
                        id="reference-description-input"
                        rows={2}
                        maxLength={1000}
                        disabled={!canManageSettings}
                        value={refDescription}
                        onChange={(e) => setRefDescription(e.target.value)}
                        placeholder="Ex.: Usar termos concretos; evitar promessas sem evidência."
                        className="w-full rounded-md border border-outline/40 bg-surface px-3 py-2 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!canManageSettings || savingRef || !refTitle.trim() || !refUrl.trim()}
                      className="inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-outline-variant bg-surface px-4 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-60 motion-reduce:transition-none"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>{savingRef ? "A guardar..." : "Adicionar documento"}</span>
                    </button>
                  </div>
                </form>
              </section>
            </div>
          )}

          {subTab === "evidence" && (
            <div
              id="drawer-panel-evidence"
              role="tabpanel"
              aria-labelledby="drawer-tab-evidence"
              className="space-y-5"
            >
              <div>
                <h3 className="font-serif text-base font-medium text-on-surface">
                  Factos &amp; Métricas Verificadas
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-on-surface-variant">
                  Regista números reais (equipa, eficiência, receita) com a respetiva fonte. Tanto o
                  Estúdio de Perfil como o gerador de publicações só citam métricas ancoradas aqui.
                </p>
              </div>

              {evidenceList.length > 0 && (
                <div className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface-container-low">
                  {evidenceList.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between gap-3 p-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-medium text-on-surface">
                          {ev.claim}
                          {ev.number && (
                            <span className="ml-2 font-mono font-semibold text-primary">
                              ({ev.number})
                            </span>
                          )}
                        </p>
                        <p className="text-on-surface-variant">
                          Fonte: {ev.source} · {ev.date}
                        </p>
                      </div>
                      {canManageSettings && (
                        <button
                          type="button"
                          disabled={removingEvidenceId === ev.id}
                          onClick={() => onRequestRemoveEvidence(ev)}
                          aria-label={`Remover evidência ${ev.claim}`}
                          className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-error disabled:opacity-60 motion-reduce:transition-none"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void onAddEvidence();
                }}
                className="space-y-3 rounded-md border border-outline-variant bg-surface-container-low p-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="evidence-claim-input"
                      className="mb-1 block text-xs font-medium text-on-surface"
                    >
                      Facto ou resultado
                    </label>
                    <input
                      id="evidence-claim-input"
                      type="text"
                      disabled={!canManageSettings}
                      value={evClaim}
                      onChange={(e) => setEvClaim(e.target.value)}
                      placeholder="Ex.: Redução do tempo de integração"
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="evidence-number-input"
                      className="mb-1 block text-xs font-medium text-on-surface"
                    >
                      Número / métrica
                    </label>
                    <input
                      id="evidence-number-input"
                      type="text"
                      disabled={!canManageSettings}
                      value={evNumber}
                      onChange={(e) => setEvNumber(e.target.value)}
                      placeholder="Ex.: 42%"
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="evidence-source-input"
                      className="mb-1 block text-xs font-medium text-on-surface"
                    >
                      Fonte / relatório
                    </label>
                    <input
                      id="evidence-source-input"
                      type="text"
                      disabled={!canManageSettings}
                      value={evSource}
                      onChange={(e) => setEvSource(e.target.value)}
                      placeholder="Ex.: Relatório interno Q3"
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary disabled:opacity-60"
                    />
                  </div>
                </div>

                {/* Data e botão em linhas/colunas folgadas para nunca truncar DD/MM/AAAA */}
                <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                  <div className="w-44">
                    <label
                      htmlFor="evidence-date-input"
                      className="mb-1 block text-xs font-medium text-on-surface"
                    >
                      Data
                    </label>
                    <input
                      id="evidence-date-input"
                      type="date"
                      disabled={!canManageSettings}
                      value={evDate}
                      onChange={(e) => setEvDate(e.target.value)}
                      className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-2.5 font-mono text-xs text-on-surface focus:border-primary disabled:opacity-60"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      !canManageSettings ||
                      savingEvidence ||
                      !evClaim.trim() ||
                      !evSource.trim() ||
                      !evDate.trim()
                    }
                    className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-4 text-xs font-medium text-primary transition-colors hover:bg-primary/15 disabled:opacity-60 motion-reduce:transition-none"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Adicionar</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Rodapé sticky único */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant bg-surface-container-low px-6 py-3.5">
          <span className="text-xs text-on-surface-variant">
            {hasUnsavedCalibration
              ? "Tens alterações por guardar na calibração editorial."
              : "Calibração editorial sincronizada."}
          </span>
          <div className="ml-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={onDiscardCalibration}
              disabled={!canManageSettings || !hasUnsavedCalibration || savingCalibration}
              className="min-h-[40px] rounded-md border border-outline-variant bg-surface px-4 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container disabled:opacity-60 motion-reduce:transition-none"
            >
              Descartar
            </button>
            <button
              type="button"
              onClick={() => void onSaveCalibration()}
              disabled={!canManageSettings || !hasUnsavedCalibration || savingCalibration}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-60 motion-reduce:transition-none"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingCalibration ? "A guardar..." : "Guardar alterações"}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
