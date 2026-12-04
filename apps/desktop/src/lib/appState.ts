import { create } from "zustand";
import type { ContentGateResult, ContentItem, ProfileAudit, Workspace, WorkspaceRole } from "@ghost/domain";
import type { PlatformId } from "@ghost/publishers";
import type { ComposerMediaItem } from "../components/composer/types";
import { createAppStore, type AppStore } from "./store";
import { getStoredWorkspace, saveStoredWorkspace } from "./workspaceStorage";

export type Page = "onboarding" | "dashboard" | "composer" | "queue" | "calendar" | "stories" | "contacts" | "leads" | "analytics" | "architect" | "billing" | "admin" | "concierge" | "media" | "settings" | "progress" | "network" | "performance" | "vault" | "termos" | "privacidade" | "tratamento" | "suporte";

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

export type SettingsTabId = "account" | "channels" | "nda" | "team" | "advanced";

export type SupportRequestType = "demo" | "suporte" | "faturacao" | "privacidade";

export type SupportTabId = "manual" | "contact";

export interface SupportTargetContext {
  tab?: SupportTabId;
  moduleId?: string;
  type?: SupportRequestType;
  prefillMessage?: string;
  paymentRef?: string;
}

export interface EditorialHandoffBundle {
  workspaceId: string;
  itemId: string;
  topic: string;
  baseText: string;
  overrides: Partial<Record<PlatformId, string>>;
  enabledPlatforms: PlatformId[];
  mediaItems: ComposerMediaItem[];
  scheduleAt: string;
  selectedStoryId: string | null;
}

export interface UserWorkspaceOption {
  workspace: Workspace;
  role: WorkspaceRole;
  welcomedAt: string | null;
}

export interface AppState {
  store: AppStore;
  workspace: Workspace | null;
  availableWorkspaces: UserWorkspaceOption[];
  currentUserRole: WorkspaceRole | null;
  /**
   * true apenas se o utilizador está na tabela `platform_admins`.
   * Independente do papel no workspace: um cliente pode ser owner do seu
   * workspace sem ter acesso à consola de Administração da plataforma.
   * Só o Luciano (e futuros super-admins) têm isPlatformAdmin = true.
   */
  isPlatformAdmin: boolean;
  audit: ProfileAudit | null;
  draft: { item: ContentItem; gate?: ContentGateResult } | null;
  handoffBundle: EditorialHandoffBundle | null;
  page: Page;
  /** Sessão autenticada (RF-01: nada é mostrado sem autenticação). */
  user: SessionUser | null;
  /** Modal de boas-vindas a mostrar (se não foi visto nesta workspace). */
  needsWelcome: boolean;
  /** Estado da ligação LinkedIn do workspace ativo, espelhado para a Sidebar. */
  linkedInStatus: "connected" | "expired" | "disconnected" | null;
  /** Data de expiração ISO do token LinkedIn do workspace ativo, quando conhecida. */
  linkedInExpiresAt: string | null;
  /** Aba alvo ao navegar para Definições a partir de alertas ou notificações. */
  settingsTargetTab: SettingsTabId | null;
  /** Aba alvo ao navegar para o Modo Concierge ("chat" ou "package"). */
  conciergeTargetTab: "chat" | "package" | null;
  /** Contexto pré-preenchido ao navegar para Suporte (tipo, pagamento rejeitado, Platinum, Privacidade). */
  supportTargetContext: SupportTargetContext | null;
  /** Sinaliza alterações por guardar no módulo de Definições. */
  settingsDirty: boolean;
  /** Estado do último sync outbox → cloud. */
  lastSync: { sent: number; failed: number; at: string; error?: string } | null;
  setWorkspace: (ws: Workspace | null) => void;
  setAvailableWorkspaces: (list: UserWorkspaceOption[]) => void;
  setCurrentUserRole: (role: WorkspaceRole | null) => void;
  setIsPlatformAdmin: (v: boolean) => void;
  setAudit: (audit: ProfileAudit) => void;
  setDraft: (draft: { item: ContentItem; gate?: ContentGateResult }) => void;
  setHandoffBundle: (bundle: EditorialHandoffBundle | null) => void;
  setPage: (page: Page) => void;
  setUser: (user: SessionUser | null) => void;
  setLastSync: (result: { sent: number; failed: number; error?: string }) => void;
  setNeedsWelcome: (v: boolean) => void;
  setLinkedInStatus: (status: "connected" | "expired" | "disconnected" | null) => void;
  setLinkedInExpiresAt: (expiresAt: string | null) => void;
  setSettingsTargetTab: (tab: SettingsTabId | null) => void;
  setConciergeTargetTab: (tab: "chat" | "package" | null) => void;
  setSupportTargetContext: (ctx: SupportTargetContext | null) => void;
  setSettingsDirty: (dirty: boolean) => void;
}

const SESSION_KEY = "ghost.session";
const PAGE_KEY = "ghost.page";
const ROLE_KEY = "ghost.role";
const PLATFORM_ADMIN_KEY = "ghost.platformAdmin";

/**
 * Lista exaustiva derivada do próprio tipo: adicionar um `Page` novo à
 * união sem o pôr aqui passa a ser erro de compilação (a lista anterior
 * era uma `Page[]` livre que podia ficar para trás silenciosamente).
 */
const PAGE_KEYS: Record<Page, true> = {
  onboarding: true, dashboard: true, composer: true, queue: true, calendar: true, stories: true,
  contacts: true, leads: true, analytics: true, architect: true,
  billing: true, admin: true, concierge: true, media: true,
  settings: true, progress: true, network: true, performance: true, vault: true,
  termos: true, privacidade: true, tratamento: true, suporte: true,
};
const ALL_PAGES = Object.keys(PAGE_KEYS) as Page[];

