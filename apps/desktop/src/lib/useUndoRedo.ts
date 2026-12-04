import { useCallback, useMemo, useRef, useState } from "react";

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

export type UndoRedoHistoryMap<K extends string = string> = Partial<Record<K, UndoRedoHistory>>;

export function createTabbedUndoRedoHistories<K extends string>(
  keys: readonly K[],
): Record<K, UndoRedoHistory> {
  const map = {} as Record<K, UndoRedoHistory>;
  for (const key of keys) {
    map[key] = createUndoRedoHistory();
  }
  return map;
}

export function useUndoRedo(
  currentValue: string,
  onApplyValue: (nextValue: string) => void,
  maxHistory = 50,
  stackKey = "default",
) {
  const [histories, setHistories] = useState<Record<string, UndoRedoHistory>>({});
  const historiesRef = useRef<Record<string, UndoRedoHistory>>(histories);
  const currentRef = useRef(currentValue);
  currentRef.current = currentValue;
  const activeKeyRef = useRef(stackKey);
  activeKeyRef.current = stackKey;

  const recordSnapshot = useCallback(
    (previousValue: string, nextValue: string, targetKey?: string) => {
      const key = targetKey ?? activeKeyRef.current;
      const prevHistory = historiesRef.current[key] ?? createUndoRedoHistory();
      const nextHistory = pushHistorySnapshot(prevHistory, previousValue, nextValue, maxHistory);
      if (nextHistory === prevHistory) return;
      const nextAll = { ...historiesRef.current, [key]: nextHistory };
      historiesRef.current = nextAll;
      setHistories(nextAll);
    },
    [maxHistory],
  );

  const commit = useCallback(
    (nextValue: string, baseOverride?: string, targetKey?: string) => {
      const key = targetKey ?? activeKeyRef.current;
      const prev = baseOverride ?? currentRef.current;
      recordSnapshot(prev, nextValue, key);
      if (key === activeKeyRef.current) {
        currentRef.current = nextValue;
        onApplyValue(nextValue);
      }
    },
    [onApplyValue, recordSnapshot],
  );

  const undo = useCallback((): boolean => {
    const key = activeKeyRef.current;
    const currentHistory = historiesRef.current[key] ?? createUndoRedoHistory();
    const stepped = stepUndo(currentHistory, currentRef.current, maxHistory);
    if (!stepped) return false;
    const nextAll = { ...historiesRef.current, [key]: stepped.history };
    historiesRef.current = nextAll;
    setHistories(nextAll);
    currentRef.current = stepped.value;
    onApplyValue(stepped.value);
    return true;
  }, [onApplyValue, maxHistory]);

  const redo = useCallback((): boolean => {
    const key = activeKeyRef.current;
    const currentHistory = historiesRef.current[key] ?? createUndoRedoHistory();
    const stepped = stepRedo(currentHistory, currentRef.current, maxHistory);
    if (!stepped) return false;
    const nextAll = { ...historiesRef.current, [key]: stepped.history };
    historiesRef.current = nextAll;
    setHistories(nextAll);
    currentRef.current = stepped.value;
    onApplyValue(stepped.value);
    return true;
  }, [onApplyValue, maxHistory]);

  const reset = useCallback((targetKey?: string) => {
    const key = targetKey ?? activeKeyRef.current;
    if (!historiesRef.current[key]) return;
    const nextAll = { ...historiesRef.current };
    delete nextAll[key];
    historiesRef.current = nextAll;
    setHistories(nextAll);
  }, []);

  const resetAll = useCallback(() => {
    historiesRef.current = {};
    setHistories({});
  }, []);

  const activeHistory = histories[stackKey] ?? createUndoRedoHistory();

  return useMemo(
    () => ({
      canUndo: activeHistory.past.length > 0,
      canRedo: activeHistory.future.length > 0,
      histories,
      commit,
      recordSnapshot,
      undo,
      redo,
      reset,
      resetAll,
    }),
    [activeHistory.past.length, activeHistory.future.length, histories, commit, recordSnapshot, undo, redo, reset, resetAll],
  );
}
