import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { suggestCalendarTopics, generateFirstDraft } from "@ghost/content-engine";
import { GateResult } from "./components/GateResult";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import type { StoryBankItem, CalendarEntry, ContentItem, ContentGateResult } from "@ghost/domain";

export default function CalendarPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [entries, setEntries] = useState<CalendarEntry[]>([]);
  const [suggestions, setSuggestions] = useState<{ topic: string; storyId: string | null }[]>([]);
  const [generated, setGenerated] = useState<{ item: ContentItem; gate: ContentGateResult } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);

  const weekKey = (() => {
    const d = new Date();
    const day = d.getDay();
    const monday = new Date(d);
    monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
    return monday.toISOString().slice(0, 10);
  })();

  useEffect(() => {
    if (!ws) return;
    setLoadingSuggestions(true);
    appState.store.listCalendarWeek(ws.id, weekKey).then(setEntries);
    appState.store.listStories(ws.id).then((stories) => {
      appState.store.getKeywordProfile(ws.id).then((kw) => {
        if (!kw) {
          setLoadingSuggestions(false);
          return;
        }
        const s = suggestCalendarTopics({
          workspaceId: ws.id,
          weekKey,
          keywordProfile: kw,
          stories: stories.map((st) => ({ id: st.id, title: st.title, context: st.context, categories: st.categories, reuseCount: st.reuseCount })),
        });
        setSuggestions(s);
        setLoadingSuggestions(false);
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
      <PageHeader title="Calendário editorial" subtitle={`Semana de ${weekKey}`} />

      {/* Sugestões */}
      <Card>
        <CardHeader>Sugestões de temas</CardHeader>
        {loadingSuggestions ? (
          <LoadingState message="A gerar sugestões..." />
        ) : suggestions.length === 0 ? (
          <EmptyState message="Sem sugestões — adiciona keywords e histórias primeiro." icon="📅" />
        ) : (
          <div className="space-y-2">
            {suggestions.map((s, i) => (
              <div key={i} className="flex items-center justify-between rounded border p-3 text-sm">
                <span className="text-slate-700">{s.topic}</span>
                <Button
                  variant="primary"
                  onClick={() => void handleGenerate(s.topic, s.storyId)}
                  disabled={loading}
                  size="sm"
                  aria-label={`Gerar rascunho sobre ${s.topic}`}
                >
                  {loading ? "Gerar..." : "Gerar"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Gerado */}
      {generated && (
        <Card>
          <CardHeader>Conteúdo gerado</CardHeader>
          <div className="mb-2 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{generated.item.body}</div>
          <GateResult gate={generated.gate} />
        </Card>
      )}

      {/* Entradas da semana */}
      <Card>
        <CardHeader>Entradas da semana ({entries.length})</CardHeader>
        {entries.length === 0 ? (
          <EmptyState message="Nenhuma entrada ainda. Gera conteúdo acima." icon="📭" />
        ) : (
          <ul className="divide-y">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-slate-700">{e.topic ?? "Sem tema"}</span>
                <span className="text-xs text-slate-400">{e.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}