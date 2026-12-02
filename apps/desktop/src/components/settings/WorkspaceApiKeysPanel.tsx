import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorkspaceRole } from "@ghost/domain";
import { AlertTriangle, Check, Copy, KeyRound, Lock, Plus, RefreshCw, Trash2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { mensagemDeErro } from "../../lib/copy";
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
  isDemo?: boolean;
}

const SCOPE_META: Record<ApiKeyScope, { title: string; code: string; description: string }> = {
  read: {
    title: "Consulta de conteúdos e agenda",
    code: "read",
    description: "Consultar rascunhos, canais ligados, calendário editorial e fila de entregas.",
  },
  "draft:write": {
    title: "Criação e edição de rascunhos",
    code: "draft:write",
    description: "Criar e atualizar rascunhos e adaptações por plataforma.",
  },
  "schedule:write": {
    title: "Agendamento de publicações aprovadas",
    code: "schedule:write",
    description: "Agendar publicações apenas para conteúdos já aprovados no validador editorial.",
  },
  "publish:approved": {
    title: "Publicação de conteúdos aprovados",
    code: "publish:approved",
    description:
      "Iniciar publicação apenas em conteúdos com aprovação humana concluída (nunca publica rascunhos por aprovar).",
  },
};

const FALLBACK_MCP_ENDPOINT = "https://delivery.ghostprofile.app/mcp";

function resolveMcpEndpoint(): string {
  const workerUrl =
    (import.meta.env.VITE_DELIVERY_WORKER_URL as string | undefined)?.trim() || "";
  if (!workerUrl) return FALLBACK_MCP_ENDPOINT;
  const clean = workerUrl.replace(/\/+$/, "");
  return clean.endsWith("/mcp") ? clean : `${clean}/mcp`;
}

