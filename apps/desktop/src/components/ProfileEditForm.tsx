import { useEffect, useState } from "react";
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
  values,
  onChange,
  placeholder,
  maxLength,
  ariaLabel,
}: {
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
        onBlur={commit}
        className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
      />
    </div>
  );
}

/**
 * ProfileEditForm — preenchimento manual do perfil profissional.
 *
 * Até aqui a ÚNICA forma de preencher headline/About era importar o
 * `Profile.csv`; um utilizador sem o export (ou que prefere escrever) não
 * tinha onde. Este formulário cobre os quatro campos de texto mais
 * experiência, skills e idiomas — nenhum deles preenchível por CSV.
 *
 * Grava SEMPRE por merge (`applyProfilePatch`): parte do perfil existente e
 * só substitui os campos que o formulário toca. A identidade (nome, foto) e
 * a proveniência de um import anterior nunca são levadas por uma edição.
 */
export default function ProfileEditForm({ onSaved, showCsvImport = true }: ProfileEditFormProps) {
  const appState = useAppStore();
  const ws = appState.workspace;
  const toast = useToast();

  const [fullName, setFullName] = useState("");
  const [headline, setHeadline] = useState("");
  const [summary, setSummary] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [experiences, setExperiences] = useState<ExperienceItem[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Carregar o perfil existente para o formulário. Se não houver, os campos
  // arrancam vazios e a primeira gravação cria-o a partir do base do workspace.
  useEffect(() => {
    if (!ws) return;
    let cancelled = false;
    void appState.store.getProfile(ws.id).then((profile) => {
      if (cancelled) return;
      hydrateFrom(profile);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [ws?.id]);

  function hydrateFrom(profile: Profile | null) {
    setFullName(profile?.fullName ?? "");
    setHeadline(profile?.headline ?? "");
    setSummary(profile?.summary ?? "");
    setIndustry(profile?.industry ?? "");
    setLocation(profile?.location ?? "");
    setExperiences(profile?.experience?.length ? profile.experience : []);
    setSkills(profile?.skills ?? []);
    setLanguages(profile?.languages ?? []);
  }

  if (!ws) {
    return (
      <p className="text-sm text-outline" role="status">
        Completa o onboarding para editares o teu perfil profissional.
      </p>
    );
  }

  /**
   * Guarda o estado do formulário no perfil do workspace.
   *
   * `incoming` distingue uma edição manual de um import: só quem chama sabe
   * qual foi, e a regra de proveniência (`mergeProfileProvenance`) decide o
   * badge a partir daí.
   */
  const save = async (fields: Partial<Profile>, incoming: "manual" | "csv_import") => {
    setError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const current = await appState.store.getProfile(ws.id);
      const base = emptyProfileFor(
        ws,
        { fullName: appState.user?.name, photoUrl: appState.user?.avatarUrl },
        now,
      );
      const next = applyProfilePatch(current, base, fields, incoming, now);
      await appState.store.saveProfile(next);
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
    // Filtra experiências totalmente em branco — o utilizador pode ter
    // adicionado uma linha a mais e deixado vazia; gravá-la seria ruído no
    // cartão e falharia o `min(1)` do ExperienceItemSchema.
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

  /**
   * Import do `Profile.csv` a partir do formulário: o texto importado passa
   * pelas regras de redação do workspace (a mesma regra do onboarding — o
   * `Summary` do export é onde o nome do empregador aparece com mais
   * frequência) e o resultado recarrega ESTE formulário, para o utilizador
   * não ficar a olhar para campos obsoletos.
   */
  const handleCsvImported = async (fields: RedactableProfileFields) => {
    const rules: RedactionRule[] = await appState.store.listRedactionRules(ws.id);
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
    if (next) toast.success("Perfil importado do LinkedIn e guardado.");
  };

  if (loading) {
    return <p className="text-sm text-outline" role="status" aria-busy="true">A carregar perfil…</p>;
  }

  return (
    <div className="space-y-6">
      {showCsvImport && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-outline-variant/40 bg-surface-container-low p-4">
          <div className="max-w-md">
            <p className="text-xs font-semibold text-on-surface">Importar do LinkedIn</p>
            <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
              Tens o export de dados? Importa o{" "}
              <code className="font-mono bg-surface-container px-1 py-0.5 rounded">Profile.csv</code> para
              preencher Headline, About, Industry e Localização de uma vez. As tuas regras de
              confidencialidade são aplicadas ao importar.
            </p>
          </div>
          <ProfileCsvImport onImported={(f) => void handleCsvImported(f)} disabled={saving} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="font-sans text-xs text-on-surface">Nome completo</span>
          <input
            type="text"
            value={fullName}
            maxLength={PROFILE_LIMITS.fullName}
            disabled
            aria-label="Nome completo (vindo da tua sessão)"
            className="mt-1 w-full cursor-not-allowed rounded-xl border border-outline-variant/50 bg-surface-container/50 px-3 py-2 font-sans text-xs text-on-surface-variant"
          />
          <span className="mt-1 block text-[10px] text-outline">Vem da tua sessão (login ou LinkedIn).</span>
        </label>

        <label className="block">
          <span className="font-sans text-xs text-on-surface">Localização</span>
          <input
            type="text"
            value={location}
            maxLength={PROFILE_LIMITS.location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Ex: Lisbon, Portugal"
            aria-label="Localização"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="font-sans text-xs text-on-surface">Headline</span>
          <input
            type="text"
            value={headline}
            maxLength={PROFILE_LIMITS.headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="Ex: Founder & CEO · a escalar B2B SaaS de 0 a 1M ARR"
            aria-label="Headline"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
          />
          <span className="mt-1 block text-[10px] text-outline">
            {headline.length}/{PROFILE_LIMITS.headline}
          </span>
        </label>

        <label className="block">
          <span className="font-sans text-xs text-on-surface">Indústria</span>
          <input
            type="text"
            value={industry}
            maxLength={PROFILE_LIMITS.industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="Ex: Computer Software"
            aria-label="Indústria"
            className="mt-1 w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="font-sans text-xs text-on-surface">About / Resumo</span>
          <textarea
            value={summary}
            maxLength={PROFILE_LIMITS.summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="A tua narrativa executiva em 1ª pessoa…"
            aria-label="About ou resumo"
            rows={5}
            className="mt-1 w-full resize-y rounded-xl border border-outline-variant bg-surface px-3 py-2 font-sans text-xs leading-relaxed text-on-surface focus:border-primary focus:outline-none"
          />
          <span className="mt-1 block text-[10px] text-outline">
            {summary.length}/{PROFILE_LIMITS.summary}
          </span>
        </label>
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
              <label className="block">
                <span className="font-sans text-[11px] text-on-surface-variant">Título</span>
                <input
                  type="text"
                  value={exp.title}
                  maxLength={PROFILE_LIMITS.experienceTitle}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))
                  }
                  placeholder="Ex: VP of Sales"
                  aria-label={`Título da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-sans text-[11px] text-on-surface-variant">Empresa</span>
                <input
                  type="text"
                  value={exp.company}
                  maxLength={PROFILE_LIMITS.experienceCompany}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, company: e.target.value } : x)))
                  }
                  placeholder="Ex: Acme B2B"
                  aria-label={`Empresa da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-sans text-[11px] text-on-surface-variant">Início</span>
                <input
                  type="text"
                  value={exp.startDate}
                  maxLength={PROFILE_LIMITS.experienceDates}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))
                  }
                  placeholder="Ex: 2023-01"
                  aria-label={`Data de início da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-sans text-[11px] text-on-surface-variant">Fim</span>
                <input
                  type="text"
                  value={exp.endDate ?? ""}
                  maxLength={PROFILE_LIMITS.experienceDates}
                  disabled={exp.isCurrent}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))
                  }
                  placeholder={exp.isCurrent ? "Cargo atual" : "Ex: 2025-06"}
                  aria-label={`Data de fim da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary focus:outline-none disabled:opacity-50"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="font-sans text-[11px] text-on-surface-variant">Local (opcional)</span>
                <input
                  type="text"
                  value={exp.location ?? ""}
                  maxLength={PROFILE_LIMITS.experienceLocation}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))
                  }
                  placeholder="Ex: Lisboa, Portugal"
                  aria-label={`Local da experiência ${i + 1}`}
                  className="mt-1 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="font-sans text-[11px] text-on-surface-variant">Descrição (opcional)</span>
                <textarea
                  value={exp.description ?? ""}
                  maxLength={PROFILE_LIMITS.experienceDescription}
                  onChange={(e) =>
                    setExperiences(experiences.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))
                  }
                  placeholder="O que fizeste, com que resultado…"
                  aria-label={`Descrição da experiência ${i + 1}`}
                  rows={3}
                  className="mt-1 w-full resize-y rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 font-sans text-xs leading-relaxed text-on-surface focus:border-primary focus:outline-none"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-[11px] text-on-surface-variant">
                <input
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
                className="flex items-center gap-1.5 text-[11px] text-outline hover:text-error transition-colors"
                aria-label={`Remover experiência ${i + 1}`}
              >
                <Trash2 className="h-3 w-3" />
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
          <div className="mb-2 flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            <h3 className="font-serif text-base font-medium text-on-surface">Competências</h3>
          </div>
          <ChipsEditor
            values={skills}
            onChange={setSkills}
            placeholder="Escreve uma competência e prime Enter"
            maxLength={PROFILE_LIMITS.skill}
            ariaLabel="Adicionar competência"
          />
        </div>
        <div>
          <div className="mb-2 flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            <h3 className="font-serif text-base font-medium text-on-surface">Idiomas</h3>
          </div>
          <ChipsEditor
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
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 font-sans text-sm font-semibold text-[#581e08] hover:bg-[#cf7a5e] hover:text-white transition-colors disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? "A guardar…" : "Guardar Alterações"}
        </button>
      </div>
    </div>
  );
}
