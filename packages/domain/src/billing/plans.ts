/**
 * Configuração centralizada de planos — Mercado Angolano (KZ).
 * Fonte única de verdade para preços, features e labels do Ghost Profile.
 *
 * Tipos de plano/ciclo/método/estado re-exportados de entities/billing.ts
 * para que ambas as exportações coexistam sem duplicação.
 */

import type {
  PlanTier,
  BillingCycle,
  PaymentMethod,
} from "../entities/billing.js";

export type {
  PlanTier,
  BillingCycle,
  PaymentMethod,
  PaymentStatus,
} from "../entities/billing.js";

export interface PlanLimits {
  maxPosts: number;
  maxLeads: number;
  maxConnections: number;
  aiCredits: number;
  analytics: boolean;
  scheduling: boolean;
}

export interface PlanConfig {
  tier: PlanTier;
  label: string;
  description: string;
  priceKz: { monthly: number; annual: number };
  totalAnnualKz: number;
  features: string[];
  limits: PlanLimits;
  badge: { color: string; bgColor: string };
  popular: boolean;
  cta: string;
}

export const PLAN_TIERS: PlanTier[] = ["free", "bronze", "silver", "gold", "platinum"];
export const PAID_TIERS: PlanTier[] = ["bronze", "silver", "gold", "platinum"];

export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  transferencia: "Transferência bancária",
  multicaixa_express: "Multicaixa Express",
  unitel_money: "UNITEL Money",
  referencia: "Referência",
};

export const PLANS: Record<PlanTier, PlanConfig> = {
  free: {
    tier: "free",
    label: "Gratuito",
    description: "Para experimentar o sistema editorial no browser",
    priceKz: { monthly: 0, annual: 0 },
    totalAnnualKz: 0,
    features: [
      "10 créditos de IA por mês",
      "Voice DNA e regras de confidencialidade (NDA)",
      "12 verificações do Content Gate e Evidence Gate",
      "Aprovação humana obrigatória antes de publicar",
      "1 workspace individual",
    ],
    limits: { maxPosts: 10, maxLeads: 50, maxConnections: 100, aiCredits: 10, analytics: false, scheduling: false },
    badge: { color: "text-gray-500", bgColor: "bg-gray-500/15" },
    popular: false,
    cta: "Começar gratuitamente",
  },
  bronze: {
    tier: "bronze",
    label: "Bronze",
    description: "Para profissionais e gestores individuais",
    priceKz: { monthly: 4_900, annual: 3_920 },
    totalAnnualKz: 47_040,
    features: [
      "50 créditos de IA por mês",
      "Tudo do plano Gratuito",
      "Auditoria de perfil e Banco de Histórias",
      "Calendário editorial e agendamento server-side",
      "CRM de contactos com protocolo de 14 dias",
    ],
    limits: { maxPosts: 30, maxLeads: 200, maxConnections: 500, aiCredits: 50, analytics: true, scheduling: true },
    badge: { color: "text-amber-600", bgColor: "bg-amber-600/15" },
    popular: false,
    cta: "Começar com Bronze",
  },
  silver: {
    tier: "silver",
    label: "Silver",
    description: "Para executivos, fundadores e equipas editoriais",
    priceKz: { monthly: 9_900, annual: 7_920 },
    totalAnnualKz: 95_040,
    features: [
      "200 créditos de IA por mês",
      "Tudo do plano Bronze",
      "Modo Concierge com revisão e aprovação em lote",
      "Compositor multi-canal opcional",
      "API keys pessoais e servidor MCP",
    ],
    limits: { maxPosts: 100, maxLeads: 1000, maxConnections: 2000, aiCredits: 200, analytics: true, scheduling: true },
    badge: { color: "text-slate-400", bgColor: "bg-slate-400/15" },
    popular: true,
    cta: "Começar com Silver",
  },
  gold: {
    tier: "gold",
    label: "Gold",
    description: "Para equipas de comunicação e ghostwriters",
    priceKz: { monthly: 19_900, annual: 15_920 },
    totalAnnualKz: 191_040,
    features: [
      "500 créditos de IA por mês",
      "Tudo do plano Silver",
      "Múltiplos workspaces isolados por cliente",
      "Gestão multi-perfil sem mistura de contexto",
      "Suporte prioritário por e-mail",
    ],
    limits: { maxPosts: 300, maxLeads: 5000, maxConnections: 10000, aiCredits: 500, analytics: true, scheduling: true },
    badge: { color: "text-yellow-600", bgColor: "bg-yellow-500/15" },
    popular: false,
    cta: "Começar com Gold",
  },
  platinum: {
    tier: "platinum",
    label: "Platinum",
    description: "Para agências e operações corporativas",
    priceKz: { monthly: 49_900, annual: 39_920 },
    totalAnnualKz: 479_040,
    features: [
      "Créditos de IA ilimitados",
      "Tudo do plano Gold",
      "Workspaces isolados para múltiplos executivos",
      "Onboarding assistido da equipa",
      "Atendimento comercial dedicado",
    ],
    limits: { maxPosts: -1, maxLeads: -1, maxConnections: -1, aiCredits: -1, analytics: true, scheduling: true },
    badge: { color: "text-purple-500", bgColor: "bg-purple-500/15" },
    popular: false,
    cta: "Falar com a equipa comercial",
  },
};

export const PLAN_LIST: PlanConfig[] = PLAN_TIERS.map((t) => PLANS[t]!);
export const PAID_PLANS: PlanConfig[] = PAID_TIERS.map((t) => PLANS[t]!);

export function getPlanConfig(tier: PlanTier): PlanConfig {
  return PLANS[tier] ?? PLANS.free;
}

export function formatKz(amount: number): string {
  if (amount === 0) return "Grátis";
  return new Intl.NumberFormat("pt-AO", { style: "decimal", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount) + " Kz";
}

export function getPlanPrice(tier: PlanTier, cycle: BillingCycle): number {
  const plan = PLANS[tier];
  if (!plan) return 0;
  return plan.priceKz[cycle] ?? plan.priceKz.monthly;
}

export function isPlanUpgrade(from: PlanTier, to: PlanTier): boolean {
  return PLAN_TIERS.indexOf(to) > PLAN_TIERS.indexOf(from);
}

export function generatePaymentRef(): string {
  const prefix = "GP";
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}