export default function WorkspaceApiKeysPanel({
  workspaceId,
  userId,
  currentUserRole,
  isDemo = false,
}: WorkspaceApiKeysPanelProps) {
  const toast = useToast();
  const roleResolved = currentUserRole !== null || isDemo;
  const canManageKeys =
    currentUserRole === "owner" || currentUserRole === "admin" || (isDemo && currentUserRole === null);

  const [keys, setKeys] = useState<WorkspaceApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>(["read", "draft:write"]);
  const [expiryDays, setExpiryDays] = useState<string>("90");
  const [creating, setCreating] = useState(false);

  const [revealedRawKey, setRevealedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const mcpEndpoint = useMemo(() => resolveMcpEndpoint(), []);

  const [pendingRevoke, setPendingRevoke] = useState<WorkspaceApiKey | null>(null);
  const [pendingRotate, setPendingRotate] = useState<WorkspaceApiKey | null>(null);
  const [rotating, setRotating] = useState(false);

  const loadKeys = useCallback(async () => {
    if (!roleResolved) return;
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
      setError(mensagemDeErro(err, "Não foi possível carregar as chaves de acesso."));
    } finally {
      setLoading(false);
    }
  }, [workspaceId, canManageKeys, roleResolved]);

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
    if (!canManageKeys || creating) return;
    setCreating(true);
    setError(null);
    try {
      const parsedDays = expiryDays === "never" ? null : Number(expiryDays);
      const created = await createWorkspaceApiKey(workspaceId, userId, {
        name: keyName,
        scopes: selectedScopes,
        expiresInDays: Number.isFinite(parsedDays) && parsedDays && parsedDays > 0 ? parsedDays : null,
      });
      setKeys((prev) => [created.apiKey, ...prev]);
      setRevealedRawKey(created.rawKey);
      setCopiedKey(false);
      setCopiedMcp(false);
      setKeyName("");
      toast.success("Chave criada. Copia-a agora: não voltará a ser exibida.");
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível criar a chave de acesso."));
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRotate = async () => {
    if (!pendingRotate || !canManageKeys || rotating) return;
    const target = pendingRotate;
    setPendingRotate(null);
    setRotating(true);
    setError(null);
    try {
      const remainingDays = target.expiresAt
        ? Math.max(30, Math.ceil((Date.parse(target.expiresAt) - Date.now()) / 86_400_000))
        : 90;
      const created = await createWorkspaceApiKey(workspaceId, userId, {
        name: target.name,
        scopes: target.scopes,
        expiresInDays: remainingDays,
      });
      await revokeWorkspaceApiKey(workspaceId, target.id);
      const revokedAt = new Date().toISOString();
      setKeys((prev) => [
        created.apiKey,
        ...prev.map((k) => (k.id === target.id ? { ...k, revokedAt } : k)),
      ]);
      setRevealedRawKey(created.rawKey);
      setCopiedKey(false);
      setCopiedMcp(false);
      toast.success(`Chave "${target.name}" rodada. Copia a nova chave acima e atualiza o teu cliente.`);
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível rodar esta chave."));
    } finally {
      setRotating(false);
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
      setError(mensagemDeErro(err, "Não foi possível revogar esta chave."));
    }
  };

  const mcpSnippet = useMemo(() => {
    if (!revealedRawKey) return null;
    return JSON.stringify(
      {
        mcpServers: {
          "ghost-profile": {
            url: mcpEndpoint,
            headers: {
              Authorization: `Bearer ${revealedRawKey}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [revealedRawKey, mcpEndpoint]);

  const copyText = async (text: string, kind: "key" | "mcp" | "url") => {
    try {
      await navigator.clipboard?.writeText(text);
      if (kind === "key") {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2500);
        toast.success("Chave copiada.");
      } else if (kind === "url") {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2500);
        toast.success("Endereço de integração copiado.");
      } else {
        setCopiedMcp(true);
        setTimeout(() => setCopiedMcp(false), 2500);
        toast.success("Configuração pronta para assistentes copiada.");
      }
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  };

  return (
    <section
      aria-labelledby="workspace-api-keys-heading"
      className="rounded-lg border border-outline-variant bg-surface-container p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={KeyRound} size={18} className="text-primary" />
            <h2
              id="workspace-api-keys-heading"
              className="font-serif text-xl font-medium text-on-surface"
            >
              Integrações Avançadas &amp; Chaves API
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant max-w-2xl leading-relaxed">
            Para equipas técnicas e integrações com assistentes externos (Claude Desktop, Cursor ou
            automações). Podes ignorar esta secção no uso editorial diário.
          </p>
        </div>

        <span className="rounded-md border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs font-medium text-on-surface-variant">
          Acesso: Proprietário / Administrador
        </span>
      </div>

      {!roleResolved ? (
        <p role="status" className="text-xs text-on-surface-variant">
          A verificar permissões do workspace...
        </p>
      ) : !canManageKeys ? (
        <div
          role="status"
          data-testid="api-keys-role-restricted"
          className="flex items-start gap-3 rounded-md bg-surface-container-low p-4 text-xs text-on-surface-variant"
        >
          <Icon icon={Lock} size={16} className="mt-0.5 shrink-0 text-outline" />
          <div className="space-y-1">
            <p className="font-medium text-on-surface">
              Gestão de chaves API restrita a proprietários e administradores.
            </p>
            <p>
              A tua função atual no workspace é de membro e não permite criar, consultar ou revogar
              chaves de integração.
            </p>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
            >
              {error}
            </div>
          )}

          {revealedRawKey && (
            <div
              role="region"
              aria-live="polite"
              aria-label="Chave API gerada"
              data-testid="revealed-api-key-box"
              className="rounded-md border border-success/40 bg-success/10 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-on-surface">
                    Guarda esta chave agora — não voltará a ser exibida após fechares este aviso.
                  </p>
                  {!copiedKey && !copiedMcp && (
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      Copia a chave ou o bloco de configuração abaixo antes de fechar.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setRevealedRawKey(null)}
                  className="min-h-[36px] rounded-md px-2.5 text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                >
                  Já guardei
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 break-all rounded-md border border-outline/40 bg-surface px-3 py-2 font-mono text-xs tabular-nums text-on-surface">
                  {revealedRawKey}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(revealedRawKey, "key")}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-active shrink-0 transition-colors"
                >
                  <Icon icon={copiedKey ? Check : Copy} size={14} />
                  <span>{copiedKey ? "Copiada" : "Copiar chave"}</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2 space-y-1.5">
                <label
                  htmlFor="new-api-key-name"
                  className="block text-xs font-medium text-on-surface"
                >
                  Nome da chave
                </label>
                <input
                  id="new-api-key-name"
                  type="text"
                  maxLength={80}
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Ex.: Assistente Editorial (Claude Desktop)"
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="new-api-key-expiry"
                  className="block text-xs font-medium text-on-surface"
                >
                  Validade da chave
                </label>
                <select
                  id="new-api-key-expiry"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                  className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-2.5 text-xs text-on-surface focus:border-primary"
                >
                  <option value="30">30 dias</option>
                  <option value="90">90 dias (recomendado)</option>
                  <option value="180">180 dias</option>
                  <option value="365">365 dias</option>
                  <option value="never">Sem expiração</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={creating || !keyName.trim() || selectedScopes.length === 0}
                className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-60 transition-colors"
              >
                <Icon icon={Plus} size={14} />
                <span>{creating ? "A gerar..." : "Gerar chave API"}</span>
              </button>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-on-surface">
                Permissões autorizadas para esta chave
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {API_KEY_SCOPES.map((scope) => {
                  const meta = SCOPE_META[scope];
                  const checked = selectedScopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className={`flex items-start gap-2.5 rounded-md border p-3 text-xs transition-colors ${
                        checked
                          ? "border-primary bg-primary/5"
                          : "border-outline-variant bg-surface hover:bg-surface-container-low"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`${meta.title} (${meta.code})`}
                        onChange={() => toggleScope(scope)}
                        className="mt-0.5 h-4 w-4 rounded-xs border-outline/40 accent-primary"
                      />
                      <span className="space-y-0.5">
                        <span className="block font-medium text-on-surface">{meta.title}</span>
                        <span className="block text-on-surface-variant leading-relaxed">
                          {meta.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {selectedScopes.includes("publish:approved") && (
              <div
                role="note"
                aria-live="polite"
                data-testid="rf05-publish-approved-warning"
                className="flex items-start gap-2.5 rounded-md border border-warning/40 bg-warning/10 p-3.5 text-xs text-on-surface"
              >
                <Icon icon={AlertTriangle} size={15} className="mt-0.5 shrink-0 text-warning" />
                <p className="leading-relaxed">
                  <strong>Controlo humano obrigatório:</strong> esta permissão só permite publicar
                  conteúdos que já tenham sido aprovados manualmente no fluxo editorial. Rascunhos
                  por aprovar continuam bloqueados no servidor.
                </p>
              </div>
            )}
          </form>

          <div className="border-t border-outline-variant pt-4 space-y-2.5">
            <h3 className="font-sans text-sm font-semibold text-on-surface">Chaves emitidas</h3>
            {loading ? (
              <p role="status" className="text-xs text-on-surface-variant">
                A carregar chaves...
              </p>
            ) : keys.length === 0 ? (
              <p className="text-xs text-on-surface-variant">
                Nenhuma chave de integração emitida para este workspace.
              </p>
            ) : (
              <div
                tabIndex={0}
                className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low"
              >
                <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-outline-variant bg-surface-container text-on-surface-variant">
                      <th className="py-2.5 px-3 font-medium">Nome</th>
                      <th className="py-2.5 px-3 font-medium">Identificador</th>
                      <th className="py-2.5 px-3 font-medium">Permissões</th>
                      <th className="py-2.5 px-3 font-medium">Criada em</th>
                      <th className="py-2.5 px-3 font-medium">Validade</th>
                      <th className="py-2.5 px-3 font-medium">Último uso</th>
                      <th className="py-2.5 px-3 font-medium">Estado</th>
                      <th className="py-2.5 px-3 text-right font-medium">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {keys.map((k) => {
                      const revoked = Boolean(k.revokedAt);
                      const expiresMs = k.expiresAt ? Date.parse(k.expiresAt) : null;
                      const isExpired = expiresMs !== null && !Number.isNaN(expiresMs) && expiresMs <= Date.now();
                      const daysUntilExpiry =
                        expiresMs !== null && !Number.isNaN(expiresMs) && !isExpired
                          ? Math.ceil((expiresMs - Date.now()) / 86_400_000)
                          : null;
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
                                  className="rounded-xs border border-outline-variant bg-surface px-1.5 py-0.5 text-xs text-on-surface-variant"
                                >
                                  {SCOPE_META[s]?.title ?? s}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-on-surface-variant">
                            {k.createdAt ? new Date(k.createdAt).toLocaleDateString("pt-PT") : "—"}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-on-surface-variant">
                            {k.expiresAt
                              ? new Date(k.expiresAt).toLocaleDateString("pt-PT")
                              : "Sem expiração"}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-on-surface-variant">
                            {k.lastUsedAt
                              ? new Date(k.lastUsedAt).toLocaleDateString("pt-PT")
                              : "Nunca usada"}
                          </td>
                          <td className="py-2.5 px-3">
                            {revoked ? (
                              <span className="rounded-xs border border-error/30 bg-error/10 px-2 py-0.5 text-xs font-medium text-error">
                                Revogada
                              </span>
                            ) : isExpired ? (
                              <span className="rounded-xs border border-error/30 bg-error/10 px-2 py-0.5 text-xs font-medium text-error">
                                Expirada
                              </span>
                            ) : daysUntilExpiry !== null && daysUntilExpiry <= 14 ? (
                              <span className="rounded-xs border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                                Expira em {daysUntilExpiry}d
                              </span>
                            ) : (
                              <span className="rounded-xs border border-success/30 bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                                Ativa
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {revoked ? (
                              <span className="font-mono text-xs text-outline">—</span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPendingRotate(k)}
                                  disabled={rotating}
                                  aria-label={`Rodar chave ${k.name}`}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-60"
                                >
                                  <Icon icon={RefreshCw} size={13} />
                                  <span>Rodar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingRevoke(k)}
                                  aria-label={`Revogar chave ${k.name}`}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-error/30 bg-surface px-2.5 py-1.5 text-xs font-medium text-error hover:bg-error/10 transition-colors"
                                >
                                  <Icon icon={Trash2} size={13} />
                                  <span>Revogar</span>
                                </button>
                              </div>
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

          <details
            open={Boolean(revealedRawKey)}
            className="border-t border-outline-variant pt-4 space-y-3"
          >
            <summary className="cursor-pointer font-sans text-sm font-semibold text-on-surface hover:text-primary transition-colors">
              Configuração técnica para assistentes externos (MCP)
            </summary>

            <div className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="mcp-endpoint-url"
                  className="block text-xs font-medium text-on-surface"
                >
                  Endereço do servidor MCP do workspace
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="mcp-endpoint-url"
                    type="url"
                    readOnly
                    value={mcpEndpoint}
                    className="h-[38px] flex-1 min-w-0 rounded-md border border-outline/40 bg-surface-container-low px-3 font-mono text-xs text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(mcpEndpoint, "url")}
                    className="inline-flex h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors shrink-0"
                  >
                    <Icon icon={copiedUrl ? Check : Copy} size={14} />
                    <span>{copiedUrl ? "Copiado" : "Copiar endereço"}</span>
                  </button>
                </div>
              </div>

              {mcpSnippet ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-on-surface-variant">
                      Bloco pronto a colar na configuração do Claude Desktop ou Cursor:
                    </p>
                    <button
                      type="button"
                      onClick={() => void copyText(mcpSnippet, "mcp")}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors"
                    >
                      <Icon icon={copiedMcp ? Check : Copy} size={14} />
                      <span>{copiedMcp ? "JSON copiado" : "Copiar JSON MCP"}</span>
                    </button>
                  </div>
                  <pre
                    data-testid="mcp-config-json"
                    className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low p-3.5 font-mono text-xs leading-relaxed text-on-surface"
                  >
                    {mcpSnippet}
                  </pre>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface-container-low p-3.5 text-xs text-on-surface-variant">
                  <span>
                    Gera uma nova chave API acima para obter o bloco de configuração JSON pronto com
                    o teu token secreto.
                  </span>
                  <button
                    type="button"
                    disabled
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant opacity-60"
                  >
                    <Icon icon={Copy} size={14} />
                    <span>Copiar JSON MCP</span>
                  </button>
                </div>
              )}
            </div>
          </details>
        </>
      )}

      <ConfirmDialog
        open={pendingRevoke !== null}
        title={pendingRevoke ? `Revogar chave "${pendingRevoke.name}"?` : "Revogar chave?"}
        description="Qualquer integração externa que utilize esta chave perderá imediatamente o acesso ao workspace."
        confirmLabel="Sim, revogar"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setPendingRevoke(null)}
      />

      <ConfirmDialog
        open={pendingRotate !== null}
        title={pendingRotate ? `Rodar chave "${pendingRotate.name}"?` : "Rodar chave?"}
        description="Será gerada uma nova chave secreta com as mesmas permissões e a chave atual será revogada imediatamente."
        confirmLabel="Sim, gerar nova chave"
        cancelLabel="Cancelar"
        variant="warning"
        onConfirm={() => void handleConfirmRotate()}
        onCancel={() => setPendingRotate(null)}
      />
    </section>
  );
}
