import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Clock, Copy, Mail, MessageSquare } from "lucide-react";
import { getSupabaseClient } from "./lib/authService";
import {
  useAppStore,
  type SupportRequestType,
  type SupportTabId,
} from "./lib/appState";
import type { HelpModuleGuide } from "./lib/helpManual";
import { mensagemDeErro } from "./lib/copy";
import { handleTabListKeyDown } from "./lib/dom";
import type { SupportRequestItem } from "./lib/store";
import {
  PRIVACY_CONTACT_EMAIL,
  SUPPORT_CONTACT_EMAIL,
  buildSupportMailto,
  buildSupportPlainText,
  getSupportTargetEmail,
  getSupportTypeLabel,
} from "./lib/supportMailto";
import { HelpManualPanel } from "./components/HelpManualPanel";
import { Button, Card, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import { SUPPORT_STATUS_META, formatDateTimePt } from "./components/admin/adminTypes";

/**
 * Página de Suporte / Demonstração / Faturação / Privacidade
 *
 * - Utilizador autenticado (cloud): regista o pedido em `submit-support` com contexto
 *   do workspace ativo, devolve referência tabular `#XXXXXXXX` e lista histórico recente.
 * - Modo demo local: regista em `MemoryStore` e gera referência para teste ponta-a-ponta.
 * - Visitante sem sessão: respeita SEC-02 compondo `mailto:` e oferecendo cópia integral para webmail.
 */
interface FormData {
  name: string;
  email: string;
  type: SupportRequestType;
  message: string;
}

interface SupportDraft {
  name?: string;
  email?: string;
  type?: SupportRequestType;
  message?: string;
}

function getSupportDraftKey(userId?: string | null, workspaceId?: string | null): string {
  return `ghost.supportDraft.${userId ?? "anon"}:${workspaceId ?? "none"}`;
}

function readSupportDraft(key: string): SupportDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SupportDraft;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeSupportDraft(key: string, draft: SupportDraft): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

function clearSupportDraft(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

const MAX_NAME_LEN = 120;
const MAX_MESSAGE_LEN = 4000;

const INPUT_CLASS =
  "w-full h-[44px] rounded-sm border border-outline-variant bg-surface px-3 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none";

// Sem `focus:outline-none` para preservar `:focus-visible` em `<select>` (DESIGN.md)
const SELECT_CLASS =
  "w-full h-[44px] rounded-sm border border-outline-variant bg-surface px-3 text-sm text-on-surface focus:border-primary";

const PAGE_HEADINGS: Record<SupportRequestType, { title: string; subtitle: string }> = {
  suporte: {
    title: "Suporte técnico",
    subtitle: "Fala diretamente com a nossa equipa técnica sobre publicações, ligações ou conta.",
  },
  faturacao: {
    title: "Faturação & Kwanzas",
    subtitle: "Esclarece dúvidas sobre planos em Kwanzas, comprovativos, Boosters ou cancelamentos.",
  },
  demo: {
    title: "Solicitar demonstração",
    subtitle: "Agenda uma apresentação do Ghost Profile ou conhece o Plano Platinum Corporativo.",
  },
  privacidade: {
    title: "Privacidade & Dados Pessoais",
    subtitle: "Submete pedidos ao abrigo da Lei n.º 22/11 (Angola) e do RGPD junto da equipa de privacidade.",
  },
};

export interface SupportPageProps {
  onGoToLogin?: () => void;
  initialType?: SupportRequestType;
  onOpenLegal?: (tab: "termos" | "privacidade" | "tratamento") => void;
}

export default function SupportPage({ onGoToLogin, initialType, onOpenLegal }: SupportPageProps) {
  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const setPage = useAppStore((s) => s.setPage);
  const supportTargetContext = useAppStore((s) => s.supportTargetContext);
  const setSupportTargetContext = useAppStore((s) => s.setSupportTargetContext);

  const defaultType: SupportRequestType =
    supportTargetContext?.type ?? initialType ?? (user ? "suporte" : "demo");

  const [activeTab, setActiveTab] = useState<SupportTabId>(() => {
    if (supportTargetContext?.tab) return supportTargetContext.tab;
    if (supportTargetContext?.moduleId) return "manual";
    if (supportTargetContext?.type || initialType) return "contact";
    return user ? "manual" : "contact";
  });
  const [manualModuleId, setManualModuleId] = useState<string | null>(
    () => supportTargetContext?.moduleId ?? null,
  );
  const draftKey = getSupportDraftKey(user?.id, workspace?.id);
  const hydratedDraftKeyRef = useRef<string | null>(null);

  const [form, setForm] = useState<FormData>(() => {
    const saved = supportTargetContext ? null : readSupportDraft(draftKey);
    return {
      name: saved?.name ?? user?.name ?? "",
      email: saved?.email ?? user?.email ?? "",
      type: supportTargetContext?.type ?? saved?.type ?? defaultType,
      message: supportTargetContext?.prefillMessage ?? saved?.message ?? "",
    };
  });

  const [submittedInfo, setSubmittedInfo] = useState<{
    requestId: string;
    notified: boolean;
    confirmationSent: boolean;
    type: SupportRequestType;
  } | null>(null);
  const [mailtoHref, setMailtoHref] = useState<string | null>(null);
  const [copiedPlain, setCopiedPlain] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myRequests, setMyRequests] = useState<SupportRequestItem[]>([]);

  const headingFocusRef = useRef<HTMLHeadingElement | null>(null);

  // Hidrata rascunho ao mudar de utilizador/workspace
  useEffect(() => {
    if (hydratedDraftKeyRef.current === draftKey) return;
    hydratedDraftKeyRef.current = draftKey;
    if (supportTargetContext) return;
    const saved = readSupportDraft(draftKey);
    if (saved) {
      setForm({
        name: saved.name ?? user?.name ?? "",
        email: saved.email ?? user?.email ?? "",
        type: saved.type ?? initialType ?? (user ? "suporte" : "demo"),
        message: saved.message ?? "",
      });
    } else {
      setForm({
        name: user?.name ?? "",
        email: user?.email ?? "",
        type: initialType ?? (user ? "suporte" : "demo"),
        message: "",
      });
    }
  }, [draftKey, initialType, supportTargetContext, user]);

  // Persiste rascunho em sessionStorage enquanto não foi submetido
  useEffect(() => {
    if (hydratedDraftKeyRef.current !== draftKey || submittedInfo) return;
    const hasDraftContent =
      Boolean(form.message.trim()) ||
      (!user && Boolean(form.email.trim())) ||
      form.type !== (initialType ?? (user ? "suporte" : "demo"));
    if (hasDraftContent) {
      writeSupportDraft(draftKey, {
        name: form.name,
        email: form.email,
        type: form.type,
        message: form.message,
      });
    } else {
      clearSupportDraft(draftKey);
    }
  }, [draftKey, form, initialType, submittedInfo, user]);

  // Consome contexto pré-preenchido (Manual/Billing/Platinum/Privacidade) ao montar ou atualizar
  useEffect(() => {
    if (!supportTargetContext) return;
    if (supportTargetContext.tab) {
      setActiveTab(supportTargetContext.tab);
    } else if (supportTargetContext.moduleId) {
      setActiveTab("manual");
    } else if (supportTargetContext.type) {
      setActiveTab("contact");
    }
    if (supportTargetContext.moduleId) {
      setManualModuleId(supportTargetContext.moduleId);
    }
    setForm((prev) => ({
      ...prev,
      type: supportTargetContext.type ?? prev.type,
      message: supportTargetContext.prefillMessage ?? prev.message,
    }));
    setSupportTargetContext(null);
  }, [supportTargetContext, setSupportTargetContext]);

  // Sincroniza nome/e-mail se `user` hidratar após montagem
  useEffect(() => {
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      name: prev.name || user.name || "",
      email: prev.email || user.email || "",
    }));
  }, [user?.id, user?.name, user?.email]);

  // Move foco para o cabeçalho ao mudar para confirmação / ecrã mailto
  useEffect(() => {
    if (submittedInfo || mailtoHref) {
      headingFocusRef.current?.focus();
    }
  }, [submittedInfo, mailtoHref]);

  // Carrega pedidos recentes do utilizador autenticado
  useEffect(() => {
    if (!user) {
      setMyRequests([]);
      return;
    }
    let active = true;
    void store
      .listMySupportRequests()
      .then((rows) => {
        if (active) setMyRequests(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, store, submittedInfo?.requestId]);

  const directEmail = getSupportTargetEmail(form.type);
  const effectiveEmail = (user?.email || form.email).trim();

  const buildFallbackMailto = () =>
    buildSupportMailto({
      name: form.name.trim() || user?.name || effectiveEmail || "Utilizador Ghost Profile",
      email: effectiveEmail || "sem-email@utilizador",
      type: form.type,
      message: form.message.trim(),
      workspaceName: workspace?.name,
    });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = form.name.trim();
    const cleanMessage = form.message.trim();
    const cleanEmail = (user?.email || form.email).trim();

    if (!cleanName) {
      setError("Indica o teu nome antes de enviar o pedido.");
      return;
    }
    if (!user && (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      setError("Indica um endereço de e-mail válido para resposta.");
      return;
    }
    if (!cleanMessage) {
      setError("Escreve uma mensagem descrevendo o teu pedido.");
      return;
    }

    setSubmitting(true);
    try {
      // Modo demo offline sem cloud: regista na MemoryStore para fluxo completo
      if (user?.demo) {
        const created = await store.createSupportRequest({
          userId: user.id,
          email: user.email,
          name: cleanName,
          type: form.type,
          message: cleanMessage,
          workspaceId: workspace?.id ?? null,
          workspaceName: workspace?.name ?? null,
        });
        setSubmittedInfo({
          requestId: created.id,
          notified: true,
          confirmationSent: true,
          type: form.type,
        });
        clearSupportDraft(draftKey);
        return;
      }

      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;

      // Visitante sem sessão (SEC-02): compõe mailto e oferece cópia para webmail
      if (!supabase || !session) {
        const href = buildSupportMailto({
          name: cleanName,
          email: cleanEmail,
          type: form.type,
          message: cleanMessage,
          workspaceName: workspace?.name,
        });
        setMailtoHref(href);
        setCopiedPlain(false);
        try {
          window.location.href = href;
        } catch {
          // ambientes de teste sem handler mailto
        }
        return;
      }

      const response = await supabase.functions.invoke("submit-support", {
        body: {
          name: cleanName,
          type: form.type,
          message: cleanMessage,
          workspaceId: workspace?.id ?? null,
        },
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (response.error) {
        let serverMessage = response.error.message || "Não foi possível enviar o pedido.";
        try {
          const ctx = (
            response.error as { context?: { json?: () => Promise<{ error?: string }> } }
          ).context;
          if (ctx?.json) {
            const parsed = await ctx.json();
            if (parsed?.error) serverMessage = parsed.error;
          }
        } catch {
          // mantém fallback
        }
        throw new Error(serverMessage);
      }

      const data = (response.data ?? {}) as {
        requestId?: string;
        notified?: boolean;
        confirmationSent?: boolean;
      };
      setSubmittedInfo({
        requestId: String(data.requestId ?? ""),
        notified: data.notified !== false,
        confirmationSent: data.confirmationSent !== false,
        type: form.type,
      });
      clearSupportDraft(draftKey);
    } catch (err) {
      setError(
        mensagemDeErro(
          err,
          "Não foi possível enviar o pedido agora. Tenta novamente ou envia por e-mail.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyPlain = async () => {
    const plain = buildSupportPlainText({
      name: form.name.trim(),
      email: effectiveEmail,
      type: form.type,
      message: form.message.trim(),
      workspaceName: workspace?.name,
    });
    try {
      await navigator.clipboard.writeText(plain);
      setCopiedPlain(true);
      window.setTimeout(() => setCopiedPlain(false), 2500);
    } catch {
      setError("Não foi possível copiar automaticamente. Seleciona e copia manualmente.");
    }
  };

  if (mailtoHref) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div aria-live="polite" className="sr-only">
          Pedido preparado para envio por e-mail.
        </div>
        <header className="space-y-1">
          <h1
            ref={headingFocusRef}
            tabIndex={-1}
            className="font-serif text-2xl font-medium text-on-surface tracking-tight focus:outline-none"
          >
            Falta só enviar o e-mail
          </h1>
          <p className="text-sm text-on-surface-variant">
            Abrimos o teu cliente de e-mail com o pedido já preenchido.
          </p>
        </header>
        <Card className="space-y-4">
          <p className="text-sm text-on-surface-variant leading-relaxed">
            Carrega em enviar no e-mail que se abriu — o pedido só chega à equipa depois disso.
            Se usares webmail ou nada tiver aberto, copia o texto completo e envia para{" "}
            <a
              href={`mailto:${directEmail}`}
              className="font-mono text-primary underline underline-offset-2 hover:text-primary-active"
            >
              {directEmail}
            </a>
            .
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={mailtoHref}
              data-testid="support-mailto-retry"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-active"
            >
              <Icon icon={Mail} size={15} />
              <span>Abrir e-mail novamente</span>
            </a>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => void handleCopyPlain()}
            >
              <Icon icon={copiedPlain ? Check : Copy} size={15} />
              <span>{copiedPlain ? "Texto copiado" : "Copiar texto do pedido"}</span>
            </Button>
            <Button type="button" variant="outline" size="md" onClick={() => setMailtoHref(null)}>
              Editar pedido
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (submittedInfo) {
    const shortRef = submittedInfo.requestId
      ? submittedInfo.requestId.slice(0, 8).toUpperCase()
      : "REGISTADO";
    const targetInbox = getSupportTargetEmail(submittedInfo.type);

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div aria-live="polite" className="sr-only">
          Pedido registado com a referência {shortRef}.
        </div>
        <header className="space-y-1">
          <h1
            ref={headingFocusRef}
            tabIndex={-1}
            className="font-serif text-2xl font-medium text-on-surface tracking-tight focus:outline-none"
          >
            Pedido registado
          </h1>
          <p className="text-sm text-on-surface-variant">
            Recebemos o teu contacto. Responderemos no prazo máximo de 24 horas úteis.
          </p>
        </header>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs">
            <span className="text-on-surface-variant">Referência do pedido</span>
            <span
              data-testid="support-request-ref"
              className="font-mono font-semibold text-on-surface tabular-nums"
            >
              #{shortRef}
            </span>
          </div>

          <p className="text-sm text-on-surface-variant leading-relaxed">
            O teu pedido (<strong className="text-on-surface">{getSupportTypeLabel(submittedInfo.type)}</strong>) ficou associado à conta{" "}
            <span className="font-mono text-on-surface">{user?.email}</span>
            {workspace ? (
              <>
                {" "}
                no workspace <span className="font-mono text-on-surface">{workspace.name}</span>
              </>
            ) : null}
            .
          </p>

          {!submittedInfo.notified && (
            <p className="rounded-sm border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning leading-relaxed">
              O pedido ficou gravado na plataforma, mas o envio automático de alerta por e-mail
              falhou. Se for urgente, envia a referência #{shortRef} para {targetInbox}.
            </p>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            {workspace && (
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setPage("dashboard")}
              >
                Voltar ao Centro de Ações
              </Button>
            )}
            <Button
              type="button"
              variant={workspace ? "outline" : "primary"}
              size="md"
              onClick={() => {
                clearSupportDraft(draftKey);
                setSubmittedInfo(null);
                setForm({
                  name: user?.name ?? "",
                  email: user?.email ?? "",
                  type: user ? "suporte" : "demo",
                  message: "",
                });
              }}
            >
              Novo pedido
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const headerCopy =
    activeTab === "manual"
      ? {
          title: "Ajuda & Manual por Módulo",
          subtitle:
            "Guia prático de cada funcionalidade do Ghost Profile ou contacto direto com a equipa.",
        }
      : (PAGE_HEADINGS[form.type] ?? PAGE_HEADINGS.suporte);

  const handleAskSupportFromManual = (
    moduleGuide: HelpModuleGuide,
    type: SupportRequestType,
  ) => {
    setForm((prev) => ({
      ...prev,
      type,
      message:
        prev.message.trim().length > 0
          ? prev.message
          : `[Módulo: ${moduleGuide.title}] `,
    }));
    setActiveTab("contact");
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-2">
          <PageHeader title={headerCopy.title} subtitle={headerCopy.subtitle} />
          {activeTab === "contact" && (
            <p className="inline-flex items-center gap-1.5 font-mono text-xs text-on-surface-variant">
              <Icon icon={Clock} size={13} className="text-primary" />
              <span>Tempo médio de resposta: até 24 horas úteis</span>
            </p>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Secções de Ajuda e Suporte"
          className="inline-flex items-center rounded-md border border-outline-variant bg-surface-container-low p-1 gap-1 self-start sm:self-auto"
        >
          <button
            id="support-tab-manual"
            type="button"
            role="tab"
            aria-selected={activeTab === "manual"}
            aria-controls="support-panel-manual"
            tabIndex={activeTab === "manual" ? 0 : -1}
            onClick={() => setActiveTab("manual")}
            onKeyDown={(e) =>
              handleTabListKeyDown(e, ["manual", "contact"] as const, "manual", setActiveTab, (k) => `support-tab-${k}`)
            }
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              activeTab === "manual"
                ? "bg-surface text-on-surface border border-outline-variant"
                : "text-on-surface-variant hover:text-on-surface border border-transparent"
            }`}
          >
            <Icon icon={BookOpen} size={14} />
            <span>Manual por Módulo</span>
          </button>
          <button
            id="support-tab-contact"
            type="button"
            role="tab"
            aria-selected={activeTab === "contact"}
            aria-controls="support-panel-contact"
            tabIndex={activeTab === "contact" ? 0 : -1}
            onClick={() => setActiveTab("contact")}
            onKeyDown={(e) =>
              handleTabListKeyDown(e, ["manual", "contact"] as const, "contact", setActiveTab, (k) => `support-tab-${k}`)
            }
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              activeTab === "contact"
                ? "bg-surface text-on-surface border border-outline-variant"
                : "text-on-surface-variant hover:text-on-surface border border-transparent"
            }`}
          >
            <Icon icon={MessageSquare} size={14} />
            <span>Falar com a Equipa</span>
          </button>
        </div>
      </div>

      {activeTab === "manual" ? (
        <div
          id="support-panel-manual"
          role="tabpanel"
          aria-labelledby="support-tab-manual"
        >
          <HelpManualPanel
            initialModuleId={manualModuleId}
            canNavigateToModules={Boolean(user && workspace)}
            onOpenModule={(page) => setPage(page)}
            onAskSupport={handleAskSupportFromManual}
          />
        </div>
      ) : (
        <div
          id="support-panel-contact"
          role="tabpanel"
          aria-labelledby="support-tab-contact"
          className="max-w-2xl space-y-6"
        >

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error/30 bg-error/10 p-4 space-y-2.5 text-sm text-error"
        >
          <p>{error}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <a
              href={buildFallbackMailto()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-error/40 bg-surface px-3 font-medium text-error hover:bg-error/5"
            >
              <Icon icon={Mail} size={13} />
              <span>Enviar por e-mail para {directEmail}</span>
            </a>
          </div>
        </div>
      )}

      {!user && (
        <div className="rounded-md border border-outline-variant bg-surface-container-low p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-sm text-on-surface-variant leading-relaxed">
            Sem sessão iniciada, preenchemos o pedido diretamente no teu cliente de e-mail. Se já
            tens conta, entra para acompanhar o estado e histórico na aplicação.
          </p>
          {onGoToLogin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onGoToLogin}
              className="shrink-0"
            >
              Entrar
            </Button>
          )}
        </div>
      )}

      <Card>
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label
              htmlFor="support-name"
              className="block text-xs font-medium text-on-surface mb-1.5"
            >
              Nome completo
            </label>
            <input
              id="support-name"
              type="text"
              required
              maxLength={MAX_NAME_LEN}
              disabled={submitting}
              placeholder="Ex.: Ana Mateus"
              className={INPUT_CLASS}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          {user ? (
            <div>
              <label
                htmlFor="support-account-email"
                className="block text-xs font-medium text-on-surface mb-1.5"
              >
                E-mail da conta (associado ao pedido)
              </label>
              <input
                id="support-account-email"
                type="email"
                readOnly
                disabled
                aria-readonly="true"
                value={user.email}
                className="w-full h-[44px] rounded-sm border border-outline-variant bg-surface-container-low px-3 font-mono text-xs text-on-surface-variant"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="support-email"
                className="block text-xs font-medium text-on-surface mb-1.5"
              >
                E-mail para resposta
              </label>
              <input
                id="support-email"
                type="email"
                required
                autoComplete="email"
                disabled={submitting}
                placeholder="nome@empresa.ao"
                className={INPUT_CLASS}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          )}

          <div>
            <label
              htmlFor="support-type"
              className="block text-xs font-medium text-on-surface mb-1.5"
            >
              Categoria do pedido
            </label>
            <select
              id="support-type"
              disabled={submitting}
              className={SELECT_CLASS}
              value={form.type}
              onChange={(e) =>
                setForm({
                  ...form,
                  type: e.target.value as SupportRequestType,
                })
              }
            >
              <option value="suporte">Suporte técnico</option>
              <option value="faturacao">Faturação e Kwanzas</option>
              <option value="demo">Solicitar demonstração ou Platinum</option>
              <option value="privacidade">Privacidade e dados pessoais</option>
            </select>
          </div>

          {workspace && (
            <p className="font-mono text-xs text-on-surface-variant">
              Workspace associado: <span className="text-on-surface">{workspace.name}</span>
            </p>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="support-message"
                className="block text-xs font-medium text-on-surface"
              >
                Mensagem
              </label>
              <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                {form.message.length}/{MAX_MESSAGE_LEN}
              </span>
            </div>
            <textarea
              id="support-message"
              required
              rows={5}
              maxLength={MAX_MESSAGE_LEN}
              disabled={submitting}
              placeholder={
                form.type === "faturacao"
                  ? "Indica a referência de pagamento (ex.: GP-...) ou dúvida sobre o plano."
                  : form.type === "privacidade"
                    ? "Descreve o teu pedido ao abrigo da Lei n.º 22/11 ou do RGPD."
                    : "Descreve o contexto ou questão para que possamos ajudar mais depressa."
              }
              className="w-full rounded-sm border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
            />
          </div>

          <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
            <Button type="submit" variant="primary" size="md" disabled={submitting}>
              {submitting
                ? "A enviar..."
                : form.type === "demo"
                  ? "Solicitar demonstração"
                  : "Enviar pedido"}
            </Button>

            {onOpenLegal && (
              <button
                type="button"
                onClick={() => onOpenLegal("privacidade")}
                className="text-xs text-on-surface-variant hover:text-primary underline underline-offset-2"
              >
                Consultar Política de Privacidade
              </button>
            )}
          </div>
        </form>
      </Card>

      {user && myRequests.length > 0 && (
        <section aria-labelledby="my-support-history-heading" className="space-y-3">
          <h2
            id="my-support-history-heading"
            className="font-serif text-lg font-medium text-on-surface"
          >
            Os teus pedidos recentes
          </h2>
          <div className="space-y-2.5">
            {myRequests.map((req) => {
              const statusMeta = SUPPORT_STATUS_META[req.status];
              return (
                <article
                  key={req.id}
                  className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-on-surface-variant tabular-nums">
                        #{req.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="font-medium text-on-surface">
                        {getSupportTypeLabel(req.type)}
                      </span>
                      <span className={`px-2 py-0.5 rounded-xs border ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <span className="font-mono text-on-surface-variant">
                      {formatDateTimePt(req.createdAt)}
                    </span>
                  </div>
                  <p className="text-on-surface-variant leading-relaxed line-clamp-2 whitespace-pre-wrap">
                    {req.message}
                  </p>
                  {req.publicReply && (
                    <div className="rounded-sm border border-primary/25 bg-surface-container-low p-2.5 text-on-surface">
                      <strong className="font-semibold">Resposta da equipa:</strong>{" "}
                      <span className="whitespace-pre-wrap">{req.publicReply}</span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="rounded-md border border-outline-variant bg-surface-container-low p-4 space-y-1">
        <p className="text-sm text-on-surface-variant">
          <strong className="font-semibold text-on-surface">Contacto direto:</strong> comercial e
          suporte em{" "}
          <a
            href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
            className="text-primary underline underline-offset-2 hover:text-primary-active"
          >
            {SUPPORT_CONTACT_EMAIL}
          </a>
          {" · "}privacidade e dados em{" "}
          <a
            href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
            className="text-primary underline underline-offset-2 hover:text-primary-active"
          >
            {PRIVACY_CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>
        </div>
      )}
    </div>
  );
}
