import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { suggestCalendarTopics, generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import type { StoryBankItem, CalendarEntry, ContentItem, ContentGateResult } from "@ghost/domain";

export default function CalendarPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [suggestions, setSuggestions] = useState<{ topic: string; storyId: string | null }[]>([]);
  const [generated, setGenerated] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);
  const [loading, setLoading] = useState(false);

  const weekKey = (() => {
    const d = new Date();
    const day = d.getDay();
    const monday = new Date(d);
    monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
    return monday.toISOString().slice(0, 10);
  })();

  useEffect(() => {
    if (!ws) return;
    appState.store.listCalendarWeek(ws.id, weekKey).then(setEntries);
    appState.store.listStories(ws.id).then((stories) => {
      appState.store.getKeywordProfile(ws.id).then((kw) => {
        if (!kw) return;
        const s = suggestCalendarTopics({
          workspaceId: ws.id,
          weekKey,
          keywordProfile: kw,
          stories: stories.map((st) => ({ id: st.id, title: st.title, context: st.context, categories: st.categories, reuseCount: st.reuseCount })),
        });
        setSuggestions(s);
      });
    });
  }, [ws?.id]);

  const handleGenerate = async (topic: string, storyId: string | null) => {
    if (!ws) return;
    setLoading(true);
    try {
      let story: StoryBankItem | null = null;
      if (storyId) story = (await appState.store.listStories(ws.id)).find((s) => s.id === storyId) ?? null;
      const rules = await appState.store.listRedactionRules(ws.id);
      const kw = await appState.store.getKeywordProfile(ws.id);
      const generated = generateFirstDraft({
        workspaceId: ws.id,
        story: story ?? { title: topic, context: "", fact: "", categories: ["learning"], number: undefined },
        keywords: kw?.priorityKeywords ?? [],
        voice: ws.voice,
        redactionRules: rules,
        topic,
      });
      const saved = await appState.store.saveDraft(generated);
      setGenerated(saved);
      if (generated.gateResult.status === "approved") {
        const entry = await appState.store.upsertCalendarEntry({
          id: crypto.randomUUID(),
          workspaceId: ws.id,
          scheduledFor: new Date().toISOString(),
          weekKey,
          topic,
          status: "draft",
          contentItemId: saved.item.id,
        });
        setEntries((prev) => [...prev, entry]);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Calendário editorial</h1>
      <p className="text-sm text-slate-500">Semana de {weekKey}</p>

      {/* Sugestões */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Sugestões de temas</h2>
        <div className="space-y-2">
          {suggestions.map((s, i) => (
            <div key={i} className="flex items-center justify-between rounded border p-3 text-sm">
              <span className="text-slate-700">{s.topic}</span>
              <button
                onClick={() => handleGenerate(s.topic, s.storyId)}
                disabled={loading}
                className="rounded bg-slate-700 px-3 py-1 text-xs text-white hover:bg-slate-600 disabled:opacity-50"
              >
                {loading ? "Gerar..." : "Gerar"}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Gerado */}
      {generated && (
        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-semibold">Conteúdo gerado</h2>
          <div className="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{generated.item.body}</div>
          <GateResult gate={generated.gate} />
        </div>
      )}

      {/* Entradas da semana */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Entradas da semana ({entries.length})</h2>
        {entries.length === 0 && <p className="text-sm text-slate-400">Nenhuma entrada ainda.</p>}
        {entries.map((e) => (
          <div key={e.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0">
            <span className="text-slate-700">{e.topic ?? "Sem tema"}</span>
            <span className="text-xs text-slate-400">{e.status}</span>
          </div>
        ))}
      </div>
    </div>
  );
}