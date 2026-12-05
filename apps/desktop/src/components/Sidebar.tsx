import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import NotificationBell from "./NotificationBell";
import { CAREER_LEVEL_LABELS, type PersonaType, type Workspace } from "@ghost/domain";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CreditCard,
  Database,
  FileText,
  HardHat,
  HelpCircle,
  Image,
  LayoutDashboard,
  Library,
  ListChecks,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenSquare,
  Plus,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Icon from "./Icon";
import BrandMark from "./BrandMark";
import { useAppStore, type Page, type UserWorkspaceOption } from "../lib/appState";
import { ROTULOS_ROTAS, ROTULO_UPLOAD_MEDIA } from "../lib/copy";
import { getStoredTheme, setTheme, type ThemePreference } from "../lib/theme";
import { useBackgroundTasksStore } from "../stores/backgroundTasks";

interface NavItem {
  key: Page;
  label: string;
  ariaLabel?: string;
  icon: LucideIcon;
  badge?: string;
  badgeColor?: "primary" | "accent" | "outline";
  usesAi?: boolean;
}

interface NavCategory {
  id: string;
  title: string;
  items: NavItem[];
}

export function canonicalNavKey(page: Page): Page {
  if (page === "contacts" || page === "leads") return "network";
  if (page === "analytics" || page === "progress") return "performance";
  if (page === "stories" || page === "media") return "vault";
  return page;
}

export const NAV: NavCategory[] = [
  {
    id: "overview",
    title: "Visão Geral",
    items: [
      { key: "dashboard", label: ROTULOS_ROTAS.dashboard ?? "Mesa Editorial", icon: LayoutDashboard },
      { key: "performance", label: ROTULOS_ROTAS.performance ?? "Analítica & Progresso", icon: TrendingUp },
    ],
  },
  {
    id: "content",
    title: "Conteúdo & Media",
    items: [
      {
        key: "composer",
        label: ROTULOS_ROTAS.composer ?? "Compositor",
        ariaLabel: `${ROTULOS_ROTAS.composer ?? "Compositor"} Multi-Canal`,
        icon: PenSquare,
      },
      { key: "queue", label: ROTULOS_ROTAS.queue ?? "Fila de Publicação", icon: ListChecks },
      { key: "calendar", label: ROTULOS_ROTAS.calendar ?? "Calendário", icon: CalendarDays },
      { key: "vault", label: ROTULOS_ROTAS.vault ?? "Acervo Editorial", icon: Library },
      { key: "architect", label: ROTULOS_ROTAS.architect ?? "Arquiteto Editorial", icon: HardHat, usesAi: true },
      {
        key: "concierge",
        label: ROTULOS_ROTAS.concierge ?? "Modo Concierge",
        icon: Sparkles,
      },
    ],
  },
  {
    id: "network",
    title: "Rede & Crescimento",
    items: [
      { key: "network", label: ROTULOS_ROTAS.network ?? "Rede & Pipeline", icon: Users },
    ],
  },
];

interface ProfileMenuItem {
  key: Page;
  label: string;
  icon: LucideIcon;
}

const PROFILE_MENU: ProfileMenuItem[] = [
  { key: "billing", label: ROTULOS_ROTAS.billing ?? "Planos & Subscrição", icon: CreditCard },
  { key: "admin", label: ROTULOS_ROTAS.admin ?? "Administração", icon: ShieldCheck },
  { key: "suporte", label: ROTULOS_ROTAS.suporte ?? "Ajuda & Suporte", icon: HelpCircle },
  { key: "privacidade", label: ROTULOS_ROTAS.privacidade ?? "Privacidade", icon: Shield },
];

