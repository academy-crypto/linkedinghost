import { useEffect } from "react";
import { useAppStore } from "./lib/appState";
import { signOut, restoreSession, subscribeAuth, handleOAuthCallback, fetchWorkspaceFromCloud, hydrateFromCloud } from "./lib/authService";
import { runPublishCycle } from "./lib/scheduler";
import { publishToLinkedIn } from "./lib/publishService";
import { notifyPublishCycle } from "./lib/notifications";
import { startAutoSync } from "./lib/syncService";
import Sidebar from "./components/Sidebar";
import LoginPage from "./LoginPage";
import OnboardingPage from "./OnboardingPage";
import DashboardPage from "./DashboardPage";
import CalendarPage from "./CalendarPage";
import StoriesPage from "./StoriesPage";
import ContactsPage from "./ContactsPage";
import LeadsPage from "./LeadsPage";
import AnalyticsPage from "./AnalyticsPage";
import ArchitectPage from "./ArchitectPage";
import BillingPage from "./BillingPage";
import AdminPage from "./AdminPage";
import MediaPage from "./MediaPage";
import ConciergePage from "./ConciergePage";
import SettingsPage from "./SettingsPage";
import ProgressPage from "./ProgressPage";

import { useOnboardingStore } from "./stores/onboarding";
import { ToastProvider } from "./components/ToastProvider";

/**
 * Shell da aplicação (dark-only GHOST).
 * RF-01: nenhum dado é mostrado sem sessão autenticada.
 * - Sem utilizador → LoginPage (sem sidebar).
 * - Utilizador sem workspace → OnboardingPage (sem sidebar).
 * - Utilizador + workspace → shell com Sidebar colapsável + conteúdo.
 */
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
  const store = useAppStore((s) => s.store);

  // Dark-only: garante que o documento HTML tem sempre a classe `dark`.
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  // Restauro de sessão no arranque + reação a login/logout externo.
  useEffect(() => {
    let cancelled = false;

    // Se já há user+workspace persistidos (localStorage / F5), hidrata a store a partir da cloud
    const isRecalibrating = useOnboardingStore.getState().isRecalibrating;
    if (user && workspace) {
      void hydrateFromCloud(workspace.id, store);
      if (page === "onboarding" && !isRecalibrating) {
        setPage("dashboard");
      }
    }

    // 1. Verifica se estamos a voltar de um redirect OAuth do LinkedIn.
    void (async () => {
      const oauthUser = await handleOAuthCallback();
      if (cancelled) return;
      if (oauthUser) {
        setUser(oauthUser);
        try {
          const ws = await fetchWorkspaceFromCloud(oauthUser);
          if (!cancelled && ws) {
            await hydrateFromCloud(ws.id, store);
            setWorkspace(ws);
            setPage("dashboard");
          }
          // Se não tem workspace na cloud, fica no onboarding (conta nova).
        } catch {
          // Falha ao carregar workspace — fica no onboarding.
        }
        return; // não precisa de restoreSession se já temos o user do OAuth
      }

      // 2. Valida/atualiza sessão Supabase existente (token pode ter expirado).
      const restored = await restoreSession();
      if (cancelled) return;
      if (restored && (!user || user.id !== restored.id || !user.accessToken)) {
        setUser(restored);
        try {
          const ws = await fetchWorkspaceFromCloud(restored);
          if (!cancelled && ws) {
            await hydrateFromCloud(ws.id, store);
            setWorkspace(ws);
            if (page === "onboarding" && !isRecalibrating) {
              setPage("dashboard");
            }
          }
        } catch {
          // ignora
        }
      }
    })();

    // 3. Reage a eventos de auth (SIGNED_IN do OAuth, logout, refresh token).
    const unsub = subscribeAuth((u) => {
      if (cancelled) return;
      if (u) {
        // SIGNED_IN — pode ser o retorno do OAuth do LinkedIn
        setUser(u);
        void (async () => {
          try {
            const ws = await fetchWorkspaceFromCloud(u);
            if (!cancelled && ws) {
              await hydrateFromCloud(ws.id, store);
              setWorkspace(ws);
              setPage("dashboard");
            }
            // Sem workspace na cloud: permanece no onboarding.
          } catch {
            // ignora
          }
        })();
      } else {
        // SIGNED_OUT
        setUser(null);
        setPage("onboarding");
      }
    });

    return () => { cancelled = true; unsub(); };
  }, []);

  // Scheduled publishing: ciclo automático a cada 60 s quando há sessão e workspace.
  useEffect(() => {
    if (!user || !workspace) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      try {
        // Sem token real (demo) o ciclo regista erro e mantém a entrada pendente.
        const cycle = await runPublishCycle(store, workspace.id, publishToLinkedIn, new Date().toISOString(), user?.accessToken);
        // Notificações (email/console) por cada publicação ou falha do ciclo.
        notifyPublishCycle(cycle, cycle.events, user?.accessToken);
      } catch {
        // Nunca derruba a app por causa do ciclo.
      }
    };
    void run();
    const timer = setInterval(() => void run(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user?.id, workspace?.id]);

  // Auto-sync outbox → cloud (Fase 5): reage a mutações (debounced 2s) e verifica periodicamente (60s).
  useEffect(() => {
    if (!user || !workspace) return;
    const stopAutoSync = startAutoSync(store, () => useAppStore.getState().user, 60_000);
    return () => {
      stopAutoSync();
    };
  }, [user?.id, workspace?.id]);

  // RF-01: exigir autenticação antes de mostrar qualquer dado.
  if (!user) {
    return (
      <div className="min-h-screen bg-surface text-on-surface">
        <LoginPage />
      </div>
    );
  }

  // Utilizador autenticado que ainda está no onboarding (Jornada 1).
  // Só sai do onboarding quando o utilizador clica "Ir para o dashboard".
  if (page === "onboarding") {
    return (
      <div className="min-h-screen bg-surface text-on-surface">
        <OnboardingPage />
      </div>
    );
  }

  const handleSignOut = () => {
    void signOut();
    setUser(null);
    setWorkspace(null);
    setPage("onboarding");
  };

  return (
    <div className="flex h-screen overflow-hidden bg-surface text-on-surface">
      <Sidebar
        page={page}
        onNavigate={setPage}
        workspace={workspace}
        userEmail={user.email}
        userName={user.name}
        userAvatar={user.avatarUrl}
        userProvider={user.provider}
        onSignOut={handleSignOut}
      />
      <main className="flex-1 overflow-y-auto">
        <div className="px-6 py-6">
          {page === "dashboard" && <DashboardPage />}
          {page === "calendar" && <CalendarPage />}
          {page === "stories" && <StoriesPage />}
          {page === "contacts" && <ContactsPage />}
          {page === "leads" && <LeadsPage />}
          {page === "analytics" && <AnalyticsPage />}
          {page === "architect" && <ArchitectPage />}
          {page === "billing" && <BillingPage />}
          {page === "admin" && <AdminPage />}
          {page === "media" && <MediaPage />}
          {page === "concierge" && <ConciergePage />}
          {page === "progress" && <ProgressPage />}
          {page === "settings" && <SettingsPage />}
        </div>
      </main>
    </div>
  );
}
