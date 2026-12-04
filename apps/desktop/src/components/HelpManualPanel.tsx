import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Compass,
  LayoutDashboard,
  Lightbulb,
  MessageSquare,
  PenLine,
  Search,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Page, SupportRequestType } from "../lib/appState";
import { HELP_MODULES, type HelpModuleGuide } from "../lib/helpManual";
import { Button, Card } from "./ui";
import Icon from "./Icon";

const MODULE_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  architect: Compass,
  composer: PenLine,
  concierge: Sparkles,
  queue_calendar: CalendarClock,
  vault: Archive,
  performance: TrendingUp,
  network: Users,
  settings_billing: Settings,
  glossary: BookOpen,
};

export interface HelpManualPanelProps {
  initialModuleId?: string | null;
  canNavigateToModules: boolean;
  onOpenModule: (page: Page) => void;
  onAskSupport: (moduleGuide: HelpModuleGuide, type: SupportRequestType) => void;
}

function normalizeQuery(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function HelpManualPanel({
  initialModuleId,
  canNavigateToModules,
  onOpenModule,
  onAskSupport,
}: HelpManualPanelProps) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(
    () =>
      HELP_MODULES.find((m) => m.id === initialModuleId)?.id ??
      HELP_MODULES[0]?.id ??
      "dashboard",
  );

  useEffect(() => {
    if (!initialModuleId) return;
    const match = HELP_MODULES.find((m) => m.id === initialModuleId);
    if (match) {
      setSelectedId(match.id);
    }
  }, [initialModuleId]);

  const filteredModules = useMemo(() => {
    const q = normalizeQuery(query);
    if (!q) return HELP_MODULES;
    return HELP_MODULES.filter((mod) => {
      const haystack = normalizeQuery(
        [
          mod.title,
          mod.groupLabel,
          mod.summary,
          mod.purpose,
          ...mod.steps,
          ...mod.tips,
          ...mod.keywords,
        ].join(" "),
      );
      return haystack.includes(q);
    });
  }, [query]);

  const activeModule = useMemo(() => {
    return (
      filteredModules.find((m) => m.id === selectedId) ??
      filteredModules[0] ??
      null
    );
  }, [filteredModules, selectedId]);

  const ActiveIcon = activeModule
    ? MODULE_ICONS[activeModule.id] ?? BookOpen
    : BookOpen;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative flex-1">
          <label htmlFor="help-manual-search" className="sr-only">
            Pesquisar no manual por módulo ou funcionalidade
          </label>
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant">
            <Icon icon={Search} size={15} />
          </span>
          <input
            id="help-manual-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar funcionalidade, módulo ou termo (ex.: NDA, Gate, fila)..."
            className="w-full h-[44px] rounded-sm border border-outline-variant bg-surface pl-9 pr-3 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
          />
        </div>
        <p className="font-mono text-xs text-on-surface-variant tabular-nums shrink-0">
          {filteredModules.length} de {HELP_MODULES.length} módulos
        </p>
      </div>

      {filteredModules.length === 0 ? (
        <Card className="text-center py-8 space-y-3">
          <p className="text-sm font-medium text-on-surface">
            Nenhum módulo corresponde à pesquisa &ldquo;{query.trim()}&rdquo;.
          </p>
          <p className="text-xs text-on-surface-variant">
            Tenta outro termo (como &ldquo;voz&rdquo;, &ldquo;evidências&rdquo;,
            &ldquo;calendário&rdquo; ou &ldquo;NDA&rdquo;) ou limpa o filtro.
          </p>
          <div className="pt-1 flex justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setQuery("")}
            >
              Limpar pesquisa
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4 items-start">
          <nav
            aria-label="Módulos do manual"
            className="rounded-md border border-outline-variant bg-surface-container-low p-1.5 space-y-1"
          >
            {filteredModules.map((mod) => {
              const ModIcon = MODULE_ICONS[mod.id] ?? BookOpen;
              const isSelected = activeModule?.id === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() => setSelectedId(mod.id)}
                  className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-sm px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                    isSelected
                      ? "bg-surface text-on-surface font-medium border border-outline-variant"
                      : "text-on-surface-variant hover:bg-surface/60 hover:text-on-surface border border-transparent"
                  }`}
                >
                  <Icon
                    icon={ModIcon}
                    size={15}
                    className={isSelected ? "text-primary shrink-0" : "shrink-0"}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{mod.title}</span>
                    <span className="block font-mono text-xs text-on-surface-variant truncate">
                      {mod.groupLabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          {activeModule && (
            <Card className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-outline-variant pb-4">
                <div className="space-y-1">
                  <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-primary">
                    <Icon icon={ActiveIcon} size={13} />
                    <span>{activeModule.groupLabel}</span>
                  </p>
                  <h2 className="font-serif text-xl font-medium text-on-surface">
                    {activeModule.title}
                  </h2>
                  <p className="text-sm text-on-surface-variant leading-relaxed">
                    {activeModule.summary}
                  </p>
                </div>

                {canNavigateToModules && activeModule.targetPage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => onOpenModule(activeModule.targetPage!)}
                  >
                    <span>{activeModule.targetPageLabel ?? "Abrir módulo"}</span>
                    <Icon icon={ArrowUpRight} size={14} />
                  </Button>
                )}
              </div>

              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                  Para que serve
                </h3>
                <p className="text-sm text-on-surface leading-relaxed">
                  {activeModule.purpose}
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                  {activeModule.id === "glossary"
                    ? "Termos essenciais"
                    : "Como usar passo a passo"}
                </h3>
                <ol className="space-y-2">
                  {activeModule.steps.map((step, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2.5 text-sm text-on-surface leading-relaxed"
                    >
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-xs border border-outline-variant bg-surface-container-low font-mono text-xs text-on-surface-variant tabular-nums">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="rounded-sm border border-outline-variant bg-surface-container-low p-3.5 space-y-2">
                <h3 className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-on-surface">
                  <Icon icon={Lightbulb} size={13} className="text-primary" />
                  <span>Boas práticas</span>
                </h3>
                <ul className="space-y-1.5">
                  {activeModule.tips.map((tip, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-2 text-xs text-on-surface-variant leading-relaxed"
                    >
                      <Icon
                        icon={CheckCircle2}
                        size={13}
                        className="mt-0.5 shrink-0 text-primary"
                      />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant">
                <p className="text-xs text-on-surface-variant">
                  Ainda com dúvidas sobre{" "}
                  <span className="font-medium text-on-surface">
                    {activeModule.title}
                  </span>
                  ?
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onAskSupport(
                      activeModule,
                      activeModule.supportType ?? "suporte",
                    )
                  }
                >
                  <Icon icon={MessageSquare} size={14} />
                  <span>Abrir pedido de suporte</span>
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
