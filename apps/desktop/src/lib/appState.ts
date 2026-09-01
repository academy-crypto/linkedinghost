import { create } from "zustand";
import type { ContentGateResult, ContentItem, ProfileAudit, Workspace } from "@ghost/domain";
import { createAppStore, type AppStore } from "./store";

export type Page = "onboarding" | "dashboard" | "calendar" | "stories" | "contacts" | "leads" | "analytics" | "architect" | "billing" | "admin" | "concierge" | "media" | "settings" | "progress";

export interface SessionUser {
  id: string;
  email: string;
  /** Modo demo (sem cloud configurada). */
  demo: boolean;
  /** Token de sessão (Supabase Auth) — usado pelo sync para RLS por utilizador. */
  accessToken?: string;
}

export interface AppState {
  store: AppStore;
  workspace: Workspace | null;
  audit: ProfileAudit | null;
  draft: { item: ContentItem; gate: ContentGateResult } | null;
  page: Page;
  /** Tema da interface (claro/escuro) — persistido em localStorage. */
  theme: "light" | "dark";
  /** Sessão autenticada (RF-01: nada é mostrado sem autenticação). */
  user: SessionUser | null;
  /** Estado do último sync outbox → cloud. */
  lastSync: { sent: number; failed: number; at: string; error?: string } | null;
  setWorkspace: (ws: Workspace) => void;
  setAudit: (audit: ProfileAudit) => void;
  setDraft: (draft: { item: ContentItem; gate: ContentGateResult }) => void;
  setPage: (page: Page) => void;
  setTheme: (theme: "light" | "dark") => void;
  setUser: (user: SessionUser | null) => void;
  setLastSync: (result: { sent: number; failed: number; error?: string }) => void;
}

const THEME_KEY = "ghost.theme";

function loadTheme(): "light" | "dark" {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // localStorage indisponível (SSR/test) — usa o preferido do SO.
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  return "light";
}

export const useAppStore = create<AppState>((set) => ({
  store: createAppStore(),
  workspace: null,
  audit: null,
  draft: null,
  page: "onboarding",
  theme: loadTheme(),
  user: null,
  lastSync: null,
  setWorkspace: (workspace) => set({ workspace }),
  setAudit: (audit) => set({ audit }),
  setDraft: (draft) => set({ draft }),
  setPage: (page) => set({ page }),
  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
    set({ theme });
  },
  setUser: (user) => set({ user }),
  setLastSync: ({ sent, failed, error }) =>
    set({ lastSync: { sent, failed, at: new Date().toISOString(), error } }),
}));
