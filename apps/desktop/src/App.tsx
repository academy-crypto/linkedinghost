import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { signOut, restoreSession, subscribeAuth, handleOAuthCallback, fetchWorkspaceFromCloud, hydrateFromCloud } from "./lib/authService";
import { startAutoSync } from "./lib/syncService";
import { Menu } from "lucide-react";
import Sidebar from "./components/Sidebar";
import LandingPage from "./LandingPage";
import LoginPage from "./LoginPage";
import OnboardingPage from "./OnboardingPage";
import DashboardPage from "./DashboardPage";
import ComposerPage from "./ComposerPage";
import QueuePage from "./QueuePage";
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
import TermsPage from "./TermsPage";
import PrivacyPage from "./PrivacyPage";
import DataProcessingPage from "./DataProcessingPage";
import SupportPage from "./SupportPage";

import { useOnboardingStore } from "./stores/onboarding";
import { ToastProvider } from "./components/ToastProvider";
import WelcomeModal from "./components/WelcomeModal";

/**
 * Shell da aplicação (dark-only GHOST).
 * RF-01: nenhum dado é mostrado sem sessão autenticada.
 * - Sem utilizador → LandingPage pública (primeiro ecrã da plataforma);
 *   "Começar agora"/"Testar grátis" → LoginPage. O ecrã pré-login é só
 *   marketing: nenhum dado do tenant aparece antes da autenticação.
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
  const [preAuthScreen, setPreAuthScreen] = useState<"landing" | "login">("landing");
  // Primeira verificação assíncrona de sessão terminada (OAuth/restore).
  // Sem ela, um F5 com sessão válida pintaria a landing antes do dashboard.
  const [sessaoVerificada, setSessaoVerificada] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const needsWelcome = useAppStore((s) => s.needsWelcome);
  const setNeedsWelcome = useAppStore((s) => s.setNeedsWelcome);

  useEffect(() => {
    if (!workspace) {
      setUserSsi(null);
      return;
    }
    let active = true;
    void store.getMaturityPrefs(workspace.id).then((p) => {
      if (active) setUserSsi(p.selfReportedSSI);
    });
    return () => {
      active = false;
    };
  }, [workspace, store]);

  // Guarda de rota: utilizadores sem acesso à plataforma não podem aceder à consola admin.
  // Não basta ser owner do workspace — é necessário ser platform admin.
  useEffect(() => {
    if (page === "admin" && currentUserRole !== null && !isPlatformAdmin) {
      setPage("dashboard");
    }
  }, [page, isPlatformAdmin, currentUserRole, setPage]);

  // Restauro de sessão no arranque + reação a eventos de auth externos.
  useEffect(() => {
    let cancelled = false;

    // Se já há user+workspace persistidos (localStorage / F5), hidrata a store a partir da cloud
    const isRecalibrating = useOnboardingStore.getState().isRecalibrating;
    if (user && workspace) {
      void hydrateFromCloud(workspace.id, store).catch((e) => {
        console.warn("[appBoot] hidratação inicial da cloud falhou (mantém estado local):", e);
      });
      // Não sobrepor um ecrã persistido (F5 em Settings/Contacts): só o
      // onboarding sem recalibração em curso cede o passo ao dashboard.
      if (useAppStore.getState().page === "onboarding" && !isRecalibrating) {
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
          // LEAK-01: o store pode ter nascido sem esta sessão (anon/estado
          // anterior) — ligá-lo ao dono antes de enfileirar/hidratar.
          store.bindUser(oauthUser.id);
          try {
            const cloudData = await fetchWorkspaceFromCloud(oauthUser);
            if (!cancelled && cloudData) {
              await hydrateFromCloud(cloudData.workspace.id, store);
              setWorkspace(cloudData.workspace);
              setCurrentUserRole(cloudData.role);
              setIsPlatformAdmin(cloudData.isPlatformAdmin);
              setNeedsWelcome(cloudData.welcomedAt === null);
              setPage("dashboard");
            }
            // Se não tem workspace na cloud, fica no onboarding (conta nova).
          } catch (e) {
            console.warn("[appBoot] OAuth: falha ao carregar workspace — permanece no onboarding:", e);
          }
          return; // não precisa de restoreSession se já temos o user do OAuth
        }

        // 2. Valida/atualiza sessão Supabase existente (token pode ter expirado).
        const restored = await restoreSession();
        if (cancelled) return;
        if (restored && (!user || user.id !== restored.id || !user.accessToken)) {
          setUser(restored);
          store.bindUser(restored.id); // LEAK-01 (mesma razão do caminho OAuth)
          try {
            const cloudData = await fetchWorkspaceFromCloud(restored);
            if (!cancelled && cloudData) {
              await hydrateFromCloud(cloudData.workspace.id, store);
              setWorkspace(cloudData.workspace);
              setCurrentUserRole(cloudData.role);
              setIsPlatformAdmin(cloudData.isPlatformAdmin);
              setNeedsWelcome(cloudData.welcomedAt === null);
              if (useAppStore.getState().page === "onboarding" && !isRecalibrating) {
                setPage("dashboard");
              }
            }
          } catch (e) {
            console.warn("[appBoot] restoreSession: falha ao carregar workspace da cloud:", e);
          }
        }
      } finally {
        // A landing só se pinta depois desta primeira verificação de sessão:
        // num F5 com sessão válida não há flash de ecrã de marketing entre o
        // reload e o dashboard (as verificações assíncronas seguintes —
        // restore, eventos — tratam do resto).
        if (!cancelled) setSessaoVerificada(true);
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
        useOnboardingStore.getState().resetOnboarding();
        setUser(u);
        void (async () => {
          try {
            const cloudData = await fetchWorkspaceFromCloud(u);
            if (!cancelled && cloudData) {
              await hydrateFromCloud(cloudData.workspace.id, store);
              setWorkspace(cloudData.workspace);
              setCurrentUserRole(cloudData.role);
              setIsPlatformAdmin(cloudData.isPlatformAdmin);
              setNeedsWelcome(cloudData.welcomedAt === null);
              setPage("dashboard");
            }
            // Sem workspace na cloud: permanece onde está (onboarding).
          } catch (e) {
            console.warn(`[appBoot] evento ${event}: falha ao carregar workspace:`, e);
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
  // Sem sessão, o ecrã é sempre público: landing → (CTA) → login.
  if (!user) {
    if (!sessaoVerificada) return null; // ainda a verificar sessão no arranque
    if (preAuthScreen === "landing") {
      return <LandingPage onStart={() => setPreAuthScreen("login")} />;
    }
    return (
      <div className="min-h-screen bg-surface text-on-surface">
        <LoginPage onBackToLanding={() => setPreAuthScreen("landing")} />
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
    store.purgeOnLogout();
    useOnboardingStore.getState().resetOnboarding();
    setWorkspace(null);
    setPage("onboarding");
  };

  const PAGE_TITLES: Record<string, string> = {
    dashboard: "Dashboard Editorial",
    composer: "Compositor Multi-Canal",
    queue: "Fila & Entregas",
    calendar: "Calendário Editorial",
    stories: "Banco de Histórias",
    contacts: "Contactos",
    leads: "Rede & CRM Social",
    analytics: "Analytics",
    architect: "The Architect",
    billing: "Planos & Upgrade",
    admin: "Admin Console",
    media: "Media Library",
    concierge: "Concierge",
    progress: "Progresso",
    settings: "Definições",
    termos: "Termos de Uso",
    privacidade: "Política de Privacidade",
    tratamento: "Tratamento de Dados",
    suporte: "Suporte",
  };

  return (
    <div className="flex flex-col lg:flex-row h-screen overflow-hidden bg-surface text-on-surface">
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
            <div className="w-8 h-8 rounded-lg bg-secondary-container/60 border border-primary-container/40 flex items-center justify-center shrink-0">
              <span className="font-serif font-bold text-primary text-sm">GP</span>
            </div>
            <span className="font-serif font-bold text-primary text-sm tracking-tight truncate">
              {PAGE_TITLES[page] ?? "Ghost Profile"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="w-8 h-8 rounded-full border border-primary/30 object-cover" />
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
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40 lg:hidden transition-opacity duration-300"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        page={page}
        onNavigate={(newPage) => {
          setPage(newPage);
          setMobileSidebarOpen(false);
        }}
        workspace={workspace}
        userEmail={user.email}
        userName={user.name}
        userAvatar={user.avatarUrl}
        userProvider={user.provider}
        ssi={userSsi}
        onSignOut={handleSignOut}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />
      <main className="flex-1 overflow-y-auto w-full min-w-0">
        <div className="px-3 py-4 sm:px-6 sm:py-6 max-w-7xl mx-auto w-full">
          {page === "dashboard" && <DashboardPage />}
          {page === "composer" && <ComposerPage />}
          {page === "queue" && <QueuePage />}
          {page === "calendar" && <CalendarPage />}
          {page === "stories" && <StoriesPage />}
          {page === "contacts" && (
            <ContactsPage
              onConvertToLead={() => setPage("leads")}
              onNavigateToLeads={() => setPage("leads")}
            />
          )}
          {page === "leads" && <LeadsPage />}
          {page === "analytics" && <AnalyticsPage />}
          {page === "architect" && <ArchitectPage />}
          {page === "billing" && <BillingPage />}
          {page === "admin" && isPlatformAdmin && <AdminPage />}
          {page === "media" && <MediaPage />}
          {page === "concierge" && <ConciergePage />}
          {page === "progress" && <ProgressPage />}
          {page === "settings" && <SettingsPage />}
          {page === "termos" && <TermsPage />}
          {page === "privacidade" && <PrivacyPage />}
          {page === "tratamento" && <DataProcessingPage />}
          {page === "suporte" && <SupportPage />}
        </div>
      </main>
      {needsWelcome && workspace && <WelcomeModal workspaceId={workspace.id} onClose={() => setNeedsWelcome(false)} />}
    </div>
  );
}
