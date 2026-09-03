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
  /** Nome completo do utilizador (ex: vindo do LinkedIn). */
  name?: string;
  /** URL da foto de perfil / avatar. */
  avatarUrl?: string;
  /** Identificador único do LinkedIn (sub/member ID). */
  linkedinId?: string;
  /** Provedor de autenticação (email ou linkedin). */
  provider?: "email" | "linkedin";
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
  setWorkspace: (ws: Workspace | null) => void;
  setAudit: (audit: ProfileAudit) => void;
  setDraft: (draft: { item: ContentItem; gate: ContentGateResult }) => void;
  setPage: (page: Page) => void;
  setTheme: (theme: "light" | "dark") => void;
  setUser: (user: SessionUser | null) => void;
  setLastSync: (result: { sent: number; failed: number; error?: string }) => void;
}

const THEME_KEY = "ghost.theme";
const SESSION_KEY = "ghost.session";
const WORKSPACE_KEY = "ghost.workspace";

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

/**
 * Persistência da sessão + workspace em localStorage. Resolve o onboarding
 * re-pedido em cada arranque: uma vez criada a conta, o utilizador volta
 * direto ao dashboard em vez de repetir a Jornada 1.
 *
 * Nota: o accessToken da sessão já é guardado pelo supabase-js (chave
 * `sb-...-auth-token`); aqui guardamos só o user (id/email/demo) e o
 * workspace para o roteamento da UI. O token real vem do `restoreSession()`.
 */
function loadSessionUser(): SessionUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionUser;
    return parsed && typeof parsed.id === "string" && typeof parsed.email === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function loadWorkspace(): Workspace | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Workspace;
    return parsed && typeof parsed.id === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export const useAppStore = create<AppState>((set) => ({
  store: createAppStore(),
  workspace: loadWorkspace(),
  audit: null,
  draft: null,
  page: "onboarding",
  theme: loadTheme(),
  user: loadSessionUser(),
  lastSync: null,
  setWorkspace: (workspace) => {
    try {
      if (workspace) localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
      else localStorage.removeItem(WORKSPACE_KEY);
    } catch {
      // ignore
    }
    set({ workspace });
  },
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
  setUser: (user) => {
    try {
      if (user) {
        // Não persistimos o accessToken — só identidade para roteamento.
        const { accessToken: _t, ...identity } = user;
        localStorage.setItem(SESSION_KEY, JSON.stringify(identity));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // ignore
    }
    set({ user });
  },
  setLastSync: ({ sent, failed, error }) =>
    set({ lastSync: { sent, failed, at: new Date().toISOString(), error } }),
}));
