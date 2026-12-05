import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import {
  exportStoriesToCsv,
  exportStoriesToMarkdown,
  triggerFileDownload,
} from "./lib/editorialExport";
import { useToast } from "./components/ToastProvider";
import { generateFirstDraft } from "@ghost/content-engine";
import { PageHeader } from "./components/ui";
import ModalDialog from "./components/ModalDialog";
import {
  BookOpen,
  Check,
  Download,
  FileText,
  GitBranch,
  Lightbulb,
  Pencil,
  Percent,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Wand2,
  Zap,
} from "lucide-react";
import ConfirmDialog from "./components/ConfirmDialog";
import FormatPickerModal from "./components/FormatPickerModal";
import {
  applyRedactionRules,
  type RedactionRule,
  type StoryBankItem,
  type StoryCategory,
} from "@ghost/domain";

const CATEGORY_CONFIG: Record<
  StoryCategory,
  { label: string; badgeClass: string; dotClass: string }
> = {
  win: {
    label: "Resultado",
    badgeClass: "bg-success/10 text-success border-success/30",
    dotClass: "bg-success",
  },
  learning: {
    label: "Aprendizagem",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  decision: {
    label: "Decisão",
    badgeClass: "bg-primary/10 text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  team: {
    label: "Equipa",
    badgeClass: "bg-secondary/10 text-secondary border-secondary/30",
    dotClass: "bg-secondary",
  },
  failure: {
    label: "Erro / Lição",
    badgeClass: "bg-warning/10 text-warning border-warning/30",
    dotClass: "bg-warning",
  },
  vision: {
    label: "Visão",
    badgeClass: "bg-surface-container-low text-on-surface-variant border-outline-variant",
    dotClass: "bg-outline",
  },
  brand: {
    label: "Marca",
    badgeClass: "bg-primary/10 text-primary border-primary/20",
    dotClass: "bg-primary",
  },
};

const ALL_CATEGORIES: StoryCategory[] = [
  "win",
  "learning",
  "decision",
  "team",
  "failure",
  "vision",
  "brand",
];

interface StoriesPageProps {
  embedded?: boolean;
}

export default function StoriesPage({ embedded = false }: StoriesPageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const setDraft = useAppStore((s) => s.setDraft);
  const setPage = useAppStore((s) => s.setPage);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const toast = useToast();

  const canDelete =
    currentUserRole === "owner" ||
    currentUserRole === "admin" ||
    (Boolean(user?.demo) && currentUserRole === null);

  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [redactionRules, setRedactionRules] = useState<RedactionRule[]>([]);
  const [suggested, setSuggested] = useState<StoryBankItem | null>(null);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // Modal Criar / Editar História
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<StoryBankItem | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formContext, setFormContext] = useState("");
  const [formFact, setFormFact] = useState("");
  const [formNumber, setFormNumber] = useState("");
  const [formCategories, setFormCategories] = useState<StoryCategory[]>(["win"]);
  const [formSensitive, setFormSensitive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmCloseModal, setConfirmCloseModal] = useState(false);
  const registeringUseRef = useRef(false);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formatPickerStory, setFormatPickerStory] = useState<StoryBankItem | null>(null);
  const [transformingId, setTransformingId] = useState<string | null>(null);

  useEffect(() => {
    setModalOpen(false);
    setEditingStory(null);
    setDeletingId(null);
    setFormatPickerStory(null);
    if (!ws) {
      setStories([]);
      setRedactionRules([]);
      setSuggested(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const [s, rules] = await Promise.all([
          store.listStories(ws.id),
          store.listRedactionRules(ws.id),
        ]);
        if (cancelled) return;
        setStories(s);
        setRedactionRules(rules.filter((r) => r.isActive));
        const sug = await store.suggestLeastUsedStory(
          ws.id,
          new Date().toISOString().slice(0, 10),
          { returnExisting: true },
        );
        if (cancelled) return;
        setSuggested(sug);
      } catch (e) {
        if (!cancelled) {
          toast.error(mensagemDeErro(e, "Não foi possível carregar as tuas histórias."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  const openCreateModal = () => {
    setEditingStory(null);
    setFormTitle("");
    setFormContext("");
    setFormFact("");
    setFormNumber("");
    setFormCategories(["win"]);
    setFormSensitive(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (story: StoryBankItem) => {
    setEditingStory(story);
    setFormTitle(story.title);
    setFormContext(story.context);
    setFormFact(story.fact);
    setFormNumber(story.number ?? "");
    setFormCategories(story.categories.length > 0 ? [...story.categories] : ["win"]);
    setFormSensitive(story.sensitive ?? false);
    setFormError(null);
    setModalOpen(true);
  };

  const isStoryFormDirty = editingStory
    ? formTitle !== editingStory.title ||
      formContext !== editingStory.context ||
      formFact !== editingStory.fact ||
      formNumber !== (editingStory.number ?? "") ||
      formSensitive !== (editingStory.sensitive ?? false)
    : Boolean(
        formTitle.trim() ||
          formContext.trim() ||
          formFact.trim() ||
          formNumber.trim() ||
          formSensitive,
      );

  const closeModal = () => {
    setConfirmCloseModal(false);
    setModalOpen(false);
    setEditingStory(null);
    setFormError(null);
  };

  const requestCloseModal = () => {
    if (submitting) return;
    if (isStoryFormDirty) {
      setConfirmCloseModal(true);
      return;
    }
    closeModal();
  };

  const toggleFormCategory = (cat: StoryCategory) => {
    setFormCategories((prev) => {
      if (prev.includes(cat)) {
        return prev.length > 1 ? prev.filter((c) => c !== cat) : prev;
      }
      return [...prev, cat];
    });
  };

  const handleSaveStory = async (e: FormEvent) => {
    e.preventDefault();
    if (!ws) return;
    const title = formTitle.trim();
    const context = formContext.trim();
    const fact = formFact.trim();
    if (!title || !context || !fact) {
      setFormError("Preenche o título, o contexto e o facto da história.");
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const safeCategories: StoryCategory[] =
        formCategories.length > 0 ? formCategories : ["win"];
      if (editingStory) {
        const updated = await store.updateStory(editingStory.id, {
          title: title.slice(0, 200),
          context: context.slice(0, 3000),
          fact: fact.slice(0, 3000),
          number: formNumber.trim() ? formNumber.trim().slice(0, 300) : undefined,
          categories: safeCategories,
          sensitive: formSensitive,
        });
        setStories((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        toast.success("História atualizada com sucesso.");
      } else {
        const created = await store.createStory({
          workspaceId: ws.id,
          title: title.slice(0, 200),
          context: context.slice(0, 3000),
          fact: fact.slice(0, 3000),
          number: formNumber.trim() ? formNumber.trim().slice(0, 300) : undefined,
          categories: safeCategories,
          sensitive: formSensitive,
        });
        setStories((prev) => [...prev, created]);
        toast.success("História registada no banco.");
      }
      closeModal();
    } catch (err) {
      const msg = mensagemDeErro(err, "Não foi possível guardar a história.");
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStory = async (id: string) => {
    if (!canDelete) {
      toast.warning("Apenas proprietários ou administradores podem eliminar histórias.");
      setDeletingId(null);
      return;
    }
    try {
      await store.removeStory(id);
      setStories((prev) => prev.filter((s) => s.id !== id));
      if (suggested?.id === id) setSuggested(null);
      toast.success("História removida com sucesso.");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível remover a história."));
    } finally {
      setDeletingId(null);
    }
  };

  const handleRegisterUse = async (storyId: string) => {
    if (registeringUseRef.current) return;
    registeringUseRef.current = true;
    try {
      await store.registerStoryUse(storyId);
      if (!ws) return;
      const updated = await store.listStories(ws.id);
      setStories(updated);
      toast.info("Uso da história contabilizado (+1).");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar o uso desta história."));
    } finally {
      registeringUseRef.current = false;
    }
  };

  const handleTransformToDraft = async (story: StoryBankItem) => {
    if (!ws) return;
    setTransformingId(story.id);
    try {
      const [kw, rules, wsEvidence] = await Promise.all([
        store.getKeywordProfile(ws.id),
        store.listRedactionRules(ws.id),
        store.listEvidence(ws.id),
      ]);
      const activeRules = rules.filter((r) => r.isActive);

      if (story.sensitive && activeRules.length === 0) {
        toast.warning(
          "Esta história está marcada como NDA, mas não tens regras de anonimização ativas. Revê antes de publicar.",
        );
      }

      const storyInput = {
        title: applyRedactionRules(story.title, activeRules),
        context: applyRedactionRules(story.context, activeRules),
        fact: applyRedactionRules(story.fact, activeRules),
        number: story.number ? applyRedactionRules(story.number, activeRules) : undefined,
        categories: story.categories,
      };

      const generated = generateFirstDraft({
        workspaceId: ws.id,
        story: storyInput,
        keywords: kw?.priorityKeywords ?? ["liderança", "estratégia"],
        voice: ws.voice,
        redactionRules: activeRules,
        evidence: wsEvidence.map((ev) => ({
          claim: ev.claim,
          number: ev.number,
          source: ev.source,
          date: ev.date,
        })),
      });

      generated.item.storyBankItemId = story.id;
      const saved = await store.saveDraft(generated);
      await store.registerStoryUse(story.id);
      setDraft({ item: saved.item, gate: saved.gate });

      toast.success("Rascunho criado. A abrir no Arquiteto Editorial...");
      setPage("architect");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível gerar o rascunho a partir desta história."));
    } finally {
      setTransformingId(null);
    }
  };

  const totalStories = stories.length;
  const totalUses = stories.reduce((acc, s) => acc + s.reuseCount, 0);
  const reuseRatio = totalStories > 0 ? (totalUses / totalStories).toFixed(1) : "0.0";
  const storiesUsedCount = stories.filter((s) => s.reuseCount > 0).length;

  const filteredStories = useMemo(() => {
    return stories
      .filter((s) => {
        const matchesCategory =
          selectedCategory === "all" || s.categories.includes(selectedCategory as StoryCategory);
        const q = searchQuery.trim().toLowerCase();
        const matchesSearch =
          !q ||
          s.title.toLowerCase().includes(q) ||
          s.context.toLowerCase().includes(q) ||
          s.fact.toLowerCase().includes(q) ||
          (s.number && s.number.toLowerCase().includes(q));
        return matchesCategory && matchesSearch;
      })
      .sort((a, b) => a.reuseCount - b.reuseCount);
  }, [stories, selectedCategory, searchQuery]);

  const hasActiveFilters = Boolean(searchQuery.trim() || selectedCategory !== "all");

  const headerControls = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-[240px]">
        <label htmlFor="stories-search" className="sr-only">
          Pesquisar histórias
        </label>
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-on-surface-variant" aria-hidden="true" />
        <input
          id="stories-search"
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Pesquisar por tema ou métrica..."
          className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface py-1.5 pl-9 pr-3 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
        />
      </div>

      <button
        type="button"
        onClick={() => {
          const md = exportStoriesToMarkdown(stories);
          triggerFileDownload(md, "ghost-profile-historias.md", "text/markdown;charset=utf-8");
          toast.success("Histórias exportadas em Markdown.");
        }}
        disabled={stories.length === 0}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-50"
      >
        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Exportar MD</span>
      </button>

      <button
        type="button"
        onClick={() => {
          const csv = exportStoriesToCsv(stories);
          triggerFileDownload(csv, "ghost-profile-historias.csv", "text/csv;charset=utf-8");
          toast.success("Histórias exportadas em CSV.");
        }}
        disabled={stories.length === 0}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-medium text-on-surface hover:border-primary/40 transition-colors disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Exportar CSV</span>
      </button>

      <button
        type="button"
        onClick={openCreateModal}
        className="inline-flex min-h-[36px] items-center gap-2 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span>Nova História</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6 pb-16">
      {!embedded ? (
        <div className="border-b border-outline-variant/40 pb-5 space-y-2">
          <PageHeader
            title="Banco de Histórias"
            subtitle="Experiências reais, decisões difíceis e resultados concretos para fundamentar o Arquiteto Editorial e o Compositor."
            action={headerControls}
          />
          <p className="font-mono text-xs text-on-surface-variant" data-testid="stories-equity-summary">
            {totalStories} história(s) · {storiesUsedCount} usada(s) · média {reuseRatio}x reutilização
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-on-surface-variant" data-testid="stories-equity-summary">
            {totalStories} história(s) · {storiesUsedCount} usada(s) · média {reuseRatio}x reutilização
          </p>
          {headerControls}
        </div>
      )}

      {/* Aviso se existem histórias NDA sem regras configuradas */}
      {stories.some((s) => s.sensitive) && redactionRules.length === 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <ShieldAlert className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-on-surface">
              Tens histórias marcadas como <strong>Confidenciais (NDA)</strong>, mas ainda não definiste termos proibidos de anonimização neste workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSettingsTargetTab("nda");
              setPage("settings");
            }}
            className="min-h-[32px] rounded-md border border-warning/40 bg-surface px-3 py-1 font-semibold text-warning hover:bg-warning/10"
          >
            Configurar regras NDA
          </button>
        </div>
      )}

      {/* Sugestão do Dia (rotação anti-repetição) */}
      {suggested && (
        <div className="bg-surface-container border border-outline-variant rounded-md p-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-primary">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Sugestão de Hoje (menor reutilização)</span>
              </div>
              <h2 className="font-serif text-lg font-bold text-on-surface">{suggested.title}</h2>
              <p className="font-sans text-xs text-on-surface-variant leading-relaxed line-clamp-2">
                {suggested.context} — {suggested.fact}
              </p>
              {suggested.number && (
                <span className="inline-flex items-center gap-1 font-mono text-xs text-primary font-medium">
                  <Percent className="h-3 w-3" aria-hidden="true" /> {suggested.number}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleTransformToDraft(suggested)}
                disabled={transformingId === suggested.id}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {transformingId === suggested.id ? "A compor..." : "Abrir no Arquiteto Editorial"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filtros de Categoria */}
      <div role="group" aria-label="Filtrar histórias por categoria" className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          aria-pressed={selectedCategory === "all"}
          onClick={() => setSelectedCategory("all")}
          className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-3.5 py-1.5 font-sans transition-colors ${
            selectedCategory === "all"
              ? "border border-primary/50 bg-primary/10 text-primary font-medium"
              : "border border-outline-variant bg-surface-container text-on-surface-variant hover:bg-surface-container-low"
          }`}
        >
          <span>Todas</span>
          <span className="font-mono text-xs tabular-nums">{stories.length}</span>
        </button>

        {ALL_CATEGORIES.map((cat) => {
          const cfg = CATEGORY_CONFIG[cat];
          const count = stories.filter((s) => s.categories.includes(cat)).length;
          const isSelected = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedCategory(cat)}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-3.5 py-1.5 font-sans transition-colors shrink-0 ${
                isSelected
                  ? "border border-primary/50 bg-primary/10 text-primary font-medium"
                  : "border border-outline-variant bg-surface-container text-on-surface-variant hover:bg-surface-container-low"
              }`}
            >
              <span>{cfg.label}</span>
              <span className="font-mono text-xs tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Lista de Histórias (Single-Card Ceiling — divisores internos sem cartões aninhados) */}
      {loading ? (
        <div
          role="status"
          aria-busy="true"
          className="flex h-48 items-center justify-center rounded-md border border-outline-variant bg-surface-container"
        >
          <p className="font-mono text-xs text-on-surface-variant">A carregar banco de histórias...</p>
        </div>
      ) : filteredStories.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-outline-variant bg-surface-container-low p-12 text-center">
          <BookOpen className="h-9 w-9 text-on-surface-variant mb-3 opacity-60" aria-hidden="true" />
          <h2 className="font-serif text-lg font-semibold text-on-surface">
            {hasActiveFilters ? "Nenhuma história encontrada" : "Banco de histórias vazio"}
          </h2>
          <p className="mt-1 max-w-md font-sans text-xs text-on-surface-variant">
            {hasActiveFilters
              ? "Não encontrámos histórias com estes filtros. Limpa a pesquisa ou a categoria para ver todas."
              : "Adiciona a tua primeira história real com contexto, decisão e métrica para alimentar os teus rascunhos."}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedCategory("all");
              }}
              className="mt-4 inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-4 py-2 font-sans text-xs font-semibold text-on-surface hover:bg-surface-container-high transition-colors"
            >
              Limpar filtros
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-4 py-2 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active transition-colors"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar Primeira História</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredStories.map((story) => {
            const isTransforming = transformingId === story.id;
            return (
              <article
                key={story.id}
                className="group flex flex-col justify-between rounded-md border border-outline-variant bg-surface-container p-5 transition-colors hover:border-primary/40"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {story.categories.map((cat) => {
                        const cfg = CATEGORY_CONFIG[cat] ?? CATEGORY_CONFIG.win;
                        return (
                          <span
                            key={cat}
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono border ${cfg.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} aria-hidden="true" />
                            {cfg.label}
                          </span>
                        );
                      })}
                      {story.sensitive && (
                        <span className="inline-flex items-center gap-1 rounded bg-warning/10 border border-warning/30 px-2 py-0.5 font-mono text-xs text-warning">
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" /> NDA
                        </span>
                      )}
                    </div>

                    <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                      {story.reuseCount === 0
                        ? "Ainda não usada"
                        : `Usada em ${story.reuseCount} post${story.reuseCount > 1 ? "s" : ""}`}
                    </span>
                  </div>

                  <h2 className="font-serif text-lg font-bold text-on-surface leading-snug">
                    {story.title}
                  </h2>

                  <div className="space-y-2.5 border-t border-outline-variant/40 pt-3 text-xs">
                    <div>
                      <span className="flex items-center gap-1 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                        <Target className="h-3 w-3 text-primary" aria-hidden="true" />
                        Contexto Inicial
                      </span>
                      <p className="mt-0.5 font-sans leading-relaxed text-on-surface">
                        {story.context}
                      </p>
                    </div>

                    <div className="border-t border-outline-variant/30 pt-2">
                      <span className="flex items-center gap-1 font-mono text-xs uppercase tracking-wider text-on-surface-variant">
                        <Zap className="h-3 w-3 text-success" aria-hidden="true" />
                        Facto &amp; Viragem
                      </span>
                      <p className="mt-0.5 font-sans leading-relaxed text-on-surface">
                        {story.fact}
                      </p>
                    </div>
                  </div>

                  {story.number && (
                    <div className="inline-flex items-center gap-1.5 rounded border border-secondary/30 bg-secondary/10 px-2.5 py-1 font-mono text-xs text-secondary">
                      <Percent className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{story.number}</span>
                    </div>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/40 pt-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTransformToDraft(story)}
                      disabled={isTransforming}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 font-sans text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
                    >
                      <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isTransforming ? "A compor..." : "Transformar em Rascunho"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormatPickerStory(story)}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:border-primary/40 hover:text-primary"
                      title="Planear formatos no Calendário a partir desta história"
                    >
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Planear Formatos</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleRegisterUse(story.id)}
                      title="Registar mais um uso desta história"
                      className="flex min-h-[36px] items-center gap-1 rounded-md px-2.5 py-1.5 font-mono text-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span>1 uso</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(story)}
                      aria-label={`Editar história ${story.title}`}
                      className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeletingId(story.id)}
                        aria-label={`Remover história ${story.title}`}
                        className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md p-1.5 text-on-surface-variant hover:bg-error/10 hover:text-error transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Nota Editorial */}
      <div className="flex items-start gap-3 rounded-md border border-outline-variant bg-surface-container p-4 text-xs text-on-surface-variant">
        <Lightbulb className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong className="text-on-surface">Dica editorial:</strong> sempre que uma história incluir números para publicar, garante que a métrica também consta em{" "}
          <button
            type="button"
            onClick={() => {
              setSettingsTargetTab("account");
              setPage("settings");
            }}
            className="font-semibold text-primary hover:underline"
          >
            Factos &amp; Métricas Verificadas
          </button>{" "}
          para passar na verificação automática antes de publicar.
        </p>
      </div>

      {/* Modal Acessível Criar / Editar História */}
      <ModalDialog
        open={modalOpen}
        title={editingStory ? "Editar História Âncora" : "Nova História Âncora"}
        subtitle="Regista uma experiência verídica para calibrar os teus rascunhos com factos reais."
        onClose={requestCloseModal}
        closeOnBackdrop={!isStoryFormDirty}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSaveStory(e)} className="space-y-4 text-xs">
          {formError && (
            <div role="alert" className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
              {formError}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="story-title" className="font-mono text-xs uppercase tracking-wider text-on-surface">
                Título (Tema Central) *
              </label>
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {formTitle.length}/200
              </span>
            </div>
            <input
              id="story-title"
              type="text"
              required
              maxLength={200}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Ex: Como reduzimos em 40% o tempo de onboarding"
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block font-mono text-xs uppercase tracking-wider text-on-surface">
              Categorias Narrativas *
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_CATEGORIES.map((cat) => {
                const selected = formCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleFormCategory(cat)}
                    className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      selected
                        ? "border-primary bg-primary/10 text-primary font-semibold"
                        : "border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {CATEGORY_CONFIG[cat].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="story-context" className="font-mono text-xs uppercase tracking-wider text-on-surface">
                Contexto Inicial *
              </label>
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {formContext.length}/3000
              </span>
            </div>
            <textarea
              id="story-context"
              rows={3}
              required
              maxLength={3000}
              value={formContext}
              onChange={(e) => setFormContext(e.target.value)}
              placeholder="O que estava a acontecer antes? Qual era o atrito ou problema?"
              className="w-full rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface focus:border-primary resize-none"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="story-fact" className="font-mono text-xs uppercase tracking-wider text-on-surface">
                Facto / Decisão *
              </label>
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {formFact.length}/3000
              </span>
            </div>
            <textarea
              id="story-fact"
              rows={3}
              required
              maxLength={3000}
              value={formFact}
              onChange={(e) => setFormFact(e.target.value)}
              placeholder="Qual foi a decisão tomada e a ação implementada?"
              className="w-full rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface focus:border-primary resize-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="story-number" className="block font-mono text-xs uppercase tracking-wider text-on-surface">
              Número / Métrica <span className="font-normal text-on-surface-variant">(opcional)</span>
            </label>
            <input
              id="story-number"
              type="text"
              maxLength={300}
              value={formNumber}
              onChange={(e) => setFormNumber(e.target.value)}
              placeholder="Ex: -40% no tempo até autonomia"
              className="w-full min-h-[36px] rounded-md border border-outline-variant bg-surface px-3 py-2 font-mono text-xs text-on-surface focus:border-primary"
            />
          </div>

          <div className="rounded-md border border-outline-variant bg-surface p-3 space-y-2">
            <label htmlFor="drawer-story-sensitive" className="flex items-start gap-2.5 text-xs text-on-surface cursor-pointer">
              <input
                type="checkbox"
                id="drawer-story-sensitive"
                checked={formSensitive}
                onChange={(e) => setFormSensitive(e.target.checked)}
                className="mt-0.5 rounded border-outline text-primary focus:ring-primary"
              />
              <span>
                <strong className="block text-primary">História sob Proteção / Confidencial (NDA)</strong>
                {redactionRules.length > 0
                  ? `Serão aplicadas ${redactionRules.length} regra(s) de anonimização ativa(s) ao transformar esta história em rascunho ou plano editorial.`
                  : "Marca para exigir anonimização antes da geração editorial."}
              </span>
            </label>

            {formSensitive && redactionRules.length === 0 && (
              <div role="alert" className="flex items-center justify-between gap-2 rounded border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs text-warning">
                <span>Ainda não tens regras NDA ativas para substituir nomes confidenciais automaticamente.</span>
                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    setSettingsTargetTab("nda");
                    setPage("settings");
                  }}
                  className="shrink-0 font-semibold underline"
                >
                  Configurar NDA
                </button>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-outline-variant/40 pt-3">
            <button
              type="button"
              onClick={requestCloseModal}
              className="min-h-[36px] rounded-md border border-outline-variant px-4 py-1.5 font-sans text-xs font-medium text-on-surface-variant hover:text-on-surface"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 font-sans text-xs font-semibold text-primary-foreground hover:bg-primary-active disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {submitting
                  ? "A guardar..."
                  : editingStory
                    ? "Guardar Alterações"
                    : "Guardar no Banco"}
              </span>
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={confirmCloseModal}
        title="Descartar alterações na história?"
        description="Tens campos preenchidos que ainda não foram guardados."
        variant="warning"
        confirmLabel="Descartar"
        cancelLabel="Continuar a editar"
        onConfirm={closeModal}
        onCancel={() => setConfirmCloseModal(false)}
      />

      <ConfirmDialog
        open={!!deletingId}
        title="Remover história?"
        description="Tens a certeza de que desejas apagar esta história do banco? Esta ação não pode ser revertida."
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => deletingId && void handleDeleteStory(deletingId)}
        onCancel={() => setDeletingId(null)}
      />

      {formatPickerStory && (
        <FormatPickerModal
          story={formatPickerStory}
          onClose={() => setFormatPickerStory(null)}
          onUsed={() => {
            if (!ws) return;
            void store.listStories(ws.id).then(setStories).catch(() => {
              // não bloqueia se a atualização da lista falhar
            });
          }}
        />
      )}
    </div>
  );
}
