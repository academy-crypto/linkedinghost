import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useAppStore, type Page, type SupportRequestType, type UserWorkspaceOption } from "./lib/appState";
import { listPublishTargets } from "./lib/multichannelService";
import { sendLinkedInExpiryAlertEmail } from "./lib/notifications";
import { suggestNextAction } from "./lib/networkingSuggestions";
import {
  signOut,
  restoreSession,
  subscribeAuth,
  handleOAuthCallback,
  fetchWorkspaceFromCloud,
  fetchMyPendingInvitations,
  acceptWorkspaceInvitation,
  checkIsPlatformAdmin,
  hydrateFromCloud,
  hasSupabaseConfig,
} from "./lib/authService";
import { linkedInConnectionState } from "./lib/linkedinConnect";
import { startAutoSync } from "./lib/syncService";
import { AlertTriangle, ArrowLeft, Menu, Shield, X as CloseIcon } from "lucide-react";
import { CAREER_LEVEL_LABELS, type PersonaType, type Workspace, type WorkspaceInvitation, type WorkspaceRole } from "@ghost/domain";
import Sidebar from "./components/Sidebar";
import BrandMark from "./components/BrandMark";
import LandingPage, { type PublicLandingPage } from "./LandingPage";
import LoginPage from "./LoginPage";
import type { LegalTabId } from "./LegalCenterPage";
const LegalCenterPage = lazy(() => import("./LegalCenterPage"));
const SupportPage = lazy(() => import("./SupportPage"));

import { useOnboardingStore } from "./stores/onboarding";
import { useRetentionPreferencesStore } from "./stores/retentionPreferences";
import { mensagemDeErro } from "./lib/copy";
import { ToastProvider, useToast } from "./components/ToastProvider";
import ConfirmDialog from "./components/ConfirmDialog";
import CommandPalette from "./components/CommandPalette";
import ModalDialog from "./components/ModalDialog";
import WelcomeModal from "./components/WelcomeModal";
import { Button, LoadingState } from "./components/ui";

// P1-14: code-splitting das páginas pós-login (evita carregar todo o shell na landing/login).
const OnboardingPage = lazy(() => import("./OnboardingPage"));
const DashboardPage = lazy(() => import("./DashboardPage"));
const ComposerPage = lazy(() => import("./ComposerPage"));
const QueuePage = lazy(() => import("./QueuePage"));
const CalendarPage = lazy(() => import("./CalendarPage"));
const NetworkPipelinePage = lazy(() => import("./NetworkPipelinePage"));
const PerformancePage = lazy(() => import("./PerformancePage"));
const EditorialVaultPage = lazy(() => import("./EditorialVaultPage"));
const ArchitectPage = lazy(() => import("./ArchitectPage"));
const BillingPage = lazy(() => import("./BillingPage"));
const AdminPage = lazy(() => import("./AdminPage"));
const ConciergePage = lazy(() => import("./ConciergePage"));
const SettingsPage = lazy(() => import("./SettingsPage"));

/**
 * Shell da aplicação (Editorial Instrument — Light Editorial por defeito + Dark Studio).
 * RF-01: nenhum dado é mostrado sem sessão autenticada.
 * - Sem utilizador → LandingPage pública (primeiro ecrã da plataforma);
 *   "Começar agora"/"Testar grátis" → LoginPage. O ecrã pré-login é só
 *   marketing: nenhum dado do tenant aparece antes da autenticação.
 * - Utilizador sem workspace → OnboardingPage (sem sidebar).
 * - Utilizador + workspace → shell com Sidebar colapsável + conteúdo.
 */
type PreAuthScreen = "landing" | "login" | PublicLandingPage;

const LEGAL_HASH_MAP: Record<string, PreAuthScreen> = {
  "#legal/termos": "terms",
  "#termos": "terms",
  "#legal/privacidade": "privacy",
  "#privacidade": "privacy",
  "#legal/tratamento": "data-processing",
  "#tratamento": "data-processing",
  "#suporte": "support",
};

function resolveInitialPreAuthScreen(): PreAuthScreen {
  if (typeof window === "undefined") return "landing";
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "");
  if (path === "/termos") return "terms";
  if (path === "/privacidade") return "privacy";
  if (path === "/tratamento-de-dados" || path === "/tratamento") return "data-processing";
  if (path === "/suporte") return "support";
  const hash = window.location.hash.toLowerCase();
  return LEGAL_HASH_MAP[hash] ?? "landing";
}

function urlForPreAuthScreen(screen: PreAuthScreen): string {
  if (typeof window === "undefined") return "/";
  const base = `${window.location.pathname}${window.location.search}`;
  switch (screen) {
    case "terms":
      return `${base}#legal/termos`;
    case "privacy":
      return `${base}#legal/privacidade`;
    case "data-processing":
      return `${base}#legal/tratamento`;
    case "support":
      return `${base}#suporte`;
    default: {
      const currentHash = window.location.hash.toLowerCase();
      if (LEGAL_HASH_MAP[currentHash]) return base;
      return `${base}${window.location.hash}`;
    }
  }
}

function legalTabForPublicScreen(screen: PreAuthScreen): LegalTabId | null {
  if (screen === "terms") return "termos";
  if (screen === "privacy") return "privacidade";
  if (screen === "data-processing") return "tratamento";
  return null;
}

function publicScreenForLegalTab(tab: LegalTabId): PublicLandingPage {
  if (tab === "termos") return "terms";
  if (tab === "tratamento") return "data-processing";
  return "privacy";
}

const PRE_AUTH_TITLES: Record<PreAuthScreen, string> = {
  landing: "Ghost Profile — Sistema Editorial para LinkedIn",
  login: "Entrar ou Criar Conta · Ghost Profile",
  terms: "Termos de Utilização · Ghost Profile",
  privacy: "Política de Privacidade · Ghost Profile",
  "data-processing": "Tratamento de Dados (DPA) · Ghost Profile",
  support: "Suporte · Ghost Profile",
};

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

