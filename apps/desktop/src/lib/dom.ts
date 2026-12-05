import type { KeyboardEvent } from "react";

/**
 * Desloca até ao elemento respeitando `prefers-reduced-motion`.
 */
export function safeScrollIntoView(
  el: Element | null | undefined,
  options: Omit<ScrollIntoViewOptions, "behavior"> = { block: "nearest" },
): void {
  if (!el || typeof el.scrollIntoView !== "function") return;
  const reduceMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({
    ...options,
    behavior: reduceMotion ? "auto" : "smooth",
  });
}

/**
 * Navegação WAI-ARIA por setas (ArrowLeft/ArrowRight/Home/End) para listas de separadores.
 */
export function handleTabListKeyDown<T extends string>(
  e: KeyboardEvent<HTMLElement>,
  keys: readonly T[],
  currentKey: T,
  onSelect: (nextKey: T) => void,
  focusById?: (key: T) => string,
): void {
  const idx = keys.indexOf(currentKey);
  if (idx === -1 || keys.length === 0) return;

  let nextIdx: number | null = null;
  if (e.key === "ArrowRight") nextIdx = (idx + 1) % keys.length;
  else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + keys.length) % keys.length;
  else if (e.key === "Home") nextIdx = 0;
  else if (e.key === "End") nextIdx = keys.length - 1;

  if (nextIdx === null) return;
  e.preventDefault();
  const nextKey = keys[nextIdx]!;
  onSelect(nextKey);

  if (focusById) {
    document.getElementById(focusById(nextKey))?.focus();
    return;
  }
  const tablist = e.currentTarget.closest('[role="tablist"]');
  const tabs = tablist?.querySelectorAll<HTMLElement>('[role="tab"]');
  tabs?.[nextIdx]?.focus();
}