/**
 * Recupera o ecrã onde o utilizador estava antes de um F5/reload. Sem isto,
 * qualquer recarregamento aterrava sempre no onboarding/dashboard e perdia
 * o contexto do formulário em edição (regressão provada por
 * App.authEvents.test.tsx). A página é só um nome de vista — nunca dados.
 * Sem workspace não há shell: volta sempre ao onboarding.
 */
function loadStoredPage(hasWorkspace: boolean): Page {
  if (!hasWorkspace) return "onboarding";
  try {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      if (qs.has("connected") || qs.has("oauth_error")) {
        return "settings";
      }
    }
    const raw = localStorage.getItem(PAGE_KEY);
    return raw && (ALL_PAGES as string[]).includes(raw) ? (raw as Page) : "onboarding";
  } catch {
    return "onboarding";
  }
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

function loadStoredRole(): WorkspaceRole | null {
  try {
    const raw = localStorage.getItem(ROLE_KEY);
    return raw === "owner" || raw === "admin" || raw === "member" ? (raw as WorkspaceRole) : null;
  } catch {
    return null;
  }
}

export const useAppStore = create<AppState>((set, get) => {
  const store = createAppStore();
  const workspace = getStoredWorkspace();
  // Re-hidratar o MemoryStore com o workspace do localStorage para que
  // operações (updateWorkspace, listRedactionRules, etc.) encontrem o workspace
  // após um recarregamento de página (o MemoryStore perde dados ao recarregar).
  if (workspace) {
    store.hydrateWorkspace(workspace);
  }
  return {
  store,
  workspace,
  availableWorkspaces: [],
  currentUserRole: loadStoredRole(),
  // P1-8: nunca ler privilégio de platform admin de localStorage (sempre false até validação na cloud).
  isPlatformAdmin: false,
  audit: null,
  draft: null,
  handoffBundle: null,
  page: loadStoredPage(Boolean(workspace)),
  user: loadSessionUser(),
  needsWelcome: false,
  linkedInStatus: null,
  linkedInExpiresAt: null,
  settingsTargetTab: null,
  conciergeTargetTab: null,
  supportTargetContext: null,
  settingsDirty: false,
  lastSync: null,
  setWorkspace: (workspace) => {
    const prevWorkspaceId = get().workspace?.id;
    saveStoredWorkspace(workspace);
    if (workspace) {
      store.hydrateWorkspace(workspace);
    }
    if (workspace?.id !== prevWorkspaceId) {
      set({
        workspace,
        draft: null,
        handoffBundle: null,
        audit: null,
        lastSync: null,
        needsWelcome: false,
        linkedInStatus: null,
        linkedInExpiresAt: null,
        settingsTargetTab: null,
        conciergeTargetTab: null,
        supportTargetContext: null,
        settingsDirty: false,
      });
    } else {
      set({ workspace });
    }
  },
  setAvailableWorkspaces: (availableWorkspaces) => set({ availableWorkspaces }),
  setCurrentUserRole: (role) => {
    try {
      if (role) {
        localStorage.setItem(ROLE_KEY, role);
      } else {
        localStorage.removeItem(ROLE_KEY);
      }
    } catch {
      // ignore
    }
    set({ currentUserRole: role });
  },
  setIsPlatformAdmin: (v) => {
    try {
      localStorage.removeItem(PLATFORM_ADMIN_KEY);
    } catch {
      // ignore
    }
    set({ isPlatformAdmin: v });
  },
  setAudit: (audit) => set({ audit }),
  setDraft: (draft) => set({ draft }),
  setHandoffBundle: (handoffBundle) => set({ handoffBundle }),
  setPage: (page) => {
    try {
      localStorage.setItem(PAGE_KEY, page);
    } catch {
      // storage indisponível (Tauri/WebView cheio): a navegação continua
      // em memória; só perdemos a recuperação pós-F5.
    }
    set({ page });
  },
  setUser: (user) => {
    try {
      if (user) {
        // Não persistimos o accessToken — só identidade para roteamento.
        const identity = { ...user };
        delete identity.accessToken;
        localStorage.setItem(SESSION_KEY, JSON.stringify(identity));
      } else {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(ROLE_KEY);
        localStorage.removeItem(PLATFORM_ADMIN_KEY);
      }
    } catch {
      // ignore
    }
    if (user) {
      set({ user });
    } else {
      set({
        user: null,
        availableWorkspaces: [],
        currentUserRole: null,
        isPlatformAdmin: false,
        draft: null,
        handoffBundle: null,
        audit: null,
        lastSync: null,
        needsWelcome: false,
        linkedInStatus: null,
        linkedInExpiresAt: null,
        settingsTargetTab: null,
        conciergeTargetTab: null,
        supportTargetContext: null,
        settingsDirty: false,
      });
    }
  },
  setLastSync: ({ sent, failed, error }) =>
    set({ lastSync: { sent, failed, at: new Date().toISOString(), error } }),
  setNeedsWelcome: (v) => set({ needsWelcome: v }),
  setLinkedInStatus: (linkedInStatus) => set({ linkedInStatus }),
  setLinkedInExpiresAt: (linkedInExpiresAt) => set({ linkedInExpiresAt }),
  setSettingsTargetTab: (settingsTargetTab) => set({ settingsTargetTab }),
  setConciergeTargetTab: (conciergeTargetTab) => set({ conciergeTargetTab }),
  setSupportTargetContext: (supportTargetContext) => set({ supportTargetContext }),
  setSettingsDirty: (settingsDirty) => set({ settingsDirty }),
  };
});
