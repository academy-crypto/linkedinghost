/**
 * Configuração centralizada de planos — Mercado Angolano (KZ).
 * Fonte única de verdade para preços, features e labels.
 * Adaptado de sindicate_Linkedin plan-config.ts.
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
    description: "Para experimentar a plataforma",
    priceKz: { monthly: 0, annual: 0 },
    totalAnnualKz: 0,
    features: [
      "10 posts por mês",
      "Análise básica de perfil",
      "1 utilizador",
      "10 créditos IA",
    ],
    limits: { maxPosts: 10, maxLeads: 50, maxConnections: 100, aiCredits: 10, analytics: false, scheduling: false },
    badge: { color: "text-gray-500", bgColor: "bg-gray-500/15" },
    popular: false,
    cta: "Plano Atual",
  },
  bronze: {
    tier: "bronze",
    label: "Bronze",
    description: "Para profissionais individuais",
    priceKz: { monthly: 4_900, annual: 3_920 },
    totalAnnualKz: 47_040,
    features: [
      "30 posts por mês",
      "Análise avançada de perfil",
      "5 utilizadores",
      "50 créditos IA",
      "Analytics básico",
      "Agendamento de posts",
    ],
    limits: { maxPosts: 30, maxLeads: 200, maxConnections: 500, aiCredits: 50, analytics: true, scheduling: true },
    badge: { color: "text-amber-600", bgColor: "bg-amber-600/15" },
    popular: false,
    cta: "Começar Agora",
  },
  silver: {
    tier: "silver",
    label: "Silver",
    description: "Para pequenas equipas",
    priceKz: { monthly: 9_900, annual: 7_920 },
    totalAnnualKz: 95_040,
    features: [
      "100 posts por mês",
      "Análise completa",
      "10 utilizadores",
      "200 créditos IA",
      "Analytics avançado",
      "API access",
      "Suporte prioritário",
    ],
    limits: { maxPosts: 100, maxLeads: 1000, maxConnections: 2000, aiCredits: 200, analytics: true, scheduling: true },
    badge: { color: "text-slate-400", bgColor: "bg-slate-400/15" },
    popular: true,
    cta: "Mais Popular",
  },
  gold: {
    tier: "gold",
    label: "Gold",
    description: "Para empresas em crescimento",
    priceKz: { monthly: 19_900, annual: 15_920 },
    totalAnnualKz: 191_040,
    features: [
      "Tudo do Silver",
      "IA avançada",
      "500 créditos IA",
      "Utilizadores ilimitados",
      "Suporte 24/7",
      "Webhooks customizados",
      "Treino incluído",
    ],
    limits: { maxPosts: 300, maxLeads: 5000, maxConnections: 10000, aiCredits: 500, analytics: true, scheduling: true },
    badge: { color: "text-yellow-600", bgColor: "bg-yellow-500/15" },
    popular: false,
    cta: "Escolher Gold",
  },
  platinum: {
    tier: "platinum",
    label: "Platinum",
    description: "Para enterprises",
    priceKz: { monthly: 49_900, annual: 39_920 },
    totalAnnualKz: 479_040,
    features: [
      "Tudo do Gold",
      "Créditos IA ilimitados",
      "Consultoria mensal",
      "SLA 99.9%",
      "Features customizadas",
      "Account Manager dedicado",
      "Treino on-site",
    ],
    limits: { maxPosts: -1, maxLeads: -1, maxConnections: -1, aiCredits: -1, analytics: true, scheduling: true },
    badge: { color: "text-purple-500", bgColor: "bg-purple-500/15" },
    popular: false,
    cta: "Falar com Vendas",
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