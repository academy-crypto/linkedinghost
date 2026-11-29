export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "ghost.theme";
export const DEFAULT_THEME: ThemePreference = "light";

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

let activeMediaQuery: MediaQueryList | null = null;
let activeMediaListener: ((event: MediaQueryListEvent) => void) | null = null;

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function readStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStorage(value: ThemePreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // Ignore storage errors in restricted environments (e.g. private mode).
  }
}

/**
 * Returns the persisted theme preference, falling back to Light Editorial ("light").
 */
export function getStoredTheme(): ThemePreference {
  const stored = readStorage();
  return isThemePreference(stored) ? stored : DEFAULT_THEME;
}

/**
 * Reads the current OS color scheme preference.
 */
export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light";
}

/**
 * Resolves a ThemePreference ("light" | "dark" | "system") to a concrete theme.
 */
export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") {
    return getSystemTheme();
  }
  return preference;
}

/**
 * Applies the resolved theme to document.documentElement (.dark class and colorScheme).
 */
export function applyTheme(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  if (typeof document !== "undefined" && document.documentElement) {
    const root = document.documentElement;
    root.classList.toggle("dark", resolved === "dark");
    root.style.colorScheme = resolved;
  }
  return resolved;
}

/**
 * Persists a theme preference and applies it immediately.
 */
export function setTheme(preference: ThemePreference): ResolvedTheme {
  writeStorage(preference);
  return applyTheme(preference);
}

function detachSystemListener(): void {
  if (activeMediaQuery && activeMediaListener) {
    activeMediaQuery.removeEventListener("change", activeMediaListener);
  }
  activeMediaQuery = null;
  activeMediaListener = null;
}

/**
 * Initializes the theme from localStorage before React renders and subscribes
 * to OS color-scheme changes while the active preference is "system".
 */
export function initTheme(): () => void {
  detachSystemListener();
  applyTheme(getStoredTheme());

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mql = window.matchMedia(DARK_MEDIA_QUERY);
    const listener = () => {
      if (getStoredTheme() === "system") {
        applyTheme("system");
      }
    };
    mql.addEventListener("change", listener);
    activeMediaQuery = mql;
    activeMediaListener = listener;
  }

  return detachSystemListener;
}
