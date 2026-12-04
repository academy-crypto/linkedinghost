// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  createTabbedUndoRedoHistories,
  createUndoRedoHistory,
  pushHistorySnapshot,
  stepRedo,
  stepUndo,
  useUndoRedo,
} from "./useUndoRedo";

describe("useUndoRedo helpers", () => {
  it("regista snapshots, desfaz e refaz mantendo a ordem exata", () => {
    let history = createUndoRedoHistory();
    history = pushHistorySnapshot(history, "v1", "v2");
    history = pushHistorySnapshot(history, "v2", "v3");
    expect(history.past).toEqual(["v1", "v2"]);

    const undo1 = stepUndo(history, "v3");
    expect(undo1?.value).toBe("v2");
    expect(undo1?.history.past).toEqual(["v1"]);
    expect(undo1?.history.future).toEqual(["v3"]);

    const undo2 = stepUndo(undo1!.history, undo1!.value);
    expect(undo2?.value).toBe("v1");
    expect(undo2?.history.future).toEqual(["v2", "v3"]);

    const redo1 = stepRedo(undo2!.history, undo2!.value);
    expect(redo1?.value).toBe("v2");
    expect(redo1?.history.past).toEqual(["v1"]);
  });

  it("limpa o histórico future ao registar uma nova edição e respeita maxHistory", () => {
    let history = createUndoRedoHistory();
    history = pushHistorySnapshot(history, "a", "b", 2);
    history = pushHistorySnapshot(history, "b", "c", 2);
    history = pushHistorySnapshot(history, "c", "d", 2);
    expect(history.past).toEqual(["b", "c"]);

    const undone = stepUndo(history, "d", 2)!;
    expect(undone.history.future).toEqual(["d"]);

    const branched = pushHistorySnapshot(undone.history, undone.value, "e", 2);
    expect(branched.future).toEqual([]);
  });

  it("cria pilhas iniciais independentes por aba via createTabbedUndoRedoHistories", () => {
    const map = createTabbedUndoRedoHistories(["base", "linkedin", "x"] as const);
    expect(map).toEqual({
      base: { past: [], future: [] },
      linkedin: { past: [], future: [] },
      x: { past: [], future: [] },
    });
  });
});

describe("useUndoRedo hook", () => {
  it("invoca onApplyValue fora do updater de estado e devolve true/false síncrono em undo/redo", () => {
    const appliedValues: string[] = [];
    const { result } = renderHook(() => {
      const [value, setValue] = useState("inicial");
      const undoRedo = useUndoRedo(value, (next) => {
        appliedValues.push(next);
        setValue(next);
      });
      return { value, undoRedo };
    });

    expect(result.current.undoRedo.canUndo).toBe(false);

    act(() => {
      result.current.undoRedo.commit("segundo");
      result.current.undoRedo.commit("terceiro");
    });
    expect(result.current.value).toBe("terceiro");
    expect(result.current.undoRedo.canUndo).toBe(true);

    let undone = false;
    act(() => {
      undone = result.current.undoRedo.undo();
    });
    expect(undone).toBe(true);
    expect(result.current.value).toBe("segundo");
    expect(result.current.undoRedo.canRedo).toBe(true);

    let redone = false;
    act(() => {
      redone = result.current.undoRedo.redo();
    });
    expect(redone).toBe(true);
    expect(result.current.value).toBe("terceiro");
    expect(appliedValues).toEqual(["segundo", "terceiro", "segundo", "terceiro"]);

    let emptyRedo = true;
    act(() => {
      emptyRedo = result.current.undoRedo.redo();
    });
    expect(emptyRedo).toBe(false);
  });

  it("mantém pilhas isoladas por aba via stackKey e suporta recordSnapshot sem re-aplicar", () => {
    const onApply = vi.fn();
    const { result, rerender } = renderHook(
      ({ tab, value }: { tab: "base" | "x"; value: string }) =>
        useUndoRedo(value, onApply, 50, tab),
      { initialProps: { tab: "base" as "base" | "x", value: "texto base 1" } },
    );

    // Simula digitação manual já aplicada ao textarea seguida de snapshot debounced
    act(() => {
      result.current.recordSnapshot("texto base 0", "texto base 1", "base");
    });
    expect(onApply).not.toHaveBeenCalled();
    expect(result.current.canUndo).toBe(true);

    // Troca para aba "x" — pilha de "x" está vazia e isolada de "base"
    rerender({ tab: "x", value: "texto x 0" });
    expect(result.current.canUndo).toBe(false);

    act(() => {
      result.current.commit("texto x 1");
    });
    expect(onApply).toHaveBeenCalledWith("texto x 1");
    expect(result.current.canUndo).toBe(true);

    // Volta à aba "base" — histórico da aba "base" permanece intacto
    rerender({ tab: "base", value: "texto base 1" });
    expect(result.current.canUndo).toBe(true);
    act(() => {
      expect(result.current.undo()).toBe(true);
    });
    expect(onApply).toHaveBeenLastCalledWith("texto base 0");

    act(() => {
      result.current.resetAll();
    });
    expect(result.current.canUndo).toBe(false);
  });
});
