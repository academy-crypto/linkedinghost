import { useEffect, useId, useMemo, useState } from "react";
import { Briefcase, FileText, Plus, Save, Trash2, X } from "lucide-react";
import type { ExperienceItem, Profile, RedactionRule, RedactableProfileFields } from "@ghost/domain";
import { redactImportedProfile } from "@ghost/domain";
import { useAppStore } from "../lib/appState";
import { mensagemDeErro } from "../lib/copy";
import { useToast } from "./ToastProvider";
import {
  PROFILE_LIMITS,
  applyProfilePatch,
  emptyProfileFor,
} from "../lib/profileMerge";
import ProfileCsvImport from "./ProfileCsvImport";

interface ProfileEditFormProps {
  /** Notificado com o perfil gravado depois de cada gravação bem-sucedida. */
  onSaved?: (profile: Profile) => void;
  /** Notificado sempre que existem alterações não guardadas no formulário. */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Mostra o import do `Profile.csv` junto ao formulário. Ligado por defeito:
   * estando o import aqui, um import recarrega logo os campos do formulário,
   * em vez de deixar o utilizador a olhar para dados obsoletos não guardados.
   */
  showCsvImport?: boolean;
}

function emptyExperience(): ExperienceItem {
  return {
    title: "",
    company: "",
    location: "",
    startDate: "",
    endDate: "",
    description: "",
    isCurrent: false,
  };
}

/**
 * Editor de chips para `skills` e `languages` — a mesma UI para os dois.
 *
 * Adiciona por Enter (vírgula também, que é o que quase toda a gente escreve
 * instintivamente nesta altura); Backspace num input vazio remove o último.
 */
