import { useEffect, useRef, useState } from "react";
import { useAppStore } from "./lib/appState";
import { runSync } from "./lib/syncService";
import { GateResult } from "./components/GateResult";
import { SourceBadge } from "./components/SourceBadge";
import { DraftEditor } from "./components/DraftEditor";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import { PublishDialog } from "./components/PublishDialog";
import type { ContentItem, PostEngagement } from "@ghost/domain";
import { weightedScore, WEIGHTS } from "@ghost/domain";

export default function DashboardPage() {
  const appState = useAppStore();
  const [items, setItems] = useState<ContentItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showPublish, setShowPublish] = useState(false);
  const [editingDraft, setEditingDraft] = useState(false);
  const [engagements, setEngagements] = useState<PostEngagement[]>([]);
  const [engagementInputs, setEngagementInputs] = useState<Record<string, { likes: string; comments: string }>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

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

  useEffect(() => {
    if (!appState.workspace) return;
    appState.store.listEngagements(appState.workspace.id).then(setEngagements);
  }, [appState.workspace?.id]);

  const handleRecordEngagement = async (itemId: string) => {
    if (!appState.workspace) return;
    const input = engagementInputs[itemId];
    const likes = Number(input?.likes ?? "0");
    const comments = Number(input?.comments ?? "0");
    if (Number.isNaN(likes) || Number.isNaN(comments) || likes < 0 || comments < 0) return;
    const eng = await appState.store.recordEngagement({
      id: crypto.randomUUID(),
      workspaceId: appState.workspace.id,
      contentItemId: itemId,
      likes,
      comments,
      shares: 0,
      impressions: 0,
      recordedAt: new Date().toISOString(),
    });
    setEngagements((prev) => [eng, ...prev]);
    setEngagementInputs((prev) => ({ ...prev, [itemId]: { likes: "", comments: "" } }));
  };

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
          {editingDraft ? (
            <>
              <DraftEditor
                initialText={draft.item.body}
                outputType="post"
                label="Editar rascunho"
                readOnly={false}
                onChange={(text) => {
                  // R23: debounce de 500ms para persistir edição de rascunho.
                  clearTimeout(debounceRef.current);
                  debounceRef.current = setTimeout(() => {
                    appState.store.updateContentBody(draft.item.id, text).then((updated) => {
                      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
                    });
                  }, 500);
                }}
              />
              <div className="mt-3 flex gap-2">
                <Button variant="cta" onClick={() => setShowPublish(true)} aria-label="Aprovar e publicar rascunho">Publicar</Button>
                <Button variant="outline" onClick={() => setEditingDraft(false)} aria-label="Voltar a visualização">Cancelar</Button>
              </div>
            </>
          ) : (
            <>
              <div className="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{draft.item.body}</div>
              <GateResult gate={draft.gate} />
              <div className="mt-3 flex gap-2">
                <Button variant="cta" onClick={() => setShowPublish(true)} aria-label="Aprovar e publicar rascunho">Publicar</Button>
                <Button variant="outline" onClick={() => setEditingDraft(true)} aria-label="Editar rascunho">Editar</Button>
              </div>
            </>
          )}
        </Card>
      )}

      {showPublish && draft && (
        <PublishDialog
          item={draft.item}
          token={undefined} // VIA OAuth server-side (futuro)
          authorUrn={undefined}
          onClose={() => setShowPublish(false)}
          onPublished={(_id) => {
            appState.store.updateContentStatus(draft.item.id, "published").then((updated) => {
              setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
            });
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
              <li key={item.id} className="py-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="truncate text-slate-700">{item.topic}</span>
                  <StatusBadge status={item.status} colorMap={statusColorMap} />
                </div>
                {item.status === "published" && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      value={engagementInputs[item.id]?.likes ?? ""}
                      onChange={(e) => setEngagementInputs((prev) => ({
                        ...prev,
                        [item.id]: { likes: e.target.value, comments: prev[item.id]?.comments ?? "" },
                      }))}
                      placeholder="Likes"
                      type="number"
                      min={0}
                      aria-label={`Likes do post ${item.topic}`}
                      className="w-20 rounded border px-2 py-1 text-xs"
                    />
                    <input
                      value={engagementInputs[item.id]?.comments ?? ""}
                      onChange={(e) => setEngagementInputs((prev) => ({
                        ...prev,
                        [item.id]: { likes: prev[item.id]?.likes ?? "", comments: e.target.value },
                      }))}
                      placeholder="Comentários"
                      type="number"
                      min={0}
                      aria-label={`Comentários do post ${item.topic}`}
                      className="w-24 rounded border px-2 py-1 text-xs"
                    />
                    <Button variant="outline" size="sm" onClick={() => void handleRecordEngagement(item.id)} aria-label={`Registar interações de ${item.topic}`}>
                      Registar interações
                    </Button>
                    <EngagementSummary itemId={item.id} engagements={engagements} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** Mostra o score ponderado de um post (RF-3.1) + interações da última leitura. */
function EngagementSummary({ itemId, engagements }: { itemId: string; engagements: PostEngagement[] }) {
  const mine = engagements.filter((e) => e.contentItemId === itemId);
  if (mine.length === 0) return <span className="text-xs text-slate-400">sem interações registadas</span>;
  const latest = mine[0]!;
  const score = weightedScore(latest);
  const total = mine.reduce((acc, e) => acc + e.likes + e.comments + e.shares, 0);
  const boosted = latest.repliedWithin90min ? ` ×${WEIGHTS.reply90minMultiplier}` : "";
  return (
    <span className="text-xs text-slate-500" role="status" aria-label={`Score ponderado ${score}`}>
      <span className="font-semibold text-slate-700">Score {score}</span>
      {boosted}
      <span className="ml-1">({latest.likes} 👍 · {latest.comments} 💬 · {latest.shares} ↗ · {total} no total)</span>
    </span>
  );
}