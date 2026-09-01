import { useEffect } from "react";
import { useAppStore } from "./lib/appState";
import { signOut } from "./lib/authService";
import { runPublishCycle } from "./lib/scheduler";
import { publishToLinkedIn } from "./lib/publishService";
import { sendNotification } from "./lib/notifications";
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

/**
 * Shell da aplicação.
 * RF-01: nenhum dado é mostrado sem sessão autenticada — se não houver
 * utilizador, renderiza apenas o LoginPage.
 */
export default function App() {
  const page = useAppStore((s) => s.page);
  const setPage = useAppStore((s) => s.setPage);
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const store = useAppStore((s) => s.store);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);

  // Scheduled publishing: ciclo automático a cada 60 s quando há sessão e workspace.
  useEffect(() => {
    if (!user || !workspace) return;
    let cancelled = false;
    const run = async () => {
      if (cancelled) return;
      try {
        // Sem token real (demo) o ciclo regista erro e mantém a entrada pendente.
        const cycle = await runPublishCycle(store, workspace.id, publishToLinkedIn, new Date().toISOString());
        // Notificações (email/console) por cada publicação ou falha do ciclo.
        for (const event of cycle.events) {
          void sendNotification(event);
        }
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

  // RF-01: exigir autenticação antes de mostrar qualquer dado.
  if (!user) {
    return (
      <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 ${theme === "dark" ? "dark" : ""}`}>
        <LoginPage />
      </div>
    );
  }

  const nav = [
    { key: "onboarding" as const, label: "Onboarding" },
    { key: "dashboard" as const, label: "Dashboard" },
    { key: "calendar" as const, label: "Calendário" },
    { key: "stories" as const, label: "Histórias" },
    { key: "contacts" as const, label: "Contactos" },
    { key: "leads" as const, label: "Leads" },
    { key: "analytics" as const, label: "Analytics" },
    { key: "architect" as const, label: "Architect" },
    { key: "billing" as const, label: "Billing" },
    { key: "admin" as const, label: "Admin" },
    { key: "media" as const, label: "Media" },
    { key: "concierge" as const, label: "Concierge" },
    { key: "progress" as const, label: "Progresso" },
    { key: "settings" as const, label: "Definições" },
  ];

  return (
    <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 ${theme === "dark" ? "dark" : ""}`}>
      <header className="border-b bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span className="font-bold text-slate-800 dark:text-slate-100">Ghost Profile LinkedIn</span>
          <div className="flex flex-wrap items-center gap-3">
            <nav aria-label="Navegação principal" className="flex flex-wrap gap-1">
              {nav.map((item) => (
                <button
                  key={item.key}
                  onClick={() => setPage(item.key)}
                  aria-current={page === item.key ? "page" : undefined}
                  className={`rounded px-3 py-1.5 text-sm ${
                    page === item.key
                      ? "bg-slate-800 text-white dark:bg-slate-700"
                      : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Alternar tema"
              className="rounded border px-2 py-1 text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              {theme === "dark" ? "☀️" : "🌙"}
            </button>
            <button
              onClick={() => {
                void signOut();
                setUser(null);
                setPage("onboarding");
              }}
              aria-label="Terminar sessão"
              className="rounded border px-2 py-1 text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Sair
            </button>
          </div>
        </div>
        {workspace && (
          <div className="mx-auto max-w-page px-4 pb-2 text-xs text-slate-400 dark:text-slate-500">
            Conta: {workspace.name} · persona {workspace.persona} · sessão {user.email}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-page px-4 py-6">
        {page === "onboarding" && <OnboardingPage />}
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
      </main>
    </div>
  );
}
