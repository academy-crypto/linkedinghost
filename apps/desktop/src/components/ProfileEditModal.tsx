import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { Profile } from "@ghost/domain";
import ProfileEditForm from "./ProfileEditForm";

interface ProfileEditModalProps {
  open: boolean;
  onClose: () => void;
  /** Recebe o perfil gravado (ex.: para refrescar um cartão aberto por baixo). */
  onSaved?: (profile: Profile) => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

/**
 * Modal "Atualizar perfil profissional" — o `ProfileEditForm` dentro de um
 * modal, em vez de uma secção permanente nas Definições.
 *
 * FECHA SÓ PELO X do canto superior: o fundo não é clicável e o Escape não
 * fecha. Um formulário a meio é exactamente onde um clique acidental no fundo
 * ou um Escape distraído faz o utilizador perder o que escreveu — a única forma
 * de sair é a decisão explícita de fechar. O foco continua preso dentro do
 * modal e é devolvido a quem o abriu.
 */
export default function ProfileEditModal({ open, onClose, onSaved }: ProfileEditModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const opener = document.activeElement as HTMLElement | null;

    // Entra pelo primeiro campo de escrita (se houver) em vez do X: o X é a
    // única forma de sair, mas quem abre este modal quer é escrever.
    const items = getFocusable(dialog);
    const firstField =
      items.find((el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA") ?? items[0];
    firstField?.focus();

    // Tab fica preso dentro do modal. Escape NÃO fecha — é propositado.
    const onKeyDown = (e: KeyboardEvent) => {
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
      opener?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-edit-title"
    >
      {/* Fundo presenteacional: não fecha o modal (só o X fecha). */}
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-hidden="true" />

      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container shadow-2xl animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Cabeçalho — o X é a única forma de fechar o modal. */}
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant/40 bg-surface-container-low px-6 py-4">
          <div>
            <h2 id="profile-edit-title" className="font-serif text-lg font-bold text-on-surface">
              Atualizar perfil profissional
            </h2>
            <p className="mt-0.5 font-sans text-[11px] text-outline">
              Guarda com o botão no fundo do formulário; fecha pelo X.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar edição do perfil"
            className="shrink-0 rounded-lg p-1.5 text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo — o formulário partilhado. */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <ProfileEditForm onSaved={onSaved} />
        </div>
      </div>
    </div>
  );
}
