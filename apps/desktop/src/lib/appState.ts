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
  /** Sessão autenticada (RF-01: nada é mostrado sem autenticação). */
  user: SessionUser | null;
  /** Estado do último sync outbox → cloud. */
  lastSync: { sent: number; failed: number; at: string; error?: string } | null;
  setWorkspace: (ws: Workspace) => void;
  setAudit: (audit: ProfileAudit) => void;
  setDraft: (draft: { item: ContentItem; gate: ContentGateResult }) => void;
  setPage: (page: Page) => void;
  setUser: (user: SessionUser | null) => void;
  setLastSync: (result: { sent: number; failed: number; error?: string }) => void;
}

export const useAppStore = create<AppState>((set) => ({
  store: createAppStore(),
  workspace: null,
  audit: null,
  draft: null,
  page: "onboarding",
  user: null,
  lastSync: null,
  setWorkspace: (workspace) => set({ workspace }),
  setAudit: (audit) => set({ audit }),
  setDraft: (draft) => set({ draft }),
  setPage: (page) => set({ page }),
  setUser: (user) => set({ user }),
  setLastSync: ({ sent, failed, error }) =>
    set({ lastSync: { sent, failed, at: new Date().toISOString(), error } }),
}));
