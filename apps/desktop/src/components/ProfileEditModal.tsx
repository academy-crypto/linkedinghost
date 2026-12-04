import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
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
 * Fecha pelo X ou por Escape através de `handleRequestClose()` (se houver
 * alterações por guardar, pede confirmação explícita antes de descartar).
 * O fundo não é clicável. O foco fica preso dentro do modal e é devolvido a quem o abriu.
 */
export default function ProfileEditModal({ open, onClose, onSaved }: ProfileEditModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const handleRequestClose = useCallback(() => {
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [isDirty, onClose]);

  const handleRequestCloseRef = useRef(handleRequestClose);
  handleRequestCloseRef.current = handleRequestClose;

  useEffect(() => {
    if (!open) {
      setIsDirty(false);
      setConfirmDiscard(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const opener = document.activeElement as HTMLElement | null;

    // Entra pelo primeiro campo de escrita (se houver) em vez do X:
    // quem abre este modal quer é escrever.
    const items = getFocusable(dialog);
    const firstField =
      items.find((el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA") ?? items[0];
    firstField?.focus();

    // Tab fica preso dentro do modal; Escape aciona handleRequestClose() com guarda de dirty state.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleRequestCloseRef.current();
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
      opener?.focus?.();
    };
  }, [open]);

  const handleSaved = useCallback(
    (profile: Profile) => {
      setIsDirty(false);
      setConfirmDiscard(false);
      onSaved?.(profile);
    },
    [onSaved],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-edit-title"
    >
      {/* Fundo presenteacional: não fecha o modal (só o X fecha). Sem backdrop-blur (DESIGN.md). */}
      <div className="absolute inset-0 bg-black/70" aria-hidden="true" />

      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container shadow-lg"
      >
        {/* Cabeçalho — o X é a única forma de fechar o modal. */}
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-low px-6 py-4">
          <div>
            <h2 id="profile-edit-title" className="font-serif text-lg font-bold text-on-surface">
              Atualizar perfil profissional
            </h2>
            <p className="mt-0.5 font-sans text-xs text-outline">
              Guarda com o botão no fundo do formulário; fecha pelo X.
            </p>
          </div>
          <button
            type="button"
            data-modal-close="true"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRequestClose}
            aria-label="Fechar edição do perfil"
            className="shrink-0 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md p-1.5 text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Aviso ao tentar fechar com alterações não guardadas */}
        {confirmDiscard && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-warning/30 bg-warning/[0.08] px-6 py-3 text-xs"
          >
            <div className="flex items-center gap-2 text-on-surface">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              <span>Tens alterações por guardar. Queres sair sem guardar?</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
              >
                Continuar a editar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
                className="rounded-md bg-error px-3 py-1.5 font-sans text-xs font-semibold text-on-error hover:opacity-90 transition-opacity"
              >
                Descartar e fechar
              </button>
            </div>
          </div>
        )}

        {/* Corpo — o formulário partilhado. */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <ProfileEditForm onSaved={handleSaved} onDirtyChange={setIsDirty} />
        </div>
      </div>
    </div>
  );
}
