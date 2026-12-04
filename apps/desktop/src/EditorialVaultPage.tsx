import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { PageHeader } from "./components/ui";
import EditorialEquityCard from "./components/EditorialEquityCard";
import StoriesPage from "./StoriesPage";
import MediaPage from "./MediaPage";

export type EditorialVaultTab = "stories" | "media";

interface EditorialVaultPageProps {
  initialTab?: EditorialVaultTab;
}

export default function EditorialVaultPage({ initialTab = "stories" }: EditorialVaultPageProps) {
  const setPage = useAppStore((s) => s.setPage);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const [tab, setTab] = useState<EditorialVaultTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const tabs: Array<{ id: EditorialVaultTab; label: string }> = [
    { id: "stories", label: "Histórias & Casos" },
    { id: "media", label: "Media & Ficheiros" },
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
          title="Acervo Editorial"
          subtitle="Centraliza histórias reais, factos com métricas e ficheiros de media para reutilizar nos teus conteúdos."
          action={
            <button
              type="button"
              onClick={() => {
                setSettingsTargetTab("nda");
                setPage("settings");
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors"
            >
              <Shield className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>Regras NDA</span>
            </button>
          }
        />

        <div
          role="tablist"
          aria-label="Secções do Acervo Editorial"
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

      {tab === "stories" && (
        <div role="tabpanel" aria-label="Histórias & Casos">
          <StoriesPage embedded />
        </div>
      )}

      {tab === "media" && (
        <div role="tabpanel" aria-label="Media & Ficheiros">
          <MediaPage embedded />
        </div>
      )}

      <EditorialEquityCard onNavigate={setPage} />
    </div>
  );
}
