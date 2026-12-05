import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  ArrowRight,
  CheckCircle2,
  FileEdit,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { ContentGateResult, ContentItem, StoryBankItem, Workspace } from "@ghost/domain";
import { generateDraftWithAI } from "../lib/generateAi";
import { mensagemDeErro } from "../lib/copy";
import type { AppStore } from "../lib/store";
import { useToast } from "./ToastProvider";

export interface QuickPostCardProps {
  workspace: Workspace;
  store: AppStore;
  accessToken?: string;
  leastUsedStory?: StoryBankItem | null;
  activeNdaCount: number;
  onDraftCreated: (item: ContentItem) => Promise<{ item: ContentItem; gate: ContentGateResult }>;
  onOpenComposer: (seed: { item?: ContentItem; topic: string; body: string }) => void;
  onEditInline: (item: ContentItem) => void;
  onOpenArchitect: () => void;
}

const QUICK_PROMPTS = [
  "Decisão difícil desta semana",
  "Mito do setor que contrarias",
] as const;

/**
 * Captura rápida na entrada da Mesa Editorial: permite sair de 1 frase
 * ou história real para um rascunho estruturado em menos de 30 segundos.
 */
export default function QuickPostCard({
  workspace,
  store,
  accessToken,
  leastUsedStory,
  activeNdaCount,
  onDraftCreated,
  onOpenComposer,
  onEditInline,
  onOpenArchitect,
}: QuickPostCardProps) {
  const toast = useToast();
  const [idea, setIdea] = useState("");
  const [selectedStory, setSelectedStory] = useState<StoryBankItem | null>(null);
  const [generating, setGenerating] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    item: ContentItem;
    gate: ContentGateResult;
    source: "ai" | "deterministic";
  } | null>(null);

  const handleSelectStoryChip = () => {
    if (!leastUsedStory) return;
    setSelectedStory(leastUsedStory);
    setCreatedResult(null);
    if (!idea.trim()) {
      const factSnippet = leastUsedStory.fact.trim();
      setIdea(
        factSnippet
          ? `${leastUsedStory.title}: ${factSnippet}`
          : leastUsedStory.title,
      );
    }
  };

  const handleSelectPromptChip = (promptText: string) => {
    setSelectedStory(null);
    setCreatedResult(null);
    setIdea(promptText);
  };

  const handleGenerate = async () => {
    const trimmed = idea.trim();
    if (!trimmed && !selectedStory) {
      toast.info("Escreve 1 frase ou escolhe uma sugestão rápida para gerar o rascunho.");
      return;
    }
    if (generating) return;

    setGenerating(true);
    try {
      const [rules, kwProfile] = await Promise.all([
        typeof store.listRedactionRules === "function"
          ? store.listRedactionRules(workspace.id).catch(() => [])
          : Promise.resolve([]),
        typeof store.getKeywordProfile === "function"
          ? store.getKeywordProfile(workspace.id).catch(() => null)
          : Promise.resolve(null),
      ]);

      const keywords = kwProfile?.isActive
        ? kwProfile.priorityKeywords
        : (kwProfile?.priorityKeywords ?? []);

      const topic = (selectedStory?.title || trimmed).slice(0, 140);
      const storyPayload = selectedStory
        ? {
            id: selectedStory.id,
            title: selectedStory.title,
            context: selectedStory.context,
            fact: selectedStory.fact,
            number: selectedStory.number,
            categories: selectedStory.categories,
          }
        : {
            title: topic,
            context: trimmed,
            fact: trimmed,
            categories: ["learning" as const],
          };

      const generated = await generateDraftWithAI(
        store,
        workspace,
        {
          workspaceId: workspace.id,
          topic,
          story: storyPayload,
          keywords,
          voice: workspace.voice,
          redactionRules: rules,
        },
        undefined,
        accessToken,
      );

      const persisted = await onDraftCreated(generated.item);
      setCreatedResult({
        item: persisted.item,
        gate: persisted.gate,
        source: generated.source,
      });

      if (persisted.gate.status === "approved") {
        toast.success("Rascunho criado e validado no Gate em menos de 30 segundos.");
      } else if (generated.source === "deterministic") {
        toast.info("Rascunho estruturado localmente. Podes afiná-lo antes de publicar.");
      } else {
        toast.success("Rascunho gerado. Revê os critérios do Gate antes de agendar.");
      }
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível gerar o rascunho rápido."));
    } finally {
      setGenerating(false);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void handleGenerate();
    }
  };

  const handleOpenComposerDirect = () => {
    if (createdResult) {
      onOpenComposer({
        item: createdResult.item,
        topic: createdResult.item.topic,
        body: createdResult.item.body,
      });
      return;
    }
    const trimmed = idea.trim();
    const seedBody = selectedStory
      ? `${selectedStory.context}\n\n${selectedStory.fact}`.trim()
      : trimmed;
    const seedTopic = (selectedStory?.title || trimmed).slice(0, 120);
    onOpenComposer({ topic: seedTopic, body: seedBody });
  };

  return (
    <section
      aria-label="Criar post em 30 segundos"
      data-testid="dashboard-quick-post-card"
      className="rounded-md border border-outline-variant bg-surface-container p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-serif text-lg font-medium text-on-surface">
            Criar post em 30 segundos
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-0.5 font-mono text-xs text-on-surface-variant">
            <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
            {activeNdaCount > 0 ? `Escudo NDA ativo (${activeNdaCount})` : "Voz calibrada"}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenArchitect}
          className="inline-flex min-h-[36px] items-center gap-1 font-sans text-xs font-semibold text-primary hover:underline"
        >
          <span>Arquiteto avançado</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Chips de arranque com 1 clique (elimina síndrome da página em branco) */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sugestões rápidas de arranque">
        {leastUsedStory && (
          <button
            type="button"
            data-testid="quick-post-chip-story"
            onClick={handleSelectStoryChip}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 py-1 font-sans text-xs transition-colors ${
              selectedStory?.id === leastUsedStory.id
                ? "border-primary bg-primary/10 font-semibold text-primary"
                : "border-outline-variant bg-surface-container-low text-on-surface hover:border-primary/40"
            }`}
          >
            <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
            <span className="truncate max-w-[240px]">História: {leastUsedStory.title}</span>
          </button>
        )}

        {QUICK_PROMPTS.map((promptText) => (
          <button
            key={promptText}
            type="button"
            onClick={() => handleSelectPromptChip(promptText)}
            className={`inline-flex min-h-[32px] items-center rounded-full border px-3 py-1 font-sans text-xs transition-colors ${
              idea.trim() === promptText && !selectedStory
                ? "border-primary bg-primary/10 font-semibold text-primary"
                : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary/40 hover:text-on-surface"
            }`}
          >
            {promptText}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <textarea
          rows={2}
          aria-label="Ideia rápida para novo post"
          data-testid="quick-post-textarea"
          value={idea}
          onChange={(e) => {
            setIdea(e.target.value);
            if (createdResult) setCreatedResult(null);
          }}
          onKeyDown={handleKeyDown}
          disabled={generating}
          placeholder="Escreve 1 frase, decisão ou lição real de hoje… (Ctrl+Enter gera o rascunho)"
          className="w-full rounded-md border border-outline/40 bg-surface-container-low px-3 py-2 font-sans text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none disabled:opacity-60"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-sans text-xs text-on-surface-variant">
            {selectedStory
              ? `Ancorado na história «${selectedStory.title}» · proteção NDA aplicada.`
              : "Usa a tua voz editorial, palavras-chave e Escudo NDA automaticamente."}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="quick-post-open-composer-btn"
              onClick={handleOpenComposerDirect}
              disabled={generating}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Escrever no Compositor</span>
            </button>

            <button
              type="button"
              data-testid="quick-post-generate-btn"
              onClick={() => void handleGenerate()}
              disabled={generating || (!idea.trim() && !selectedStory)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active disabled:opacity-50"
            >
              {generating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>A estruturar...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gerar rascunho em 30s</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {createdResult && (
        <div
          data-testid="quick-post-ready-preview"
          className="rounded-md border border-outline-variant bg-surface-container-low p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  createdResult.gate.status === "approved" ? "text-success" : "text-warning"
                }`}
                aria-hidden="true"
              />
              <span className="font-sans text-xs font-semibold text-on-surface">
                {createdResult.gate.status === "approved"
                  ? "Rascunho pronto e aprovado pelo Gate"
                  : "Rascunho guardado — revê os ajustes do Gate"}
              </span>
            </div>
            <span className="font-mono text-xs text-on-surface-variant">
              {createdResult.source === "ai" ? "IA calibrada" : "Estrutura local"}
            </span>
          </div>

          <p className="line-clamp-3 whitespace-pre-line font-sans text-xs leading-relaxed text-on-surface-variant">
            {createdResult.item.body}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenComposer({
                  item: createdResult.item,
                  topic: createdResult.item.topic,
                  body: createdResult.item.body,
                })
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abrir no Compositor</span>
            </button>
            <button
              type="button"
              onClick={() => onEditInline(createdResult.item)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
            >
              <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Editar aqui</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatedResult(null);
                setIdea("");
                setSelectedStory(null);
              }}
              className="inline-flex min-h-[36px] items-center rounded-md px-2.5 py-1 font-sans text-xs text-on-surface-variant hover:text-on-surface"
            >
              Novo
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
