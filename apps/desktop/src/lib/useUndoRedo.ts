import { useCallback, useRef, useState } from "react";

export interface UndoRedoHistory {
  past: string[];
  future: string[];
}

export function createUndoRedoHistory(): UndoRedoHistory {
  return { past: [], future: [] };
}

export function pushHistorySnapshot(
  history: UndoRedoHistory,
  previousValue: string,
  nextValue: string,
  maxHistory = 50,
): UndoRedoHistory {
  if (previousValue === nextValue) return history;
  const lastPast = history.past[history.past.length - 1];
  const nextPast =
    lastPast === previousValue
      ? history.past
      : [...history.past.slice(-(maxHistory - 1)), previousValue];
  return { past: nextPast, future: [] };
}

export function stepUndo(
  history: UndoRedoHistory,
  currentValue: string,
  maxHistory = 50,
): { value: string; history: UndoRedoHistory } | null {
  if (history.past.length === 0) return null;
  const target = history.past[history.past.length - 1]!;
  return {
    value: target,
    history: {
      past: history.past.slice(0, -1),
      future: [currentValue, ...history.future].slice(0, maxHistory),
    },
  };
}

export function stepRedo(
  history: UndoRedoHistory,
  currentValue: string,
  maxHistory = 50,
): { value: string; history: UndoRedoHistory } | null {
  if (history.future.length === 0) return null;
  const target = history.future[0]!;
  return {
    value: target,
    history: {
      past: [...history.past.slice(-(maxHistory - 1)), currentValue],
      future: history.future.slice(1),
    },
  };
}

export function useUndoRedo(
  currentValue: string,
  onApplyValue: (nextValue: string) => void,
  maxHistory = 50,
) {
  const [history, setHistory] = useState<UndoRedoHistory>(createUndoRedoHistory);
  const currentRef = useRef(currentValue);
  currentRef.current = currentValue;

  const commit = useCallback(
    (nextValue: string, baseOverride?: string) => {
      const prev = baseOverride ?? currentRef.current;
      setHistory((h) => pushHistorySnapshot(h, prev, nextValue, maxHistory));
      onApplyValue(nextValue);
    },
    [onApplyValue, maxHistory],
  );

  const undo = useCallback((): boolean => {
    let applied = false;
    setHistory((h) => {
      const stepped = stepUndo(h, currentRef.current, maxHistory);
      if (!stepped) return h;
      applied = true;
      onApplyValue(stepped.value);
      return stepped.history;
    });
    return applied;
  }, [onApplyValue, maxHistory]);

  const redo = useCallback((): boolean => {
    let applied = false;
    setHistory((h) => {
      const stepped = stepRedo(h, currentRef.current, maxHistory);
      if (!stepped) return h;
      applied = true;
      onApplyValue(stepped.value);
      return stepped.history;
    });
    return applied;
  }, [onApplyValue, maxHistory]);

  const reset = useCallback(() => {
    setHistory(createUndoRedoHistory());
  }, []);

  return {
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commit,
    undo,
    redo,
    reset,
  };
}
