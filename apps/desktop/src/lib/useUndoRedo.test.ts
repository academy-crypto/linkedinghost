import { describe, expect, it } from "vitest";
import {
  createUndoRedoHistory,
  pushHistorySnapshot,
  stepRedo,
  stepUndo,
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
});
