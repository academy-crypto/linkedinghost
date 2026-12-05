import { useCallback, useEffect, useRef, useState } from "react";
import { X, Sparkles, Library, ChevronRight, ChevronLeft, Layers, PenTool, LayoutDashboard, ShieldCheck } from "lucide-react";
import Icon from "./Icon";
import { useAppStore, type Page } from "../lib/appState";

interface WelcomeModalProps {
  workspaceId: string;
  onClose: () => void;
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

export default function WelcomeModal({ workspaceId, onClose }: WelcomeModalProps) {
  const [welcomeStep, setWelcomeStep] = useState(1);
  const [ndaCount, setNdaCount] = useState<number | null>(null);
  const store = useAppStore((s) => s.store);
  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);
  const nextStep = useAppStore((s) => s.setPage);

  useEffect(() => {
    let cancelled = false;
    if (typeof store.listRedactionRules === "function") {
      void store
        .listRedactionRules(workspaceId)
        .then((rules) => {
          if (!cancelled) setNdaCount(rules.filter((r) => r.isActive).length);
        })
        .catch(() => {
          if (!cancelled) setNdaCount(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [store, workspaceId]);

  const panelRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const markWelcomed = useCallback(async () => {
    const { error } = await store.rpc("mark_welcomed", { p_workspace_id: workspaceId });
    if (error) {
      console.warn("[WelcomeModal] mark_welcomed RPC failed:", error);
    }
  }, [store, workspaceId]);

  // Captura o foco anterior ao abrir e restaura ao fechar
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, []);

  // Move foco inicial no passo atual
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (welcomeStep === 1) {
        confirmRef.current?.focus();
      } else {
        backRef.current?.focus();
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [welcomeStep]);

  // Escape e focus trap (Tab / Shift+Tab) dentro do diálogo
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void markWelcomed();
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
  }, [markWelcomed]);

  const goToDashboard = () => {
    void markWelcomed();
    nextStep("dashboard");
    onClose();
  };

  const goToPage = (page: Page) => {
    void markWelcomed();
    nextStep(page);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-modal-title"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70"
        onClick={goToDashboard}
        aria-hidden="true"
      />

      {/* Panel */}
      <div
        ref={panelRef}
        className="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-md border border-outline-variant bg-surface-container"
      >
        {/* Header */}
        <div className="px-6 pt-6 pb-4 bg-surface-container-low border-b border-outline-variant/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-md bg-surface-container">
              <Sparkles size={20} className="text-primary" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="welcome-modal-title"
                className="font-serif font-medium text-on-surface text-base leading-tight"
              >
                {workspace?.name ? `Bem-vindo a "${workspace.name}"` : "Bem-vindo ao Ghost Profile"}
              </h2>
              {ndaCount !== null && (
                <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-on-surface-variant">
                  <ShieldCheck size={12} className={ndaCount > 0 ? "text-success" : "text-warning"} aria-hidden="true" />
                  <span>
                    {ndaCount > 0
                      ? `Escudo NDA ativo (${ndaCount} regra(s))`
                      : "Sem regras NDA configuradas neste workspace"}
                  </span>
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={goToDashboard}
            aria-label="Fechar"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <Icon icon={X} size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-6">
          {welcomeStep === 1 && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Layers size={20} className="text-primary" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Modo Concierge</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    O teu assistente editorial de IA para gerar conteúdos, guiões e lotes semanais.
                    Começa por abrir o Modo Concierge no menu lateral.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Library size={20} className="text-primary" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Banco de Histórias</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    Guarda factos, números e citações. O Arquiteto Editorial usa isto para criar
                    conteúdos credíveis e diferenciados.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <PenTool size={20} className="text-primary" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Gera o teu primeiro rascunho</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    Vai ao Modo Concierge ou ao Arquiteto Editorial e clica em &quot;Gerar narrativa com IA&quot;.
                    Em segundos tens um post para rever.
                  </p>
                </div>
              </div>
              <div className="flex justify-end mt-4">
                <button
                  ref={confirmRef}
                  type="button"
                  onClick={() => setWelcomeStep(2)}
                  className="flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-md font-sans text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary-active transition-colors"
                >
                  Continuar
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {welcomeStep === 2 && (
            <div className="space-y-6">
              <p className="font-sans text-sm text-on-surface-variant text-center">
                {user?.demo
                  ? "No modo demonstração, podes aceder a estes módulos a qualquer momento no menu lateral."
                  : "Podes aceder a estas ferramentas a qualquer momento no menu lateral ou na Mesa Editorial."}
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => goToPage("concierge")}
                  className="w-full min-h-[44px] flex items-center gap-3 px-4 py-3 rounded-md border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <Layers size={20} className="text-primary" aria-hidden="true" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Abrir Modo Concierge
                  </span>
                  <ChevronRight size={16} className="text-outline" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => goToPage("stories")}
                  className="w-full min-h-[44px] flex items-center gap-3 px-4 py-3 rounded-md border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <Library size={20} className="text-primary" aria-hidden="true" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Abrir Banco de Histórias
                  </span>
                  <ChevronRight size={16} className="text-outline" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={goToDashboard}
                  className="w-full min-h-[44px] flex items-center gap-3 px-4 py-3 rounded-md border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <LayoutDashboard size={20} className="text-primary" aria-hidden="true" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Abrir Mesa Editorial
                  </span>
                  <ChevronRight size={16} className="text-outline" aria-hidden="true" />
                </button>
              </div>

              <div className="flex justify-start">
                <button
                  ref={backRef}
                  type="button"
                  onClick={() => setWelcomeStep(1)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl border border-outline-variant bg-surface-container-low font-sans text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                  <span>Voltar</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
