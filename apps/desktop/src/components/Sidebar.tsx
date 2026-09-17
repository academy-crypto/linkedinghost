import { useState } from "react";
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
  X,
} from "lucide-react";
import Icon from "./Icon";
import { useAppStore, type Page } from "../lib/appState";
import { isConciergeAiConnected, CONCIERGE_AI_ENGINE_CONNECTED } from "../lib/conciergeEngine";

interface NavItem {
  key: Page;
  label: string;
  icon: LucideIcon;
  badge?: string;
  badgeColor?: "primary" | "tertiary" | "outline";
  pulse?: boolean;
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
      { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, badge: "Live", badgeColor: "primary" },
      { key: "progress", label: "Progresso", icon: TrendingUp, badge: "M3", badgeColor: "tertiary" },
    ],
  },
  {
    id: "content",
    title: "Conteúdo",
    items: [
      { key: "calendar", label: "Calendário editorial", icon: CalendarDays },
      { key: "stories", label: "Banco de Histórias", icon: Library },
      { key: "architect", label: "The Architect", icon: HardHat, badge: "IA", badgeColor: "outline" },
      // Bloco 6 (auditoria 09/15): o badge do Concierge reflete o estado real
      // do motor (fonte única em lib/conciergeEngine.ts), não "ON" pulsante
      // permanente. É "ON" + pulso só quando o ai-gateway estiver ligado
      // (CONC-01); enquanto o chat corre respostas canned, é "DEMO" fixo.
      {
        key: "concierge",
        label: "Concierge",
        icon: Sparkles,
        badge: CONCIERGE_AI_ENGINE_CONNECTED ? "ON" : "DEMO",
        badgeColor: CONCIERGE_AI_ENGINE_CONNECTED ? "tertiary" : "outline",
        pulse: CONCIERGE_AI_ENGINE_CONNECTED,
      },
    ],
  },
  {
    id: "network",
    title: "Rede & Growth",
    items: [
      { key: "leads", label: "Leads & CRM Social", icon: UserPlus },
      { key: "analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    id: "account",
    title: "Conta & Governança",
    items: [
      { key: "media", label: "Media Library", icon: Image },
      { key: "billing", label: "Planos & Upgrade", icon: CreditCard },
      { key: "settings", label: "Definições", icon: Settings },
      { key: "admin", label: "Admin Console", icon: ShieldCheck },
    ],
  },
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
  const isConciergeConnected = isConciergeAiConnected(user);

  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV.map((cat) => [cat.id, true])),
  );

  const toggleCategory = (id: string) =>
    setOpen((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));

  return (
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
            {/* Monograma GP Shield */}
            <div className="w-9 h-9 rounded-xl bg-secondary-container/60 border border-primary-container/40 flex items-center justify-center shadow-[0_0_16px_rgba(204,120,92,0.18)] shrink-0">
              <span className="font-serif font-bold text-primary text-base tracking-tight">GP</span>
            </div>
            {(!collapsed || mobileOpen) && (
              <div className="flex flex-col min-w-0">
                <span className="font-serif font-bold text-primary tracking-tight text-base leading-tight truncate">
                  Ghost Profile
                </span>
                <span className="font-mono text-outline uppercase tracking-widest text-[10px]">
                  Executive OS
                </span>
              </div>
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
                                {((item.key === "concierge" ? isConciergeConnected : item.pulse)) && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                                )}

                                {(() => {
                                  let badgeText = item.badge;
                                  let badgeColor = item.badgeColor;

                                  if (item.key === "analytics" && ssi) {
                                    badgeText = `SSI ${ssi}`;
                                    badgeColor = "tertiary";
                                  } else if (item.key === "concierge") {
                                    badgeText = isConciergeConnected ? "ON" : "DEMO";
                                    badgeColor = isConciergeConnected ? "tertiary" : "outline";
                                  }

                                  if (!badgeText) return null;
                                  return (
                                    <span
                                      className={`px-1.5 py-0.2 rounded font-mono text-[9px] uppercase tracking-wider font-semibold ${
                                        badgeColor === "primary"
                                          ? "bg-secondary-container text-primary border border-primary/30"
                                          : badgeColor === "tertiary"
                                            ? "bg-tertiary/15 text-tertiary border border-tertiary/30"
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
        {!collapsed && (
          <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/60 flex items-center justify-between hover:border-outline transition-colors duration-150">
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
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-tertiary border-2 border-surface-container-low rounded-full"
                  title="Sessão Ativa"
                />
              </div>

              <div className="flex flex-col min-w-0">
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
          </div>
        )}

        {/* Identity Meta & Sair */}
        <div className={`mt-2.5 px-1 flex items-center ${collapsed ? "justify-center" : "justify-between"} text-outline text-xs`}>
          {!collapsed && workspace && (
            <div className="flex items-center gap-1.5 font-mono text-[10px] truncate">
              <span className="text-outline truncate">{workspace.name}</span>
              <span className="text-outline-variant">·</span>
              <span className="text-primary font-bold">{workspace.persona}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onSignOut}
            aria-label="Terminar sessão"
            className="inline-flex items-center gap-1 text-outline hover:text-error transition-colors duration-150 font-sans text-xs p-1"
            title="Sair da sessão"
          >
            <Icon icon={LogOut} size={15} />
            {!collapsed && <span>Sair</span>}
          </button>
        </div>
      </div>
    </aside>
  );
}
