import { useState } from "react";
import type { Workspace, WorkspaceRole } from "@ghost/domain";
import { AlertTriangle, Download, ShieldAlert, Trash2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { useAppStore, type SessionUser } from "../../lib/appState";
import {
  deleteWorkspaceInCloud,
  hydrateFromCloud,
  submitPrivacyErasureRequest,
} from "../../lib/authService";
import { mensagemDeErro } from "../../lib/copy";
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
      const [
        profile,
        stories,
        contentItems,
        publishTargets,
        contacts,
        leads,
        redactionRules,
        keywordProfile,
        evidence,
        referenceDocuments,
        auditEvents,
        members,
      ] = await Promise.all([
        store.getProfile(workspace.id),
        store.listStories(workspace.id),
        store.listContent(workspace.id),
        listPublishTargets(workspace.id),
        store.listContacts(workspace.id),
        store.listLeads(workspace.id),
        store.listRedactionRules(workspace.id),
        store.getKeywordProfile(workspace.id),
        store.listEvidence(workspace.id),
        store.listReferenceDocuments(workspace.id),
        store.listAuditEvents({ workspaceId: workspace.id, limit: 200 }),
        store.listWorkspaceMembers(workspace.id),
      ]);

      // Exportação estritamente sanitizada: nunca inclui tokens OAuth nem hashes/segredos de chaves API.
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: "ghost-profile-rgpd-v1",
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
        publishTargets,
        contacts,
        leads,
        redactionRules,
        keywordProfile,
        evidence,
        referenceDocuments,
        members,
        auditEvents,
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

      toast.success("Exportação JSON gerada com os dados do workspace.");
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
      const res = await submitPrivacyErasureRequest({
        userEmail: user.email,
        userName: user.name,
        scope: "account",
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAccountConfirmInput("");
      toast.success(
        isDemo
          ? "Simulação: pedido RGPD de eliminação de conta registado."
          : "Pedido RGPD de eliminação de conta enviado com sucesso. Receberás confirmação por e-mail.",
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
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Icon icon={ShieldAlert} size={18} className="text-primary" />
          <h2 id="rgpd-privacy-heading" className="font-serif text-xl font-medium text-on-surface">
            Privacidade &amp; Portabilidade de Dados (RGPD)
          </h2>
        </div>
        <p className="font-sans text-xs text-on-surface-variant max-w-2xl leading-relaxed">
          Exporta todos os dados editoriais deste workspace em formato JSON ou exerce o direito ao
          apagamento. Tokens OAuth e chaves API secretas nunca são incluídos na exportação.
        </p>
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
            Inclui perfil profissional, voz editorial, histórias, rascunhos, calendário, contactos,
            regras NDA, evidências, guias de referência e registo de atividade.
          </p>
        </div>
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

      <div className="rounded-md border border-error/30 bg-error/5 p-4 space-y-4">
        <div className="flex items-start gap-2.5">
          <Icon icon={AlertTriangle} size={16} className="text-error shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="font-sans text-sm font-semibold text-on-surface">
              Zona de Perigo — Eliminação Definitiva
            </h3>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              Estas ações são irreversíveis. Recomendamos transferir primeiro uma cópia JSON dos
              dados acima.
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
                className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-md bg-error px-4 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0"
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
                Escreve <strong className="text-on-surface">ELIMINAR CONTA</strong> para submeter
                o pedido RGPD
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
        description="Todos os conteúdos, histórias, calendário, regras NDA e membros associados a este workspace serão removidos sem possibilidade de recuperação."
        confirmLabel="Sim, eliminar workspace"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmDeleteWorkspace()}
        onCancel={() => setPendingDeleteWs(false)}
      />

      <ConfirmDialog
        open={pendingDeleteAccount}
        title="Submeter pedido RGPD de eliminação de conta?"
        description="Será registado um pedido formal de apagamento dos teus dados pessoais ao abrigo do RGPD."
        confirmLabel="Sim, enviar pedido"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmAccountErasure()}
        onCancel={() => setPendingDeleteAccount(false)}
      />
    </section>
  );
}
