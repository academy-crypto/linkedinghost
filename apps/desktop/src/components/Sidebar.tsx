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
  Users,
} from "lucide-react";
import Icon from "./Icon";
import type { Page } from "../lib/appState";

/**
 * Árvore FIXA de navegação (dark-only GHOST).
 * Cada item assenta numa page-key do store (useAppStore.page).
 */
interface NavItem {
  key: Page;
  label: string;
  icon: LucideIcon;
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
      { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
      { key: "progress", label: "Progresso", icon: TrendingUp },
    ],
  },
  {
    id: "content",
    title: "Conteúdo",
    items: [
      { key: "calendar", label: "Calendário editorial", icon: CalendarDays },
      { key: "stories", label: "Banco de Histórias", icon: Library },
      { key: "architect", label: "The Architect", icon: HardHat },
      { key: "concierge", label: "Concierge", icon: Sparkles },
    ],
  },
  {
    id: "network",
    title: "Rede & Growth",
    items: [
      { key: "contacts", label: "Contactos", icon: Users },
      { key: "leads", label: "Leads", icon: UserPlus },
      { key: "analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    id: "account",
    title: "Conta",
    items: [
      { key: "media", label: "Media", icon: Image },
      { key: "billing", label: "Billing & Upgrade", icon: CreditCard },
      { key: "settings", label: "Definições", icon: Settings },
      { key: "admin", label: "Admin", icon: ShieldCheck },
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
  onSignOut: () => void;
}

/**
 * Sidebar 280px colapsável para 68px, com 4 categorias expansíveis.
 * Dark-only: usa apenas tokens do design system GHOST (surface/on-surface/primary)
 * e cantos retos/flat, sem variantes de cor claras nem sombras.
 */
export default function Sidebar({
  page,
  onNavigate,
  workspace,
  userEmail,
  userName,
  userAvatar,
  userProvider,
  onSignOut,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(NAV.map((cat) => [cat.id, true])),
  );

  const toggleCategory = (id: string) =>
    setOpen((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));

  return (
    <aside
      aria-label="Navegação principal"
      className={`flex h-full flex-col border-r border-outline-variant bg-surface-container-low transition-[width] duration-200 ${
        collapsed ? "w-[68px]" : "w-[280px]"
      }`}
    >
      {/* Marca + alternar colapso */}
      <div
        className={`flex h-14 items-center gap-2 border-b border-outline-variant ${
          collapsed ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        {!collapsed && (
          <span className="truncate font-serif text-base font-bold text-primary">Ghost Profile</span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          className="flex h-8 w-8 items-center justify-center text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
        >
          <Icon icon={collapsed ? PanelLeftOpen : PanelLeftClose} size={18} />
        </button>
      </div>

      {/* Navegação */}
      <nav className="flex-1 overflow-y-auto py-3">
        {collapsed ? (
          <ul className="flex flex-col items-center gap-1">
            {NAV.map((cat, index) => (
              <li key={cat.id} className="flex w-full flex-col items-center gap-1">
                {index > 0 && <div aria-hidden="true" className="my-1 h-px w-8 bg-outline-variant" />}
                {cat.items.map((item) => (
                  <NavItemButton
                    key={item.key}
                    item={item}
                    active={page === item.key}
                    collapsed
                    onClick={() => onNavigate(item.key)}
                  />
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col gap-1 px-2">
            {NAV.map((cat) => {
              const isOpen = open[cat.id] ?? true;
              return (
                <li key={cat.id}>
                  <button
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    aria-expanded={isOpen}
                    className="flex h-9 w-full items-center gap-2 px-3 text-left text-xs font-semibold uppercase tracking-wider text-on-surface-variant hover:text-on-surface"
                  >
                    <span className="flex-1">{cat.title}</span>
                    <Icon icon={isOpen ? ChevronDown : ChevronRight} size={16} />
                  </button>
                  {isOpen && (
                    <ul className="flex flex-col gap-1 pb-2">
                      {cat.items.map((item) => (
                        <NavItemButton
                          key={item.key}
                          item={item}
                          active={page === item.key}
                          indent
                          onClick={() => onNavigate(item.key)}
                        />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Rodapé: perfil + conta + terminar sessão */}
      <div className="border-t border-outline-variant p-3">
        {!collapsed && (
          <div className="mb-3 flex items-center gap-2.5">
            {userAvatar ? (
              <img
                src={userAvatar}
                alt={userName ?? userEmail}
                className="h-8 w-8 shrink-0 rounded-full object-cover border border-outline-variant"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-highest font-mono text-xs font-bold text-on-surface">
                {(userName || userEmail).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="truncate text-xs font-semibold text-on-surface">
                  {userName || userEmail.split("@")[0]}
                </p>
                {userProvider === "linkedin" && (
                  <span
                    className="shrink-0 rounded bg-[#0077b5]/20 px-1 py-0.5 text-[9px] font-mono text-[#70b5f9]"
                    title="Autenticado via LinkedIn"
                  >
                    in
                  </span>
                )}
              </div>
              <p className="truncate text-[10px] text-on-surface-variant font-mono">
                {userEmail}
              </p>
            </div>
          </div>
        )}

        {workspace && (
          <p className={`mb-2 text-[11px] leading-snug text-on-surface-variant ${collapsed ? "hidden" : ""}`}>
            {workspace.name} · {workspace.persona}
          </p>
        )}
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Terminar sessão"
          className={`flex w-full items-center gap-2 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface ${
            collapsed ? "justify-center" : "px-1"
          }`}
        >
          <Icon icon={LogOut} size={16} />
          {!collapsed && <span>Sair</span>}
        </button>
      </div>
    </aside>
  );
}

/** Botão de item de navegação (ícone + rótulo), com estado ativo. */
function NavItemButton({
  item,
  active,
  indent,
  collapsed,
  onClick,
}: {
  item: NavItem;
  active: boolean;
  indent?: boolean;
  collapsed?: boolean;
  onClick: () => void;
}) {
  const layout = collapsed
    ? "h-10 w-full justify-center"
    : `w-full py-2 ${indent ? "pl-8 pr-3" : "pl-3 pr-3"}`;
  const state = active
    ? "border-l-2 border-primary bg-primary/10 text-primary"
    : "border-l-2 border-transparent text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      title={item.label}
      className={`flex items-center gap-3 text-sm font-medium transition-colors ${layout} ${state}`}
    >
      <Icon icon={item.icon} size={18} />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </button>
  );
}
