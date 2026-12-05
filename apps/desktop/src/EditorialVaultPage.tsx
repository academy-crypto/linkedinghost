import { useEffect, useRef, useState } from "react";
import { FileDown, Shield } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { exportEditorialArchiveMarkdown, triggerFileDownload } from "./lib/editorialExport";
import { useToast } from "./components/ToastProvider";
import { PageHeader } from "./components/ui";
import EditorialEquityCard from "./components/EditorialEquityCard";
import StoriesPage from "./StoriesPage";
import MediaPage from "./MediaPage";

export type EditorialVaultTab = "stories" | "media";

interface EditorialVaultPageProps {
  initialTab?: EditorialVaultTab;
}

export default function EditorialVaultPage({ initialTab = "stories" }: EditorialVaultPageProps) {
  const ws = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const toast = useToast();
  const [tab, setTab] = useState<EditorialVaultTab>(initialTab);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleExportMarkdown = async () => {
    if (!ws) return;
    setExporting(true);
    try {
      const [stories, evidences, redactionRules, contacts, contentItems, mediaItems, keywords, leads, maturitySnapshots] =
        await Promise.all([
          store.listStories(ws.id).catch(() => []),
          store.listEvidence(ws.id).catch(() => []),
          store.listRedactionRules(ws.id).catch(() => []),
          store.listContacts(ws.id).catch(() => []),
          store.listContent(ws.id).catch(() => []),
          typeof store.listMediaItems === "function"
            ? store.listMediaItems(ws.id).catch(() => [])
            : Promise.resolve([]),
          store.getKeywordProfile(ws.id).catch(() => null),
          store.listLeads(ws.id).catch(() => []),
          store.listMaturitySnapshots(ws.id).catch(() => []),
        ]);
      const md = exportEditorialArchiveMarkdown({
        workspace: ws,
        stories,
        evidences,
        redactionRules,
        contacts,
        contentItems,
        mediaItems,
        keywords,
        leads,
        maturitySnapshots,
        profile: ws.profile ?? null,
      });
      const slug = ws.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
      triggerFileDownload(
        md,
        `acervo-editorial-${slug}-${new Date().toISOString().slice(0, 10)}.md`,
        "text/markdown;charset=utf-8",
      );
      toast.success("Acervo editorial exportado em Markdown.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível exportar o acervo em Markdown."));
    } finally {
      setExporting(false);
    }
  };

  const tabRefs = useRef<Partial<Record<EditorialVaultTab, HTMLButtonElement | null>>>({});

  const tabs: Array<{ id: EditorialVaultTab; label: string }> = [
    { id: "stories", label: "Histórias & Casos" },
    { id: "media", label: "Media & Ficheiros" },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const delta = e.key === "ArrowRight" ? 1 : -1;
      const next = tabs[(idx + delta + tabs.length) % tabs.length]!.id;
      setTab(next);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-outline-variant/40 pb-4 space-y-4">
        <PageHeader
          title="Acervo Editorial"
          subtitle="Centraliza histórias reais, factos com métricas e ficheiros de media para reutilizar nos teus conteúdos."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportMarkdown()}
                disabled={!ws || exporting}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{exporting ? "A exportar..." : "Exportar Markdown"}</span>
              </button>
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
            </div>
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
                ref={(el) => {
                  tabRefs.current[item.id] = el;
                }}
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
