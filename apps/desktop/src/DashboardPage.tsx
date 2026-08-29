import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { runSync } from "./lib/syncService";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import type { ContentItem } from "@ghost/domain";

export default function DashboardPage() {
  const appState = useAppStore();
  const [items, setItems] = useState<ContentItem[]>([]);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (appState.workspace) {
      appState.store.listContent(appState.workspace.id).then(setItems);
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-500">{appState.workspace?.name ?? "—"}</span>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {syncing ? "A sincronizar..." : "Sincronizar"}
          </button>
        </div>
      </div>
      {appState.lastSync && (
        <p className={`text-xs ${appState.lastSync.error ? "text-red-600" : "text-slate-400"}`}>
          Último sync: {appState.lastSync.sent} enviado(s), {appState.lastSync.failed} com erro
          às {new Date(appState.lastSync.at).toLocaleTimeString()}.
          {appState.lastSync.error && ` (${appState.lastSync.error})`}
        </p>
      )}

      {/* Auditoria */}
      {audit && (
        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-semibold">Auditoria do perfil</h2>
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
        </div>
      )}

      {/* Último rascunho */}
      {draft && (
        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-semibold">Último rascunho</h2>
          <div className="mb-2"><SourceBadge source={draft.item.source} /></div>
          <div className="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{draft.item.body}</div>
          <GateResult gate={draft.gate} />
          <div className="mt-3 flex gap-2">
            <button className="rounded bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-500">Aprovar</button>
            <button className="rounded border px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50">Editar</button>
          </div>
        </div>
      )}

      {/* Conteúdos */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">Conteúdos ({items.length})</h2>
        {items.length === 0 && <p className="text-sm text-slate-400">Nenhum conteúdo ainda.</p>}
        {items.map((item) => (
          <div key={item.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0">
            <span className="truncate text-slate-700">{item.topic}</span>
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${
              item.status === "ready" ? "bg-emerald-100 text-emerald-800" :
              item.status === "draft" ? "bg-slate-100 text-slate-600" :
              "bg-amber-100 text-amber-800"
            }`}>{item.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}