function AppShell() {
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const setCurrentUserRole = useAppStore((s) => s.setCurrentUserRole);
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const setIsPlatformAdmin = useAppStore((s) => s.setIsPlatformAdmin);
  const store = useAppStore((s) => s.store);
  const [userSsi, setUserSsi] = useState<number | null>(null);
  // Ecrã pré-login: a landing é a porta de entrada; só depois do CTA
  // ("Começar agora" / "Testar grátis") é que se abre o login. Após um
  // sign-out explícito mantém-se o ecrã de login (utilizador já pediu
  // entrar nesta visita) — a landing volta a ser a porta num boot novo.
  const [preAuthScreen, setPreAuthScreen] = useState<PreAuthScreen>(() =>
    resolveInitialPreAuthScreen(),
  );
  const [preAuthReturn, setPreAuthReturn] = useState<"landing" | "login">("landing");
  const [loginInitialMode, setLoginInitialMode] = useState<"signin" | "signup">("signin");
  const [publicSupportType, setPublicSupportType] = useState<SupportRequestType>("demo");
  const [onboardingOverlay, setOnboardingOverlay] = useState<
    "legal-termos" | "legal-privacidade" | "legal-tratamento" | "suporte" | null
  >(null);
  // Primeira verificação assíncrona de sessão terminada (OAuth/restore).
  // Sem ela, um F5 com sessão válida pintaria a landing antes do dashboard.
  const [sessaoVerificada, setSessaoVerificada] = useState(false);
  // Garante que num F5 em /admin não redirecionamos antes de validar `isPlatformAdmin` na cloud.
  const [platformAdminResolved, setPlatformAdminResolved] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [sidebarBadges, setSidebarBadges] = useState<Partial<Record<Page, number>>>({});
  const [activeNdaRulesCount, setActiveNdaRulesCount] = useState<number>(0);
  const [mobileAvatarError, setMobileAvatarError] = useState(false);
  const [pendingNavPage, setPendingNavPage] = useState<Page | null>(null);
  const [pendingSwitchWorkspaceId, setPendingSwitchWorkspaceId] = useState<string | null>(null);
  const [linkedInBannerDismissed, setLinkedInBannerDismissed] = useState(false);
  const [myInvitations, setMyInvitations] = useState<WorkspaceInvitation[]>([]);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const toast = useToast();
  const needsWelcome = useAppStore((s) => s.needsWelcome);
  const setNeedsWelcome = useAppStore((s) => s.setNeedsWelcome);
  const linkedInStatus = useAppStore((s) => s.linkedInStatus);
  const setLinkedInStatus = useAppStore((s) => s.setLinkedInStatus);
  const linkedInExpiresAt = useAppStore((s) => s.linkedInExpiresAt);
  const setLinkedInExpiresAt = useAppStore((s) => s.setLinkedInExpiresAt);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);
  const setSettingsDirty = useAppStore((s) => s.setSettingsDirty);
  const availableWorkspaces = useAppStore((s) => s.availableWorkspaces);
  const setAvailableWorkspaces = useAppStore((s) => s.setAvailableWorkspaces);

  const applyCloudWorkspaceData = (cloudData: {
    workspace: Workspace;
    role: WorkspaceRole;
    isPlatformAdmin: boolean;
    welcomedAt: string | null;
    workspaces?: UserWorkspaceOption[];
  }) => {
    setWorkspace(cloudData.workspace);
    setCurrentUserRole(cloudData.role);
    setIsPlatformAdmin(cloudData.isPlatformAdmin);
    setNeedsWelcome(cloudData.welcomedAt === null);
    setAvailableWorkspaces(
      cloudData.workspaces && cloudData.workspaces.length > 0
        ? cloudData.workspaces
        : [
            {
              workspace: cloudData.workspace,
              role: cloudData.role,
              welcomedAt: cloudData.welcomedAt,
            },
          ],
    );
  };

  useEffect(() => {
    setMobileAvatarError(false);
  }, [user?.avatarUrl]);

  // Navegação pré-login com histórico do browser: "Voltar" e F5 não podem
  // expulsar o visitante do site, e cada ecrã novo abre no topo (sem herdar o
  // scroll do anterior, que escondia o cabeçalho do suporte e do login).
  const preAuthRef = useRef(preAuthScreen);
  const preAuthFirst = useRef(true);
  const preAuthFromPop = useRef(false);
  const postAuthInitializedRef = useRef(false);
  const postAuthFromPopRef = useRef(false);
  const postAuthLastPageRef = useRef<Page | null>(null);

  useEffect(() => {
    if (user) return;
    preAuthRef.current = preAuthScreen;
    if (typeof document !== "undefined") {
      document.title = PRE_AUTH_TITLES[preAuthScreen] ?? "Ghost Profile";
    }
    const nextUrl = urlForPreAuthScreen(preAuthScreen);
    if (preAuthFirst.current) {
      preAuthFirst.current = false;
      window.history.replaceState({ preAuth: preAuthScreen }, "", nextUrl);
      return;
    }
    try {
      window.scrollTo(0, 0);
    } catch {
      /* ambientes sem scroll (testes) */
    }
    if (preAuthFromPop.current) {
      preAuthFromPop.current = false;
      return;
    }
    window.history.pushState({ preAuth: preAuthScreen }, "", nextUrl);
  }, [preAuthScreen, user]);

  useEffect(() => {
    if (!user || !sessaoVerificada) {
      if (!user) {
        postAuthInitializedRef.current = false;
        postAuthLastPageRef.current = null;
      }
      return;
    }
    const rawHash = window.location.hash;
    const isOAuthHash = rawHash.includes("access_token=") || rawHash.includes("refresh_token=");
    const targetUrl = isOAuthHash
      ? `${window.location.pathname}${window.location.search}${rawHash}`
      : `${window.location.pathname}${window.location.search}#/${page}`;
    if (!postAuthInitializedRef.current) {
      postAuthInitializedRef.current = true;
      postAuthLastPageRef.current = page;
      window.history.replaceState(
        { ...(window.history.state as Record<string, unknown> | null), postAuthPage: page },
        "",
        targetUrl,
      );
      return;
    }
    if (postAuthFromPopRef.current) {
      postAuthFromPopRef.current = false;
      postAuthLastPageRef.current = page;
      return;
    }
    if (postAuthLastPageRef.current !== page) {
      postAuthLastPageRef.current = page;
      window.history.pushState({ postAuthPage: page }, "", targetUrl);
    }
  }, [user, sessaoVerificada, page]);

  useEffect(() => {
    if (!user || !workspace) {
      setCommandPaletteOpen(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [user, workspace]);

  useEffect(() => {
    const validPreAuth = ["landing", "login", "privacy", "terms", "data-processing", "support"];
    const onPop = (e: PopStateEvent) => {
      const stateObj = (e.state as { preAuth?: string; postAuthPage?: Page } | null) ?? null;
      const currentState = useAppStore.getState();
      if (currentState.user) {
        const target = stateObj?.postAuthPage;
        if (!target || target === currentState.page) return;
        if (currentState.page === "settings" && currentState.settingsDirty) {
          window.history.pushState(
            { postAuthPage: "settings" },
            "",
            `${window.location.pathname}${window.location.search}${window.location.hash}`,
          );
          setPendingNavPage(target);
          setMobileSidebarOpen(false);
          return;
        }
        postAuthFromPopRef.current = true;
        setPage(target);
        setMobileSidebarOpen(false);
        return;
      }
      const target = stateObj?.preAuth;
      if (!target || !validPreAuth.includes(target) || target === preAuthRef.current) return;
      preAuthFromPop.current = true;
      setPreAuthScreen(target as typeof preAuthScreen);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setPage]);

  useEffect(() => {
    if (!workspace) {
      setUserSsi(null);
      setSidebarBadges({});
      setActiveNdaRulesCount(0);
      return;
    }
    let active = true;
    const nowIso = new Date().toISOString();
    void Promise.allSettled([
      store.getMaturityPrefs(workspace.id),
      listPublishTargets(workspace.id),
      store.entriesDue(workspace.id, nowIso),
      store.listContacts(workspace.id),
      store.getLinkedInConnection(workspace.id),
      store.listRedactionRules(workspace.id),
    ]).then(([prefsRes, targetsRes, dueRes, contactsRes, linkedInRes, rulesRes]) => {
      if (!active) return;
      if (prefsRes.status === "fulfilled") {
        setUserSsi(prefsRes.value.selfReportedSSI);
      }
      if (rulesRes.status === "fulfilled") {
        setActiveNdaRulesCount(rulesRes.value.filter((r) => r.isActive).length);
      }
      if (linkedInRes.status === "fulfilled") {
        const conn = linkedInRes.value;
        const connState = linkedInConnectionState(conn);
        setLinkedInStatus(
          connState === "active"
            ? "connected"
            : connState === "needs_reconnect" || connState === "expiring_soon"
              ? "expired"
              : "disconnected",
        );
        setLinkedInExpiresAt(conn?.expiresAt ?? null);
        setLinkedInBannerDismissed(false);

        if (
          user &&
          !user.demo &&
          user.accessToken &&
          conn?.status === "connected" &&
          conn.expiresAt
        ) {
          const daysRemaining = Math.ceil((Date.parse(conn.expiresAt) - Date.now()) / 86_400_000);
          if (!Number.isNaN(daysRemaining) && daysRemaining <= 7) {
            const todayKey = `ghost.liExpiryNotified.${workspace.id}.${new Date().toISOString().slice(0, 10)}`;
            try {
              if (!localStorage.getItem(todayKey)) {
                localStorage.setItem(todayKey, "1");
                void sendLinkedInExpiryAlertEmail(
                  {
                    workspaceName: workspace.name,
                    daysRemaining,
                    expiresAt: conn.expiresAt,
                  },
                  user.accessToken,
                );
              }
            } catch {
              // ignore storage errors
            }
          }
        }
      }
      const queueIssues =
        targetsRes.status === "fulfilled"
          ? targetsRes.value.filter((t) => t.status === "failed" || t.status === "ambiguous").length
          : 0;
      const dueCount = dueRes.status === "fulfilled" ? dueRes.value.length : 0;
      const readyContacts =
        contactsRes.status === "fulfilled"
          ? contactsRes.value.filter(
            (c) =>
              (c.connectionPhase === "commenting" || c.connectionPhase === "observing") &&
              suggestNextAction(c, nowIso).allowed,
          ).length
          : 0;
      setSidebarBadges({
        ...(queueIssues > 0 ? { queue: queueIssues } : {}),
        ...(dueCount > 0 ? { calendar: dueCount } : {}),
        ...(readyContacts > 0 ? { network: readyContacts } : {}),
      });
    });
    return () => {
      active = false;
    };
  }, [workspace?.id, page, store, setLinkedInStatus]);

  useEffect(() => {
    if (!user || user.demo) {
      setMyInvitations([]);
      return;
    }
    let cancelled = false;
    void fetchMyPendingInvitations().then((list) => {
      if (!cancelled) setMyInvitations(list);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.demo, workspace?.id]);

  const handleAcceptPendingInvitation = async (inv: WorkspaceInvitation) => {
    if (!user || acceptingInviteId) return;
    setAcceptingInviteId(inv.id);
    const res = await acceptWorkspaceInvitation(inv.id);
    if (!res.ok) {
      toast.error(res.error);
      setAcceptingInviteId(null);
      return;
    }
    try {
      const cloudData = await fetchWorkspaceFromCloud(user);
      if (cloudData) {
        await hydrateFromCloud(cloudData.workspace.id, store);
        applyCloudWorkspaceData(cloudData);
      }
      setMyInvitations((prev) => prev.filter((item) => item.id !== inv.id));
      toast.success("Convite aceite! A entrar no workspace.");
      setPage("dashboard");
    } catch {
      toast.error("Convite aceite, mas não foi possível carregar o workspace. Atualiza a página.");
    } finally {
      setAcceptingInviteId(null);
    }
  };

  const performSwitchWorkspace = async (targetId: string) => {
    const option = availableWorkspaces.find((item) => item.workspace.id === targetId);
    if (!option) return;
    if (user && !user.demo) {
      try {
        await hydrateFromCloud(option.workspace.id, store);
      } catch (e) {
        console.warn("[workspaceSwitcher] falha ao hidratar da cloud:", e);
      }
    }
    setWorkspace(option.workspace);
    setCurrentUserRole(option.role);
    setNeedsWelcome(option.welcomedAt === null);
    setSettingsDirty(false);
    toast.success(`Workspace ativo alterado para "${option.workspace.name}".`);
  };

  const handleSwitchWorkspace = (targetId: string) => {
    if (!workspace || targetId === workspace.id) return;
    if (page === "settings" && useAppStore.getState().settingsDirty) {
      setPendingSwitchWorkspaceId(targetId);
      return;
    }
    void performSwitchWorkspace(targetId);
  };

  const handleCreateAdditionalWorkspace = async (name: string, persona: PersonaType) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    try {
      const created = await store.createWorkspace({ name: cleanName, persona });
      const newOption: UserWorkspaceOption = {
        workspace: created,
        role: "owner",
        welcomedAt: new Date().toISOString(),
      };
      setAvailableWorkspaces([
        ...(availableWorkspaces.length > 0
          ? availableWorkspaces
          : workspace
            ? [{ workspace, role: currentUserRole ?? "owner", welcomedAt: null }]
            : []),
        newOption,
      ]);
      setWorkspace(created);
      setCurrentUserRole("owner");
      setNeedsWelcome(false);
      setSettingsDirty(false);
      setPage("settings");
      toast.success(`Workspace "${created.name}" criado e selecionado.`);
    } catch (e) {
      toast.error(mensagemDeErro(e, "Não foi possível criar o novo workspace."));
    }
  };

  // Guarda de rota: utilizadores sem acesso à plataforma não podem aceder à consola admin.
  // Não basta ser owner do workspace — é necessário ser platform admin.
  // Aguarda `sessaoVerificada` e `platformAdminResolved` para não expulsar o super-admin num F5.
  useEffect(() => {
    if (!sessaoVerificada || !platformAdminResolved) return;
    if (page === "admin" && !isPlatformAdmin && (currentUserRole !== null || (user && !user.demo))) {
      setPage("dashboard");
    }
  }, [page, isPlatformAdmin, currentUserRole, sessaoVerificada, platformAdminResolved, user, setPage]);

  // Restauro de sessão no arranque + reação a eventos de auth externos.
  useEffect(() => {
    let cancelled = false;

    // Se já há user+workspace persistidos (localStorage / F5), hidrata a store a partir da cloud
    const initialHydratedWorkspaceId = user && workspace ? workspace.id : null;
    if (user) {
      useRetentionPreferencesStore.getState().reloadForSession();
    }
    if (user && workspace) {
      void hydrateFromCloud(workspace.id, store).catch((e) => {
        console.warn("[appBoot] hidratação inicial da cloud falhou (mantém estado local):", e);
      });
      void useOnboardingStore.persist?.rehydrate?.();
      const ob = useOnboardingStore.getState();
      const keepOnboardingStep2 =
        ob.step === "primeiro_post" && ob.createdWorkspaceId === workspace.id;
      // Não sobrepor um ecrã persistido (F5 em Settings/Contacts): só o
      // onboarding cede o passo ao dashboard (exceto se o Passo 2 está em curso).
      if (useAppStore.getState().page === "onboarding" && !keepOnboardingStep2) {
        setPage("dashboard");
      }
    }

    // 1. Verifica se estamos a voltar de um redirect OAuth do LinkedIn
    // (handleOAuthCallback devolve algo só com ?code=/#access_token= no URL).
    void (async () => {
      try {
        const oauthUser = await handleOAuthCallback();
        if (cancelled) return;
        if (oauthUser) {
          setUser(oauthUser);
          void useOnboardingStore.persist?.rehydrate?.();
          useRetentionPreferencesStore.getState().reloadForSession();
          // LEAK-01: o store pode ter nascido sem esta sessão (anon/estado
          // anterior) — ligá-lo ao dono antes de enfileirar/hidratar.
          store.bindUser(oauthUser.id);
          try {
            const cloudData = await fetchWorkspaceFromCloud(oauthUser);
            if (!cancelled && cloudData) {
              await hydrateFromCloud(cloudData.workspace.id, store);
              applyCloudWorkspaceData(cloudData);
              const ob = useOnboardingStore.getState();
              const keepOnboardingStep2 =
                useAppStore.getState().page === "onboarding" &&
                ob.step === "primeiro_post" &&
                ob.createdWorkspaceId === cloudData.workspace.id;
              if (!keepOnboardingStep2) {
                setPage("dashboard");
              }
            } else if (!cancelled) {
              const isAdmin = await checkIsPlatformAdmin(oauthUser);
              if (!cancelled) setIsPlatformAdmin(isAdmin);
            }
            // Se não tem workspace na cloud, fica no onboarding (conta nova).
          } catch (e) {
            console.warn("[appBoot] OAuth: falha ao carregar workspace — permanece no onboarding:", e);
            try {
              const isAdmin = await checkIsPlatformAdmin(oauthUser);
              if (!cancelled) setIsPlatformAdmin(isAdmin);
            } catch {
              // ignora falha de verificação auxiliar
            }
          }
          return; // não precisa de restoreSession se já temos o user do OAuth
        }

        // 2. Valida/atualiza sessão Supabase existente (token pode ter expirado).
        const restored = await restoreSession();
        if (cancelled) return;
        const currentUser = useAppStore.getState().user;
        if (hasSupabaseConfig() && currentUser && !currentUser.demo && restored === null) {
          // P2-1: sessão local expirada/revogada no Supabase — purgar estado residual.
          setUser(null);
          store.purgeOnLogout();
          useOnboardingStore.getState().resetOnboarding();
          setWorkspace(null);
          setCurrentUserRole(null);
          setIsPlatformAdmin(false);
          return;
        }
        if (restored) {
          // Mesmo num F5 em que `INITIAL_SESSION` já preencheu `currentUser.accessToken`
          // antes de `restoreSession()` resolver, revalidamos sempre `isPlatformAdmin` e o
          // papel/workspace na cloud antes de libertar `platformAdminResolved`.
          setUser(restored);
          void useOnboardingStore.persist?.rehydrate?.();
          useRetentionPreferencesStore.getState().reloadForSession();
          store.bindUser(restored.id); // LEAK-01 (mesma razão do caminho OAuth)
          try {
            const cloudData = await fetchWorkspaceFromCloud(restored);
            if (!cancelled && cloudData) {
              if (cloudData.workspace.id !== initialHydratedWorkspaceId) {
                await hydrateFromCloud(cloudData.workspace.id, store);
              }
              applyCloudWorkspaceData(cloudData);
              const ob = useOnboardingStore.getState();
              const keepOnboardingStep2 =
                ob.step === "primeiro_post" && ob.createdWorkspaceId === cloudData.workspace.id;
              if (useAppStore.getState().page === "onboarding" && !keepOnboardingStep2) {
                setPage("dashboard");
              }
            } else if (!cancelled) {
              const isAdmin = await checkIsPlatformAdmin(restored);
              if (!cancelled) setIsPlatformAdmin(isAdmin);
            }
          } catch (e) {
            console.warn("[appBoot] restoreSession: falha ao carregar workspace da cloud:", e);
            try {
              const isAdmin = await checkIsPlatformAdmin(restored);
              if (!cancelled) setIsPlatformAdmin(isAdmin);
            } catch {
              // ignora falha de verificação auxiliar
            }
          }
        }
      } finally {
        // A landing só se pinta depois desta primeira verificação de sessão:
        // num F5 com sessão válida não há flash de ecrã de marketing entre o
        // reload e o dashboard (as verificações assíncronas seguintes —
        // restore, eventos — tratam do resto).
        if (!cancelled) {
          setPlatformAdminResolved(true);
          setSessaoVerificada(true);
        }
      }
    })();

    // 3. Reage a eventos de auth com consciência do tipo de evento.
    //    TOKEN_REFRESHED e SIGNED_IN repetidos da MESMA sessão são comuns
    //    (renovação horária, sincronização cross-tab, clientes Supabase
    //    extra) e NUNCA podem desmontar o ecrã em edição — era isso que
    //    atirava o utilizador para o dashboard a meio de um formulário.
    const unsub = subscribeAuth((event, u) => {
      if (cancelled) return;
      if (u) {
        const current = useAppStore.getState().user;
        if (current && current.id === u.id) {
          // Mesma sessão: só sincronizar o token novo. Nada de navegar/hidratar.
          setUser(u);
          return;
        }
        // Utilizador novo (login/OAuth genuíno): o store singleton ainda pode
        // ter o tenant anterior em memória e em `ghost.workspace` — LEAK-01
        // exige re-bind (limpa memória e soca o journal do dono novo) antes de
        // hidratar, e setWorkspace(null) remove o workspace partilhado antigo.
        store.bindUser(u.id);
        setWorkspace(null);
        setCurrentUserRole(null);
        setIsPlatformAdmin(false);
        setPlatformAdminResolved(false);
        useOnboardingStore.getState().resetOnboarding();
        setUser(u);
        useRetentionPreferencesStore.getState().reloadForSession();
        void (async () => {
          try {
            const cloudData = await fetchWorkspaceFromCloud(u);
            if (!cancelled && cloudData) {
              await hydrateFromCloud(cloudData.workspace.id, store);
              applyCloudWorkspaceData(cloudData);
              setPage("dashboard");
            }
            // Sem workspace na cloud: permanece onde está (onboarding).
          } catch (e) {
            console.warn(`[appBoot] evento ${event}: falha ao carregar workspace:`, e);
          } finally {
            if (!cancelled) setPlatformAdminResolved(true);
          }
        })();
      } else {
        // SIGNED_OUT — logout explícito: nada do tenant fica no browser
        // (journal com payloads pessoais incluído, LEAK-01/threat-model).
        setUser(null);
        store.purgeOnLogout();
        useOnboardingStore.getState().resetOnboarding();
        setWorkspace(null);
        setCurrentUserRole(null);
        setIsPlatformAdmin(false);
        setPage("onboarding");
      }
    });

    return () => { cancelled = true; unsub(); };
  }, []);

  // Publicação agendada — NÃO corre aqui (Fase 1).
  //
  // Até à Fase 1 este sítio tinha um `setInterval(60_000)` que chamava
  // `runPublishCycle`. Isso significava que publicar dependia de a aplicação
  // desktop estar aberta: fechar a app às 08:59 fazia um post agendado para as
  // 09:00 não sair. O ciclo passou a ser server-side — a função agendada
  // `publish-scheduled`, disparada pelo pg_cron a cada minuto, com o seu próprio
  // segredo interno e sem sessão de utilizador nenhuma.
  //
  // O ciclo foi REMOVIDO daqui em vez de ficar a correr em paralelo. Dois
  // publicadores autónomos sobre a mesma fila é o problema que a Fase 0.3
  // resolveu a muito custo com um lock na BD; manter o segundo servia para
  // duplicar a superfície de risco sem acrescentar capacidade. O que continua
  // aqui, e é o que deve continuar, é a publicação com um utilizador à frente —
  // o `PublishDialog`, que fala com `linkedin-publish` sob JWT.
  //
  // O módulo `@ghost/desktop/src/lib/scheduler.ts` (`runPublishCycle`,
  // `findDueEntries`) foi REMOVIDO: depois de o timer sair, ficou sem chamador
  // nenhum em produção — só o próprio teste o importava — e código sem chamador
  // é código que mente sobre estar vivo. O ciclo vive agora inteiramente em
  // `supabase/functions/publish-scheduled`, sobre a lógica partilhada de
  // `supabase/functions/_shared/publish.ts`. Se a app voltar a publicar
  // localmente, o caminho é reutilizar essa lógica partilhada, não ressuscitar
  // uma segunda implementação do ciclo.

  // Auto-sync outbox → cloud (Fase 5): reage a mutações (debounced 2s) e verifica periodicamente (60s).
  useEffect(() => {
    if (!user || !workspace) return;
    const stopAutoSync = startAutoSync(store, () => useAppStore.getState().user, 60_000);
    return () => {
      stopAutoSync();
    };
  }, [user?.id, workspace?.id]);

  // RF-01: exigir autenticação antes de mostrar qualquer dado.
  // Sem sessão, o ecrã é sempre público: landing / páginas públicas / login.
  if (!user) {
    if (!sessaoVerificada) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-surface text-on-surface p-6">
          <LoadingState message="A verificar sessão..." />
        </div>
      );
    }

    const openPublicPage = (
      from: "landing" | "login",
      target: PublicLandingPage,
      supportType?: "demo" | "suporte",
    ) => {
      setPreAuthReturn(from);
      if (target === "support") {
        setPublicSupportType(supportType ?? (from === "login" ? "suporte" : "demo"));
      }
      setPreAuthScreen(target);
    };

    const openLogin = (mode: "signin" | "signup") => {
      setLoginInitialMode(mode);
      setPreAuthReturn("landing");
      setPreAuthScreen("login");
    };

    if (preAuthScreen === "landing") {
      return (
        <LandingPage
          onStart={(selectedTier) => {
            if (selectedTier) {
              try {
                localStorage.setItem("gp:selected-plan", selectedTier);
              } catch {
                // ignora ambientes sem storage
              }
            }
            openLogin("signup");
          }}
          onSignIn={() => openLogin("signin")}
          onNavigatePublic={(target, supportType) =>
            openPublicPage("landing", target, supportType)
          }
        />
      );
    }

    const isPublicDocumentScreen =
      preAuthScreen === "privacy" ||
      preAuthScreen === "terms" ||
      preAuthScreen === "data-processing" ||
      preAuthScreen === "support";
    const activePublicLegalTab = legalTabForPublicScreen(preAuthScreen);
    const keepLoginMounted = preAuthScreen === "login" || preAuthReturn === "login";

    return (
      <>
        {isPublicDocumentScreen && (
          <div className="min-h-dvh bg-surface text-on-surface flex flex-col">
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:shadow-md"
            >
              Saltar para o conteúdo principal
            </a>
            <header className="print:hidden border-b border-outline-variant bg-surface-container-lowest">
              <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setPreAuthScreen(preAuthReturn)}
                  data-testid="public-back"
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 rounded-md font-mono text-xs uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  {preAuthReturn === "login" ? "Voltar ao login" : "Voltar ao site"}
                </button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => openLogin("signin")}
                >
                  Entrar
                </Button>
              </div>
            </header>
            <main id="main-content" className="flex-1 px-4 sm:px-6 py-8">
              <Suspense fallback={<LoadingState message="A carregar..." />}>
                {activePublicLegalTab && (
                  <LegalCenterPage
                    initialTab={activePublicLegalTab}
                    onTabChange={(tab) => setPreAuthScreen(publicScreenForLegalTab(tab))}
                    onOpenSupport={(type) => {
                      setPublicSupportType(type);
                      setPreAuthScreen("support");
                    }}
                  />
                )}
                {preAuthScreen === "support" && (
                  <SupportPage
                    initialType={publicSupportType}
                    onGoToLogin={() => openLogin("signin")}
                    onOpenLegal={(tab) => setPreAuthScreen(publicScreenForLegalTab(tab))}
                  />
                )}
              </Suspense>
            </main>
          </div>
        )}

        {keepLoginMounted && (
          <div
            className={isPublicDocumentScreen ? "hidden" : "min-h-dvh bg-surface text-on-surface flex flex-col"}
            aria-hidden={isPublicDocumentScreen || undefined}
          >
            <div className="flex-1">
              <LoginPage
                initialMode={loginInitialMode}
                onBackToLanding={() => setPreAuthScreen("landing")}
                onOpenPublicLegal={(target) => openPublicPage("login", target)}
              />
            </div>
            <footer className="border-t border-outline-variant bg-surface-container-lowest py-3 px-4">
              <nav
                aria-label="Links públicos"
                className="max-w-md mx-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-on-surface-variant"
              >
                <button
                  type="button"
                  onClick={() => openPublicPage("login", "support", "suporte")}
                  className="inline-flex min-h-[44px] items-center px-2.5 rounded hover:text-primary transition-colors"
                >
                  Suporte
                </button>
                <button
                  type="button"
                  onClick={() => openPublicPage("login", "terms")}
                  className="inline-flex min-h-[44px] items-center px-2.5 rounded hover:text-primary transition-colors"
                >
                  Termos
                </button>
                <button
                  type="button"
                  onClick={() => openPublicPage("login", "privacy")}
                  className="inline-flex min-h-[44px] items-center px-2.5 rounded hover:text-primary transition-colors"
                >
                  Privacidade
                </button>
                <button
                  type="button"
                  onClick={() => openPublicPage("login", "data-processing")}
                  className="inline-flex min-h-[44px] items-center px-2.5 rounded hover:text-primary transition-colors"
                >
                  Tratamento de dados
                </button>
              </nav>
            </footer>
          </div>
        )}
      </>
    );
  }

  const handleSignOut = () => {
    void signOut();
    setUser(null);
    store.purgeOnLogout();
    useOnboardingStore.getState().resetOnboarding();
    setWorkspace(null);
    setPage("onboarding");
  };

  // Utilizador autenticado que ainda está no onboarding (Jornada 1).
  // Só sai do onboarding quando o utilizador conclui ou avança para o dashboard.
  if (page === "onboarding") {
    return (
      <div className="min-h-dvh bg-surface text-on-surface">
        {myInvitations.length > 0 && (
          <div className="max-w-3xl mx-auto px-4 pt-6">
            <div
              role="region"
              aria-label="Convites pendentes"
              className="rounded-lg border border-primary/30 bg-surface-container p-5 space-y-3"
            >
              <h2 className="font-serif text-lg font-medium text-on-surface">
                Foste convidado para colaborar num workspace
              </h2>
              <p className="text-xs text-on-surface-variant">
                Aceita o convite abaixo para entrar diretamente na conta da tua equipa sem criares
                um novo espaço em branco.
              </p>
              <div className="space-y-2">
                {myInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-outline-variant bg-surface-container-low p-3 text-xs"
                  >
                    <div>
                      <p className="font-medium text-on-surface">
                        Função atribuída:{" "}
                        <strong>{inv.role === "admin" ? "Administrador" : "Membro"}</strong>
                      </p>
                      <p className="text-on-surface-variant mt-0.5">
                        Enviado para {inv.email}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={acceptingInviteId === inv.id}
                      onClick={() => void handleAcceptPendingInvitation(inv)}
                    >
                      {acceptingInviteId === inv.id ? "A aceitar..." : "Aceitar convite"}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        <Suspense
          fallback={
            <div className="flex min-h-dvh items-center justify-center p-6">
              <LoadingState message="A carregar configuração inicial..." />
            </div>
          }
        >
          <OnboardingPage onSignOut={handleSignOut} />
        </Suspense>
        <footer className="max-w-3xl mx-auto px-4 pb-8 pt-4 border-t border-outline-variant/60 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-on-surface-variant">
          <button
            type="button"
            onClick={() => setOnboardingOverlay("legal-termos")}
            className="inline-flex min-h-[44px] items-center px-2 hover:text-primary transition-colors"
          >
            Termos de Utilização
          </button>
          <button
            type="button"
            onClick={() => setOnboardingOverlay("legal-privacidade")}
            className="inline-flex min-h-[44px] items-center px-2 hover:text-primary transition-colors"
          >
            Privacidade
          </button>
          <button
            type="button"
            onClick={() => setOnboardingOverlay("legal-tratamento")}
            className="inline-flex min-h-[44px] items-center px-2 hover:text-primary transition-colors"
          >
            Tratamento de Dados
          </button>
          <button
            type="button"
            onClick={() => setOnboardingOverlay("suporte")}
            className="inline-flex min-h-[44px] items-center px-2 hover:text-primary transition-colors"
          >
            Suporte
          </button>
        </footer>

        <ModalDialog
          open={onboardingOverlay !== null}
          onClose={() => setOnboardingOverlay(null)}
          title={onboardingOverlay === "suporte" ? "Suporte" : "Centro Legal e Privacidade"}
          subtitle="Podes voltar à configuração inicial a qualquer momento."
          maxWidthClass="max-w-5xl"
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <button
                type="button"
                onClick={() => setOnboardingOverlay(null)}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 rounded-md font-mono text-xs uppercase tracking-widest text-on-surface-variant hover:text-primary"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Voltar à configuração
              </button>
            </div>
            <Suspense fallback={<LoadingState message="A carregar..." />}>
              {onboardingOverlay === "suporte" ? (
                <SupportPage
                  initialType="suporte"
                  onOpenLegal={(tab) =>
                    setOnboardingOverlay(
                      tab === "termos"
                        ? "legal-termos"
                        : tab === "tratamento"
                          ? "legal-tratamento"
                          : "legal-privacidade",
                    )
                  }
                />
              ) : (
                <LegalCenterPage
                  initialTab={
                    onboardingOverlay === "legal-termos"
                      ? "termos"
                      : onboardingOverlay === "legal-tratamento"
                        ? "tratamento"
                        : "privacidade"
                  }
                  onTabChange={(tab) =>
                    setOnboardingOverlay(
                      tab === "termos"
                        ? "legal-termos"
                        : tab === "tratamento"
                          ? "legal-tratamento"
                          : "legal-privacidade",
                    )
                  }
                  onOpenSupport={() => setOnboardingOverlay("suporte")}
                />
              )}
            </Suspense>
          </div>
        </ModalDialog>
      </div>
    );
  }

  const PAGE_TITLES: Record<string, string> = {
    dashboard: "Centro de Ações",
    composer: "Compositor Multi-Canal",
    queue: "Fila & Entregas",
    calendar: "Calendário Editorial",
    vault: "Acervo Editorial",
    stories: "Acervo Editorial · Histórias",
    media: "Acervo Editorial · Media",
    network: "Rede & Pipeline",
    contacts: "Rede & Pipeline · Contactos",
    leads: "Rede & Pipeline · Pipeline",
    performance: "Analítica & Progresso",
    analytics: "Analítica & Progresso",
    progress: "Analítica & Progresso · Maturidade",
    architect: "Arquiteto Editorial",
    billing: "Planos & Subscrição",
    admin: "Administração",
    concierge: "Modo Concierge",
    settings: "Definições",
    termos: "Termos de Utilização",
    privacidade: "Política de Privacidade",
    tratamento: "Tratamento de Dados",
    suporte: "Suporte",
  };

  if (typeof document !== "undefined") {
    const titlePrefix = PAGE_TITLES[page];
    document.title = titlePrefix ? `${titlePrefix} · Ghost Profile` : "Ghost Profile";
  }

  return (
    <div className="flex flex-col lg:flex-row h-dvh overflow-hidden bg-surface text-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:shadow-md"
      >
        Saltar para o conteúdo principal
      </a>
      {/* Barra de Topo Móvel (< 1024px) com Touch Target Mínimo 44x44px */}
      <header className="lg:hidden flex items-center justify-between px-3 h-14 bg-surface-container-lowest border-b border-outline-variant/60 shrink-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Abrir menu de navegação"
            className="flex items-center justify-center w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface border border-outline-variant/40 transition-colors"
          >
            <Menu className="w-5 h-5 text-primary" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <BrandMark size="sm" compact showWordmark={false} />
            <span className="font-serif font-bold text-primary text-sm tracking-tight truncate">
              {PAGE_TITLES[page] ?? "Ghost Profile"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user.avatarUrl && !mobileAvatarError ? (
            <img
              src={user.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setMobileAvatarError(true)}
              className="w-8 h-8 rounded-full border border-primary/30 object-cover"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center font-serif text-xs font-semibold text-primary">
              {(user.name || user.email).slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>
      </header>

      {/* Backdrop para fechar o drawer móvel da sidebar */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden transition-opacity duration-300"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        page={page}
        onNavigate={(newPage) => {
          if (
            page === "settings" &&
            newPage !== "settings" &&
            useAppStore.getState().settingsDirty
          ) {
            setPendingNavPage(newPage);
            setMobileSidebarOpen(false);
            return;
          }
          setPage(newPage);
          setMobileSidebarOpen(false);
        }}
        workspace={workspace}
        availableWorkspaces={availableWorkspaces}
        onSwitchWorkspace={handleSwitchWorkspace}
        onCreateWorkspace={handleCreateAdditionalWorkspace}
        userEmail={user.email}
        userName={user.name}
        userAvatar={user.avatarUrl}
        userProvider={user.provider}
        ssi={userSsi}
        badges={sidebarBadges}
        onSignOut={handleSignOut}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />
      <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto w-full min-w-0">
        <div className="px-3 py-4 sm:px-6 sm:py-6 max-w-7xl mx-auto w-full">
          {workspace && page !== "dashboard" && page !== "admin" && (
            <div
              data-testid="workspace-context-strip"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3.5 py-2 text-xs text-on-surface-variant"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-medium text-on-surface truncate">{workspace.name}</span>
                <span className="text-outline-variant" aria-hidden="true">·</span>
                <span className="truncate">
                  {CAREER_LEVEL_LABELS[workspace.persona] ?? "Perfil editorial"}
                </span>
              </div>
              <div className="inline-flex items-center gap-1.5 shrink-0 font-mono text-xs tabular-nums">
                <Shield
                  size={14}
                  className={activeNdaRulesCount > 0 ? "text-success" : "text-on-surface-variant"}
                  aria-hidden="true"
                />
                <span className={activeNdaRulesCount > 0 ? "text-on-surface font-medium" : "text-on-surface-variant"}>
                  {activeNdaRulesCount > 0
                    ? `Escudo NDA ativo (${activeNdaRulesCount} ${activeNdaRulesCount === 1 ? "regra" : "regras"})`
                    : "Sem regras NDA"}
                </span>
              </div>
            </div>
          )}
          {(() => {
            if (page === "settings" || linkedInBannerDismissed) return null;
            const daysRemaining = linkedInExpiresAt
              ? Math.ceil((Date.parse(linkedInExpiresAt) - Date.now()) / 86_400_000)
              : null;
            const showExpiryBanner =
              linkedInStatus === "expired" ||
              (linkedInStatus === "connected" &&
                daysRemaining !== null &&
                !Number.isNaN(daysRemaining) &&
                daysRemaining <= 14);
            if (!showExpiryBanner) return null;
            const isAlreadyExpired =
              linkedInStatus === "expired" || (daysRemaining !== null && daysRemaining <= 0);
            return (
              <div
                role="status"
                data-testid="proactive-linkedin-expiry-banner"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-on-surface"
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">
                    <strong>
                      {isAlreadyExpired
                        ? "Ligação ao LinkedIn expirada."
                        : `A tua ligação ao LinkedIn expira em ${daysRemaining} dia(s).`}
                    </strong>{" "}
                    Renova a autorização em Definições para evitar interrupções nas publicações agendadas.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTargetTab("channels");
                      setPage("settings");
                    }}
                    className="min-h-[34px] rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors"
                  >
                    Reconectar agora
                  </button>
                  <button
                    type="button"
                    onClick={() => setLinkedInBannerDismissed(true)}
                    aria-label="Dispensar aviso do LinkedIn"
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                  >
                    <CloseIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })()}
          <Suspense fallback={<LoadingState message="A carregar vista..." />}>
            {page === "dashboard" && <DashboardPage />}
            {page === "composer" && <ComposerPage />}
            {page === "queue" && <QueuePage />}
            {page === "calendar" && <CalendarPage />}
            {(page === "vault" || page === "stories" || page === "media") && (
              <EditorialVaultPage initialTab={page === "media" ? "media" : "stories"} />
            )}
            {(page === "network" || page === "contacts" || page === "leads") && (
              <NetworkPipelinePage
                initialTab={
                  page === "contacts" ? "directory" : page === "leads" ? "pipeline" : "today"
                }
              />
            )}
            {(page === "performance" || page === "analytics" || page === "progress") && (
              <PerformancePage initialTab={page === "progress" ? "progress" : "analytics"} />
            )}
            {page === "architect" && <ArchitectPage />}
            {page === "billing" && <BillingPage />}
            {page === "admin" && !platformAdminResolved && (
              <LoadingState message="A verificar permissões de administração..." />
            )}
            {page === "admin" && platformAdminResolved && isPlatformAdmin && <AdminPage />}
            {page === "concierge" && <ConciergePage />}
            {page === "settings" && <SettingsPage />}
            {(page === "termos" || page === "privacidade" || page === "tratamento") && (
              <LegalCenterPage
                initialTab={page}
                onTabChange={(tab) => setPage(tab)}
                onOpenSupport={(type) => {
                  useAppStore.getState().setSupportTargetContext({ type });
                  setPage("suporte");
                }}
              />
            )}
            {page === "suporte" && (
              <SupportPage onOpenLegal={(tab) => setPage(tab)} />
            )}
          </Suspense>
        </div>
      </main>
      {needsWelcome && workspace && currentUserRole !== "owner" && (
        <WelcomeModal workspaceId={workspace.id} onClose={() => setNeedsWelcome(false)} />
      )}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={(newPage) => {
          if (
            page === "settings" &&
            newPage !== "settings" &&
            useAppStore.getState().settingsDirty
          ) {
            setPendingNavPage(newPage);
            return;
          }
          setPage(newPage);
        }}
        activeWorkspace={workspace}
        workspaces={availableWorkspaces}
        onSwitchWorkspace={handleSwitchWorkspace}
      />
      <ConfirmDialog
        open={pendingNavPage !== null || pendingSwitchWorkspaceId !== null}
        title="Sair sem guardar alterações?"
        description="Tens alterações por guardar nas definições deste workspace. Se saíres agora, essas alterações serão descartadas."
        confirmLabel="Sair e descartar"
        cancelLabel="Continuar a editar"
        variant="warning"
        onConfirm={() => {
          const targetPage = pendingNavPage;
          const targetWs = pendingSwitchWorkspaceId;
          setPendingNavPage(null);
          setPendingSwitchWorkspaceId(null);
          setSettingsDirty(false);
          if (targetWs) {
            void performSwitchWorkspace(targetWs);
            return;
          }
          if (targetPage) setPage(targetPage);
        }}
        onCancel={() => {
          setPendingNavPage(null);
          setPendingSwitchWorkspaceId(null);
        }}
      />
    </div>
  );
}
