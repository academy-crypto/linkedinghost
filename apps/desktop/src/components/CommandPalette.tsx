import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Layers, Search } from "lucide-react";
import { CAREER_LEVEL_LABELS, type Workspace } from "@ghost/domain";
import type { Page, UserWorkspaceOption } from "../lib/appState";

const QUICK_ROUTES: Array<{ page: Page; label: string; keywords: string }> = [
  { page: "dashboard", label: "Mesa Editorial", keywords: "inicio home dashboard resumo" },
  { page: "architect", label: "Arquiteto Editorial", keywords: "escrever narrativa ia perfil" },
  { page: "composer", label: "Compositor Multi-Canal", keywords: "editor post canal rascunho" },
  { page: "concierge", label: "Modo Concierge", keywords: "lote executivo p4 pacote" },
  { page: "calendar", label: "Calendário Editorial", keywords: "agenda datas semana" },
  { page: "queue", label: "Fila & Entregas", keywords: "publicar fila linkedin" },
  { page: "vault", label: "Acervo Editorial (Histórias & Media)", keywords: "historias media acervo" },
  { page: "network", label: "Rede & Pipeline", keywords: "contactos leads crm networking" },
  { page: "performance", label: "Analítica & Progresso", keywords: "metricas ssi maturidade progresso" },
  { page: "billing", label: "Planos & Subscrição", keywords: "creditos planos fatura" },
  { page: "settings", label: "Definições & Escudo NDA", keywords: "nda voz oauth definicoes" },
  { page: "suporte", label: "Suporte & Manual", keywords: "ajuda suporte manual" },
];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: Page) => void;
  activeWorkspace: Workspace | null;
  workspaces: UserWorkspaceOption[];
  onSwitchWorkspace?: (workspaceId: string) => void | Promise<void>;
}

export default function CommandPalette({
  open,
  onClose,
  onNavigate,
  activeWorkspace,
  workspaces,
  onSwitchWorkspace,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();
  const filteredRoutes = useMemo(() => {
    if (!q) return QUICK_ROUTES;
    return QUICK_ROUTES.filter(
      (r) => r.label.toLowerCase().includes(q) || r.keywords.includes(q) || r.page.includes(q),
    );
  }, [q]);

  const filteredWorkspaces = useMemo(() => {
    if (workspaces.length <= 1) return [];
    if (!q) return workspaces;
    return workspaces.filter((w) => w.workspace.name.toLowerCase().includes(q));
  }, [workspaces, q]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[125] flex items-start justify-center pt-16 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Navegação rápida (Ctrl+K)"
    >
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-md border border-outline-variant bg-surface-container shadow-lg">
        <div className="flex items-center gap-2.5 border-b border-outline-variant px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
          <label htmlFor="command-palette-input" className="sr-only">
            Ir para página ou workspace
          </label>
          <input
            id="command-palette-input"
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para módulo ou trocar de workspace..."
            className="w-full bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
          <kbd className="rounded border border-outline-variant bg-surface-container-low px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-outline-variant/50">
          {filteredWorkspaces.length > 0 && (
            <div className="p-2 space-y-1">
              <p className="px-2 py-1 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                Trocar Workspace
              </p>
              {filteredWorkspaces.map((item) => {
                const isCurrent = item.workspace.id === activeWorkspace?.id;
                return (
                  <button
                    key={item.workspace.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      if (!isCurrent) void onSwitchWorkspace?.(item.workspace.id);
                    }}
                    className="flex w-full min-h-[38px] items-center justify-between gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs hover:bg-surface-container-high transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Layers className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="truncate font-medium text-on-surface">{item.workspace.name}</span>
                    </span>
                    <span className="font-mono text-xs text-on-surface-variant shrink-0">
                      {isCurrent ? "Ativo" : CAREER_LEVEL_LABELS[item.workspace.persona]}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="p-2 space-y-0.5">
            <p className="px-2 py-1 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
              Módulos
            </p>
            {filteredRoutes.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-on-surface-variant">
                Nenhum módulo corresponde à pesquisa.
              </p>
            ) : (
              filteredRoutes.map((route) => (
                <button
                  key={route.page}
                  type="button"
                  onClick={() => {
                    onNavigate(route.page);
                    onClose();
                  }}
                  className="flex w-full min-h-[38px] items-center justify-between gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-on-surface hover:bg-surface-container-high transition-colors"
                >
                  <span className="font-medium">{route.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
