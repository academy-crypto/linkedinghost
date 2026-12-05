import { useState } from "react";
import type { Workspace, WorkspaceRole } from "@ghost/domain";
import { AlertTriangle, Download, ShieldAlert, Trash2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import EditorialEquityCard from "../EditorialEquityCard";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { useAppStore, type SessionUser } from "../../lib/appState";
import {
  deleteWorkspaceInCloud,
  hydrateFromCloud,
  submitPrivacyErasureRequest,
} from "../../lib/authService";
import { mensagemDeErro } from "../../lib/copy";
import { exportEditorialArchiveMarkdown, triggerFileDownload } from "../../lib/editorialExport";
import { LEGAL_CONFIG } from "../../lib/legalConfig";
import { listPublishTargets } from "../../lib/multichannelService";
import { useOnboardingStore } from "../../stores/onboarding";

interface WorkspacePrivacyPanelProps {
  workspace: Workspace;
  user: SessionUser | null;
  currentUserRole: WorkspaceRole | null;
}

export default function WorkspacePrivacyPanel({
  workspace,
  user,
  currentUserRole,
}: WorkspacePrivacyPanelProps) {
  const toast = useToast();
  const store = useAppStore((s) => s.store);
  const availableWorkspaces = useAppStore((s) => s.availableWorkspaces);
  const setAvailableWorkspaces = useAppStore((s) => s.setAvailableWorkspaces);
  const setWorkspace = useAppStore((s) => s.setWorkspace);
  const setCurrentUserRole = useAppStore((s) => s.setCurrentUserRole);
  const setNeedsWelcome = useAppStore((s) => s.setNeedsWelcome);
  const setPage = useAppStore((s) => s.setPage);

  const isDemo = Boolean(user?.demo);
  const isOwner = currentUserRole === "owner" || (isDemo && currentUserRole === null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [wsConfirmInput, setWsConfirmInput] = useState("");
  const [pendingDeleteWs, setPendingDeleteWs] = useState(false);
  const [deletingWs, setDeletingWs] = useState(false);

  const [accountConfirmInput, setAccountConfirmInput] = useState("");
  const [pendingDeleteAccount, setPendingDeleteAccount] = useState(false);
  const [requestingAccountDelete, setRequestingAccountDelete] = useState(false);

  const handleExportJson = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const auditLimit = 1000;
      const [
        profile,
        stories,
        contentItems,
        calendarEntries,
        mediaItems,
        publishTargets,
        contacts,
        leads,
        engagements,
        redactionRules,
        keywordProfile,
        evidence,
        referenceDocuments,
        profileAudits,
        maturitySnapshots,
        billingRequests,
        creditTransactions,
        pendingInvitations,
        auditEvents,
        members,
      ] = await Promise.all([
        store.getProfile(workspace.id),
        store.listStories(workspace.id),
        store.listContent(workspace.id),
        store.listAllCalendarEntries(workspace.id),
        store.listMediaItems(workspace.id),
        listPublishTargets(workspace.id),
        store.listContacts(workspace.id),
        store.listLeads(workspace.id),
        store.listEngagements(workspace.id),
        store.listRedactionRules(workspace.id),
        store.getKeywordProfile(workspace.id),
        store.listEvidence(workspace.id),
        store.listReferenceDocuments(workspace.id),
        store.listAudits(workspace.id),
        store.listMaturitySnapshots(workspace.id),
        store.listBillingRequests(workspace.id),
        store.listCreditTransactions(workspace.id),
        store.listPendingInvitations(workspace.id),
        store.listAuditEvents({ workspaceId: workspace.id, limit: auditLimit }),
        store.listWorkspaceMembers(workspace.id),
      ]);

      // Exportação estritamente sanitizada: nunca inclui tokens OAuth nem hashes/segredos de chaves API.
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: "ghost-profile-rgpd-v1",
        framework: "Lei n.º 22/11 (Angola) & RGPD",
        workspace: {
          id: workspace.id,
          name: workspace.name,
          persona: workspace.persona,
          voice: workspace.voice,
          profile: workspace.profile ?? null,
          createdAt: workspace.createdAt,
          updatedAt: workspace.updatedAt,
        },
        profile,
        stories,
        contentItems,
        calendarEntries,
        mediaItems,
        publishTargets,
        contacts,
        leads,
        engagements,
        redactionRules,
        keywordProfile,
        evidence,
        referenceDocuments,
        profileAudits,
        maturitySnapshots,
        billingRequests,
        creditTransactions,
        pendingInvitations,
        members,
        auditEvents,
        auditEventsMeta: {
          limit: auditLimit,
          returned: auditEvents.length,
          truncated: auditEvents.length >= auditLimit,
        },
      };

      const slug =
        workspace.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "workspace";
      const fileName = `ghost-profile-export-${slug}-${new Date().toISOString().slice(0, 10)}.json`;

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success("Exportação JSON completa gerada com os dados do workspace.");
    } catch (err) {
      setExportError(mensagemDeErro(err, "Não foi possível exportar os dados deste workspace."));
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmDeleteWorkspace = async () => {
    setPendingDeleteWs(false);
    if (!isOwner || deletingWs) return;
    setDeletingWs(true);
    try {
      if (!isDemo) {
        const res = await deleteWorkspaceInCloud(workspace.id);
        if (!res.ok) {
          if (res.fallbackToSupport && user?.email) {
            const supportRes = await submitPrivacyErasureRequest({
              userEmail: user.email,
              userName: user.name,
              scope: "workspace",
              workspaceId: workspace.id,
              workspaceName: workspace.name,
            });
            if (supportRes.ok) {
              toast.success(
                "Pedido de eliminação do workspace registado. A equipa de privacidade irá concluí-lo em breve.",
              );
              setWsConfirmInput("");
              return;
            }
          }
          toast.error(mensagemDeErro(res.error, "Não foi possível eliminar este workspace."));
          return;
        }
      }

      const remaining = availableWorkspaces.filter((w) => w.workspace.id !== workspace.id);
      setAvailableWorkspaces(remaining);
      setWsConfirmInput("");

      if (remaining.length > 0) {
        const next = remaining[0]!;
        if (!isDemo) {
          await hydrateFromCloud(next.workspace.id, store).catch(() => {});
        }
        setWorkspace(next.workspace);
        setCurrentUserRole(next.role);
        setNeedsWelcome(next.welcomedAt === null);
        toast.success(`Workspace "${workspace.name}" eliminado. Mudámos para "${next.workspace.name}".`);
        setPage("dashboard");
      } else {
        setWorkspace(null);
        setCurrentUserRole(null);
        useOnboardingStore.getState().resetOnboarding();
        toast.success(`Workspace "${workspace.name}" eliminado.`);
        setPage("onboarding");
      }
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível eliminar este workspace."));
    } finally {
      setDeletingWs(false);
    }
  };

  const handleConfirmAccountErasure = async () => {
    setPendingDeleteAccount(false);
    if (!user?.email || requestingAccountDelete) return;
    setRequestingAccountDelete(true);
    try {
      if (isDemo) {
        const demoReq = await store.createSupportRequest({
          userId: user.id,
          email: user.email,
          name: user.name?.trim() || user.email,
          type: "privacidade",
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          message: `[Pedido de Privacidade Self-Service]\nPedido: Eliminação completa da conta pessoal (${user.email}) ao abrigo da Lei n.º 22/11 e RGPD.`,
        });
        setAccountConfirmInput("");
        toast.success(
          `Simulação: pedido de privacidade #${demoReq.id.slice(0, 8).toUpperCase()} registado.`,
        );
        return;
      }

      const res = await submitPrivacyErasureRequest({
        userEmail: user.email,
        userName: user.name,
        scope: "account",
        workspaceId: workspace.id,
        workspaceName: workspace.name,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAccountConfirmInput("");
      const refNote = res.requestId ? ` (Ref. #${res.requestId.slice(0, 8).toUpperCase()})` : "";
      toast.success(
        `Pedido de eliminação de conta enviado para ${LEGAL_CONFIG.emails.privacy}${refNote}. Receberás confirmação por e-mail.`,
      );
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível enviar o pedido de eliminação de conta."));
    } finally {
      setRequestingAccountDelete(false);
    }
  };

  const wsNameMatches = wsConfirmInput.trim() === workspace.name.trim();
  const accountPhraseMatches = accountConfirmInput.trim().toUpperCase() === "ELIMINAR CONTA";

  return (
    <section
      aria-labelledby="rgpd-privacy-heading"
      className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={ShieldAlert} size={18} className="text-primary" />
            <h2 id="rgpd-privacy-heading" className="font-serif text-xl font-medium text-on-surface">
              Privacidade &amp; Portabilidade de Dados (Lei n.º 22/11 &amp; RGPD)
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant max-w-2xl leading-relaxed">
            Exporta os dados editoriais, calendário, média, CRM e histórico de faturação deste
            workspace em JSON ou exerce o direito ao apagamento. Tokens OAuth, App Passwords e
            chaves API secretas nunca são incluídos na exportação.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPage("privacidade")}
          className="inline-flex min-h-[36px] items-center rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface-container-low transition-colors"
        >
          Ver Centro Legal &amp; DPA
        </button>
      </div>

      {exportError && (
        <div
          role="alert"
          className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
        >
          {exportError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface-container-low p-4">
        <div className="space-y-1 max-w-xl">
          <h3 className="font-sans text-sm font-semibold text-on-surface">
            Exportar dados do workspace (JSON)
          </h3>
          <p className="text-xs text-on-surface-variant leading-relaxed">
            Inclui perfil, voz editorial, histórias, rascunhos, calendário completo, biblioteca de
            média, contactos, leads, interações, regras NDA, evidências, guias, faturação e
            auditoria (até 1 000 eventos).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const [
                  stories,
                  evidences,
                  rules,
                  contacts,
                  contentItems,
                  mediaItems,
                  keywords,
                  leads,
                  maturitySnapshots,
                ] = await Promise.all([
                  store.listStories(workspace.id).catch(() => []),
                  store.listEvidence(workspace.id).catch(() => []),
                  store.listRedactionRules(workspace.id).catch(() => []),
                  store.listContacts(workspace.id).catch(() => []),
                  store.listContent(workspace.id).catch(() => []),
                  typeof store.listMediaItems === "function"
                    ? store.listMediaItems(workspace.id).catch(() => [])
                    : Promise.resolve([]),
                  store.getKeywordProfile(workspace.id).catch(() => null),
                  store.listLeads(workspace.id).catch(() => []),
                  store.listMaturitySnapshots(workspace.id).catch(() => []),
                ]);
                const md = exportEditorialArchiveMarkdown({
                  workspace,
                  stories,
                  evidences,
                  redactionRules: rules,
                  contacts,
                  contentItems,
                  mediaItems,
                  keywords,
                  leads,
                  maturitySnapshots,
                  profile: workspace.profile ?? null,
                });
                triggerFileDownload(
                  md,
                  `ghost-profile-acervo-${workspace.id.slice(0, 8)}.md`,
                  "text/markdown;charset=utf-8",
                );
                toast.success("Acervo editorial exportado em Markdown.");
              } catch (e) {
                toast.error(mensagemDeErro(e, "Não foi possível exportar o acervo."));
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-outline-variant bg-surface px-4 py-2 text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <Icon icon={Download} size={15} />
            <span>Exportar Acervo (Markdown)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            disabled={exporting}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-outline-variant bg-surface px-4 py-2 text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-60"
          >
            <Icon icon={Download} size={15} />
            <span>{exporting ? "A preparar JSON..." : "Exportar dados (JSON)"}</span>
          </button>
        </div>
      </div>

      <EditorialEquityCard compact />

      <div className="rounded-md border border-error/30 bg-error/5 p-4 space-y-4">
        <div className="flex items-start gap-2.5">
          <Icon icon={AlertTriangle} size={16} className="text-error shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="font-sans text-sm font-semibold text-on-surface">
              Zona de Perigo — Eliminação Definitiva
            </h3>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              A eliminação remove conteúdos editoriais, ficheiros de média (Storage e R2) e tokens
              no Cofre de imediato. Por obrigação fiscal legal ({LEGAL_CONFIG.fiscalRetentionYears}{" "}
              anos), os comprovativos e registos de pagamento em Kwanzas são mantidos de forma
              segregada.
            </p>
          </div>
        </div>

        {isOwner && (
          <div className="border-t border-error/20 pt-3.5 space-y-2.5">
            <p className="text-xs font-medium text-on-surface">
              Eliminar este workspace (<span className="font-mono">{workspace.name}</span>)
            </p>
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="rgpd-confirm-ws-name"
                  className="block text-xs text-on-surface-variant mb-1"
                >
                  Escreve exatamente <strong className="text-on-surface">{workspace.name}</strong>{" "}
                  para desbloquear
                </label>
                <input
                  id="rgpd-confirm-ws-name"
                  type="text"
                  value={wsConfirmInput}
                  onChange={(e) => setWsConfirmInput(e.target.value)}
                  placeholder={workspace.name}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-error"
                />
              </div>
              <button
                type="button"
                disabled={!wsNameMatches || deletingWs}
                onClick={() => setPendingDeleteWs(true)}
                className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-md bg-error px-4 text-xs font-medium text-on-error hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0"
              >
                <Icon icon={Trash2} size={14} />
                <span>{deletingWs ? "A eliminar..." : "Eliminar workspace"}</span>
              </button>
            </div>
          </div>
        )}

        <div className="border-t border-error/20 pt-3.5 space-y-2.5">
          <p className="text-xs font-medium text-on-surface">
            Solicitar eliminação da conta pessoal ({user?.email ?? "utilizador"})
          </p>
          <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
            <div className="flex-1 min-w-0">
              <label
                htmlFor="rgpd-confirm-account-phrase"
                className="block text-xs text-on-surface-variant mb-1"
              >
                Escreve <strong className="text-on-surface">ELIMINAR CONTA</strong> para enviar o
                pedido para {LEGAL_CONFIG.emails.privacy}
              </label>
              <input
                id="rgpd-confirm-account-phrase"
                type="text"
                value={accountConfirmInput}
                onChange={(e) => setAccountConfirmInput(e.target.value)}
                placeholder="ELIMINAR CONTA"
                className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-error"
              />
            </div>
            <button
              type="button"
              disabled={!accountPhraseMatches || requestingAccountDelete}
              onClick={() => setPendingDeleteAccount(true)}
              className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-md border border-error/40 bg-surface px-4 text-xs font-medium text-error hover:bg-error/10 disabled:opacity-50 transition-colors shrink-0"
            >
              <span>{requestingAccountDelete ? "A enviar..." : "Pedir eliminação da conta"}</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pendingDeleteWs}
        title={`Eliminar definitivamente "${workspace.name}"?`}
        description="Todos os conteúdos, histórias, calendário, média em Storage/R2, regras NDA e ligações OAuth deste workspace serão apagados de imediato. Registos fiscais de faturação permanecem arquivados por 5 anos por imposição legal."
        confirmLabel="Sim, eliminar workspace"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmDeleteWorkspace()}
        onCancel={() => setPendingDeleteWs(false)}
      />

      <ConfirmDialog
        open={pendingDeleteAccount}
        title="Submeter pedido de eliminação de conta?"
        description="Será registado um pedido formal de apagamento dos teus dados pessoais ao abrigo da Lei n.º 22/11 (Angola) e do RGPD, tratado pela equipa de privacidade até 30 dias."
        confirmLabel="Sim, enviar pedido"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmAccountErasure()}
        onCancel={() => setPendingDeleteAccount(false)}
      />
    </section>
  );
}
