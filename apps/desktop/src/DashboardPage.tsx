import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { runSync } from "./lib/syncService";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import { PublishDialog } from "./components/PublishDialog";
import type { ContentItem } from "@ghost/domain";

export default function DashboardPage() {
  const appState = useAppStore();
  const [items, setItems] = useState<ContentItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showPublish, setShowPublish] = useState(false);

  useEffect(() => {
    setLoading(true);
    if (appState.workspace) {
      appState.store.listContent(appState.workspace.id).then((list) => {
        setItems(list);
        setLoading(false);
      }).catch(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [appState.workspace?.id]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const summary = await runSync(appState.store, appState.user);
      appState.setLastSync({ sent: summary.sent, failed: summary.failed, error: summary.error });
    } finally {
      setSyncing(false);
    }
  };

  const draft = appState.draft;
  const audit = appState.audit;

  const statusColorMap: Record<string, string> = {
    ready: "bg-emerald-100 text-emerald-800",
    draft: "bg-slate-100 text-slate-600",
    published: "bg-sky-100 text-sky-800",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle={appState.workspace?.name ?? "—"}
        action={
          <Button variant="primary" onClick={() => void handleSync()} disabled={syncing} aria-label="Sincronizar com o servidor">
            {syncing ? "A sincronizar..." : "Sincronizar"}
          </Button>
        }
      />
      {appState.lastSync && (
        <p className={`text-xs ${appState.lastSync.error ? "text-red-600" : "text-slate-400"}`} role="status" aria-live="polite">
          Último sync: {appState.lastSync.sent} enviado(s), {appState.lastSync.failed} com erro
          às {new Date(appState.lastSync.at).toLocaleTimeString()}.
          {appState.lastSync.error && ` (${appState.lastSync.error})`}
        </p>
      )}

      {/* Auditoria */}
      {audit && (
        <Card>
          <CardHeader>Auditoria do perfil</CardHeader>
          <div className="mb-2 flex items-center gap-3">
            <div className="text-3xl font-bold text-slate-700">{audit.completenessScore}</div>
            <div className="text-sm text-slate-500">/ 100</div>
          </div>
          {audit.weaknesses.length > 0 && (
            <div className="mb-2">
              <span className="text-xs font-medium text-red-600">Lacunas:</span>
              <ul className="mt-1 list-inside list-disc text-xs text-slate-600">
                {audit.weaknesses.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </div>
          )}
          {audit.recommendations.length > 0 && (
            <div className="text-xs text-slate-500">{audit.recommendations[0]}</div>
          )}
        </Card>
      )}

      {/* Último rascunho */}
      {draft && (
        <Card>
          <CardHeader>Último rascunho</CardHeader>
          <div className="mb-2"><SourceBadge source={draft.item.source} /></div>
          <div className="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{draft.item.body}</div>
          <GateResult gate={draft.gate} />
          <div className="mt-3 flex gap-2">
            <Button variant="cta" onClick={() => setShowPublish(true)} aria-label="Aprovar e publicar rascunho">Publicar</Button>
            <Button variant="outline" aria-label="Editar rascunho">Editar</Button>
          </div>
        </Card>
      )}

      {showPublish && draft && (
        <PublishDialog
          item={draft.item}
          token={undefined} // VIA OAuth server-side (futuro)
          authorUrn={undefined}
          onClose={() => setShowPublish(false)}
          onPublished={(_id) => {
            appState.store.updateContentStatus(draft.item.id, "published");
            setShowPublish(false);
          }}
        />
      )}

      {/* Conteúdos */}
      <Card>
        <CardHeader>Conteúdos ({items.length})</CardHeader>
        {loading ? (
          <LoadingState message="A carregar conteúdos..." />
        ) : items.length === 0 ? (
          <EmptyState message="Nenhum conteúdo ainda. Gera o primeiro rascunho no Onboarding." icon="📝" />
        ) : (
          <ul className="divide-y">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between py-2 text-sm">
                <span className="truncate text-slate-700">{item.topic}</span>
                <StatusBadge status={item.status} colorMap={statusColorMap} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}