import { useCallback, useEffect, useRef, useState } from "react";
import { X, Sparkles, Library, ChevronRight } from "lucide-react";
import Icon from "./Icon";
import { useAppStore, type Page } from "../lib/appState";

interface WelcomeModalProps {
  workspaceId: string;
  onClose: () => void;
}

export default function WelcomeModal({ workspaceId, onClose }: WelcomeModalProps) {
  const [welcomeStep, setWelcomeStep] = useState(1);
  const store = useAppStore((s) => s.store);
  const nextStep = useAppStore((s) => s.setPage);

  const confirmRef = useRef<HTMLButtonElement>(null);

  const markWelcomed = useCallback(async () => {
    const { error } = await store.rpc("mark_welcomed", { p_workspace_id: workspaceId });
    if (error) {
      console.warn("[WelcomeModal] mark_welcomed RPC failed:", error);
    }
  }, [store, workspaceId]);

  // Focus trap
  useEffect(() => {
    const timer = setTimeout(() => confirmRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  // Close with Escape at document level
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void markWelcomed();
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [markWelcomed, onClose]);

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
      className="fixed inset-0 z-[150] flex items-center justify-center p-4"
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
      <div className="relative w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-container shadow-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 bg-surface-container-low border-b border-outline-variant/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-surface-container">
              <Sparkles size={20} className="text-primary" />
            </div>
            <h2
              id="welcome-modal-title"
              className="font-serif font-bold text-on-surface text-base leading-tight"
            >
              Bem-vindo ao Ghost Profile
            </h2>
          </div>
          <button
            type="button"
            onClick={goToDashboard}
            aria-label="Fechar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors"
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
                  <Sparkles size={20} className="text-primary" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Editorial Concierge</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    A tua assistente de IA para gerar conteúdos, storyboards e campanhas.
                    Começa por ligar o concierge no Sidebar.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Library size={20} className="text-primary" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Banco de Histórias</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    Guarda factos, números e citações. O Architect usa isto para criar
                    conteúdos credíveis e diferenciados.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Icon icon={Sparkles} size={20} className="text-primary" />
                </div>
                <div>
                  <h3 className="font-sans font-semibold text-on-surface">Gera o teu primeiro rascunho</h3>
                  <p className="font-sans text-sm text-on-surface-variant mt-1">
                    Vai ao Concierge ou ao Architect e clica em "Gerar conteúdo".
                    Em segundos tens um post ou artigo para revir.
                  </p>
                </div>
              </div>
              <div className="flex justify-end mt-4">
                <button
                  ref={confirmRef}
                  type="button"
                  onClick={() => setWelcomeStep(2)}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl font-sans text-sm font-semibold bg-primary text-surface hover:bg-primary/90 transition-all"
                >
                  Continuar
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}

          {welcomeStep === 2 && (
            <div className="space-y-6">
              <p className="font-sans text-sm text-on-surface-variant text-center">
                Podes voltar a ler isto a qualquer momento na central de notificações.
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => goToPage("concierge")}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <Sparkles size={20} className="text-primary" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Abrir Editorial Concierge
                  </span>
                  <ChevronRight size={16} className="text-outline" />
                </button>

                <button
                  type="button"
                  onClick={() => goToPage("stories")}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <Library size={20} className="text-primary" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Abrir Banco de Histórias
                  </span>
                  <ChevronRight size={16} className="text-outline" />
                </button>

                <button
                  type="button"
                  onClick={goToDashboard}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border border-outline-variant/60 bg-surface-container hover:bg-surface-container-high hover:border-primary/40 transition-colors"
                >
                  <Icon icon={Sparkles} size={20} className="text-primary" />
                  <span className="font-sans text-sm font-medium text-on-surface flex-1 text-left">
                    Ir para o Dashboard
                  </span>
                  <ChevronRight size={16} className="text-outline" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
