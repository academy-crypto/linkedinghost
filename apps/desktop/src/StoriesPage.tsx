import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Card, CardHeader, Button, EmptyState, LoadingState } from "./components/ui";
import type { StoryBankItem } from "@ghost/domain";

export default function StoriesPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [suggested, setSuggested] = useState<StoryBankItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ws) return;
    setLoading(true);
    appState.store.listStories(ws.id).then((s) => {
      setStories(s);
      setLoading(false);
    }).catch(() => setLoading(false));
    appState.store.suggestLeastUsedStory(ws.id, new Date().toISOString().slice(0, 10)).then(setSuggested);
  }, [ws?.id]);

  const handleRegisterUse = async (storyId: string) => {
    await appState.store.registerStoryUse(storyId);
    if (!ws) return;
    const updated = await appState.store.listStories(ws.id);
    setStories(updated);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Banco de histórias</h1>

      {/* Sugestão do dia */}
      {suggested && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4" role="region" aria-label="Sugestão de história do dia">
          <h2 className="text-sm font-medium text-emerald-800">Sugestão de hoje</h2>
          <p className="mt-1 text-lg font-bold text-emerald-900">{suggested.title}</p>
          <p className="mt-1 text-xs text-emerald-700">{suggested.context}</p>
          <Button variant="cta" onClick={() => void handleRegisterUse(suggested.id)} className="mt-2" aria-label={`Usar a história ${suggested.title}`}>
            Usar agora
          </Button>
        </div>
      )}

      {/* Lista */}
      <Card>
        <CardHeader>Todas as histórias ({stories.length})</CardHeader>
        {loading ? (
          <LoadingState message="A carregar histórias..." />
        ) : stories.length === 0 ? (
          <EmptyState message="Nenhuma história ainda. Conta a primeira no Onboarding." icon="📖" />
        ) : (
          <ul className="divide-y">
            {stories.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-800">{s.title}</div>
                  <div className="text-xs text-slate-400">
                    {s.categories.join(", ")} · usada {s.reuseCount}x
                    {s.lastUsedAt && ` · última: ${new Date(s.lastUsedAt).toLocaleDateString()}`}
                  </div>
                </div>
                <Button variant="outline" onClick={() => void handleRegisterUse(s.id)} className="ml-3 shrink-0" aria-label={`Registar mais um uso de ${s.title}`}>
                  +1 uso
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}