import { useEffect, useState } from "react";
import { PageHeader } from "./components/ui";
import AnalyticsPage from "./AnalyticsPage";
import ProgressPage from "./ProgressPage";

export type PerformanceTab = "analytics" | "progress";

interface PerformancePageProps {
  initialTab?: PerformanceTab;
}

export default function PerformancePage({ initialTab = "analytics" }: PerformancePageProps) {
  const [tab, setTab] = useState<PerformanceTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const tabs: Array<{ id: PerformanceTab; label: string }> = [
    { id: "analytics", label: "Métricas & Conteúdo" },
    { id: "progress", label: "Maturidade & SSI" },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      setTab(tabs[(idx + 1) % tabs.length]!.id);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-outline-variant/40 pb-4 space-y-4">
        <PageHeader
          title="Analítica & Progresso"
          subtitle="Acompanha o desempenho das publicações, a maturidade na Escala Ghost e o SSI oficial do workspace num único lugar."
        />

        <div
          role="tablist"
          aria-label="Secções de Analítica e Progresso"
          className="flex flex-wrap gap-1 border-t border-outline-variant/30 pt-3"
        >
          {tabs.map((item, idx) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground font-semibold"
                    : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === "analytics" && (
        <div role="tabpanel" aria-label="Métricas & Conteúdo">
          <AnalyticsPage embedded onOpenMaturity={() => setTab("progress")} />
        </div>
      )}

      {tab === "progress" && (
        <div role="tabpanel" aria-label="Maturidade & SSI">
          <ProgressPage embedded />
        </div>
      )}
    </div>
  );
}
