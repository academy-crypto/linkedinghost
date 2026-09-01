import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { suggestCalendarTopics, generateFirstDraft } from "@ghost/content-engine";
import { generateDraftWithAI } from "./lib/generateAi";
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
  const [useAI, setUseAI] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      }).catch(() => setLoadingSuggestions(false));
    }).catch(() => setLoadingSuggestions(false));
  }, [ws?.id]);

  const handleGenerate = async (topic: string, storyId: string | null) => {
    if (!ws) return;
    setLoading(true);
    try {
      let story: StoryBankItem | null = null;
      if (storyId) story = (await appState.store.listStories(ws.id)).find((s) => s.id === storyId) ?? null;
      const rules = await appState.store.listRedactionRules(ws.id);
      const kw = await appState.store.getKeywordProfile(ws.id);
      const baseInput = {
        workspaceId: ws.id,
        story: story ?? { title: topic, context: "", fact: "", categories: ["learning"], number: undefined },
        keywords: kw?.priorityKeywords ?? [],
        voice: ws.voice,
        redactionRules: rules,
        topic,
      };
      // T6.4.1: com IA, passa pelo AiGateway (quota + AiRun + provedor);
      // sem IA, usa o motor offline determinístico.
      const generated = useAI
        ? await generateDraftWithAI(appState.store, ws, baseInput)
        : generateFirstDraft(baseInput);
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
          publishedAt: null,
          publishError: null,
        });
        setEntries((prev) => [...prev, entry]);
      }
    } catch (e) {
      setGenerated(null);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // Scheduled publishing: marca a entrada como "scheduled" com a data alvo escolhida.
  const handleSchedule = async (id: string, scheduledFor: string) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return;
    const updated = await appState.store.upsertCalendarEntry({
      ...entry,
      scheduledFor,
      status: "scheduled",
      publishError: null,
    });
    setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  // Publicação imediata (T6.4.2 / RF-05) — reutiliza o publishService com confirmação.
  const handlePublishNow = async (id: string) => {
    if (!ws) return;
    const entry = entries.find((e) => e.id === id);
    if (!entry || !entry.contentItemId) return;
    setError(null);
    try {
      const items = await appState.store.listContent(ws.id, "approved");
      const item = items.find((c) => c.id === entry.contentItemId);
      if (!item) {
        setError("Conteúdo não encontrado — gera um rascunho primeiro.");
        return;
      }
      const { publishToLinkedIn } = await import("./lib/publishService");
      const result = await publishToLinkedIn(item, true);
      const publishedAt = result.success ? new Date().toISOString() : null;
      const updated = await appState.store.markCalendarPublished(
        entry.id,
        publishedAt,
        result.success ? null : (result.error ?? "Falha na publicação"),
      );
      if (result.success) {
        await appState.store.updateContentStatus(item.id, "published");
      }
      setEntries((prev) => prev.map((e) => (e.id === updated?.id ? updated : e)));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Calendário editorial" subtitle={`Semana de ${weekKey}`} />

      {/* Toggle IA / offline */}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={useAI}
          onChange={(e) => setUseAI(e.target.checked)}
          aria-label="Usar IA na geração de rascunhos"
          className="rounded"
        />
        <span className="text-slate-600">Gerar com IA (AiGateway, requere quota)</span>
        <span className="text-xs text-slate-400">(sem IA usa o motor offline determinístico)</span>
      </label>

      {error && <p className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800" role="alert">{error}</p>}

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
              <EntryRow key={e.id} entry={e} onSchedule={handleSchedule} onPublish={handlePublishNow} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const STATUS_LABELS: Record<CalendarEntry["status"], string> = {
  draft: "Rascunho",
  scheduled: "Agendado",
  published: "Publicado",
  skipped: "Ignorado",
};

function EntryRow({
  entry,
  onSchedule,
  onPublish,
}: {
  entry: CalendarEntry;
  onSchedule: (id: string, scheduledFor: string) => Promise<void>;
  onPublish: (id: string) => Promise<void>;
}) {
  const [dateTime, setDateTime] = useState(entry.scheduledFor.slice(0, 16));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await onSchedule(entry.id, new Date(dateTime).toISOString());
    } finally {
      setBusy(false);
    }
  };

  const badgeClass =
    entry.status === "published"
      ? "bg-emerald-100 text-emerald-800"
      : entry.status === "scheduled"
        ? entry.publishError
          ? "bg-red-100 text-red-800"
          : "bg-amber-100 text-amber-800"
        : "bg-slate-100 text-slate-600";

  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-700">{entry.topic ?? "Sem tema"}</span>
            <span className={`rounded px-2 py-0.5 text-xs ${badgeClass}`}>{STATUS_LABELS[entry.status]}</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Alvo: {new Date(entry.scheduledFor).toLocaleString("pt-PT")}
            {entry.publishedAt && <> · publicado: {new Date(entry.publishedAt).toLocaleString("pt-PT")}</>}
          </div>
          {entry.publishError && (
            <div className="mt-1 text-xs text-red-600" role="alert">{entry.publishError}</div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {entry.status === "draft" && (
            <>
              <input
                type="datetime-local"
                value={dateTime}
                onChange={(e) => setDateTime(e.target.value)}
                aria-label="Data e hora de agendamento"
                data-testid={`schedule-datetime-${entry.id}`}
                className="rounded border px-2 py-1 text-xs"
              />
              <Button variant="primary" size="sm" onClick={() => void submit()} disabled={busy || !dateTime}>
                {busy ? "A agendar..." : "Agendar"}
              </Button>
            </>
          )}
          {entry.status === "scheduled" && (
            <Button variant="cta" size="sm" onClick={() => void onPublish(entry.id)}>
              Publicar agora
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}