import React, { useEffect, useMemo, useState } from "react";
import { useAppStore } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useToast } from "./components/ToastProvider";
import { generateFirstDraft } from "@ghost/content-engine";
import {
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  Filter,
  GitBranch,
  Lightbulb,
  Pencil,
  Percent,
  Plus,
  Repeat,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import Icon from "./components/Icon";
import ConfirmDialog from "./components/ConfirmDialog";
import FormatPickerModal from "./components/FormatPickerModal";
import type { StoryBankItem, StoryCategory } from "@ghost/domain";

const CATEGORY_CONFIG: Record<
  StoryCategory,
  { label: string; badgeClass: string; dotClass: string }
> = {
  win: {
    label: "Resultado / Win",
    badgeClass: "bg-tertiary-container/15 text-tertiary border-tertiary/30",
    dotClass: "bg-tertiary",
  },
  learning: {
    label: "Aprendizagem",
    badgeClass: "bg-surface-container-highest text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  decision: {
    label: "Decisão",
    badgeClass: "bg-primary-container/20 text-primary border-primary/30",
    dotClass: "bg-primary",
  },
  team: {
    label: "Equipa",
    badgeClass: "bg-secondary-container/20 text-secondary border-secondary/30",
    dotClass: "bg-secondary",
  },
  failure: {
    label: "Erro / Lição",
    badgeClass: "bg-secondary-container/25 text-secondary border-secondary-container/40",
    dotClass: "bg-secondary",
  },
  vision: {
    label: "Visão",
    badgeClass: "bg-surface-container-high text-on-surface-variant border-outline-variant/30",
    dotClass: "bg-outline",
  },
  brand: {
    label: "Marca",
    badgeClass: "bg-primary-container/10 text-primary-fixed-dim border-primary/20",
    dotClass: "bg-primary-fixed-dim",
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

export default function StoriesPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const toast = useToast();

  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [suggested, setSuggested] = useState<StoryBankItem | null>(null);
  const [loading, setLoading] = useState(true);

  // Filtros & Pesquisa
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  // Drawer Lateral (Criar / Editar)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<StoryBankItem | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formContext, setFormContext] = useState("");
  const [formFact, setFormFact] = useState("");
  const [formNumber, setFormNumber] = useState("");
  const [formCategory, setFormCategory] = useState<StoryCategory>("win");
  const [formSensitive, setFormSensitive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Modal de Confirmação de Exclusão (substituído por ConfirmDialog)
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Motor 1→7 — FormatPickerModal
  const [formatPickerStory, setFormatPickerStory] = useState<StoryBankItem | null>(null);

  // Estado de transformação em rascunho
  const [transformingId, setTransformingId] = useState<string | null>(null);

  const loadStories = async () => {
    if (!ws) return;
    setLoading(true);
    try {
      const s = await appState.store.listStories(ws.id);
      setStories(s);
      const sug = await appState.store.suggestLeastUsedStory(
        ws.id,
        new Date().toISOString().slice(0, 10),
      );
      setSuggested(sug);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível carregar as tuas histórias. Tenta outra vez."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStories();
  }, [ws?.id]);

  const openCreateDrawer = () => {
    setEditingStory(null);
    setFormTitle("");
    setFormContext("");
    setFormFact("");
    setFormNumber("");
    setFormCategory("win");
    setFormSensitive(false);
    setDrawerOpen(true);
  };

  const openEditDrawer = (story: StoryBankItem) => {
    setEditingStory(story);
    setFormTitle(story.title);
    setFormContext(story.context);
    setFormFact(story.fact);
    setFormNumber(story.number ?? "");
    setFormCategory(story.categories[0] ?? "win");
    setFormSensitive(story.sensitive ?? false);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingStory(null);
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
          categories: [formCategory],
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
          categories: [formCategory],
          sensitive: formSensitive,
        });
        setStories((prev) => [...prev, created]);
        toast.success("Nova história registada no Banco!");
      }
      closeDrawer();
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível guardar a história. Tenta outra vez."));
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
      toast.error(mensagemDeErro(e, "Não foi possível remover a história. Tenta outra vez."));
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
      toast.info("Uso da história contabilizado (+1).");
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível registar o uso desta história. Tenta outra vez."));
    }
  };

  // Transforma uma história em rascunho completo e leva o utilizador ao The Architect
  const handleTransformToDraft = async (story: StoryBankItem) => {
    if (!ws) return;
    setTransformingId(story.id);
    try {
      const kw = await appState.store.getKeywordProfile(ws.id);
      const rules = await appState.store.listRedactionRules(ws.id);

      const generated = generateFirstDraft({
        workspaceId: ws.id,
        story: {
          title: story.title,
          context: story.context,
          fact: story.fact,
          number: story.number,
          categories: story.categories,
        },
        keywords: kw?.priorityKeywords ?? ["liderança", "estratégia"],
        voice: ws.voice,
        redactionRules: rules,
      });

      // Salva rascunho e atualiza contador de uso da história
      const saved = await appState.store.saveDraft(generated);
      await appState.store.registerStoryUse(story.id);
      appState.setDraft({ item: saved.item, gate: saved.gate });

      toast.success("Narrativa gerada! A redirecionar para The Architect...");
      setTimeout(() => {
        appState.setPage("architect");
      }, 500);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível gerar o rascunho a partir desta história. Tenta outra vez."));
    } finally {
      setTransformingId(null);
    }
  };

  // Métricas calculadas
  const totalStories = stories.length;
  const totalUses = stories.reduce((acc, s) => acc + s.reuseCount, 0);
  const reuseRatio = totalStories > 0 ? (totalUses / totalStories).toFixed(1) : "0.0";
  const storiesUsedCount = stories.filter((s) => s.reuseCount > 0).length;

  // Filtragem e ordenação (menos usadas primeiro)
  const filteredStories = useMemo(() => {
    return stories
      .filter((s) => {
        const matchesCategory =
          selectedCategory === "all" || s.categories.includes(selectedCategory as StoryCategory);
        const matchesSearch =
          !searchQuery.trim() ||
          s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.context.toLowerCase().includes(searchQuery.toLowerCase()) ||
          s.fact.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (s.number && s.number.toLowerCase().includes(searchQuery.toLowerCase()));
        return matchesCategory && matchesSearch;
      })
      .sort((a, b) => a.reuseCount - b.reuseCount);
  }, [stories, selectedCategory, searchQuery]);

  return (
    <div className="space-y-8 pb-16">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/30 pb-6">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Repositório Narrativo</span>
          </div>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight text-on-surface sm:text-4xl">
            Banco de Histórias
          </h1>
          <p className="mt-1 max-w-2xl font-sans text-xs text-on-surface-variant leading-relaxed">
            O repositório de experiências verídicas, números de viragem e decisões difíceis para alimentar o motor editorial do Ghostwriter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-outline" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar por tema, métrica..."
              className="w-full rounded-xl border border-outline-variant/40 bg-surface-container py-2 pl-9 pr-4 text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex items-center gap-2 rounded-xl bg-primary-container px-4 py-2 font-sans text-xs font-semibold text-on-primary-container shadow-md transition-all hover:bg-primary/90 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" />
            <span>+ Nova História</span>
          </button>
        </div>
      </div>

      {/* Stats Ribbon (3 Bento Metric Badges) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="flex items-center justify-between rounded-xl border border-outline-variant/30 bg-surface-container p-4">
          <div className="space-y-0.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-outline">
              Memória Ativa
            </span>
            <div className="font-serif text-2xl font-bold text-on-surface">
              {totalStories} Histórias
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-container-high text-primary">
            <BookOpen className="h-5 w-5" />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-outline-variant/30 bg-surface-container p-4">
          <div className="space-y-0.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-outline">
              Histórias Mobilizadas
            </span>
            <div className="font-serif text-2xl font-bold text-tertiary">
              {storiesUsedCount} em Produção
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-container-high text-tertiary">
            <FileText className="h-5 w-5" />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-outline-variant/30 bg-surface-container p-4">
          <div className="space-y-0.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-outline">
              Eficiência de Conteúdo
            </span>
            <div className="font-serif text-2xl font-bold text-secondary">
              {reuseRatio}x Reutilização
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface-container-high text-secondary">
            <Repeat className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Sugestão do Dia / Âncora Menos Usada */}
      {suggested && (
        <div className="relative overflow-hidden rounded-2xl border border-primary/40 bg-surface-container p-5 shadow-lg">
          <div className="pointer-events-none absolute right-0 top-0 h-48 w-48 rounded-full bg-primary/10 blur-2xl" />
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary">
                <Sparkles className="h-4 w-4" />
                <span>Sugestão de Hoje (Prioridade de Reutilização)</span>
              </div>
              <h3 className="font-serif text-lg font-bold text-on-surface">
                {suggested.title}
              </h3>
              <p className="font-sans text-xs text-on-surface-variant leading-relaxed line-clamp-2">
                {suggested.context} — {suggested.fact}
              </p>
              {suggested.number && (
                <span className="inline-flex items-center gap-1 font-mono text-xs text-primary font-medium">
                  <Percent className="h-3 w-3" /> {suggested.number}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleTransformToDraft(suggested)}
                disabled={transformingId === suggested.id}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-container px-4 py-2 font-sans text-xs font-semibold text-on-primary-container shadow transition-all hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>
                  {transformingId === suggested.id ? "A Gerar..." : "Usar no Ghostwriter"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar: Category Chips with Count Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          onClick={() => setSelectedCategory("all")}
          className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-sans transition-all ${
            selectedCategory === "all"
              ? "border border-primary/40 bg-surface-container-highest text-primary shadow-sm font-medium"
              : "border border-outline-variant/30 bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
          }`}
        >
          <span>Todas</span>
          <span className="rounded-full bg-surface-container-high px-1.5 py-0.2 font-mono text-[10px] text-outline">
            {stories.length}
          </span>
        </button>

        {ALL_CATEGORIES.map((cat) => {
          const cfg = CATEGORY_CONFIG[cat];
          const count = stories.filter((s) => s.categories.includes(cat)).length;
          const isSelected = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-sans transition-all shrink-0 ${
                isSelected
                  ? "border border-primary/40 bg-surface-container-highest text-primary shadow-sm font-medium"
                  : "border border-outline-variant/30 bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
              }`}
            >
              <span>{cfg.label}</span>
              <span className="rounded-full bg-surface-container-high px-1.5 py-0.2 font-mono text-[10px] text-outline">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Bento Grid: Stories List */}
      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-2xl border border-outline-variant/30 bg-surface-container">
          <p className="font-mono text-xs text-outline animate-pulse">A carregar banco de histórias...</p>
        </div>
      ) : filteredStories.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-outline-variant/30 bg-surface-container p-12 text-center">
          <BookOpen className="h-10 w-10 text-outline mb-3 opacity-60" />
          <h3 className="font-serif text-lg font-semibold text-on-surface">Nenhuma história encontrada</h3>
          <p className="mt-1 max-w-md font-sans text-xs text-on-surface-variant">
            {searchQuery
              ? "Não encontramos histórias correspondentes à tua pesquisa. Tenta outro termo ou limpa os filtros."
              : "Adiciona a tua primeira história real com contexto, viragem e número para alimentar o gerador executivo."}
          </p>
          <button
            type="button"
            onClick={openCreateDrawer}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary-container px-4 py-2 font-sans text-xs font-semibold text-on-primary-container shadow hover:bg-primary/90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Adicionar Primeira História</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredStories.map((story, idx) => {
            const primaryCat = story.categories[0] ?? "win";
            const cfg = CATEGORY_CONFIG[primaryCat] ?? CATEGORY_CONFIG.win;
            const isTransforming = transformingId === story.id;

            return (
              <article
                key={story.id}
                className="group flex flex-col justify-between rounded-2xl border border-outline-variant/30 bg-surface-container p-6 transition-all duration-200 hover:border-primary/40 shadow-sm"
              >
                <div className="space-y-4">
                  {/* Top Badges Row */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-medium tracking-wide uppercase border ${cfg.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
                        {cfg.label}
                      </span>
                      <span className="font-mono text-[11px] text-outline">
                        Âncora #{String(idx + 1).padStart(2, "0")}
                      </span>
                      {story.sensitive && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#3a2f0a] px-2 py-0.5 font-mono text-[10px] text-[#e4c56a]">
                          <ShieldAlert className="h-2.5 w-2.5" /> NDA
                        </span>
                      )}
                    </div>

                    <span className="rounded bg-surface-container-high px-2 py-0.5 font-mono text-[11px] text-outline border border-outline-variant/20">
                      {story.reuseCount === 0
                        ? "Não usado ainda (Novo)"
                        : `Usado em ${story.reuseCount} post${story.reuseCount > 1 ? "s" : ""}`}
                    </span>
                  </div>

                  {/* Title */}
                  <h2 className="font-serif text-lg font-bold text-on-surface transition-colors group-hover:text-primary leading-snug">
                    {story.title}
                  </h2>

                  {/* 3-Act Structure Inset */}
                  <div className="space-y-3 rounded-xl border border-outline-variant/20 bg-surface-container-low p-4 text-xs">
                    <div className="space-y-1">
                      <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-outline">
                        <Target className="h-3 w-3 text-primary" />
                        Contexto Inicial
                      </span>
                      <p className="font-sans leading-relaxed text-on-surface-variant">
                        {story.context}
                      </p>
                    </div>

                    <div className="border-t border-outline-variant/10 pt-2 space-y-1">
                      <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-outline">
                        <Zap className="h-3 w-3 text-tertiary" />
                        Facto & Viragem
                      </span>
                      <p className="font-sans leading-relaxed text-on-surface-variant">
                        {story.fact}
                      </p>
                    </div>
                  </div>

                  {/* Metric Pill in Warm Terracota */}
                  {story.number && (
                    <div className="inline-flex items-center gap-2 rounded-lg border border-secondary-container/30 bg-secondary-container/20 px-3 py-1.5 font-mono text-xs text-on-secondary-container">
                      <Percent className="h-3.5 w-3.5" />
                      <span>{story.number}</span>
                    </div>
                  )}
                </div>

                {/* Card Footer & Actions */}
                <div className="mt-6 flex items-center justify-between border-t border-outline-variant/20 pt-4">
                  <button
                    type="button"
                    onClick={() => void handleTransformToDraft(story)}
                    disabled={isTransforming}
                    className="flex items-center gap-2 rounded-lg border border-primary/30 bg-surface-container-high px-3.5 py-1.5 font-sans text-xs font-medium text-primary transition-all duration-150 hover:border-primary-container hover:bg-primary-container hover:text-on-primary disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>
                      {isTransforming ? "A Compor..." : "Transformar em Rascunho"}
                    </span>
                  </button>

                  {/* Motor 1→7 */}
                  <button
                    type="button"
                    onClick={() => setFormatPickerStory(story)}
                    className="flex items-center gap-2 rounded-lg border border-outline-variant/40 bg-surface-container px-3.5 py-1.5 font-sans text-xs font-medium text-on-surface-variant transition-all duration-150 hover:border-primary/30 hover:bg-primary/8 hover:text-primary"
                    title="Motor 1→7: gera 7 formatos a partir desta história"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>7 Formatos</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleRegisterUse(story.id)}
                      title="Registar mais um uso desta história"
                      className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-outline hover:bg-surface-container-high hover:text-on-surface transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      <span>+1 uso</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditDrawer(story)}
                      aria-label={`Editar história ${story.title}`}
                      className="rounded-lg p-1.5 text-outline hover:bg-surface-container-high hover:text-on-surface transition-colors"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingId(story.id)}
                      aria-label={`Remover história ${story.title}`}
                      className="rounded-lg p-1.5 text-outline hover:bg-error-container/20 hover:text-error transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Guidance Callout Banner */}
      <div className="flex items-start gap-3.5 rounded-2xl border border-outline-variant/30 bg-surface-container p-5 text-xs text-outline">
        <Lightbulb className="h-5 w-5 shrink-0 text-primary mt-0.5" />
        <div className="leading-relaxed">
          <span className="font-semibold text-on-surface">Princípio do Ghostwriter:</span> As narrativas executivas de maior retenção não nascem de teorias abstratas, mas de fricções reais documentadas com métricas tangíveis e decisões difíceis tomadas pela liderança.
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SLIDE-OVER DRAWER MODAL (+ Nova História / Editar)                         */}
      {/* ========================================================================= */}
      {drawerOpen && (
        <>
          {/* Backdrop */}
          <div
            onClick={closeDrawer}
            className="fixed inset-0 z-50 bg-surface-container-lowest/70 backdrop-blur-sm transition-opacity duration-300"
          />

          {/* Drawer Panel */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            className="fixed right-0 top-0 z-50 flex h-full w-full max-w-xl flex-col justify-between border-l border-outline-variant/30 bg-surface-container shadow-2xl transition-transform duration-300 ease-out"
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between border-b border-outline-variant/30 p-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-5 w-5 text-primary" />
                  <h2 id="drawer-title" className="font-serif text-xl font-bold text-on-surface">
                    {editingStory ? "Editar História Âncora" : "Nova História Âncora"}
                  </h2>
                </div>
                <p className="font-sans text-xs text-outline">
                  Regista uma experiência verídica para calibrar o motor editorial com o teu histórico real.
                </p>
              </div>

              <button
                type="button"
                onClick={closeDrawer}
                className="rounded-lg p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-outline hover:bg-surface-container-high hover:text-on-surface transition-colors"
                aria-label="Fechar gaveta"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Form Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
              {/* Field 1: Título */}
              <div className="space-y-1.5">
                <label className="block font-mono text-[11px] uppercase tracking-wider text-on-surface">
                  Título (O Tema Central) *
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex: Como reduzimos em 60% as reuniões da equipa"
                  className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
                />
              </div>

              {/* Field 2: Categoria */}
              <div className="space-y-1.5">
                <label className="block font-mono text-[11px] uppercase tracking-wider text-on-surface">
                  Categoria Narrativa *
                </label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as StoryCategory)}
                  className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                >
                  {ALL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_CONFIG[cat].label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Field 3: Contexto */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-mono text-[11px] uppercase tracking-wider text-on-surface">
                    Contexto (Situação Inicial / Ponto A) *
                  </label>
                  <span className="font-mono text-[10px] text-outline">Atrito ou Problema</span>
                </div>
                <textarea
                  rows={3}
                  value={formContext}
                  onChange={(e) => setFormContext(e.target.value)}
                  placeholder="O que estava a acontecer antes? Qual era o custo, dor ou rotina anterior..."
                  className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-low px-3.5 py-2.5 text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none resize-none"
                />
              </div>

              {/* Field 4: Facto / Viragem */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-mono text-[11px] uppercase tracking-wider text-on-surface">
                    Facto (Ação Concreta / Ponto B) *
                  </label>
                  <span className="font-mono text-[10px] text-outline">Ponto de Viragem</span>
                </div>
                <textarea
                  rows={3}
                  value={formFact}
                  onChange={(e) => setFormFact(e.target.value)}
                  placeholder="Qual foi a viragem? A decisão tomada e a ação concreta implementada..."
                  className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-low px-3.5 py-2.5 text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none resize-none"
                />
              </div>

              {/* Field 5: Número de Impacto */}
              <div className="space-y-1.5">
                <label className="block font-mono text-[11px] uppercase tracking-wider text-on-surface">
                  Número / Métrica Quantitativa <span className="text-outline font-normal">(Opcional)</span>
                </label>
                <div className="relative">
                  <Percent className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-outline" />
                  <input
                    type="text"
                    value={formNumber}
                    onChange={(e) => setFormNumber(e.target.value)}
                    placeholder="Ex: -40% no tempo até autonomia, +120k ARR"
                    className="w-full rounded-xl border border-outline-variant/40 bg-surface-container-low py-2.5 pl-10 pr-3.5 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {/* Field 6: Sensibilidade / NDA */}
              <div className="flex items-start gap-3 rounded-xl border border-outline-variant/30 bg-surface-container-low p-3.5">
                <input
                  type="checkbox"
                  id="drawer-story-sensitive"
                  checked={formSensitive}
                  onChange={(e) => setFormSensitive(e.target.checked)}
                  className="mt-0.5 rounded border-outline text-primary focus:ring-primary"
                />
                <label
                  htmlFor="drawer-story-sensitive"
                  className="text-xs text-on-surface cursor-pointer leading-relaxed"
                >
                  <span className="font-semibold block text-primary">História sob Proteção / Confidencial</span>
                  Aplica automaticamente as regras de anonimização e censura antes de qualquer rascunho ir a público.
                </label>
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="flex items-center justify-end gap-3 border-t border-outline-variant/30 bg-surface-container p-6">
              <button
                type="button"
                onClick={closeDrawer}
                className="rounded-xl min-h-[44px] flex items-center justify-center border border-outline-variant/40 px-4 py-2.5 font-sans text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => void handleSaveStory()}
                disabled={submitting}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-primary-container px-5 py-2.5 font-sans text-xs font-semibold text-on-primary-container shadow-md hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>
                  {submitting
                    ? "A guardar..."
                    : editingStory
                      ? "Guardar Alterações"
                      : "Guardar no Banco"}
                </span>
              </button>
            </div>
          </aside>
        </>
      )}

      {/* ConfirmDialog — eliminar história */}
      <ConfirmDialog
        open={!!deletingId}
        title="Remover história?"
        description="Tens a certeza de que desejas apagar esta história do banco? Esta acção não pode ser revertida."
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => deletingId && void handleDeleteStory(deletingId)}
        onCancel={() => setDeletingId(null)}
      />

      {/* Motor 1→7 — FormatPickerModal */}
      {formatPickerStory && (
        <FormatPickerModal
          story={formatPickerStory}
          onClose={() => setFormatPickerStory(null)}
        />
      )}
    </div>
  );
}
