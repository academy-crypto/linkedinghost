import {
  PLANS,
  type BillingRequest,
  type PaymentStatus,
  type WorkspaceRole,
} from "@ghost/domain";
import type { SupportRequestItem } from "../../lib/store";

export type AdminTabId = "billing" | "workspaces" | "support" | "system" | "audit";

export const ADMIN_TABS: Array<{ id: AdminTabId; label: string }> = [
  { id: "billing", label: "Faturação" },
  { id: "workspaces", label: "Workspaces & Membros" },
  { id: "support", label: "Suporte & Demos" },
  { id: "system", label: "Configuração do Sistema" },
  { id: "audit", label: "Auditoria" },
];

export interface SchedulerHeartbeatRow {
  worker_id: string;
  last_ok_at: string;
  overdue_count: number;
  stuck_count: number;
  updated_at: string;
}

export type BillingActionState = {
  id: string;
  action: "approve" | "reject";
} | null;

export const WORKSPACE_ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: "Proprietário (Owner)",
  admin: "Administrador (Admin)",
  member: "Membro (Member)",
};

export const BILLING_STATUS_META: Record<
  PaymentStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pendente",
    className: "bg-warning/10 text-warning border-warning/30",
  },
  approved: {
    label: "Aprovado",
    className: "bg-success/10 text-success border-success/30",
  },
  rejected: {
    label: "Rejeitado",
    className: "bg-error/10 text-error border-error/30",
  },
};

export const SUPPORT_STATUS_META: Record<
  SupportRequestItem["status"],
  { label: string; className: string }
> = {
  pending: {
    label: "Pendente",
    className: "bg-warning/10 text-warning border-warning/30",
  },
  sent: {
    label: "Respondido",
    className: "bg-success/10 text-success border-success/30",
  },
  archived: {
    label: "Arquivado",
    className: "bg-surface-container-low text-on-surface-variant border-outline-variant",
  },
};

export function isSafeHttpUrl(raw?: string | null): raw is string {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

interface BoosterMatch {
  name: string;
  tokensLabel: string;
  priceKz: number;
}

const KNOWN_BOOSTERS: Array<{ pattern: RegExp; match: BoosterMatch }> = [
  {
    pattern: /pack\s*mini|\+25\.?000\s*tokens/i,
    match: { name: "Pack Mini", tokensLabel: "+25.000 tokens", priceKz: 4_900 },
  },
  {
    pattern: /pack\s*pro|\+75\.?000\s*tokens/i,
    match: { name: "Pack Pro", tokensLabel: "+75.000 tokens", priceKz: 9_900 },
  },
  {
    pattern: /pack\s*master|\+200\.?000\s*tokens/i,
    match: { name: "Pack Master", tokensLabel: "+200.000 tokens", priceKz: 19_900 },
  },
];

export function matchBoosterFromNotes(notes?: string | null): BoosterMatch | null {
  if (!notes) return null;
  for (const item of KNOWN_BOOSTERS) {
    if (item.pattern.test(notes)) return item.match;
  }
  if (/booster/i.test(notes)) {
    return { name: "Recarga de tokens", tokensLabel: "Booster", priceKz: 0 };
  }
  return null;
}

export function isBoosterOnlyRequest(req: BillingRequest): boolean {
  return req.plan === "free" && matchBoosterFromNotes(req.notes) !== null;
}

export function describeBillingPlan(req: BillingRequest): {
  title: string;
  cycleLabel: string | null;
  booster: BoosterMatch | null;
  expectedKz: number | null;
} {
  const booster = matchBoosterFromNotes(req.notes);
  if (req.plan === "free" && booster) {
    return {
      title:
        booster.name === "Recarga de tokens"
          ? "Recarga de tokens (Booster)"
          : `Recarga ${booster.name} (${booster.tokensLabel})`,
      cycleLabel: "Recarga avulsa",
      booster,
      expectedKz: booster.priceKz > 0 ? booster.priceKz : null,
    };
  }

  const planCfg = PLANS[req.plan];
  const basePrice =
    req.billingCycle === "annual" ? planCfg.totalAnnualKz : planCfg.priceKz.monthly;
  const cycleLabel = req.billingCycle === "annual" ? "Anual" : "Mensal";

  if (booster) {
    return {
      title: `Plano ${planCfg.label} + ${booster.name}`,
      cycleLabel,
      booster,
      expectedKz: booster.priceKz > 0 ? basePrice + booster.priceKz : null,
    };
  }

  return {
    title: `Plano ${planCfg.label}`,
    cycleLabel,
    booster: null,
    expectedKz: basePrice,
  };
}

export function formatDateTimePt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTimePt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function getInitials(name?: string | null, email?: string | null): string {
  const cleaned = (name ?? "").trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]!.charAt(0)}${parts[parts.length - 1]!.charAt(0)}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  const emailClean = (email ?? "").trim();
  if (emailClean) {
    return emailClean.slice(0, 2).toUpperCase();
  }
  return "MB";
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "textarea:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
  ].join(",");
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}
