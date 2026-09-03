import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { Card, CardHeader, Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import { Library, Plus, Sparkles, Pencil, Trash2, X, AlertTriangle } from "lucide-react";
import type { StoryBankItem, StoryCategory } from "@ghost/domain";

const CATEGORY_LABELS: Record<StoryCategory, string> = {
  learning: "Aprendizagem",
  decision: "Decisão",
  team: "Equipa",
  failure: "Erro",
  win: "Resultado",
  vision: "Visão",
  brand: "Marca",
};

const ALL_CATEGORIES: StoryCategory[] = ["win", "learning", "decision", "team", "failure", "vision", "brand"];

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none";

export default function StoriesPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const toast = useToast();

  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [suggested, setSuggested] = useState<StoryBankItem | null>(null);
  const [loading, setLoading] = useState(true);

  // Modal State (Create / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<StoryBankItem | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formContext, setFormContext] = useState("");
  const [formFact, setFormFact] = useState("");
  const [formNumber, setFormNumber] = useState("");
  const [formCategories, setFormCategories] = useState<StoryCategory[]>(["win"]);
  const [formSensitive, setFormSensitive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Delete Confirmation State
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadStories = async () => {
    if (!ws) return;
    setLoading(true);
    try {
      const s = await appState.store.listStories(ws.id);
      setStories(s);
      const sug = await appState.store.suggestLeastUsedStory(ws.id, new Date().toISOString().slice(0, 10));
      setSuggested(sug);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao carregar histórias.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStories();
  }, [ws?.id]);

  const openCreateModal = () => {
    setEditingStory(null);
    setFormTitle("");
    setFormContext("");
    setFormFact("");
    setFormNumber("");
    setFormCategories(["win"]);
    setFormSensitive(false);
    setModalOpen(true);
  };

  const openEditModal = (story: StoryBankItem) => {
    setEditingStory(story);
    setFormTitle(story.title);
    setFormContext(story.context);
    setFormFact(story.fact);
    setFormNumber(story.number ?? "");
    setFormCategories([...story.categories]);
    setFormSensitive(story.sensitive ?? false);
    setModalOpen(true);
  };

  const toggleCategory = (cat: StoryCategory) => {
    setFormCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat],
    );
  };

  const handleSaveStory = async () => {
    if (!ws) return;
    if (!formTitle.trim() || !formContext.trim() || !formFact.trim()) {
      toast.warning("Preenche o título, contexto e facto da história.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingStory) {
        const updated = await appState.store.updateStory(editingStory.id, {
          title: formTitle.trim(),
          context: formContext.trim(),
          fact: formFact.trim(),
          number: formNumber.trim() || undefined,
          categories: formCategories,
          sensitive: formSensitive,
        });
        setStories((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        toast.success("História atualizada com sucesso!");
      } else {
        const created = await appState.store.createStory({
          workspaceId: ws.id,
          title: formTitle.trim(),
          context: formContext.trim(),
          fact: formFact.trim(),
          number: formNumber.trim() || undefined,
          categories: formCategories,
          sensitive: formSensitive,
        });
        setStories((prev) => [...prev, created]);
        toast.success("Nova história adicionada ao banco!");
      }
      setModalOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao guardar história.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStory = async (id: string) => {
    try {
      await appState.store.removeStory(id);
      setStories((prev) => prev.filter((s) => s.id !== id));
      if (suggested?.id === id) setSuggested(null);
      toast.success("História removida com sucesso.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao remover história.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleRegisterUse = async (storyId: string) => {
    try {
      await appState.store.registerStoryUse(storyId);
      if (!ws) return;
      const updated = await appState.store.listStories(ws.id);
      setStories(updated);
      toast.info("Uso da história registado!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao registar uso.");
    }
  };

  const sorted = [...stories].sort((a, b) => a.reuseCount - b.reuseCount);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Banco de histórias"
        subtitle="Histórias reais com contexto, facto e número — as menos usadas aparecem primeiro."
        action={
          <Button variant="cta" onClick={openCreateModal}>
            <Icon icon={Plus} className="mr-1.5" /> Nova História
          </Button>
        }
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
          <EmptyState
            message="Nenhuma história ainda. Adiciona a tua primeira história real para alimentar o motor editorial."
            icon={<Icon icon={Library} />}
          />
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
                    {s.sensitive && (
                      <span className="bg-[#3a2f0a] px-2 py-0.5 text-xs text-[#e4c56a]">Sensível</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-on-surface-variant">{s.context}</p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    Fato: {s.fact}
                    {s.number && <span className="text-primary font-mono font-medium"> · {s.number}</span>}
                  </p>
                  <div className="mt-1 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                    Usada {s.reuseCount}x
                    {s.lastUsedAt && ` · última: ${new Date(s.lastUsedAt).toLocaleDateString()}`}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleRegisterUse(s.id)}
                    aria-label={`Registar mais um uso de ${s.title}`}
                  >
                    <Icon icon={Plus} size={12} className="mr-1" /> +1 uso
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditModal(s)}
                    aria-label={`Editar história ${s.title}`}
                  >
                    <Icon icon={Pencil} size={12} />
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setDeletingId(s.id)}
                    aria-label={`Remover história ${s.title}`}
                  >
                    <Icon icon={Trash2} size={12} />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Modal de Criação / Edição */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="story-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-lg border border-outline bg-surface p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h3 id="story-modal-title" className="text-base font-bold text-on-surface">
                {editingStory ? "Editar História" : "Nova História no Banco"}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="text-on-surface-variant hover:text-on-surface p-1"
                aria-label="Fechar modal"
              >
                <Icon icon={X} size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-1">
                  Título da História *
                </label>
                <input
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex: Mudança de modelo operacional"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-1">
                  Contexto Inicial (Antes) *
                </label>
                <textarea
                  value={formContext}
                  onChange={(e) => setFormContext(e.target.value)}
                  rows={2}
                  placeholder="Ex: Em 2024 a equipa perdia horas em processos manuais de conciliação..."
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-1">
                  Facto / Solução Aplicada *
                </label>
                <textarea
                  value={formFact}
                  onChange={(e) => setFormFact(e.target.value)}
                  rows={2}
                  placeholder="Ex: Implementámos validação automática diária e eliminámos papel..."
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-1">
                  Métrica / Número de Impacto (Opcional)
                </label>
                <input
                  value={formNumber}
                  onChange={(e) => setFormNumber(e.target.value)}
                  placeholder="Ex: -80% de tempo de fecho mensal"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-1">
                  Categorias
                </label>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {ALL_CATEGORIES.map((cat) => {
                    const selected = formCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleCategory(cat)}
                        className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                          selected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-surface text-on-surface-variant border-outline-variant hover:bg-surface-container"
                        }`}
                      >
                        {CATEGORY_LABELS[cat]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="story-sensitive"
                  checked={formSensitive}
                  onChange={(e) => setFormSensitive(e.target.checked)}
                  className="rounded border-outline text-primary focus:ring-primary"
                />
                <label htmlFor="story-sensitive" className="text-xs text-on-surface cursor-pointer">
                  Conteúdo sensível (ativa regras estritas de anonimização e proteção)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-outline-variant">
              <Button variant="outline" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button variant="cta" onClick={() => void handleSaveStory()} disabled={submitting}>
                {submitting ? "A guardar..." : editingStory ? "Guardar Alterações" : "Criar História"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Remoção */}
      {deletingId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-story-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm border border-outline bg-surface p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-[#e4c56a]">
              <Icon icon={AlertTriangle} size={24} />
              <h3 id="delete-story-title" className="text-base font-bold text-on-surface">
                Remover História
              </h3>
            </div>
            <p className="text-xs text-on-surface-variant">
              Tens a certeza de que desejas apagar esta história do banco? Esta ação não pode ser desfeita.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setDeletingId(null)}>
                Cancelar
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleDeleteStory(deletingId)}>
                Sim, Remover
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
