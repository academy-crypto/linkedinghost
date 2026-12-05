import { useEffect, useState } from "react";
import type { PersonaType } from "@ghost/domain";
import { CheckCircle2, CreditCard, Link2, PenLine, ShieldCheck, X } from "lucide-react";
import { useAppStore, type Page } from "../lib/appState";
import { getSafeStorage, getSessionUserId } from "../stores/onboarding";

export interface OnboardingChecklistProps {
  workspaceId: string;
  persona?: PersonaType;
  voiceConfigured?: boolean;
  hasAnyPost: boolean;
  linkedinConnected: boolean;
  hasRedactionRules: boolean;
  hasProfileAudit: boolean;
  hideCompletedBanner?: boolean;
  onNavigate: (page: Page) => void;
}

type PaidPlanTier = "bronze" | "silver" | "gold" | "platinum";

const PLAN_LABELS: Record<PaidPlanTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
};

function isPaidPlanTier(value: string | null): value is PaidPlanTier {
  return value === "bronze" || value === "silver" || value === "gold" || value === "platinum";
}

function dismissalKey(workspaceId: string): string {
  return `ghost.checklist.dismissed.v1:${getSessionUserId()}:${workspaceId}`;
}

function readDismissed(workspaceId: string): boolean {
  try {
    return getSafeStorage().getItem(dismissalKey(workspaceId)) === "1";
  } catch {
    return false;
  }
}

function readSelectedPlan(): PaidPlanTier | null {
  try {
    const raw =
      getSafeStorage().getItem("gp:selected-plan") ?? sessionStorage.getItem("gp:selected-plan");
    return isPaidPlanTier(raw) ? raw : null;
  } catch {
    return null;
  }
}

export default function OnboardingChecklist({
  workspaceId,
  persona,
  voiceConfigured,
  hasAnyPost,
  linkedinConnected,
  hasRedactionRules,
  hasProfileAudit,
  hideCompletedBanner = false,
  onNavigate,
}: OnboardingChecklistProps) {
  const storeWorkspace = useAppStore((s) => s.workspace);
  const activeWorkspace = storeWorkspace?.id === workspaceId ? storeWorkspace : null;
  const resolvedPersona = persona ?? activeWorkspace?.persona ?? "P2";
  const isConciergePersona = resolvedPersona === "P4" || resolvedPersona === "P5";
  const isVoiceConfigured =
    voiceConfigured ??
    Boolean(activeWorkspace?.voice.tone?.trim() && activeWorkspace?.voice.audience?.trim());

  const userId = getSessionUserId();
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed(workspaceId));
  const [selectedPlan] = useState<PaidPlanTier | null>(() => readSelectedPlan());

  useEffect(() => {
    setDismissed(readDismissed(workspaceId));
  }, [workspaceId, userId]);

  const protectionOrAuditDone = hasRedactionRules || hasProfileAudit;

  const items = [
    {
      id: "account-voice",
      title: "Conta e voz configuradas",
      description: isVoiceConfigured
        ? "Persona e diretrizes base já ativas neste workspace."
        : "Define o tom de voz e a audiência alvo nas definições.",
      done: isVoiceConfigured,
      icon: CheckCircle2,
      actionLabel: "Configurar voz",
      targetPage: "settings" as Page,
    },
    {
      id: "first-post",
      title: "Escrever o teu primeiro post",
      description: isConciergePersona
        ? "Cria um rascunho guiado no Modo Concierge."
        : "Cria um rascunho guiado no Arquiteto Editorial.",
      done: hasAnyPost,
      icon: PenLine,
      actionLabel: isConciergePersona ? "Criar no Concierge" : "Criar no Arquiteto",
      targetPage: (isConciergePersona ? "concierge" : "architect") as Page,
    },
    {
      id: "linkedin-connect",
      title: "Ligar a conta do LinkedIn",
      description: "Autoriza a publicação segura e mantém a identidade ativa.",
      done: linkedinConnected,
      icon: Link2,
      actionLabel: "Ligar conta",
      targetPage: "settings" as Page,
    },
    {
      id: "nda-or-audit",
      title: "Proteger termos NDA ou auditar perfil",
      description: "Define regras de confidencialidade ou revê o teu perfil profissional.",
      done: protectionOrAuditDone,
      icon: ShieldCheck,
      actionLabel: "Configurar",
      targetPage: "settings" as Page,
    },
  ];

  const completedCount = items.filter((item) => item.done).length;
  const hasIncomplete = completedCount < items.length;

  if (dismissed) {
    return null;
  }

  const handleDismiss = () => {
    try {
      getSafeStorage().setItem(dismissalKey(workspaceId), "1");
    } catch {
      // ignora ambientes sem storage
    }
    setDismissed(true);
  };

  if (!hasIncomplete) {
    if (hideCompletedBanner) return null;
    return (
      <section
        aria-label="Primeiros passos no workspace"
        data-testid="onboarding-checklist-completed"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/35 bg-success/10 p-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-serif text-base font-medium text-on-surface">
              Workspace pronto · {completedCount}/{items.length} concluídos
            </h2>
            <p className="font-sans text-xs text-on-surface-variant">
              Excelente arranque! Mantém o ritmo com 3 micro-ações leves por semana.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dispensar lista de primeiros passos"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-2 font-sans text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span>Dispensar</span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Primeiros passos no workspace"
      className="rounded-xl border border-outline-variant bg-surface-container p-4 md:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-serif text-lg font-medium text-on-surface">
            Primeiros passos
          </h2>
          <span className="rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-0.5 font-mono text-xs tabular-nums text-on-surface-variant">
            {completedCount}/{items.length} concluídos
          </span>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dispensar lista de primeiros passos"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 font-sans text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span>Dispensar</span>
        </button>
      </div>

      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => {
          const ItemIcon = item.icon;
          return (
            <li
              key={item.id}
              className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 transition-colors ${
                item.done
                  ? "border-outline-variant/60 bg-surface-container-low/70"
                  : "border-outline-variant bg-surface-container-low"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    item.done
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-outline-variant bg-surface-container text-primary"
                  }`}
                >
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ItemIcon className="h-4 w-4" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <p
                    className={`font-sans text-sm font-medium ${
                      item.done ? "text-on-surface-variant line-through" : "text-on-surface"
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="mt-0.5 font-sans text-xs text-on-surface-variant">
                    {item.description}
                  </p>
                </div>
              </div>

              {item.done ? (
                <span className="inline-flex min-h-[44px] items-center font-mono text-xs font-medium text-success">
                  Concluído
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (item.id === "nda-or-audit") {
                      useAppStore.getState().setSettingsTargetTab("nda");
                    } else if (item.id === "account-voice") {
                      useAppStore.getState().setSettingsTargetTab("account");
                    }
                    onNavigate(item.targetPage);
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-outline-variant bg-surface-container px-3 py-2 font-sans text-xs font-semibold text-on-surface transition-colors hover:border-primary/40 hover:bg-surface-container-high"
                >
                  {item.actionLabel}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {selectedPlan && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-on-surface">
            <CreditCard className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              Plano <strong className="font-semibold">{PLAN_LABELS[selectedPlan]}</strong> pré-selecionado para esta conta.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("billing")}
            className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-3.5 py-2 font-sans text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-active"
          >
            Ativar plano selecionado
          </button>
        </div>
      )}
    </section>
  );
}
