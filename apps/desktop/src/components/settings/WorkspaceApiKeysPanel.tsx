import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorkspaceRole } from "@ghost/domain";
import { AlertTriangle, Check, Copy, KeyRound, Lock, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import {
  API_KEY_SCOPES,
  createWorkspaceApiKey,
  listWorkspaceApiKeys,
  revokeWorkspaceApiKey,
  type ApiKeyScope,
  type WorkspaceApiKey,
} from "../../lib/multichannelService";

interface WorkspaceApiKeysPanelProps {
  workspaceId: string;
  userId: string;
  currentUserRole: WorkspaceRole | null;
}

const SCOPE_META: Record<ApiKeyScope, { label: string; description: string }> = {
  read: {
    label: "read",
    description: "Consultar rascunhos, canais ligados, agenda e fila de entregas.",
  },
  "draft:write": {
    label: "draft:write",
    description: "Criar e atualizar rascunhos e variantes por plataforma.",
  },
  "schedule:write": {
    label: "schedule:write",
    description: "Agendar publicações para conteúdos já aprovados pelo Content Gate.",
  },
  "publish:approved": {
    label: "publish:approved",
    description: "Disparar publicação imediata apenas para conteúdos aprovados (RF-05).",
  },
};

const DEFAULT_MCP_ENDPOINT = "https://delivery.ghostprofile.app/mcp";

function normalizeMcpEndpoint(raw: string): string {
  const clean = raw.trim().replace(/\/$/, "");
  if (!clean) return DEFAULT_MCP_ENDPOINT;
  return clean.endsWith("/mcp") ? clean : `${clean}/mcp`;
}

export default function WorkspaceApiKeysPanel({
  workspaceId,
  userId,
  currentUserRole,
}: WorkspaceApiKeysPanelProps) {
  const toast = useToast();
  const canManageKeys = currentUserRole === "owner" || currentUserRole === "admin";

  const [keys, setKeys] = useState<WorkspaceApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>(["read", "draft:write"]);
  const [creating, setCreating] = useState(false);

  const [revealedRawKey, setRevealedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [mcpEndpoint, setMcpEndpoint] = useState(DEFAULT_MCP_ENDPOINT);

  const [pendingRevoke, setPendingRevoke] = useState<WorkspaceApiKey | null>(null);

  const loadKeys = useCallback(async () => {
    if (!canManageKeys) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listWorkspaceApiKeys(workspaceId);
      setKeys(list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, canManageKeys]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageKeys) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createWorkspaceApiKey(workspaceId, userId, {
        name: keyName,
        scopes: selectedScopes,
      });
      setKeys((prev) => [created.apiKey, ...prev]);
      setRevealedRawKey(created.rawKey);
      setCopiedKey(false);
      setKeyName("");
      toast.success("Chave API gerada. Copia-a agora: não voltará a ser exibida.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!pendingRevoke) return;
    const target = pendingRevoke;
    setPendingRevoke(null);
    setError(null);
    try {
      await revokeWorkspaceApiKey(workspaceId, target.id);
      const revokedAt = new Date().toISOString();
      setKeys((prev) => prev.map((k) => (k.id === target.id ? { ...k, revokedAt } : k)));
      toast.success(`Chave "${target.name}" revogada.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const mcpSnippet = useMemo(() => {
    const token = revealedRawKey ?? "<COLOCA_A_TUA_CHAVE_GP_LIVE>";
    return JSON.stringify(
      {
        mcpServers: {
          "ghost-profile": {
            url: normalizeMcpEndpoint(mcpEndpoint),
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [revealedRawKey, mcpEndpoint]);

  const copyText = async (text: string, kind: "key" | "mcp") => {
    try {
      await navigator.clipboard?.writeText(text);
      if (kind === "key") {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2500);
        toast.success("Chave API copiada.");
      } else {
        setCopiedMcp(true);
        setTimeout(() => setCopiedMcp(false), 2500);
        toast.success("Configuração MCP copiada.");
      }
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  return (
    <section
      aria-labelledby="workspace-api-keys-heading"
      className="rounded-md border border-outline-variant bg-surface-container p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={KeyRound} size={18} className="text-primary" />
            <h2
              id="workspace-api-keys-heading"
              className="font-serif text-xl font-medium text-on-surface"
            >
              Chaves API &amp; Servidor MCP
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant max-w-2xl leading-relaxed">
            Emite chaves com escopo restrito para ligar clientes MCP (Claude Desktop, Cursor ou
            automações internas) ao endpoint <span className="font-mono">/mcp</span> deste workspace.
          </p>
        </div>

        <span className="rounded-xs border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs text-on-surface-variant">
          Acesso: owner / admin
        </span>
      </div>

      {!canManageKeys ? (
        <div
          role="status"
          data-testid="api-keys-role-restricted"
          className="flex items-start gap-3 rounded-sm bg-surface-container-low p-4 text-xs text-on-surface-variant"
        >
          <Icon icon={Lock} size={16} className="mt-0.5 shrink-0 text-outline" />
          <div className="space-y-1">
            <p className="font-medium text-on-surface">
              Gestão de chaves API restrita a proprietários e administradores.
            </p>
            <p>
              O teu papel atual ({currentUserRole ?? "member"}) não permite criar, consultar ou
              revogar chaves de acesso MCP.
            </p>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-sm border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
            >
              {error}
            </div>
          )}

          {revealedRawKey && (
            <div
              role="region"
              aria-label="Chave API gerada"
              data-testid="revealed-api-key-box"
              className="rounded-sm border border-success/40 bg-success/10 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-on-surface">
                  Guarda esta chave agora — não voltará a ser exibida após fechares este aviso.
                </p>
                <button
                  type="button"
                  onClick={() => setRevealedRawKey(null)}
                  className="text-xs font-medium text-on-surface-variant hover:text-on-surface"
                >
                  Já guardei
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 break-all rounded-sm border border-outline-variant bg-surface px-3 py-2 font-mono text-xs tabular-nums text-on-surface">
                  {revealedRawKey}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(revealedRawKey, "key")}
                  className="inline-flex items-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-active shrink-0"
                >
                  <Icon icon={copiedKey ? Check : Copy} size={14} />
                  <span>{copiedKey ? "Copiada" : "Copiar chave"}</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div className="md:col-span-2 space-y-1">
                <label
                  htmlFor="new-api-key-name"
                  className="block text-xs font-medium text-on-surface"
                >
                  Nome da chave
                </label>
                <input
                  id="new-api-key-name"
                  type="text"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Ex.: Claude Desktop · Editorial"
                  className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={creating || !keyName.trim() || selectedScopes.length === 0}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
              >
                <Icon icon={Plus} size={14} />
                <span>{creating ? "A gerar..." : "Gerar chave API"}</span>
              </button>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-on-surface">
                Permissões (scopes)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {API_KEY_SCOPES.map((scope) => {
                  const meta = SCOPE_META[scope];
                  const checked = selectedScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className={`flex items-start gap-2.5 rounded-sm border p-2.5 text-xs transition-colors ${
                        checked
                          ? "border-primary bg-primary/5"
                          : "border-outline-variant bg-surface hover:bg-surface-container-low"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleScope(scope)}
                        className="mt-0.5 rounded-xs border-outline-variant text-primary"
                      />
                      <span className="space-y-0.5">
                        <span className="block font-mono font-medium text-on-surface">
                          {meta.label}
                        </span>
                        <span className="block text-on-surface-variant">{meta.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {selectedScopes.includes("publish:approved") && (
              <div
                role="note"
                data-testid="rf05-publish-approved-warning"
                className="flex items-start gap-2.5 rounded-sm border border-warning/40 bg-warning/10 p-3 text-xs text-on-surface"
              >
                <Icon icon={AlertTriangle} size={15} className="mt-0.5 shrink-0 text-warning" />
                <p className="leading-relaxed">
                  <strong>Aviso RF-05:</strong> o scope{" "}
                  <code className="font-mono">publish:approved</code> autoriza clientes MCP a
                  disparar publicação imediata apenas em rascunhos que já tenham sido aprovados por
                  um utilizador e validados pelo Content Gate. Rascunhos em estado{" "}
                  <code className="font-mono">draft</code> continuam bloqueados no servidor.
                </p>
              </div>
            )}
          </form>

          <div className="border-t border-outline-variant pt-4 space-y-2">
            <h3 className="font-sans text-sm font-semibold text-on-surface">Chaves emitidas</h3>
            {loading ? (
              <p className="text-xs text-on-surface-variant">A carregar chaves...</p>
            ) : keys.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                Nenhuma chave API emitida para este workspace.
              </p>
            ) : (
              <div className="overflow-x-auto border-t border-b border-outline-variant">
                <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-outline-variant bg-surface-container-low text-on-surface-variant">
                      <th className="py-2.5 px-3 font-medium">Nome</th>
                      <th className="py-2.5 px-3 font-medium">Prefixo</th>
                      <th className="py-2.5 px-3 font-medium">Scopes</th>
                      <th className="py-2.5 px-3 font-medium">Estado</th>
                      <th className="py-2.5 px-3 text-right font-medium">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {keys.map((k) => {
                      const revoked = Boolean(k.revokedAt);
                      return (
                        <tr key={k.id} data-testid={`api-key-row-${k.id}`}>
                          <td className="py-2.5 px-3 font-medium text-on-surface">{k.name}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-on-surface-variant">
                            {k.prefix}...
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap gap-1">
                              {k.scopes.map((s) => (
                                <span
                                  key={s}
                                  className="rounded-xs border border-outline-variant bg-surface-container-low px-1.5 py-0.5 font-mono text-xs text-on-surface-variant"
                                >
                                  {s}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            {revoked ? (
                              <span className="rounded-xs border border-error/30 bg-error/10 px-2 py-0.5 font-mono text-xs text-error">
                                Revogada
                              </span>
                            ) : (
                              <span className="rounded-xs border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-xs text-success">
                                Ativa
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {revoked ? (
                              <span className="font-mono text-xs text-outline">—</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingRevoke(k)}
                                aria-label={`Revogar chave ${k.name}`}
                                className="inline-flex items-center gap-1 rounded-sm border border-error/30 px-2.5 py-1 text-xs font-medium text-error hover:bg-error/10 transition-colors"
                              >
                                <Icon icon={Trash2} size={13} />
                                <span>Revogar</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="border-t border-outline-variant pt-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-sans text-sm font-semibold text-on-surface">
                  Configuração cliente MCP
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Cola este bloco JSON no teu cliente compatível com Streamable HTTP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(mcpSnippet, "mcp")}
                className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
              >
                <Icon icon={copiedMcp ? Check : Copy} size={14} />
                <span>{copiedMcp ? "JSON copiado" : "Copiar JSON MCP"}</span>
              </button>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="mcp-endpoint-url"
                className="block text-xs font-medium text-on-surface"
              >
                URL do endpoint MCP
              </label>
              <input
                id="mcp-endpoint-url"
                type="url"
                value={mcpEndpoint}
                onChange={(e) => setMcpEndpoint(e.target.value)}
                placeholder={DEFAULT_MCP_ENDPOINT}
                className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
              />
            </div>
            <pre
              data-testid="mcp-config-json"
              className="overflow-x-auto rounded-sm bg-surface-container-low p-3.5 font-mono text-xs leading-relaxed text-on-surface"
            >
              {mcpSnippet}
            </pre>
          </div>
        </>
      )}

      <ConfirmDialog
        open={pendingRevoke !== null}
        title={pendingRevoke ? `Revogar chave "${pendingRevoke.name}"?` : "Revogar chave?"}
        description="Qualquer cliente MCP que utilize esta chave perderá imediatamente o acesso ao workspace."
        confirmLabel="Sim, revogar"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setPendingRevoke(null)}
      />
    </section>
  );
}
