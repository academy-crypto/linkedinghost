import { useEffect, useRef, useState } from "react";
import { Briefcase, Edit3, MapPin, X } from "lucide-react";
import type { Profile } from "@ghost/domain";
import { useAppStore } from "../lib/appState";
import ProfileSourceBadge from "./ProfileSourceBadge";
import ProfileEditModal from "./ProfileEditModal";

interface ProfileCardProps {
  open: boolean;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

/** Iniciais a partir do nome — mesmo algoritmo do avatar do Concierge. */
function initialsOf(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

/**
 * ProfileCard — pré-visualização do perfil profissional ao estilo LinkedIn.
 *
 * Até aqui não existia nenhum sítio na app que mostrasse o perfil junto: o
 * `Architect` mostrava só o badge de proveniência e os geradores de IA
 * mostravam texto que não ia para lado nenhum. Este cartão fecha o ciclo —
 * o que o utilizador preencheu/importou/gerou aparece como vai aparecer.
 *
 * Acessibilidade: `role="dialog"` + `aria-modal`, Escape fecha, o Tab fica
 * preso dentro do modal e o foco é devolvido ao elemento que o abriu. A
 * auditoria anterior já apanhou a app sem atributos aria; este modal não
 * aumenta essa dívida.
 */
export default function ProfileCard({ open, onClose }: ProfileCardProps) {
  const appState = useAppStore();
  const ws = appState.workspace;
  const dialogRef = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  // Lido pelo listener de teclado (ref, para o handler ver o valor actual sem
  // reinscrever o efeito): com o modal de edição aberto por cima, o Escape e o
  // Tab deste cartão ficam inertes — quem manda é o modal de cima.
  const editOpenRef = useRef(false);
  useEffect(() => {
    editOpenRef.current = editOpen;
  }, [editOpen]);

  // Carrega só enquanto aberto: não há razão para ler o perfil se ninguém
  // está a olhar para o cartão.
  useEffect(() => {
    if (!open || !ws) return;
    let cancelled = false;
    setLoading(true);
    void appState.store.getProfile(ws.id).then((p) => {
      if (cancelled) return;
      setProfile(p);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, ws?.id]);

  // Foco preso + Escape + devolução do foco a quem abriu.
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const opener = document.activeElement as HTMLElement | null;

    // Entra no diálogo com o foco no primeiro elemento focável.
    const items = getFocusable(dialog);
    (items[0] ?? dialog).focus();

    const onKeyDown = (e: KeyboardEvent) => {
      // Com o modal de edição aberto por cima, o teclado é dele.
      if (editOpenRef.current) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = getFocusable(dialog);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      // Devolve o foco a quem abriu o cartão (botão de pré-visualizar).
      opener?.focus?.();
    };
  }, [open, onClose]);

  const displayName = profile?.fullName || ws?.name || "";
  const avatar = profile?.photoUrl || appState.user?.avatarUrl;

  useEffect(() => {
    if (!open) return;
    setImgError(false);
  }, [open, avatar]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-card-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Painel */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container shadow-2xl animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant/40 bg-surface-container-low px-6 py-5">
          <div className="flex items-center gap-4">
            {avatar && !imgError ? (
              <img
                src={avatar}
                alt={displayName}
                onError={() => setImgError(true)}
                className="h-16 w-16 rounded-full border-2 border-primary/30 object-cover"
              />
            ) : (
              <div
                className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-primary/30 bg-primary/15 font-serif text-xl font-bold text-primary"
                aria-hidden="true"
              >
                {initialsOf(displayName)}
              </div>
            )}
            <div className="min-w-0">
              <h2
                id="profile-card-title"
                className="font-serif text-xl font-bold leading-tight text-on-surface"
              >
                {displayName}
              </h2>
              {profile?.headline ? (
                <p className="mt-1 font-sans text-sm text-on-surface-variant">{profile.headline}</p>
              ) : (
                <p className="mt-1 font-sans text-xs italic text-on-surface-variant">Sem headline definida</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pré-visualização do perfil"
            className="shrink-0 rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {loading ? (
            <p className="text-sm text-on-surface-variant" role="status" aria-busy="true">
              A carregar perfil…
            </p>
          ) : !profile ? (
            // Estado vazio: sem perfil gravado. Um cartão vazio pareceria um
            // bug; o convite explícito diz ao utilizador o que fazer.
            <div className="rounded-xl border border-dashed border-outline-variant/60 bg-surface-container p-6 text-center">
              <p className="font-serif text-base font-medium text-on-surface">Ainda não há perfil</p>
              <p className="mt-1.5 font-sans text-xs leading-relaxed text-on-surface-variant">
                Preenche a tua headline, About, experiência e competências, ou importa o teu{" "}
                <code className="font-mono">Profile.csv</code> do LinkedIn. É assim que vão aparecer
                aqui.
              </p>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Preencher o meu perfil
              </button>
            </div>
          ) : (
            <>
              {(profile.industry || profile.location) && (
                <div className="flex flex-wrap gap-2">
                  {profile.industry && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
                      {profile.industry}
                    </span>
                  )}
                  {profile.location && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
                      <MapPin className="h-3 w-3" />
                      {profile.location}
                    </span>
                  )}
                </div>
              )}

              <section>
                <h3 className="mb-1.5 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                  About
                </h3>
                {profile.summary ? (
                  <p className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-on-surface">
                    {profile.summary}
                  </p>
                ) : (
                  <p className="font-sans text-xs italic text-on-surface-variant">Sem About definido.</p>
                )}
              </section>

              {/* Secções colapsáveis — <details> dá a interação e a
                  acessibilidade sem JavaScript extra. */}
              <section>
                <details open>
                  <summary className="flex cursor-pointer items-center gap-2 font-serif text-base font-medium text-on-surface hover:text-primary transition-colors">
                    <Briefcase className="h-4 w-4 text-primary" />
                    Experiência
                    <span className="font-sans text-xs font-normal text-on-surface-variant">
                      ({profile.experience.length})
                    </span>
                  </summary>
                  {profile.experience.length === 0 ? (
                    <p className="mt-2 font-sans text-xs italic text-on-surface-variant">
                      Sem experiência registada — adiciona-a em Definições.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-3 border-l border-outline-variant/40 pl-4">
                      {profile.experience.map((exp, i) => (
                        <li key={i} className="relative">
                          <span
                            className="absolute -left-[1.42rem] top-1.5 h-2 w-2 rounded-full bg-primary/70"
                            aria-hidden="true"
                          />
                          <p className="font-sans text-sm font-semibold text-on-surface">
                            {exp.title}
                            {exp.company && (
                              <span className="font-normal text-on-surface-variant"> · {exp.company}</span>
                            )}
                          </p>
                          {(exp.startDate || exp.endDate || exp.location) && (
                            <p className="mt-0.5 font-mono text-xs text-on-surface-variant">
                              {[exp.startDate, exp.endDate || (exp.isCurrent ? "atual" : null), exp.location]
                                .filter(Boolean)
                                .join(" — ")}
                            </p>
                          )}
                          {exp.description && (
                            <p className="mt-1 font-sans text-xs leading-relaxed text-on-surface-variant">
                              {exp.description}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </section>

              <section>
                <details open={profile.skills.length === 0}>
                  <summary className="cursor-pointer font-serif text-base font-medium text-on-surface hover:text-primary transition-colors">
                    Competências <span className="font-sans text-xs font-normal text-on-surface-variant">({profile.skills.length})</span>
                  </summary>
                  {profile.skills.length === 0 ? (
                    <p className="mt-2 font-sans text-xs italic text-on-surface-variant">
                      Sem competências registadas — adiciona-as em Definições.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {profile.skills.map((s) => (
                        <span
                          key={s}
                          className="rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-on-surface-variant"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </details>
              </section>

              <section>
                <details open={profile.languages.length === 0}>
                  <summary className="cursor-pointer font-serif text-base font-medium text-on-surface hover:text-primary transition-colors">
                    Idiomas <span className="font-sans text-xs font-normal text-on-surface-variant">({profile.languages.length})</span>
                  </summary>
                  {profile.languages.length === 0 ? (
                    <p className="mt-2 font-sans text-xs italic text-on-surface-variant">
                      Sem idiomas registados — adiciona-os em Definições.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {profile.languages.map((l) => (
                        <span
                          key={l}
                          className="rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-xs text-on-surface-variant"
                        >
                          {l}
                        </span>
                      ))}
                    </div>
                  )}
                </details>
              </section>
            </>
          )}
        </div>

        {/* Rodapé: proveniência + edição */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/40 bg-surface-container-low px-6 py-4">
          {profile ? (
            <ProfileSourceBadge profile={profile} />
          ) : (
            <span className="font-sans text-xs text-on-surface-variant">Perfil não preenchido</span>
          )}
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/60 bg-surface-container px-4 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Editar Perfil
          </button>
        </div>
      </div>

      {/* Modal de edição, por cima do cartão. `onSaved` refresca este cartão
          para o utilizador ver a alteração logo que fecha a edição. */}
      <ProfileEditModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={setProfile}
      />
    </div>
  );
}