interface SidebarProps {
  page: Page;
  onNavigate: (page: Page) => void;
  workspace: Workspace | null;
  availableWorkspaces?: UserWorkspaceOption[];
  onSwitchWorkspace?: (workspaceId: string) => void | Promise<void>;
  onCreateWorkspace?: (name: string, persona: PersonaType) => void | Promise<void>;
  userEmail: string;
  userName?: string;
  userAvatar?: string;
  userProvider?: "email" | "linkedin";
  ssi?: number | null;
  badges?: Partial<Record<Page, number>>;
  onSignOut: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

function initialsOf(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || value.slice(0, 2).toUpperCase() || "?";
}

export default function Sidebar({
  page,
  onNavigate,
  workspace,
  availableWorkspaces: availableWorkspacesProp,
  onSwitchWorkspace,
  onCreateWorkspace,
  userEmail,
  userName,
  userAvatar,
  userProvider,
  ssi,
  badges,
  onSignOut,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const linkedInStatus = useAppStore((s) => s.linkedInStatus);
  const lastSync = useAppStore((s) => s.lastSync);
  const bgUploads = useBackgroundTasksStore((s) => s.uploads);
  const bgAiTasks = useBackgroundTasksStore((s) => s.aiTasks);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const storeAvailableWorkspaces = useAppStore((s) => s.availableWorkspaces);
  const workspaceOptions: UserWorkspaceOption[] = (() => {
    const base = availableWorkspacesProp ?? storeAvailableWorkspaces;
    if (base.length > 0) {
      if (workspace && !base.some((w) => w.workspace.id === workspace.id)) {
        return [{ workspace, role: currentUserRole ?? "owner", welcomedAt: null }, ...base];
      }
      return base;
    }
    return workspace ? [{ workspace, role: currentUserRole ?? "owner", welcomedAt: null }] : [];
  })();

  const [collapsed, setCollapsed] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [themePref, setThemePref] = useState<ThemePreference>(() => getStoredTheme());
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [newWsPersona, setNewWsPersona] = useState<PersonaType>("P2");
  const wsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarError(false);
  }, [userAvatar]);
  useEffect(() => {
    if (!wsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wsMenuRef.current && !wsMenuRef.current.contains(e.target as Node)) {
        setWsMenuOpen(false);
        setCreatingWs(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setWsMenuOpen(false);
        setCreatingWs(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [wsMenuOpen]);
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV.map((cat) => [cat.id, true])),
  );

  const handleSelectTheme = (next: ThemePreference) => {
    setTheme(next);
    setThemePref(next);
  };

  const handleCycleTheme = () => {
    const order: ThemePreference[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(themePref) + 1) % order.length] ?? "light";
    handleSelectTheme(next);
  };

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [bgTasksOpen, setBgTasksOpen] = useState(false);
  const bgTasksRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const mobilePrevFocusRef = useRef<HTMLElement | null>(null);

  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    mobilePrevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const asideEl = asideRef.current;
    const focusTimer = window.setTimeout(() => {
      if (!asideEl) return;
      const focusables = Array.from(
        asideEl.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      );
      (focusables[0] ?? asideEl).focus();
    }, 0);

    const handleDrawerKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseMobile?.();
        return;
      }
      if (e.key !== "Tab" || !asideEl) return;
      const focusables = Array.from(
        asideEl.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      );
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !asideEl.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !asideEl.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleDrawerKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleDrawerKeyDown);
      const prev = mobilePrevFocusRef.current;
      mobilePrevFocusRef.current = null;
      if (prev && prev.isConnected) prev.focus();
    };
  }, [mobileOpen, onCloseMobile]);

  useEffect(() => {
    if (!bgTasksOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (bgTasksRef.current && !bgTasksRef.current.contains(e.target as Node)) {
        setBgTasksOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBgTasksOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [bgTasksOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [profileMenuOpen]);

  const toggleCategory = (id: string) =>
    setOpen((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));

  const handleProfileNavigate = (target: Page) => {
    setProfileMenuOpen(false);
    onNavigate(target);
    onCloseMobile?.();
  };

  const handleSignOutFromMenu = () => {
    setProfileMenuOpen(false);
    setLogoutConfirmOpen(true);
  };

  const handleConfirmSignOut = () => {
    setLogoutConfirmOpen(false);
    onSignOut();
  };

  return (
    <>
      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Terminar sessão?"
        description="Vais sair do Ghost Profile. O teu progresso está guardado na cloud e podes voltar a entrar quando quiseres."
        variant="logout"
        confirmLabel="Sim, sair"
        cancelLabel="Ficar"
        onConfirm={handleConfirmSignOut}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
      <aside
        ref={asideRef}
        tabIndex={-1}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label="Navegação Global Ghost Profile"
        className={`fixed inset-y-0 left-0 z-50 lg:static h-dvh flex flex-col justify-between shrink-0 bg-surface-container-lowest border-r border-outline-variant select-none transition-transform lg:transition-all duration-300 ${mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"
          } ${collapsed ? "lg:w-[68px] w-64" : "w-64"}`}
      >
        <div className="flex flex-col flex-1 min-h-0">
          <div className="p-4 pb-3 border-b border-outline-variant flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => { onNavigate("dashboard"); onCloseMobile?.(); }}
                aria-label="Ir para o Dashboard"
                title="Dashboard"
                className="flex items-center text-left hover:opacity-90 transition-opacity cursor-pointer min-w-0"
              >
                <BrandMark
                  showWordmark={!collapsed || mobileOpen}
                  subtitle="Sistema Editorial"
                />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCollapsed((c) => !c)}
                aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
                className="hidden lg:flex p-1.5 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors relative group shrink-0 min-w-[36px] min-h-[36px] items-center justify-center"
                title={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
              >
                <Icon icon={collapsed ? PanelLeftOpen : PanelLeftClose} size={18} />
              </button>
              {onCloseMobile && (
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Fechar barra lateral"
                  className="lg:hidden p-2 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  <Icon icon={X} size={20} />
                </button>
              )}
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs">
            {NAV.map((cat) => {
              const isOpen = open[cat.id] ?? true;
              return (
                <div key={cat.id} className="space-y-1">
                  {!collapsed && (
                    <button
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      aria-expanded={isOpen}
                      aria-controls={`sidebar-group-${cat.id}`}
                      className="flex min-h-[44px] sm:min-h-[36px] w-full items-center justify-between px-2 py-1 text-outline cursor-pointer hover:text-on-surface transition-colors"
                    >
                      <span className="font-mono text-xs uppercase tracking-wider text-outline">
                        {cat.title}
                      </span>
                      <Icon icon={isOpen ? ChevronDown : ChevronRight} size={13} />
                    </button>
                  )}

                  {isOpen && (
                    <div id={`sidebar-group-${cat.id}`} className="flex flex-col gap-0.5">
                      {cat.items.map((item) => {
                        const isActive = canonicalNavKey(page) === item.key;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                              onNavigate(item.key);
                              onCloseMobile?.();
                            }}
                            aria-label={item.ariaLabel}
                            aria-current={isActive ? "page" : undefined}
                            title={item.ariaLabel ?? item.label}
                            className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors duration-150 cursor-pointer min-h-[44px] sm:min-h-[40px] ${collapsed ? "justify-center px-0 w-10 mx-auto" : "w-full"
                              } ${isActive
                                ? "bg-surface-container text-primary font-medium border border-primary/25"
                                : "text-on-surface-variant font-normal hover:bg-surface-container-high hover:text-on-surface"
                              }`}
                          >
                            <Icon
                              icon={item.icon}
                              size={18}
                              className={isActive ? "text-primary shrink-0" : "text-outline shrink-0"}
                            />
                            {!collapsed && (
                              <div className="flex items-center justify-between flex-1 min-w-0">
                                <span className="truncate text-xs font-sans text-left font-medium">
                                  {item.label}
                                </span>

                                <div className="flex items-center gap-1.5 ml-2 shrink-0">
                                  {item.usesAi && (
                                    <span className="text-accent flex items-center justify-center" title="Assistência por IA">
                                      <Sparkles size={14} />
                                    </span>
                                  )}

                                  {(() => {
                                    let badgeText = item.badge;
                                    let badgeColor = item.badgeColor;

                                    if (item.key === "performance" && ssi) {
                                      badgeText = `SSI ${ssi}`;
                                      badgeColor = "accent";
                                    } else {
                                      const liveCount = badges?.[item.key] ?? 0;
                                      if (liveCount > 0) {
                                        badgeText = String(liveCount);
                                        badgeColor = item.key === "queue" ? "primary" : "outline";
                                      }
                                    }

                                    if (!badgeText) return null;
                                    return (
                                      <span
                                        className={`px-1.5 py-0.5 rounded font-mono text-xs uppercase tracking-wider font-semibold ${badgeColor === "primary"
                                          ? "bg-surface-container-high text-primary border border-primary/30"
                                          : badgeColor === "accent"
                                            ? "bg-accent/15 text-accent border border-accent/30"
                                            : "bg-surface-container-high text-outline border border-outline-variant/50"
                                          }`}
                                      >
                                        {badgeText}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="p-2.5 border-t border-outline-variant bg-surface-container-lowest space-y-2">
          {(() => {
            if (!workspace) return null;
            const wsUploads = Object.values(bgUploads).filter(
              (u) =>
                u.workspaceId === workspace.id &&
                (u.status === "uploading" ||
                  u.status === "probing" ||
                  u.status === "paused" ||
                  u.status === "error"),
            );
            const wsUploadsActive = wsUploads.filter(
              (u) => u.status === "uploading" || u.status === "probing",
            );
            const wsUploadsPaused = wsUploads.filter((u) => u.status === "paused");
            const wsUploadsError = wsUploads.filter((u) => u.status === "error");
            const wsAiRunning = Object.values(bgAiTasks).filter(
              (t) => t.workspaceId === workspace.id && t.status === "running",
            );
            const wsAiReady = Object.values(bgAiTasks).filter(
              (t) =>
                t.workspaceId === workspace.id &&
                t.status === "done" &&
                !t.consumed &&
                t.targetPage !== page,
            );
            const wsAiError = Object.values(bgAiTasks).filter(
              (t) => t.workspaceId === workspace.id && t.status === "error" && !t.consumed,
            );
            const syncFailed = Boolean(lastSync && lastSync.failed > 0);

            const hasUploads = wsUploads.length > 0;
            const hasAi = wsAiRunning.length > 0 || wsAiReady.length > 0 || wsAiError.length > 0;
            const activeCategories = [hasUploads, hasAi, syncFailed].filter(Boolean).length;

            if (activeCategories === 0) {
              return null;
            }

            const avgPct =
              wsUploadsActive.length > 0
                ? Math.round(
                    wsUploadsActive.reduce((acc, u) => acc + u.progress, 0) / wsUploadsActive.length,
                  )
                : 0;
            const hasAttention =
              wsUploadsError.length > 0 || wsAiError.length > 0 || syncFailed;
            const hasWarning = wsUploadsPaused.length > 0;

            const pillToneClass = hasAttention
              ? "border-warning/40 bg-warning/10 text-on-surface hover:bg-warning/15"
              : hasWarning
                ? "border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-high"
                : wsAiReady.length > 0 && !hasUploads && wsAiRunning.length === 0
                  ? "border-success/35 bg-success/10 text-success hover:bg-success/15"
                  : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10";

            const summaryLabel = (() => {
              if (activeCategories > 1) {
                const parts: string[] = [];
                if (hasUploads) parts.push(`${wsUploads.length} media`);
                if (hasAi) parts.push(`${wsAiRunning.length + wsAiReady.length + wsAiError.length} IA`);
                if (syncFailed) parts.push(`Sync (${lastSync?.failed})`);
                return parts.join(" · ");
              }
              if (hasUploads) {
                if (wsUploadsError.length > 0 && wsUploadsActive.length === 0) {
                  return `Erro ao enviar media (${wsUploadsError.length})`;
                }
                if (wsUploadsPaused.length > 0 && wsUploadsActive.length === 0) {
                  return `Envio em pausa (${wsUploadsPaused.length})`;
                }
                return `${ROTULO_UPLOAD_MEDIA} (${wsUploads.length})`;
              }
              if (wsAiRunning.length > 0) return `${wsAiRunning[0]!.label}…`;
              if (wsAiError.length > 0) return `Erro na IA (${wsAiError.length})`;
              if (wsAiReady.length > 0) return "IA pronta · Ver";
              return "Sync pendente";
            })();

            const summaryTrailing = (() => {
              if (activeCategories > 1) return `${activeCategories}`;
              if (wsUploadsActive.length > 0) return `${avgPct}%`;
              if (syncFailed) return `${lastSync?.failed}`;
              return null;
            })();

            const PillIcon =
              hasAttention
                ? AlertTriangle
                : hasUploads
                  ? UploadCloud
                  : wsAiRunning.length > 0
                    ? Loader2
                    : Sparkles;

            return (
              <div ref={bgTasksRef} className="relative">
                {bgTasksOpen && (
                  <div
                    role="region"
                    aria-label="Tarefas em segundo plano"
                    data-testid="sidebar-background-popover"
                    className={`absolute z-50 rounded-md border border-outline-variant bg-surface-container shadow-md p-2 space-y-1.5 ${
                      collapsed
                        ? "left-full bottom-0 ml-2 w-64"
                        : "bottom-full left-0 right-0 mb-2"
                    }`}
                  >
                    <p className="px-1.5 pt-0.5 font-mono text-xs uppercase tracking-wider text-outline">
                      Estado em segundo plano
                    </p>

                    {hasUploads && (
                      <button
                        type="button"
                        onClick={() => {
                          setBgTasksOpen(false);
                          onNavigate("composer");
                          onCloseMobile?.();
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm text-left text-xs hover:bg-surface-container-high transition-colors min-h-[44px] sm:min-h-[36px]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface truncate">
                            {ROTULO_UPLOAD_MEDIA} ({wsUploads.length})
                          </p>
                          <p className="text-xs text-on-surface-variant truncate">
                            {[
                              wsUploadsActive.length > 0
                                ? `${wsUploadsActive.length} em curso (${avgPct}%)`
                                : null,
                              wsUploadsPaused.length > 0
                                ? `${wsUploadsPaused.length} em pausa`
                                : null,
                              wsUploadsError.length > 0
                                ? `${wsUploadsError.length} com erro`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <Icon icon={UploadCloud} size={14} className="shrink-0 text-primary" />
                      </button>
                    )}

                    {hasAi && (
                      <button
                        type="button"
                        onClick={() => {
                          const target =
                            wsAiRunning[0]?.targetPage ??
                            wsAiReady[0]?.targetPage ??
                            wsAiError[0]?.targetPage ??
                            "architect";
                          setBgTasksOpen(false);
                          onNavigate(target);
                          onCloseMobile?.();
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm text-left text-xs hover:bg-surface-container-high transition-colors min-h-[44px] sm:min-h-[36px]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface truncate">
                            IA ({wsAiRunning.length + wsAiReady.length + wsAiError.length})
                          </p>
                          <p className="text-xs text-on-surface-variant truncate">
                            {[
                              wsAiRunning.length > 0
                                ? `${wsAiRunning.length} a correr`
                                : null,
                              wsAiReady.length > 0
                                ? `${wsAiReady.length} pronta para rever`
                                : null,
                              wsAiError.length > 0
                                ? `${wsAiError.length} com falha`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <Icon
                          icon={
                            wsAiError.length > 0
                              ? AlertTriangle
                              : wsAiRunning.length > 0
                                ? Loader2
                                : Sparkles
                          }
                          size={14}
                          className={`shrink-0 ${
                            wsAiError.length > 0 ? "text-warning" : "text-primary"
                          } ${wsAiRunning.length > 0 ? "animate-spin" : ""}`}
                        />
                      </button>
                    )}

                    {syncFailed && (
                      <button
                        type="button"
                        onClick={() => {
                          setBgTasksOpen(false);
                          onNavigate("queue");
                          onCloseMobile?.();
                        }}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm text-left text-xs hover:bg-surface-container-high transition-colors min-h-[44px] sm:min-h-[36px]"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface truncate">
                            Sync pendente ({lastSync?.failed})
                          </p>
                          <p className="text-xs text-on-surface-variant truncate">
                            {lastSync?.error || "Alterações por sincronizar na fila"}
                          </p>
                        </div>
                        <Icon icon={AlertTriangle} size={14} className="shrink-0 text-warning" />
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  data-testid="sidebar-background-pill"
                  aria-expanded={bgTasksOpen}
                  aria-haspopup="true"
                  onClick={() => setBgTasksOpen((v) => !v)}
                  title={summaryLabel}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors min-h-[44px] sm:min-h-[36px] ${pillToneClass} ${
                    collapsed ? "justify-center w-10 mx-auto px-0" : "w-full justify-between"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Icon
                      icon={PillIcon}
                      size={14}
                      className={`shrink-0 ${
                        hasAttention ? "text-warning" : ""
                      } ${!hasAttention && wsAiRunning.length > 0 && !hasUploads ? "animate-spin" : ""}`}
                    />
                    {!collapsed && <span className="truncate font-medium">{summaryLabel}</span>}
                  </span>
                  {!collapsed && summaryTrailing && (
                    <span className="font-mono text-xs tabular-nums font-semibold shrink-0">
                      {summaryTrailing}
                    </span>
                  )}
                </button>
              </div>
            );
          })()}

          <button
            type="button"
            onClick={() => {
              onNavigate("settings");
              onCloseMobile?.();
            }}
            aria-current={page === "settings" ? "page" : undefined}
            title={ROTULOS_ROTAS.settings ?? "Definições"}
            className={`flex items-center gap-3 px-3 py-1.5 rounded-md transition-colors duration-150 cursor-pointer min-h-[44px] sm:min-h-[36px] ${
              collapsed ? "justify-center px-0 w-10 mx-auto" : "w-full"
            } ${
              page === "settings"
                ? "bg-surface-container text-primary font-medium border border-primary/25"
                : "text-on-surface-variant font-normal hover:bg-surface-container-high hover:text-on-surface"
            }`}
          >
            <Icon
              icon={Settings}
              size={17}
              className={page === "settings" ? "text-primary shrink-0" : "text-outline shrink-0"}
            />
            {!collapsed && (
              <span className="truncate text-xs font-sans text-left font-medium">
                {ROTULOS_ROTAS.settings ?? "Definições"}
              </span>
            )}
          </button>

          <div ref={profileMenuRef} className="relative">
            {profileMenuOpen && (
              <div
                className={`absolute z-50 rounded-md border border-outline-variant bg-surface-container shadow-md overflow-hidden ${
                  collapsed
                    ? "left-full bottom-0 ml-2 w-56"
                    : "bottom-full left-0 right-0 mb-2"
                }`}
                role="menu"
                aria-label="Menu do perfil"
              >
                <div className="px-3 py-2.5 border-b border-outline-variant/60 bg-surface-container-low">
                  <p className="font-sans text-xs font-semibold text-on-surface truncate">
                    {userName || userEmail.split("@")[0]}
                  </p>
                  <p className="font-mono text-xs text-outline truncate">{userEmail}</p>
                </div>

                {PROFILE_MENU.filter((m) => m.key !== "admin" || isPlatformAdmin).map((menuItem) => {
                  const showDividerBefore = menuItem.key === "suporte";
                  const isLegalActive =
                    menuItem.key === "privacidade" &&
                    (page === "termos" || page === "privacidade" || page === "tratamento");
                  const isActiveItem = page === menuItem.key || isLegalActive;
                  return (
                    <div key={menuItem.key} className={showDividerBefore ? "border-t border-outline-variant/60" : undefined}>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleProfileNavigate(menuItem.key)}
                        className={`w-full min-h-[44px] sm:min-h-[36px] flex items-center gap-2.5 px-3 py-2 text-xs font-sans transition-colors duration-100 ${isActiveItem
                          ? "bg-surface-container-high text-primary font-medium"
                          : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                          }`}
                      >
                        <Icon icon={menuItem.icon} size={15} className="shrink-0 text-outline" />
                        <span>{menuItem.label}</span>
                      </button>
                    </div>
                  );
                })}

                <div className="border-t border-outline-variant/60">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleSignOutFromMenu}
                    className="w-full min-h-[44px] sm:min-h-[36px] flex items-center gap-2.5 px-3 py-2 text-xs font-sans text-outline hover:text-error hover:bg-error/5 transition-colors duration-100"
                  >
                    <Icon icon={LogOut} size={15} className="shrink-0" />
                    <span>Terminar sessão</span>
                  </button>
                </div>
              </div>
            )}

            {!collapsed && (
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                aria-label="Abrir menu do perfil"
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className={`w-full p-2.5 rounded-md border transition-colors duration-150 flex items-center justify-between ${profileMenuOpen
                  ? "bg-surface-container border-primary/40"
                  : "bg-surface-container-low border-outline-variant hover:border-outline hover:bg-surface-container"
                  }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative shrink-0">
                    {userAvatar && !avatarError ? (
                      <img
                        src={userAvatar}
                        alt={userName ?? userEmail}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarError(true)}
                        className="w-8 h-8 rounded-full object-cover border border-outline-variant"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary font-serif font-bold text-xs">
                        {initialsOf(userName || userEmail)}
                      </div>
                    )}
                    {linkedInStatus === "connected" ? (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-success border-2 border-surface-container-low rounded-full"
                        title="LinkedIn ligado"
                      >
                        <span className="sr-only">LinkedIn ligado</span>
                      </span>
                    ) : linkedInStatus === "expired" ? (
                      <span
                        className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-warning border-2 border-surface-container-low rounded-full"
                        title="Ligação LinkedIn expirada — clica em Definições para reconectar"
                      >
                        <span className="sr-only">Ligação LinkedIn expirada</span>
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-col min-w-0 text-left">
                    <div className="flex items-center gap-1">
                      <span className="font-sans text-xs font-semibold text-on-surface truncate">
                        {userName || userEmail.split("@")[0]}
                      </span>
                      {userProvider === "linkedin" && (
                        <span className="px-1 rounded bg-primary/10 text-primary text-xs font-mono font-semibold leading-none py-0.5">
                          in
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-xs text-outline truncate">
                      {userEmail}
                    </span>
                  </div>
                </div>

                <Icon
                  icon={ChevronDown}
                  size={14}
                  className={`shrink-0 text-outline transition-transform duration-200 ${profileMenuOpen ? "rotate-180" : ""}`}
                />
              </button>
            )}

            {collapsed && (
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                aria-label="Abrir menu do perfil"
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className="mx-auto flex items-center justify-center w-10 h-10 rounded-full border border-outline-variant hover:border-primary/40 transition-colors"
              >
                {userAvatar && !avatarError ? (
                  <img
                    src={userAvatar}
                    alt={userName ?? userEmail}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-8 h-8 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-surface-container-high flex items-center justify-center text-primary font-serif font-bold text-xs">
                    {initialsOf(userName || userEmail)}
                  </div>
                )}
              </button>
            )}
          </div>

          {collapsed ? (
            <div ref={wsMenuRef} className="relative mt-2 flex flex-col items-center gap-1.5">
              {wsMenuOpen && workspace && (
                <div
                  role="menu"
                  aria-label="Workspaces disponíveis"
                  data-testid="workspace-switcher-menu"
                  className="absolute bottom-0 left-full ml-2 w-64 rounded-md border border-outline-variant bg-surface-container shadow-lg p-2 space-y-2 z-50"
                >
                  <p className="px-1.5 pt-0.5 font-mono text-xs uppercase tracking-wider text-outline">
                    Espaços de Trabalho ({workspaceOptions.length})
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {workspaceOptions.map((item) => {
                      const isActiveWs = item.workspace.id === workspace.id;
                      const rolePt =
                        item.role === "owner"
                          ? "Proprietário"
                          : item.role === "admin"
                            ? "Administrador"
                            : "Membro";
                      return (
                        <button
                          key={item.workspace.id}
                          type="button"
                          role="menuitem"
                          data-testid={`workspace-option-${item.workspace.id}`}
                          onClick={() => {
                            setWsMenuOpen(false);
                            setCreatingWs(false);
                            if (!isActiveWs) {
                              void onSwitchWorkspace?.(item.workspace.id);
                            }
                          }}
                          className={`w-full min-h-[44px] sm:min-h-[36px] flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm text-left text-xs transition-colors ${
                            isActiveWs
                              ? "bg-primary/10 text-primary font-medium"
                              : "text-on-surface hover:bg-surface-container-high"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{item.workspace.name}</p>
                            <p className="text-xs text-on-surface-variant truncate">
                              {CAREER_LEVEL_LABELS[item.workspace.persona] ?? "Perfil editorial"} · {rolePt}
                            </p>
                          </div>
                          {isActiveWs && <Icon icon={Check} size={14} className="shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWsMenuOpen(false);
                      setCollapsed(false);
                    }}
                    className="w-full border-t border-outline-variant/60 pt-2 text-left px-2 py-1 text-xs font-medium text-primary hover:underline"
                  >
                    Expandir barra lateral
                  </button>
                </div>
              )}
              {workspace && (
                <button
                  type="button"
                  onClick={() => setWsMenuOpen((v) => !v)}
                  aria-expanded={wsMenuOpen}
                  aria-haspopup="menu"
                  aria-label={`Workspace ativo: ${workspace.name}. Trocar workspace`}
                  title={`Workspace ativo: ${workspace.name}`}
                  data-testid="collapsed-workspace-badge"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md border border-outline-variant bg-surface-container-low font-mono text-xs font-semibold text-primary hover:bg-surface-container-high transition-colors"
                >
                  {initialsOf(workspace.name)}
                </button>
              )}
              <NotificationBell />
              <button
                type="button"
                onClick={handleCycleTheme}
                aria-label={`Alterar tema (atual: ${themePref === "light" ? "Claro" : themePref === "dark" ? "Escuro" : "Sistema"})`}
                title={`Tema: ${themePref === "light" ? "Claro" : themePref === "dark" ? "Escuro" : "Sistema"}`}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center p-2 rounded-md border border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
              >
                <Icon icon={themePref === "light" ? Sun : themePref === "dark" ? Moon : Monitor} size={15} />
              </button>
            </div>
          ) : (
            <>
              <div ref={wsMenuRef} className="relative mt-1.5 flex items-center justify-between gap-2 min-w-0">
                {wsMenuOpen && workspace && (
                  <div
                    role="menu"
                    aria-label="Workspaces disponíveis"
                    data-testid="workspace-switcher-menu"
                    className="absolute bottom-full left-0 right-0 mb-2 rounded-md border border-outline-variant bg-surface-container shadow-lg p-2 space-y-2 z-50"
                  >
                    <p className="px-1.5 pt-0.5 font-mono text-xs uppercase tracking-wider text-outline">
                      Espaços de Trabalho ({workspaceOptions.length})
                    </p>
                    <div className="max-h-48 overflow-y-auto space-y-1">
                      {workspaceOptions.map((item) => {
                        const isActiveWs = item.workspace.id === workspace.id;
                        const rolePt =
                          item.role === "owner"
                            ? "Proprietário"
                            : item.role === "admin"
                              ? "Administrador"
                              : "Membro";
                        return (
                          <button
                            key={item.workspace.id}
                            type="button"
                            role="menuitem"
                            data-testid={`workspace-option-${item.workspace.id}`}
                            onClick={() => {
                              setWsMenuOpen(false);
                              setCreatingWs(false);
                              if (!isActiveWs) {
                                void onSwitchWorkspace?.(item.workspace.id);
                              }
                            }}
                            className={`w-full min-h-[44px] sm:min-h-[36px] flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm text-left text-xs transition-colors ${
                              isActiveWs
                                ? "bg-primary/10 text-primary font-medium"
                                : "text-on-surface hover:bg-surface-container-high"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">{item.workspace.name}</p>
                              <p className="text-xs text-on-surface-variant truncate">
                                {CAREER_LEVEL_LABELS[item.workspace.persona] ?? "Perfil editorial"} · {rolePt}
                              </p>
                            </div>
                            {isActiveWs && <Icon icon={Check} size={14} className="shrink-0 text-primary" />}
                          </button>
                        );
                      })}
                    </div>

                    {onCreateWorkspace && (
                      <div className="border-t border-outline-variant/60 pt-2">
                        {!creatingWs ? (
                          <button
                            type="button"
                            onClick={() => setCreatingWs(true)}
                            className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-sm text-xs font-medium text-primary hover:bg-surface-container-high transition-colors"
                          >
                            <Icon icon={Plus} size={14} />
                            <span>Novo workspace</span>
                          </button>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!newWsName.trim()) return;
                              const name = newWsName.trim();
                              const persona = newWsPersona;
                              setNewWsName("");
                              setCreatingWs(false);
                              setWsMenuOpen(false);
                              void onCreateWorkspace(name, persona);
                            }}
                            className="space-y-2 p-1"
                          >
                            <label htmlFor="new-ws-name" className="sr-only">
                              Nome do novo workspace
                            </label>
                            <input
                              id="new-ws-name"
                              type="text"
                              maxLength={80}
                              value={newWsName}
                              onChange={(e) => setNewWsName(e.target.value)}
                              placeholder="Ex.: Cliente Acme B2B"
                              className="h-8 w-full rounded border border-outline/40 bg-surface px-2 text-xs text-on-surface focus:border-primary"
                            />
                            <label htmlFor="new-ws-persona" className="sr-only">
                              Nível de carreira
                            </label>
                            <select
                              id="new-ws-persona"
                              value={newWsPersona}
                              onChange={(e) => setNewWsPersona(e.target.value as PersonaType)}
                              className="h-8 w-full rounded border border-outline/40 bg-surface px-2 text-xs text-on-surface focus:border-primary"
                            >
                              {Object.entries(CAREER_LEVEL_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setCreatingWs(false)}
                                className="px-2 py-1 text-xs text-on-surface-variant hover:text-on-surface"
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                disabled={!newWsName.trim()}
                                className="px-2.5 py-1 rounded bg-primary text-primary-foreground text-xs font-medium disabled:opacity-50"
                              >
                                Criar
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {workspace ? (
                  <button
                    type="button"
                    data-testid="workspace-switcher-trigger"
                    onClick={() => setWsMenuOpen((v) => !v)}
                    aria-expanded={wsMenuOpen}
                    aria-haspopup="menu"
                    title="Alternar ou criar workspace"
                    className="min-h-[44px] sm:min-h-[36px] px-1.5 py-1 -mx-1 rounded flex items-center gap-1.5 font-sans text-xs min-w-0 hover:bg-surface-container-high transition-colors text-left"
                  >
                    <span className="text-on-surface-variant truncate">
                      {workspace.name}
                    </span>
                    <span className="text-outline-variant shrink-0">·</span>
                    <span className="text-primary font-medium truncate">
                      {CAREER_LEVEL_LABELS[workspace.persona] ?? "Perfil editorial"}
                    </span>
                    <Icon icon={ChevronsUpDown} size={12} className="text-outline shrink-0" />
                  </button>
                ) : (
                  <div className="min-w-0" />
                )}
                <div className="shrink-0">
                  <NotificationBell />
                </div>
              </div>

              <div
                role="group"
                aria-label="Tema da interface"
                className="mt-1.5 grid w-full grid-cols-3 gap-0.5 rounded-md border border-outline-variant bg-surface-container-low p-0.5"
              >
                {(
                  [
                    { value: "light", label: "Claro", icon: Sun },
                    { value: "dark", label: "Escuro", icon: Moon },
                    { value: "system", label: "Sistema", icon: Monitor },
                  ] as const
                ).map((opt) => {
                  const selected = themePref === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectTheme(opt.value)}
                      aria-pressed={selected}
                      title={`Tema ${opt.label}`}
                      className={`flex min-h-[44px] sm:min-h-[32px] items-center justify-center gap-1 min-w-0 px-1 py-1 rounded-xs text-xs font-medium transition-colors truncate ${selected
                        ? "bg-surface-container text-on-surface border border-outline-variant"
                        : "text-on-surface-variant hover:text-on-surface border border-transparent"
                        }`}
                    >
                      <Icon icon={opt.icon} size={12} className="shrink-0" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
