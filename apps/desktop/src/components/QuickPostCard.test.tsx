// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContentGateResult, ContentItem, StoryBankItem, Workspace } from "@ghost/domain";
import QuickPostCard from "./QuickPostCard";
import { ToastProvider } from "./ToastProvider";
import { MemoryStore } from "../lib/store";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const NOW = "2026-12-05T10:00:00.000Z";

const WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Luciano Amós",
  persona: "P2",
  voice: {
    tone: "Direto e executivo",
    audience: "Diretores e Fundadores",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
  },
  aiQuotaMonthlyTokens: 2_500_000,
  aiQuotaUsedTokens: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const STORY: StoryBankItem = {
  id: crypto.randomUUID(),
  workspaceId: WS_ID,
  title: "Reorganização da equipa de turno",
  context: "Tivemos atrasos recorrentes na passagem de turno noturno.",
  fact: "Reduzimos em 35% as falhas operacionais após criar checklist partilhado.",
  number: "35%",
  categories: ["learning"],
  reuseCount: 0,
  lastUsedAt: null,
  sensitive: false,
  createdAt: NOW,
  updatedAt: NOW,
};

function makeFakeGate(contentItemId: string): ContentGateResult {
  return {
    id: crypto.randomUUID(),
    contentItemId,
    status: "approved",
    checks: [],
    failedReasons: [],
    gateVersion: "0.4.0",
    createdAt: NOW,
  };
}

describe("QuickPostCard — criação de post em 30 segundos", () => {
  let store: MemoryStore;

  beforeEach(async () => {
    localStorage.clear();
    store = new MemoryStore();
    store.hydrateWorkspace(WORKSPACE);
    await store.updateKeywordProfile(WS_ID, {
      priorityKeywords: ["segurança", "operações"],
      differentiationKeywords: [],
      isActive: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("gera rascunho em 1 clique a partir de história sugerida e entrega ao Compositor", async () => {
    const onDraftCreated = vi.fn(async (item: ContentItem) => ({
      item,
      gate: makeFakeGate(item.id),
    }));
    const onOpenComposer = vi.fn();
    const onEditInline = vi.fn();
    const onOpenArchitect = vi.fn();

    render(
      <ToastProvider>
        <QuickPostCard
          workspace={WORKSPACE}
          store={store}
          leastUsedStory={STORY}
          activeNdaCount={1}
          onDraftCreated={onDraftCreated}
          onOpenComposer={onOpenComposer}
          onEditInline={onEditInline}
          onOpenArchitect={onOpenArchitect}
        />
      </ToastProvider>,
    );

    // 1. Clique no chip de história preenche a ideia sem fricção
    fireEvent.click(screen.getByTestId("quick-post-chip-story"));
    const textarea = screen.getByTestId("quick-post-textarea") as HTMLTextAreaElement;
    expect(textarea.value).toContain(STORY.title);

    // 2. Gerar rascunho em 30s
    fireEvent.click(screen.getByTestId("quick-post-generate-btn"));
    await waitFor(() => {
      expect(onDraftCreated).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByTestId("quick-post-ready-preview")).toBeTruthy();

    // 3. Abrir no Compositor passa o item gerado
    fireEvent.click(screen.getByRole("button", { name: "Abrir no Compositor" }));
    expect(onOpenComposer).toHaveBeenCalledTimes(1);
    expect(onOpenComposer.mock.calls[0]?.[0]?.item?.topic).toBe(STORY.title);
  });

  it("permite gerar com Ctrl+Enter e abrir o Compositor mantendo o texto escrito", async () => {
    const onDraftCreated = vi.fn(async (item: ContentItem) => ({
      item,
      gate: makeFakeGate(item.id),
    }));
    const onOpenComposer = vi.fn();

    render(
      <ToastProvider>
        <QuickPostCard
          workspace={WORKSPACE}
          store={store}
          activeNdaCount={0}
          onDraftCreated={onDraftCreated}
          onOpenComposer={onOpenComposer}
          onEditInline={vi.fn()}
          onOpenArchitect={vi.fn()}
        />
      </ToastProvider>,
    );

    const textarea = screen.getByTestId("quick-post-textarea");
    fireEvent.change(textarea, {
      target: { value: "Cortar reuniões de status deu 4h por semana à equipa." },
    });

    // Handoff direto antes de gerar preserva o texto
    fireEvent.click(screen.getByTestId("quick-post-open-composer-btn"));
    expect(onOpenComposer).toHaveBeenCalledWith({
      topic: "Cortar reuniões de status deu 4h por semana à equipa.",
      body: "Cortar reuniões de status deu 4h por semana à equipa.",
    });

    // Ctrl+Enter gera o rascunho
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(onDraftCreated).toHaveBeenCalledTimes(1);
    });
  });
});
