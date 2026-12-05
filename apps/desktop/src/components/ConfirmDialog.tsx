import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, LogOut, Trash2, X } from "lucide-react";
import Icon from "./Icon";

export type ConfirmVariant = "danger" | "logout" | "warning" | "primary";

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
      "bg-error text-on-error hover:bg-error/90 focus-visible:ring-2 focus-visible:ring-error/40",
    headerClass: "bg-error/10 border-outline-variant",
  },
  logout: {
    icon: LogOut,
    iconClass: "text-primary",
    confirmClass:
      "bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 focus-visible:ring-2 focus-visible:ring-primary/30",
    headerClass: "bg-primary/[0.08] border-outline-variant",
  },
  warning: {
    icon: AlertTriangle,
    iconClass: "text-warning",
    confirmClass:
      "bg-warning/10 text-warning border border-warning/30 hover:bg-warning/20 focus-visible:ring-2 focus-visible:ring-warning/30",
    headerClass: "bg-warning/[0.08] border-outline-variant",
  },
  primary: {
    icon: CheckCircle2,
    iconClass: "text-primary",
    confirmClass:
      "bg-primary text-primary-foreground hover:bg-primary-active focus-visible:ring-2 focus-visible:ring-primary/40",
    headerClass: "bg-surface-container-low border-outline-variant",
  },
};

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

/**
 * ConfirmDialog — substituição do window.confirm nativo.
 * Alinhado com DESIGN.md: focus trap (Tab/Shift+Tab), Escape e reposição de foco.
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
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  // Captura o foco anterior ao abrir, move foco para "Cancelar" e restaura ao fechar.
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const timer = window.setTimeout(() => {
      cancelRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  // Escape e focus trap (Tab / Shift+Tab) dentro do diálogo.
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancelRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;

      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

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
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onCancel}
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        ref={panelRef}
        className="relative w-full max-w-sm rounded-lg border border-outline-variant bg-surface-container shadow-md overflow-hidden"
      >
        {/* Header strip */}
        <div className={`px-5 pt-5 pb-4 border-b ${cfg.headerClass}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-md bg-surface-container border border-outline-variant`}>
                <Icon icon={cfg.icon} size={18} className={cfg.iconClass} />
              </div>
              <h2
                id="confirm-dialog-title"
                className="font-sans font-semibold text-on-surface text-base leading-tight"
              >
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Fechar"
              className="shrink-0 p-1.5 rounded-sm text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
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
            className="px-4 min-h-[36px] py-2 rounded-sm font-sans text-sm font-medium text-on-surface bg-surface hover:bg-surface-container-low border border-outline-variant transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 min-h-[36px] py-2 rounded-sm font-sans text-sm font-semibold transition-colors ${cfg.confirmClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
