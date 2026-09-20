import { useEffect, useRef, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import type { Workspace } from "@ghost/domain";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CreditCard,
  HardHat,
  Image,
  LayoutDashboard,
  Library,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Icon from "./Icon";
import { useAppStore, type Page } from "../lib/appState";
import { isConciergeAiConnected } from "../lib/conciergeEngine";

interface NavItem {
  key: Page;
  label: string;
  icon: LucideIcon;
  badge?: string;
  badgeColor?: "primary" | "accent" | "outline";
  pulse?: boolean;
  statusDot?: "success" | "primary" | "accent";
  usesAi?: boolean;
}

interface NavCategory {
  id: string;
  title: string;
  items: NavItem[];
}

export const NAV: NavCategory[] = [
  {
    id: "overview",
    title: "Visão Geral",
    items: [
      { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, statusDot: "success", pulse: true },
      { key: "progress", label: "Progresso", icon: TrendingUp },
    ],
  },
  {
    id: "content",
    title: "Conteúdo & Media",
    items: [
      { key: "calendar", label: "Calendário editorial", icon: CalendarDays, statusDot: "success", pulse: true },
      { key: "stories", label: "Banco de Histórias", icon: Library },
      { key: "architect", label: "The Architect", icon: HardHat, usesAi: true },
      // O Concierge reflete o redesenho com ícone e indicador de motor
      {
        key: "concierge",
        label: "Editorial Concierge",
        icon: Sparkles,
        statusDot: "primary",
      },
      { key: "media", label: "Biblioteca de Media", icon: Image },
    ],
  },
  {
    id: "network",
    title: "Rede & Growth",
    items: [
      // CRM-02: sem esta entrada a ContactsPage ficava inacessível — a rota
      // já existia no App.tsx mas nenhum elemento de UI a atribuía.
      { key: "contacts", label: "Contactos & Rede", icon: Users, statusDot: "primary" },
      { key: "leads", label: "Leads & CRM Social", icon: UserPlus, statusDot: "success", pulse: true },
      { key: "analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
];

/** Itens do submenu do perfil do utilizador (Conta & Governança) */
interface ProfileMenuItem {
  key: Page;
  label: string;
  icon: LucideIcon;
}

const PROFILE_MENU: ProfileMenuItem[] = [
  { key: "settings", label: "Definições de conta", icon: Settings },
  { key: "billing", label: "Planos & Upgrade", icon: CreditCard },
  { key: "admin", label: "Administração", icon: ShieldCheck },
];

interface SidebarProps {
  page: Page;
  onNavigate: (page: Page) => void;
  workspace: Workspace | null;
  userEmail: string;
  userName?: string;
  userAvatar?: string;
  userProvider?: "email" | "linkedin";
  ssi?: number | null;
  onSignOut: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({
  page,
  onNavigate,
  workspace,
  userEmail,
  userName,
  userAvatar,
  userProvider,
  ssi,
  onSignOut,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const isPlatformAdmin = useAppStore((s) => s.isPlatformAdmin);
  const isConciergeConnected = isConciergeAiConnected(user);

  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV.map((cat) => [cat.id, true])),
  );

  // Estado do dropdown do perfil do utilizador
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // Confirmação de logout
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  // Fechar dropdown ao clicar fora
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

  // Fechar dropdown ao premir Escape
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
    // Não faz logout imediato — abre confirmação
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
      aria-label="Navegação Global Ghost Profile"
      className={`fixed inset-y-0 left-0 z-50 lg:static h-screen flex flex-col justify-between shrink-0 bg-surface-container-lowest border-r border-outline-variant select-none transition-transform lg:transition-all duration-300 ${
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"
      } ${collapsed ? "lg:w-[68px] w-64" : "w-64"}`}
    >
      {/* Top Section: Brand + Acordeões de Navegação */}
      <div className="flex flex-col h-[calc(100vh-148px)]">
        {/* Brand & Collapse Trigger Header */}
        <div className="p-4 pb-3 border-b border-surface-container flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Monograma GP Shield — clicável → Dashboard */}
            <button
              type="button"
              onClick={() => { onNavigate("dashboard"); onCloseMobile?.(); }}
              aria-label="Ir para o Dashboard"
              title="Dashboard"
              className="w-9 h-9 rounded-xl bg-secondary-container/60 border border-primary-container/40 flex items-center justify-center shadow-[0_0_16px_rgba(204,120,92,0.18)] shrink-0 hover:bg-secondary-container/90 hover:border-primary/40 transition-all duration-150 cursor-pointer"
            >
              <span className="font-serif font-bold text-primary text-base tracking-tight">GP</span>
            </button>
            {(!collapsed || mobileOpen) && (
              <button
                type="button"
                onClick={() => { onNavigate("dashboard"); onCloseMobile?.(); }}
                aria-label="Ir para o Dashboard"
                className="flex flex-col min-w-0 text-left hover:opacity-80 transition-opacity cursor-pointer"
              >
                <span className="font-serif font-bold text-primary tracking-tight text-base leading-tight truncate">
                  Ghost Profile
                </span>
                <span className="font-mono text-outline uppercase tracking-widest text-[10px]">
                  Executive OS
                </span>
              </button>
            )}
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

        {/* Scrollable Navigation Items */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs">
          {NAV.map((cat) => {
            const isOpen = open[cat.id] ?? true;
            return (
              <div key={cat.id} className="space-y-1">
                {!collapsed && (
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    className="flex w-full items-center justify-between px-2 py-1 text-outline cursor-pointer hover:text-on-surface transition-colors"
                  >
                    <span className="font-mono text-[10px] uppercase tracking-widest text-outline">
                      {cat.title}
                    </span>
                    <Icon icon={isOpen ? ChevronDown : ChevronRight} size={13} />
                  </button>
                )}

                {isOpen && (
                  <div className="flex flex-col gap-0.5">
                    {cat.items.map((item) => {
                      const isActive = page === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            onNavigate(item.key);
                            onCloseMobile?.();
                          }}
                          aria-current={isActive ? "page" : undefined}
                          title={item.label}
                          className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-150 cursor-pointer min-h-[44px] ${
                            collapsed ? "justify-center px-0 w-10 mx-auto" : "w-full"
                          } ${
                            isActive
                              ? "bg-secondary-container/40 text-primary font-medium border border-primary/20 shadow-[0_0_12px_rgba(204,120,92,0.1)]"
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
                                {item.usesAi ? (
                                  <span className="text-accent flex items-center justify-center" title="Assistência por IA">
                                    <Sparkles size={14} />
                                  </span>
                                ) : item.statusDot === "success" ? (
                                  <span className="flex items-center justify-center p-0.5">
                                    <span
                                      className={`w-2 h-2 rounded-full bg-success ${item.pulse ? "animate-pulse" : ""}`}
                                      title="Online / Atualizado"
                                    />
                                  </span>
                                ) : item.statusDot === "primary" ? (
                                  <span className="flex items-center justify-center pr-0.5">
                                    <span
                                      className={`w-2 h-2 rounded-full ${isActive ? "bg-primary" : "bg-primary/50"}`}
                                      title={isConciergeConnected ? "Motor IA Conectado" : "Editorial Concierge"}
                                    />
                                  </span>
                                ) : null}

                                {(() => {
                                  let badgeText = item.badge;
                                  let badgeColor = item.badgeColor;

                                  if (item.key === "analytics" && ssi) {
                                    badgeText = `SSI ${ssi}`;
                                    badgeColor = "accent";
                                  }

                                  if (!badgeText) return null;
                                  return (
                                    <span
                                      className={`px-1.5 py-0.2 rounded font-mono text-[9px] uppercase tracking-wider font-semibold ${
                                        badgeColor === "primary"
                                          ? "bg-secondary-container text-primary border border-primary/30"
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

      {/* Footer Anchor: Executive Identity & Session */}
      <div className="p-3 border-t border-surface-container bg-surface-container-lowest/80 backdrop-blur-sm">

        {/* Profile Card — clicável → abre dropdown de conta & governança */}
        <div ref={profileMenuRef} className="relative">
          {/* Dropdown do perfil */}
          {profileMenuOpen && (
            <div
              className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-outline-variant/60 bg-surface-container shadow-2xl overflow-hidden z-50"
              role="menu"
              aria-label="Menu do perfil"
            >
              {/* Cabeçalho do dropdown */}
              <div className="px-3 py-2.5 border-b border-outline-variant/40 bg-surface-container-low">
                <p className="font-sans text-xs font-semibold text-on-surface truncate">
                  {userName || userEmail.split("@")[0]}
                </p>
                <p className="font-mono text-[10px] text-outline truncate">{userEmail}</p>
              </div>

              {/* Itens de conta & governança */}
              {PROFILE_MENU.filter((m) => m.key !== "admin" || isPlatformAdmin).map((menuItem) => (
                <button
                  key={menuItem.key}
                  type="button"
                  role="menuitem"
                  onClick={() => handleProfileNavigate(menuItem.key)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-sans transition-colors duration-100 ${
                    page === menuItem.key
                      ? "bg-secondary-container/30 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                  }`}
                >
                  <Icon icon={menuItem.icon} size={15} className="shrink-0 text-outline" />
                  <span>{menuItem.label}</span>
                </button>
              ))}

              {/* Divider + Sair */}
              <div className="border-t border-outline-variant/40">
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleSignOutFromMenu}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-sans text-outline hover:text-error hover:bg-error/5 transition-colors duration-100"
                >
                  <Icon icon={LogOut} size={15} className="shrink-0" />
                  <span>Terminar sessão</span>
                </button>
              </div>
            </div>
          )}

          {/* Profile card trigger — versão expandida */}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setProfileMenuOpen((o) => !o)}
              aria-label="Abrir menu do perfil"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              className={`w-full p-2.5 rounded-xl border transition-all duration-150 flex items-center justify-between ${
                profileMenuOpen
                  ? "bg-surface-container border-primary/30 shadow-[0_0_12px_rgba(204,120,92,0.12)]"
                  : "bg-surface-container-low border-outline-variant/60 hover:border-outline hover:bg-surface-container"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative shrink-0">
                  {userAvatar ? (
                    <img
                      src={userAvatar}
                      alt={userName ?? userEmail}
                      className="w-8 h-8 rounded-full object-cover border border-outline-variant"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center text-primary font-serif font-bold text-xs">
                      {(userName || userEmail).slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-success border-2 border-surface-container-low rounded-full"
                    title="Sessão Ativa"
                  />
                </div>

                <div className="flex flex-col min-w-0 text-left">
                  <div className="flex items-center gap-1">
                    <span className="font-sans text-xs font-semibold text-on-surface truncate">
                      {userName || userEmail.split("@")[0]}
                    </span>
                    {userProvider === "linkedin" && (
                      <span className="px-1 rounded bg-[#0077b5]/20 text-[#70b5f9] text-[9px] font-mono font-bold leading-none py-0.5">
                        in
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px] text-outline truncate">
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

          {/* Profile card trigger — versão colapsada (só avatar) */}
          {collapsed && (
            <button
              type="button"
              onClick={() => setProfileMenuOpen((o) => !o)}
              aria-label="Abrir menu do perfil"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              className="mx-auto flex items-center justify-center w-10 h-10 rounded-full border border-outline-variant hover:border-primary/40 transition-colors"
            >
              {userAvatar ? (
                <img
                  src={userAvatar}
                  alt={userName ?? userEmail}
                  className="w-8 h-8 rounded-full object-cover"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-surface-container-high flex items-center justify-center text-primary font-serif font-bold text-xs">
                  {(userName || userEmail).slice(0, 2).toUpperCase()}
                </div>
              )}
            </button>
          )}
        </div>

        {/* Workspace identity (só quando expandido) */}
        {!collapsed && workspace && (
          <div className="mt-2 px-1 flex items-center gap-1.5 font-mono text-[10px] truncate">
            <span className="text-outline truncate">{workspace.name}</span>
            <span className="text-outline-variant">·</span>
            <span className="text-primary font-bold">{workspace.persona}</span>
          </div>
        )}
      </div>
    </aside>
    </>
  );
}
