import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import Icon from "./Icon";

interface ModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}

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
 * ModalDialog — caixa de diálogo acessível com focus trap, Escape e reposição de foco.
 * Alinhado com docs/DESIGN.md (Editorial Instrument, sem cartões aninhados).
 */
export default function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = "max-w-lg",
  closeOnBackdrop = true,
  children,
}: ModalDialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={subtitle ? descId : undefined}
    >
      <div
        className="absolute inset-0 bg-black/60"
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto rounded-md border border-outline-variant bg-surface-container p-6 shadow-md focus:outline-none`}
      >
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-outline-variant/60 pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-serif text-lg font-semibold text-on-surface leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p id={descId} className="mt-1 text-xs text-on-surface-variant">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="shrink-0 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
          >
            <Icon icon={X} size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
