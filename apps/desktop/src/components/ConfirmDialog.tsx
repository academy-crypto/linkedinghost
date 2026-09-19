import { useEffect, useRef } from "react";
import { AlertTriangle, LogOut, Trash2, X } from "lucide-react";
import Icon from "./Icon";

export type ConfirmVariant = "danger" | "logout" | "warning";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  onConfirm: () => void;
  onCancel: () => void;
}

const VARIANT_CONFIG: Record<
  ConfirmVariant,
  { icon: typeof Trash2; iconClass: string; confirmClass: string; headerClass: string }
> = {
  danger: {
    icon: Trash2,
    iconClass: "text-error",
    confirmClass:
      "bg-error text-on-error hover:bg-error/90 focus-visible:ring-error/40",
    headerClass: "bg-error/10 border-error/20",
  },
  logout: {
    icon: LogOut,
    iconClass: "text-primary",
    confirmClass:
      "bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 focus-visible:ring-primary/30",
    headerClass: "bg-primary/8 border-primary/20",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-tertiary",
    confirmClass:
      "bg-tertiary/15 text-tertiary border border-tertiary/30 hover:bg-tertiary/25 focus-visible:ring-tertiary/30",
    headerClass: "bg-tertiary/8 border-tertiary/20",
  },
};

/**
 * ConfirmDialog — substituição do window.confirm nativo.
 * Reutilizável em toda a app para ações destrutivas (delete, logout, cancelar subscrição, etc.).
 *
 * Uso:
 *   <ConfirmDialog
 *     open={confirmOpen}
 *     title="Remover história?"
 *     description="Esta ação não pode ser revertida."
 *     variant="danger"
 *     onConfirm={handleDelete}
 *     onCancel={() => setConfirmOpen(false)}
 *   />
 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "danger",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cfg = VARIANT_CONFIG[variant];
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // Focus trap: foca o botão "Cancelar" quando abre (mais seguro para ações destrutivas)
  useEffect(() => {
    if (open) {
      setTimeout(() => cancelRef.current?.focus(), 50);
    }
  }, [open]);

  // Fechar com Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onCancel}
        aria-hidden="true"
      />

      {/* Panel */}
      <div className="relative w-full max-w-sm rounded-2xl border border-outline-variant/60 bg-surface-container shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header strip */}
        <div className={`px-5 pt-5 pb-4 border-b ${cfg.headerClass}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-xl bg-surface-container ${cfg.headerClass}`}>
                <Icon icon={cfg.icon} size={20} className={cfg.iconClass} />
              </div>
              <h2
                id="confirm-dialog-title"
                className="font-serif font-bold text-on-surface text-base leading-tight"
              >
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Fechar"
              className="shrink-0 p-1.5 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <Icon icon={X} size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        {description && (
          <div className="px-5 py-4">
            <p className="font-sans text-sm text-on-surface-variant leading-relaxed">
              {description}
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="px-5 pb-5 pt-2 flex items-center justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl font-sans text-sm font-medium text-on-surface-variant bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/40 hover:border-outline/60 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl font-sans text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 ${cfg.confirmClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
