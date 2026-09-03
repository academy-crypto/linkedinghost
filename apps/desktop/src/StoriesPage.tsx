import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import { Library, Plus, Sparkles } from "lucide-react";
import type { StoryBankItem } from "@ghost/domain";

const CATEGORY_LABELS: Record<StoryBankItem["categories"][number], string> = {
  learning: "Aprendizagem",
  decision: "Decisão",
  team: "Equipa",
  failure: "Erro",
  win: "Resultado",
  vision: "Visão",
  brand: "Marca",
};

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

  // Sugerir as menos usadas primeiro (RF-06).
  const sorted = [...stories].sort((a, b) => a.reuseCount - b.reuseCount);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Banco de histórias"
        subtitle="Histórias reais com contexto, facto e número — as menos usadas aparecem primeiro."
      />

      {/* Sugestão do dia */}
      {suggested && (
        <div
          className="border-l-[3px] border-l-primary bg-surface-container p-4"
          role="region"
          aria-label="Sugestão de história do dia"
        >
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary">
            <Icon icon={Sparkles} /> Sugestão de hoje
          </div>
          <p className="mt-1 font-serif text-lg font-semibold text-on-surface">{suggested.title}</p>
          <p className="mt-1 text-xs text-on-surface-variant">{suggested.context}</p>
          {suggested.number && <p className="mt-1 font-mono text-xs text-primary">{suggested.number}</p>}
          <Button
            variant="cta"
            onClick={() => void handleRegisterUse(suggested.id)}
            className="mt-2"
            aria-label={`Usar a história ${suggested.title}`}
          >
            <Icon icon={Plus} className="mr-1.5" /> Usar agora
          </Button>
        </div>
      )}

      {/* Lista */}
      <Card>
        <CardHeader>Todas as histórias ({stories.length})</CardHeader>
        {loading ? (
          <LoadingState message="A carregar histórias..." />
        ) : stories.length === 0 ? (
          <EmptyState message="Nenhuma história ainda. Conta a primeira no Onboarding." icon={<Icon icon={Library} />} />
        ) : (
          <ul className="divide-y">
            {sorted.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-on-surface">{s.title}</span>
                    {s.categories.map((c) => (
                      <span key={c} className="bg-surface-variant px-2 py-0.5 text-xs text-on-surface-variant">
                        {CATEGORY_LABELS[c] ?? c}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-on-surface-variant">{s.context}</p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    Fato: {s.fact}
                    {s.number && <span className="text-primary"> · {s.number}</span>}
                  </p>
                  <div className="mt-1 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Usada {s.reuseCount}x
                    {s.lastUsedAt && ` · última: ${new Date(s.lastUsedAt).toLocaleDateString()}`}
                  </div>
                </div>
                <Button
                  variant="outline"
                  onClick={() => void handleRegisterUse(s.id)}
                  className="ml-3 shrink-0"
                  aria-label={`Registar mais um uso de ${s.title}`}
                >
                  <Icon icon={Plus} className="mr-1" /> +1 uso
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