function ChipsEditor({
  id,
  values,
  onChange,
  placeholder,
  maxLength,
  ariaLabel,
}: {
  id: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  maxLength: number | undefined;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState("");

  const commit = () => {
    const trimmed = draft.trim().replace(/,$/, "").trim();
    if (!trimmed) return;
    if (values.includes(trimmed)) {
      setDraft("");
      return;
    }
    onChange([...values, trimmed.slice(0, maxLength)]);
    setDraft("");
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {values.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 text-xs text-on-surface"
          >
            {v}
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="text-outline hover:text-error transition-colors"
              aria-label={`Remover ${v}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {values.length === 0 && (
          <span className="text-xs text-outline italic">Ainda nada adicionado.</span>
        )}
      </div>
      <input
        id={id}
        type="text"
        value={draft}
        aria-label={ariaLabel}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && draft === "" && values.length > 0) {
            e.preventDefault();
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={(e) => {
          const nextTarget = e.relatedTarget as HTMLElement | null;
          if (nextTarget?.closest?.("[data-modal-close], [aria-label='Fechar edição do perfil']")) {
            return;
          }
          commit();
        }}
        className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary"
      />
    </div>
  );
}

function serializeFormState(state: {
  headline: string;
  summary: string;
  industry: string;
  location: string;
  experiences: ExperienceItem[];
  skills: string[];
  languages: string[];
}): string {
  return JSON.stringify(state);
}

/**
 * ProfileEditForm — preenchimento manual do perfil profissional.
 */
export default function ProfileEditForm({
  onSaved,
  onDirtyChange,
  showCsvImport = true,
}: ProfileEditFormProps) {
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const store = useAppStore((s) => s.store);
  const toast = useToast();
  const fieldPrefix = useId();

  const [fullName, setFullName] = useState("");
  const [headline, setHeadline] = useState("");
  const [summary, setSummary] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [experiences, setExperiences] = useState<ExperienceItem[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [baseline, setBaseline] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentSnapshot = useMemo(
    () =>
      serializeFormState({
        headline,
        summary,
        industry,
        location,
        experiences,
        skills,
        languages,
      }),
    [headline, summary, industry, location, experiences, skills, languages],
  );

  const isDirty = baseline !== null && currentSnapshot !== baseline;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  // Carregar o perfil existente para o formulário.
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void store
      .getProfile(ws.id)
      .then((profile) => {
        if (cancelled) return;
        hydrateFrom(profile);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setLoadError(mensagemDeErro(e, "Não foi possível carregar o perfil. Tenta outra vez."));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store, reloadToken]);

  function hydrateFrom(profile: Profile | null) {
    const nextFullName = profile?.fullName ?? "";
    const nextHeadline = profile?.headline ?? "";
    const nextSummary = profile?.summary ?? "";
    const nextIndustry = profile?.industry ?? "";
    const nextLocation = profile?.location ?? "";
    const nextExperiences = profile?.experience?.length ? profile.experience : [];
    const nextSkills = profile?.skills ?? [];
    const nextLanguages = profile?.languages ?? [];

    setFullName(nextFullName);
    setHeadline(nextHeadline);
    setSummary(nextSummary);
    setIndustry(nextIndustry);
    setLocation(nextLocation);
    setExperiences(nextExperiences);
    setSkills(nextSkills);
    setLanguages(nextLanguages);
    setBaseline(
      serializeFormState({
        headline: nextHeadline,
        summary: nextSummary,
        industry: nextIndustry,
        location: nextLocation,
        experiences: nextExperiences,
        skills: nextSkills,
        languages: nextLanguages,
      }),
    );
  }

  if (!ws) {
    return (
      <p className="text-sm text-outline" role="status">
        Completa o onboarding para editares o teu perfil profissional.
      </p>
    );
  }

  const save = async (fields: Partial<Profile>, incoming: "manual" | "csv_import") => {
    setError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const current = await store.getProfile(ws.id);
      const base = emptyProfileFor(
        ws,
        { fullName: user?.name, photoUrl: user?.avatarUrl },
        now,
      );
      const next = applyProfilePatch(current, base, fields, incoming, now);
      await store.saveProfile(next);
      hydrateFrom(next);
      onSaved?.(next);
      return next;
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível guardar o perfil. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    const cleanExperience = experiences
      .map((x) => ({
        ...x,
        title: x.title.trim(),
        company: x.company.trim(),
        startDate: x.startDate.trim(),
        endDate: x.endDate?.trim() || undefined,
        location: x.location?.trim() || undefined,
        description: x.description?.trim() || undefined,
      }))
      .filter((x) => x.title.length > 0 || x.company.length > 0);

    const next = await save(
      {
        headline: headline.trim(),
        summary: summary.trim(),
        industry: industry.trim() || undefined,
        location: location.trim() || undefined,
        experience: cleanExperience,
        skills,
        languages,
      },
      "manual",
    );
    if (next) toast.success("Perfil profissional guardado.");
  };

  const handleCsvImported = async (fields: RedactableProfileFields): Promise<boolean> => {
    try {
      const rules: RedactionRule[] = await store.listRedactionRules(ws.id);
      const { profile: safe } = redactImportedProfile(fields, rules);
      const next = await save(
        {
          headline: safe.headline ?? "",
          summary: safe.summary ?? "",
          industry: safe.industry || undefined,
          location: safe.location || undefined,
        },
        "csv_import",
      );
      if (!next) return false;
      toast.success("Perfil importado do LinkedIn e guardado.");
      return true;
    } catch (e) {
      const msg = mensagemDeErro(e, "Não foi possível importar o perfil. Tenta outra vez.");
      setError(msg);
      toast.error(msg);
      return false;
    }
  };

  if (loading) {
    return <p className="text-sm text-outline" role="status" aria-busy="true">A carregar perfil…</p>;
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-xs text-error"
      >
        <span>{loadError}</span>
        <button
          type="button"
          onClick={() => setReloadToken((n) => n + 1)}
          className="min-h-[36px] rounded-md border border-error/40 bg-surface px-3 py-1.5 text-xs font-medium text-error hover:bg-error/5 transition-colors"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void handleSave();
      }}
      className="space-y-6"
    >
      {showCsvImport && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-outline-variant/40 bg-surface-container-low p-4">
          <div className="max-w-md">
            <p className="text-xs font-semibold text-on-surface">Importar do LinkedIn</p>
            <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
              Tens o export de dados? Importa o{" "}
              <code className="font-mono bg-surface-container px-1 py-0.5 rounded">Profile.csv</code> para
              preencher Headline, About, Industry e Localização de uma vez. As tuas regras de
              confidencialidade são aplicadas ao importar.
            </p>
          </div>
          <ProfileCsvImport onImported={(f) => handleCsvImported(f)} disabled={saving} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={`${fieldPrefix}-fullName`} className="block font-sans text-xs text-on-surface">
            Nome completo
          </label>
          <input
            id={`${fieldPrefix}-fullName`}
            type="text"
            value={fullName}
            maxLength={PROFILE_LIMITS.fullName}
            disabled
            aria-label="Nome completo (vindo da tua sessão)"
            className="mt-1 w-full cursor-not-allowed rounded-xl border border-outline-variant/50 bg-surface-container/50 px-3 py-2 font-sans text-xs text-on-surface-variant"
          />
          <span className="mt-1 block text-xs text-outline">Vem da tua sessão (login ou LinkedIn).</span>
        </div>

        <div>
          <label htmlFor={`${fieldPrefix}-location`} className="block font-sans text-xs text-on-surface">
            Localização
          </label>
          <input
            id={`${fieldPrefix}-location`}
            type="text"
            value={location}
            maxLength={PROFILE_LIMITS.location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Ex: Lisbon, Portugal"
            aria-label="Localização"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldPrefix}-headline`} className="block font-sans text-xs text-on-surface">
            Headline
          </label>
          <input
            id={`${fieldPrefix}-headline`}
            type="text"
            value={headline}
            maxLength={PROFILE_LIMITS.headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="Ex: Founder & CEO · a escalar B2B SaaS de 0 a 1M ARR"
            aria-label="Headline"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary"
          />
          <span className="mt-1 block font-mono text-xs tabular-nums text-outline">
            {headline.length}/{PROFILE_LIMITS.headline}
          </span>
        </div>

        <div>
          <label htmlFor={`${fieldPrefix}-industry`} className="block font-sans text-xs text-on-surface">
            Indústria
          </label>
          <input
            id={`${fieldPrefix}-industry`}
            type="text"
            value={industry}
            maxLength={PROFILE_LIMITS.industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="Ex: Computer Software"
            aria-label="Indústria"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${fieldPrefix}-summary`} className="block font-sans text-xs text-on-surface">
            About / Resumo
          </label>
          <textarea
            id={`${fieldPrefix}-summary`}
            value={summary}
            maxLength={PROFILE_LIMITS.summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="A tua narrativa executiva em 1ª pessoa…"
            aria-label="About ou resumo"
            rows={5}
            className="mt-1 w-full resize-y rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs leading-relaxed text-on-surface focus:border-primary"
          />
          <span className="mt-1 block font-mono text-xs tabular-nums text-outline">
            {summary.length}/{PROFILE_LIMITS.summary}
          </span>
        </div>
      </div>

      {/* ── Experiência ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Briefcase className="h-4 w-4 text-primary" />
          <h3 className="font-serif text-base font-medium text-on-surface">Experiência</h3>
        </div>
        {experiences.map((exp, i) => (
          <div
            key={i}
            className="space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-low p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-title`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Título
                </label>
                <input
                  id={`${fieldPrefix}-exp-${i}-title`}
                  type="text"
                  value={exp.title}
                  maxLength={PROFILE_LIMITS.experienceTitle}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))
                  }
                  placeholder="Ex: VP of Sales"
                  aria-label={`Título da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary"
                />
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-company`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Empresa
                </label>
                <input
                  id={`${fieldPrefix}-exp-${i}-company`}
                  type="text"
                  value={exp.company}
                  maxLength={PROFILE_LIMITS.experienceCompany}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, company: e.target.value } : x)))
                  }
                  placeholder="Ex: Acme B2B"
                  aria-label={`Empresa da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary"
                />
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-start`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Início
                </label>
                <input
                  id={`${fieldPrefix}-exp-${i}-start`}
                  type="text"
                  value={exp.startDate}
                  maxLength={PROFILE_LIMITS.experienceDates}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))
                  }
                  placeholder="Ex: 2023-01"
                  aria-label={`Data de início da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary"
                />
              </div>
              <div>
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-end`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Fim
                </label>
                <input
                  id={`${fieldPrefix}-exp-${i}-end`}
                  type="text"
                  value={exp.endDate ?? ""}
                  maxLength={PROFILE_LIMITS.experienceDates}
                  disabled={exp.isCurrent}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))
                  }
                  placeholder={exp.isCurrent ? "Cargo atual" : "Ex: 2025-06"}
                  aria-label={`Data de fim da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary disabled:opacity-50"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-location`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Local (opcional)
                </label>
                <input
                  id={`${fieldPrefix}-exp-${i}-location`}
                  type="text"
                  value={exp.location ?? ""}
                  maxLength={PROFILE_LIMITS.experienceLocation}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))
                  }
                  placeholder="Ex: Lisboa, Portugal"
                  aria-label={`Local da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor={`${fieldPrefix}-exp-${i}-description`}
                  className="block font-sans text-xs text-on-surface-variant"
                >
                  Descrição (opcional)
                </label>
                <textarea
                  id={`${fieldPrefix}-exp-${i}-description`}
                  value={exp.description ?? ""}
                  maxLength={PROFILE_LIMITS.experienceDescription}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))
                  }
                  placeholder="O que fizeste, com que resultado…"
                  aria-label={`Descrição da experiência ${i + 1}`}
                  rows={3}
                  className="mt-1 w-full resize-y rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs leading-relaxed text-on-surface focus:border-primary"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor={`${fieldPrefix}-exp-${i}-current`}
                className="flex items-center gap-2 text-xs text-on-surface-variant cursor-pointer"
              >
                <input
                  id={`${fieldPrefix}-exp-${i}-current`}
                  type="checkbox"
                  checked={exp.isCurrent}
                  onChange={(e) =>
                    setExperiences(
                      experiences.map((x, j) =>
                        j === i
                          ? { ...x, isCurrent: e.target.checked, endDate: e.target.checked ? "" : x.endDate ?? "" }
                          : x,
                      ),
                    )
                  }
                  className="h-3.5 w-3.5 accent-primary"
                />
                Cargo atual
              </label>
              <button
                type="button"
                onClick={() => setExperiences(experiences.filter((_, j) => j !== i))}
                className="inline-flex min-h-[28px] items-center gap-1.5 rounded px-1.5 text-xs text-outline hover:text-error transition-colors"
                aria-label={`Remover experiência ${i + 1}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setExperiences([...experiences, emptyExperience()])}
          className="flex items-center gap-2 rounded-lg border border-dashed border-outline-variant px-3 py-2 text-xs text-on-surface-variant hover:border-primary/40 hover:text-primary transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Adicionar experiência
        </button>
      </div>

      {/* ── Skills & Idiomas ── */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${fieldPrefix}-skills`}
            className="mb-2 flex items-center gap-2 font-serif text-base font-medium text-on-surface"
          >
            <FileText className="h-4 w-4 text-primary" />
            <span>Competências</span>
          </label>
          <ChipsEditor
            id={`${fieldPrefix}-skills`}
            values={skills}
            onChange={setSkills}
            placeholder="Escreve uma competência e prime Enter"
            maxLength={PROFILE_LIMITS.skill}
            ariaLabel="Adicionar competência"
          />
        </div>
        <div>
          <label
            htmlFor={`${fieldPrefix}-languages`}
            className="mb-2 flex items-center gap-2 font-serif text-base font-medium text-on-surface"
          >
            <FileText className="h-4 w-4 text-primary" />
            <span>Idiomas</span>
          </label>
          <ChipsEditor
            id={`${fieldPrefix}-languages`}
            values={languages}
            onChange={setLanguages}
            placeholder="Escreve um idioma e prime Enter"
            maxLength={PROFILE_LIMITS.language}
            ariaLabel="Adicionar idioma"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error" role="alert">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-primary px-5 py-2 font-sans text-sm font-semibold text-primary-foreground hover:bg-primary-active transition-colors disabled:opacity-60"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? "A guardar…" : "Guardar Alterações"}
        </button>
      </div>
    </form>
  );
}
