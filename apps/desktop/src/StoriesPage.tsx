import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import type { StoryBankItem } from "@ghost/domain";

export default function StoriesPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [suggested, setSuggested] = useState<StoryBankItem | null>(null);

  useEffect(() => {
    if (!ws) return;
    appState.store.listStories(ws.id).then(setStories);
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
      <h1 className="text-2xl font-bold">Banco de histórias</h1>

      {/* Sugestão do dia */}
      {suggested && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <h2 className="text-sm font-medium text-emerald-800">Sugestão de hoje</h2>
          <p className="mt-1 text-lg font-bold text-emerald-900">{suggested.title}</p>
          <p className="mt-1 text-xs text-emerald-700">{suggested.context}</p>
          <button
            onClick={() => handleRegisterUse(suggested.id)}
            className="mt-2 rounded bg-emerald-600 px-3 py-1 text-xs text-white hover:bg-emerald-500"
          >
            Usar agora
          </button>
        </div>
      )}

      {/* Lista */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Todas as histórias ({stories.length})</h2>
        {stories.length === 0 && <p className="text-sm text-slate-400">Nenhuma história ainda.</p>}
        {stories.map((s) => (
          <div key={s.id} className="flex items-center justify-between border-b py-3 text-sm last:border-0">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800">{s.title}</div>
              <div className="text-xs text-slate-400">
                {s.categories.join(", ")} · usada {s.reuseCount}x
                {s.lastUsedAt && ` · última: ${new Date(s.lastUsedAt).toLocaleDateString()}`}
              </div>
            </div>
            <button
              onClick={() => handleRegisterUse(s.id)}
              className="ml-3 shrink-0 rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              +1 uso
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}