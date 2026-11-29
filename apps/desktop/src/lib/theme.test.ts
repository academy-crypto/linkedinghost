// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredTheme,
  initTheme,
  resolveTheme,
  setTheme,
} from "./theme";

function createMockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql = {
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((_event: string, listener: (e: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_event: string, listener: (e: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    dispatchEvent: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  } as unknown as MediaQueryList;

  return {
    mql,
    setMatches(next: boolean) {
      matches = next;
      const event = { matches: next, media: "(prefers-color-scheme: dark)" } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

describe("theme", () => {
  let cleanup: (() => void) | undefined;

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.restoreAllMocks();
  });

  it("usa 'light' como tema padrão quando localStorage está vazio ou inválido", () => {
    expect(DEFAULT_THEME).toBe("light");
    expect(getStoredTheme()).toBe("light");

    window.localStorage.setItem(THEME_STORAGE_KEY, "invalid-theme");
    expect(getStoredTheme()).toBe("light");
  });

  it("persiste e aplica o tema 'dark' e remove ao voltar para 'light'", () => {
    const resolvedDark = setTheme("dark");
    expect(resolvedDark).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    const resolvedLight = setTheme("light");
    expect(resolvedLight).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("resolve 'system' de acordo com prefers-color-scheme", () => {
    const mock = createMockMatchMedia(true);
    vi.stubGlobal("matchMedia", vi.fn(() => mock.mql));

    expect(resolveTheme("system")).toBe("dark");
    expect(applyTheme("system")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    mock.setMatches(false);
    expect(resolveTheme("system")).toBe("light");
    expect(applyTheme("system")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("initTheme aplica o tema guardado e acompanha mudanças do sistema apenas quando 'system'", () => {
    const mock = createMockMatchMedia(false);
    vi.stubGlobal("matchMedia", vi.fn(() => mock.mql));

    setTheme("system");
    cleanup = initTheme();
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    mock.setMatches(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    // Explicit "light" ignores OS preference changes.
    setTheme("light");
    mock.setMatches(false);
    mock.setMatches(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});
