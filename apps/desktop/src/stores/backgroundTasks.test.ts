// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBackgroundTasksStore } from "./backgroundTasks";
import {
  clearComposerAutosave,
  loadComposerAutosave,
  purgeAllDraftAutosaves,
  saveComposerAutosave,
} from "./draftAutosave";

describe("backgroundTasks & draftAutosave (Ponto 1)", () => {
  beforeEach(() => {
    localStorage.clear();
    useBackgroundTasksStore.getState().resetAll();
    vi.restoreAllMocks();
  });

  it("executa runAiTask mesmo após o componente de origem sair e permite marcar como consumido", async () => {
    let resolveFn!: (v: string) => void;
    const pending = new Promise<string>((res) => {
      resolveFn = res;
    });

    const promise = useBackgroundTasksStore.getState().runAiTask({
      id: "task-1",
      workspaceId: "ws-1",
      kind: "architect_narrative",
      targetPage: "architect",
      label: "Gerando narrativa",
      runner: () => pending,
    });

    expect(useBackgroundTasksStore.getState().aiTasks["task-1"]?.status).toBe("running");

    resolveFn("Texto gerado em segundo plano");
    const out = await promise;
    expect(out).toBe("Texto gerado em segundo plano");

    const task = useBackgroundTasksStore.getState().aiTasks["task-1"];
    expect(task?.status).toBe("done");
    expect(task?.result).toBe("Texto gerado em segundo plano");
    expect(task?.consumed).toBe(false);

    useBackgroundTasksStore.getState().markAiTaskConsumed("task-1");
    expect(useBackgroundTasksStore.getState().aiTasks["task-1"]?.consumed).toBe(true);
  });

  it("persiste e limpa autosave por workspace e purga tudo no logout", () => {
    localStorage.setItem("ghost.session", JSON.stringify({ id: "user-1", email: "a@b.pt" }));
    saveComposerAutosave("ws-a", {
      topic: "Arquitetura limpa",
      baseText: "Rascunho em progresso",
      overrides: { x: "Versão curta X" },
      enabledPlatforms: ["linkedin", "x"],
      mediaItems: [
        {
          id: "m1",
          name: "foto.png",
          mime: "image/png",
          size: 1200,
          altText: "Diagrama",
          kind: "image",
          storageProvider: "r2",
          storageKey: "uploads/foto.png",
          url: "blob:http://localhost/123",
          uploadStatus: "uploaded",
        },
      ],
      scheduleAt: "2026-12-10T09:30",
      selectedStoryId: "story-1",
      lastSavedId: null,
    });

    const loaded = loadComposerAutosave("ws-a");
    expect(loaded?.topic).toBe("Arquitetura limpa");
    expect(loaded?.overrides.x).toBe("Versão curta X");
    // URL blob efémera é removida na persistência
    expect(loaded?.mediaItems[0]?.url).toBeUndefined();
    expect(loaded?.mediaItems[0]?.storageKey).toBe("uploads/foto.png");

    clearComposerAutosave("ws-a");
    expect(loadComposerAutosave("ws-a")).toBeNull();

    saveComposerAutosave("ws-b", {
      topic: "Outro",
      baseText: "Texto B",
      overrides: {},
      enabledPlatforms: ["linkedin"],
      mediaItems: [],
      scheduleAt: "",
      selectedStoryId: null,
      lastSavedId: null,
    });
    expect(loadComposerAutosave("ws-b")).not.toBeNull();
    purgeAllDraftAutosaves();
    expect(loadComposerAutosave("ws-b")).toBeNull();
  });
});
