import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Globe, KeyRound, Link2, Plug, PowerOff, RefreshCw } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { useAppStore } from "../../lib/appState";
import { getSupabaseClient } from "../../lib/authService";
import {
  connectBluesky,
  deleteLiveConnection,
  importZernioAccounts,
  isDeliveryWorkerConfigured,
  listLiveConnections,
  listZernioAccounts,
  openOAuthAuthorizeUrl,
  saveZernioApiKey,
  startMastodonOAuth,
  startOAuthConnection,
  startZernioConnect,
  type ZernioRemoteAccount,
} from "../../lib/channelOAuthService";
import {
  CHANNEL_PLATFORMS,
  disconnectChannelConnection,
  listChannelConnections,
  upsertChannelConnection,
  type ChannelConnection,
  type ChannelConnectionStatus,
  type ChannelPlatform,
  type ChannelTransport,
} from "../../lib/multichannelService";

interface MultiChannelConnectionsPanelProps {
  workspaceId: string;
  refreshTrigger?: number;
}

const PLATFORM_META: Record<
  ChannelPlatform,
  {
    label: string;
    handlePlaceholder: string;
    supportsZernio: boolean;
    directNote: string;
  }
> = {
  linkedin: {
    label: "LinkedIn",
    handlePlaceholder: "linkedin.com/in/nome",
    supportsZernio: true,
    directNote: "OAuth oficial OpenID + w_member_social ou ponte Zernio.",
  },
  x: {
    label: "X (Twitter)",
    handlePlaceholder: "@utilizador",
    supportsZernio: true,
    directNote: "OAuth 2.0 PKCE (API Direta) ou Zernio sem Developer App.",
  },
  threads: {
    label: "Threads",
    handlePlaceholder: "@utilizador",
    supportsZernio: true,
    directNote: "API oficial Meta Threads ou Zernio sem Developer App.",
  },
  bluesky: {
    label: "Bluesky",
    handlePlaceholder: "nome.bsky.social",
    supportsZernio: true,
    directNote: "AT Protocol (App Password) ou ligação gerida via Zernio.",
  },
  mastodon: {
    label: "Mastodon",
    handlePlaceholder: "@utilizador",
    supportsZernio: true,
    directNote: "Instância federada HTTPS (OAuth direto) ou Zernio.",
  },
};

function statusLabel(status: ChannelConnectionStatus | "disconnected"): {
  text: string;
  classes: string;
} {
  switch (status) {
    case "connected":
      return {
        text: "Ligado",
        classes: "border-success/30 bg-success/10 text-success",
      };
    case "pending":
      return {
        text: "Pendente",
        classes: "border-warning/30 bg-warning/10 text-warning",
      };
    case "expired":
      return {
        text: "Expirado",
        classes: "border-warning/30 bg-warning/10 text-warning",
      };
    case "error":
      return {
        text: "Erro",
        classes: "border-error/30 bg-error/10 text-error",
      };
    case "revoked":
    case "disconnected":
    default:
      return {
        text: "Desligado",
        classes: "border-outline-variant bg-surface-container-low text-on-surface-variant",
      };
  }
}

export default function MultiChannelConnectionsPanel({
  workspaceId,
  refreshTrigger = 0,
}: MultiChannelConnectionsPanelProps) {
  const toast = useToast();
  const user = useAppStore((s) => s.user);
  const workerConfigured = isDeliveryWorkerConfigured();
  const hasAuthenticatedSession = Boolean(
    user && !user.demo && (user.accessToken || getSupabaseClient()),
  );
  const isLiveMode = workerConfigured && hasAuthenticatedSession;

  const [connections, setConnections] = useState<ChannelConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Estado do editor manual/fallback (modo demo ou sem delivery-worker)
  const [editingPlatform, setEditingPlatform] = useState<ChannelPlatform | null>(null);
  const [editingConnectionId, setEditingConnectionId] = useState<string | undefined>(undefined);
  const [transport, setTransport] = useState<ChannelTransport>("zernio");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [instanceUrl, setInstanceUrl] = useState("https://mastodon.social");
  const [saving, setSaving] = useState(false);

  // Estado dos fluxos reais (Live Mode)
  const [startingOAuthPlatform, setStartingOAuthPlatform] = useState<ChannelPlatform | null>(null);
  const [bskyHandle, setBskyHandle] = useState("");
  const [bskyAppPassword, setBskyAppPassword] = useState("");
  const [savingBluesky, setSavingBluesky] = useState(false);
  const [mastodonLiveInstance, setMastodonLiveInstance] = useState("https://mastodon.social");
  const [authorizingMastodon, setAuthorizingMastodon] = useState(false);

  // Estado Zernio Hub (Live Mode)
  const [zernioHasKey, setZernioHasKey] = useState(false);
  const [zernioApiKeyInput, setZernioApiKeyInput] = useState("");
  const [savingZernioKey, setSavingZernioKey] = useState(false);
  const [zernioConnectChannel, setZernioConnectChannel] = useState<ChannelPlatform>("x");
  const [startingZernioConnect, setStartingZernioConnect] = useState(false);
  const [zernioAccounts, setZernioAccounts] = useState<ZernioRemoteAccount[]>([]);
  const [zernioLoading, setZernioLoading] = useState(false);
  const [zernioError, setZernioError] = useState<string | null>(null);
  const [selectedZernioIds, setSelectedZernioIds] = useState<string[]>([]);
  const [importingZernio, setImportingZernio] = useState(false);

  const [pendingDisconnect, setPendingDisconnect] = useState<ChannelConnection | null>(null);

  const loadConnections = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = isLiveMode
        ? await listLiveConnections(workspaceId)
        : await listChannelConnections(workspaceId);
      setConnections(list);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, isLiveMode]);

  const loadZernioAccounts = useCallback(async () => {
    if (!isLiveMode) return;
    setZernioLoading(true);
    setZernioError(null);
    try {
      const res = await listZernioAccounts(workspaceId);
      setZernioHasKey(res.hasKey);
      setZernioAccounts(res.accounts);
      setSelectedZernioIds((prev) =>
        prev.filter((id) => res.accounts.some((a) => a.accountId === id)),
      );
    } catch (err) {
      setZernioError((err as Error).message);
    } finally {
      setZernioLoading(false);
    }
  }, [workspaceId, isLiveMode]);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections, refreshTrigger]);

  useEffect(() => {
    if (isLiveMode) {
      void loadZernioAccounts();
    }
  }, [isLiveMode, loadZernioAccounts, refreshTrigger]);

  const openEditor = (platform: ChannelPlatform, existing?: ChannelConnection) => {
    setError(null);
    setEditingPlatform(platform);
    setEditingConnectionId(existing?.id);
    setTransport(existing?.transport ?? "zernio");
    setHandle(existing?.handle ?? "");
    setDisplayName(existing?.displayName ?? "");
    setInstanceUrl(existing?.instanceUrl ?? "https://mastodon.social");
    if (platform === "bluesky") {
      setBskyHandle(existing?.handle ?? "");
      setBskyAppPassword("");
    }
    if (platform === "mastodon") {
      setMastodonLiveInstance(existing?.instanceUrl ?? "https://mastodon.social");
    }
  };

  const closeEditor = () => {
    setEditingPlatform(null);
    setEditingConnectionId(undefined);
    setHandle("");
    setDisplayName("");
    setInstanceUrl("https://mastodon.social");
    setBskyHandle("");
    setBskyAppPassword("");
  };

  const handleSaveManualConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlatform) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await upsertChannelConnection(workspaceId, {
        id: editingConnectionId,
        provider: editingPlatform,
        transport,
        handle: handle.trim() || null,
        displayName: displayName.trim() || null,
        instanceUrl: editingPlatform === "mastodon" && transport === "direct" ? instanceUrl : null,
        status: "connected",
      });
      setConnections((prev) => {
        const exists = prev.some((c) => c.id === saved.id);
        return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved];
      });
      toast.success(
        `${PLATFORM_META[editingPlatform].label} ligado via ${
          transport === "direct" ? "API Direta" : "Zernio"
        }.`,
      );
      closeEditor();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleStartOAuth = async (platform: "x" | "threads") => {
    setError(null);
    setStartingOAuthPlatform(platform);
    try {
      const { authorizeUrl } = await startOAuthConnection(platform, { workspaceId });
      openOAuthAuthorizeUrl(authorizeUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStartingOAuthPlatform(null);
    }
  };

  const handleConnectBluesky = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBluesky(true);
    setError(null);
    try {
      const saved = await connectBluesky({
        workspaceId,
        handle: bskyHandle,
        appPassword: bskyAppPassword,
      });
      setConnections((prev) => {
        const exists = prev.some((c) => c.id === saved.id);
        return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved];
      });
      toast.success("Bluesky ligado com sucesso.");
      closeEditor();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBskyAppPassword("");
      setSavingBluesky(false);
    }
  };

  const handleAuthorizeMastodon = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthorizingMastodon(true);
    setError(null);
    try {
      const { authorizeUrl } = await startMastodonOAuth({
        workspaceId,
        instanceUrl: mastodonLiveInstance,
      });
      openOAuthAuthorizeUrl(authorizeUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAuthorizingMastodon(false);
    }
  };

  const handleSaveZernioKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingZernioKey(true);
    setZernioError(null);
    try {
      await saveZernioApiKey({ workspaceId, apiKey: zernioApiKeyInput });
      setZernioApiKeyInput("");
      setZernioHasKey(true);
      toast.success("Chave API Zernio guardada.");
      await loadZernioAccounts();
    } catch (err) {
      setZernioError((err as Error).message);
    } finally {
      setZernioApiKeyInput("");
      setSavingZernioKey(false);
    }
  };

  const handleStartZernioConnect = async () => {
    setStartingZernioConnect(true);
    setZernioError(null);
    try {
      const { authorizeUrl } = await startZernioConnect({
        workspaceId,
        channel: zernioConnectChannel,
      });
      openOAuthAuthorizeUrl(authorizeUrl);
    } catch (err) {
      setZernioError((err as Error).message);
    } finally {
      setStartingZernioConnect(false);
    }
  };

  const toggleZernioAccount = (accountId: string) => {
    setSelectedZernioIds((prev) =>
      prev.includes(accountId) ? prev.filter((id) => id !== accountId) : [...prev, accountId],
    );
  };

  const handleImportZernio = async () => {
    if (selectedZernioIds.length === 0) return;
    setImportingZernio(true);
    setZernioError(null);
    try {
      const res = await importZernioAccounts({
        workspaceId,
        accountIds: selectedZernioIds,
      });
      toast.success(`${res.importedCount} conta(s) Zernio importada(s).`);
      setSelectedZernioIds([]);
      await Promise.all([loadConnections(), loadZernioAccounts()]);
    } catch (err) {
      setZernioError((err as Error).message);
    } finally {
      setImportingZernio(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!pendingDisconnect) return;
    const target = pendingDisconnect;
    setPendingDisconnect(null);
    setError(null);
    try {
      if (isLiveMode) {
        await deleteLiveConnection(target.id, workspaceId);
        setConnections((prev) => prev.filter((c) => c.id !== target.id));
      } else {
        await disconnectChannelConnection(workspaceId, target.id);
        setConnections((prev) =>
          prev.map((c) => (c.id === target.id ? { ...c, status: "revoked" } : c)),
        );
      }
      toast.success(`Canal ${PLATFORM_META[target.provider].label} desligado.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const connectedCount = connections.filter((c) => c.status === "connected").length;

  return (
    <section
      aria-labelledby="multichannel-connections-heading"
      className="rounded-md border border-outline-variant bg-surface-container p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={Link2} size={18} className="text-primary" />
            <h2
              id="multichannel-connections-heading"
              className="font-serif text-xl font-medium text-on-surface"
            >
              Ligações Multi-Canal
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant max-w-2xl leading-relaxed">
            Gere contas de LinkedIn, X, Threads, Bluesky e Mastodon com transporte por API Direta ou
            Zernio (sem necessidade de registar Developer App própria).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-xs border border-outline-variant bg-surface-container-low px-2.5 py-1 font-mono text-xs tabular-nums text-on-surface-variant">
            {connectedCount}/{CHANNEL_PLATFORMS.length} canais ativos
          </span>
          <button
            type="button"
            onClick={() => void loadConnections()}
            disabled={loading}
            aria-label="Atualizar ligações multi-canal"
            className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-50"
          >
            <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-sm border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
        >
          {error}
        </div>
      )}

      <div className="divide-y divide-outline-variant border-t border-b border-outline-variant">
        {CHANNEL_PLATFORMS.map((platform) => {
          const meta = PLATFORM_META[platform];
          const conn =
            connections.find((c) => c.provider === platform && c.status === "connected") ??
            connections.find((c) => c.provider === platform && c.status !== "revoked") ??
            connections.find((c) => c.provider === platform);
          const isConnected = conn?.status === "connected";
          const badge = statusLabel(conn?.status ?? "disconnected");
          const isEditing = editingPlatform === platform;
          const isOAuthChannel = platform === "x" || platform === "threads";

          return (
            <div key={platform} data-testid={`channel-row-${platform}`} className="py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sans text-sm font-semibold text-on-surface">
                      {meta.label}
                    </span>
                    <span
                      className={`rounded-xs border px-2 py-0.5 font-mono text-xs ${badge.classes}`}
                    >
                      {badge.text}
                    </span>
                    {conn && conn.status !== "revoked" && (
                      <span className="rounded-xs border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs text-on-surface-variant">
                        {conn.transport === "direct" ? "API Direta" : "Zernio (sem Developer App)"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                    {conn?.handle ? (
                      <span className="font-mono tabular-nums text-on-surface">{conn.handle}</span>
                    ) : (
                      <span>{meta.directNote}</span>
                    )}
                    {conn?.instanceUrl && (
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-outline">
                        <Icon icon={Globe} size={12} />
                        {conn.instanceUrl}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isLiveMode && isOAuthChannel ? (
                    <button
                      type="button"
                      onClick={() => void handleStartOAuth(platform)}
                      disabled={startingOAuthPlatform === platform}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                        isConnected
                          ? "border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low"
                          : "bg-primary text-primary-foreground hover:bg-primary-active"
                      }`}
                    >
                      <Icon icon={isConnected ? Plug : CheckCircle2} size={14} />
                      <span>
                        {startingOAuthPlatform === platform
                          ? "A iniciar OAuth..."
                          : "Conectar via OAuth"}
                      </span>
                    </button>
                  ) : isLiveMode && platform === "linkedin" ? (
                    <span className="text-xs text-on-surface-variant">
                      OAuth na secção LinkedIn acima
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => (isEditing ? closeEditor() : openEditor(platform, conn))}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
                        isConnected
                          ? "border border-outline-variant bg-surface text-on-surface hover:bg-surface-container-low"
                          : "bg-primary text-primary-foreground hover:bg-primary-active"
                      }`}
                    >
                      <Icon icon={isConnected ? Plug : CheckCircle2} size={14} />
                      <span>
                        {isEditing ? "Fechar" : isConnected ? "Configurar" : `Ligar ${meta.label}`}
                      </span>
                    </button>
                  )}

                  {conn && conn.status !== "revoked" && (
                    <button
                      type="button"
                      onClick={() => setPendingDisconnect(conn)}
                      aria-label={`Desligar ${meta.label}`}
                      className="inline-flex items-center gap-1.5 rounded-sm border border-error/30 bg-surface px-3 py-1.5 text-xs font-medium text-error hover:bg-error/10 transition-colors"
                    >
                      <Icon icon={PowerOff} size={14} />
                      <span>Desligar</span>
                    </button>
                  )}
                </div>
              </div>

              {isEditing && isLiveMode && platform === "bluesky" && (
                <form
                  onSubmit={(e) => void handleConnectBluesky(e)}
                  className="rounded-sm bg-surface-container-low p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="bluesky-handle"
                        className="block text-xs font-medium text-on-surface"
                      >
                        Handle (@utilizador.bsky.social)
                      </label>
                      <input
                        id="bluesky-handle"
                        type="text"
                        value={bskyHandle}
                        onChange={(e) => setBskyHandle(e.target.value)}
                        placeholder="@utilizador.bsky.social"
                        className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="bluesky-app-password"
                        className="block text-xs font-medium text-on-surface"
                      >
                        App Password
                      </label>
                      <input
                        id="bluesky-app-password"
                        type="password"
                        autoComplete="off"
                        value={bskyAppPassword}
                        onChange={(e) => setBskyAppPassword(e.target.value)}
                        placeholder="xxxx-xxxx-xxxx-xxxx"
                        className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                      />
                    </div>
                  </div>

                  <p className="text-xs text-on-surface-variant">
                    A App Password é validada diretamente no servidor por HTTPS e nunca é guardada em
                    texto limpo neste dispositivo.
                  </p>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeEditor}
                      className="rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={savingBluesky}
                      className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                    >
                      {savingBluesky ? "A validar..." : "Conectar Bluesky"}
                    </button>
                  </div>
                </form>
              )}

              {isEditing && isLiveMode && platform === "mastodon" && (
                <form
                  onSubmit={(e) => void handleAuthorizeMastodon(e)}
                  className="rounded-sm bg-surface-container-low p-4 space-y-3"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="mastodon-live-instance"
                      className="block text-xs font-medium text-on-surface"
                    >
                      Instância
                    </label>
                    <input
                      id="mastodon-live-instance"
                      type="url"
                      value={mastodonLiveInstance}
                      onChange={(e) => setMastodonLiveInstance(e.target.value)}
                      placeholder="https://mastodon.social"
                      className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeEditor}
                      className="rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={authorizingMastodon}
                      className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                    >
                      {authorizingMastodon ? "A autorizar..." : "Autorizar Mastodon"}
                    </button>
                  </div>
                </form>
              )}

              {isEditing && !isLiveMode && (
                <form
                  onSubmit={(e) => void handleSaveManualConnection(e)}
                  className="rounded-sm bg-surface-container-low p-4 space-y-3"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor={`transport-${platform}`}
                        className="block text-xs font-medium text-on-surface"
                      >
                        Modo de transporte
                      </label>
                      <select
                        id={`transport-${platform}`}
                        value={transport}
                        onChange={(e) => setTransport(e.target.value as ChannelTransport)}
                        className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 text-xs text-on-surface focus:border-primary"
                      >
                        <option value="zernio">Zernio (sem Developer App)</option>
                        <option value="direct">API Direta (OAuth / App Password)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`handle-${platform}`}
                        className="block text-xs font-medium text-on-surface"
                      >
                        Handle / identificador
                      </label>
                      <input
                        id={`handle-${platform}`}
                        type="text"
                        value={handle}
                        onChange={(e) => setHandle(e.target.value)}
                        placeholder={meta.handlePlaceholder}
                        className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`display-name-${platform}`}
                        className="block text-xs font-medium text-on-surface"
                      >
                        Nome visível (opcional)
                      </label>
                      <input
                        id={`display-name-${platform}`}
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ex.: Ana Silva"
                        className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary"
                      />
                    </div>

                    {platform === "mastodon" && transport === "direct" && (
                      <div className="space-y-1">
                        <label
                          htmlFor="mastodon-instance-url"
                          className="block text-xs font-medium text-on-surface"
                        >
                          Instância Mastodon (HTTPS)
                        </label>
                        <input
                          id="mastodon-instance-url"
                          type="url"
                          value={instanceUrl}
                          onChange={(e) => setInstanceUrl(e.target.value)}
                          placeholder="https://mastodon.social"
                          className="h-9 w-full rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeEditor}
                      className="rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                    >
                      {saving ? "A guardar..." : "Guardar ligação"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>

      {isLiveMode && (
        <div
          data-testid="zernio-hub-panel"
          className="border-t border-outline-variant pt-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Icon icon={KeyRound} size={16} className="text-primary" />
                <h3 className="font-sans text-sm font-semibold text-on-surface">
                  Hub Zernio (Importação &amp; Ligação sem Developer App)
                </h3>
                <span
                  className={`rounded-xs border px-2 py-0.5 font-mono text-xs ${
                    zernioHasKey
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-outline-variant bg-surface-container-low text-on-surface-variant"
                  }`}
                >
                  {zernioHasKey ? "Chave configurada" : "Sem chave configurada"}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant">
                Guarda a chave API da Zernio, autoriza canais diretamente na Zernio ou importa contas
                já ligadas para este workspace.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadZernioAccounts()}
              disabled={zernioLoading}
              className="inline-flex items-center gap-1.5 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50"
            >
              <Icon icon={RefreshCw} size={14} className={zernioLoading ? "animate-spin" : ""} />
              <span>Atualizar contas Zernio</span>
            </button>
          </div>

          {zernioError && (
            <div
              role="alert"
              className="rounded-sm border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
            >
              {zernioError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <form
              onSubmit={(e) => void handleSaveZernioKey(e)}
              className="rounded-sm bg-surface-container-low p-4 space-y-2.5"
            >
              <label
                htmlFor="zernio-api-key"
                className="block text-xs font-medium text-on-surface"
              >
                Chave API Zernio
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="zernio-api-key"
                  type="password"
                  autoComplete="off"
                  value={zernioApiKeyInput}
                  onChange={(e) => setZernioApiKeyInput(e.target.value)}
                  placeholder={zernioHasKey ? "•••••••• (substituir chave)" : "zn_live_..."}
                  className="h-9 flex-1 min-w-0 rounded-sm border border-outline-variant bg-surface px-3 font-mono text-xs text-on-surface placeholder:text-outline focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={savingZernioKey || !zernioApiKeyInput.trim()}
                  className="h-9 shrink-0 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                >
                  {savingZernioKey ? "A guardar..." : "Guardar chave"}
                </button>
              </div>
            </form>

            <div className="rounded-sm bg-surface-container-low p-4 space-y-2.5">
              <label
                htmlFor="zernio-connect-channel"
                className="block text-xs font-medium text-on-surface"
              >
                Iniciar ligação na Zernio
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="zernio-connect-channel"
                  value={zernioConnectChannel}
                  onChange={(e) => setZernioConnectChannel(e.target.value as ChannelPlatform)}
                  className="h-9 flex-1 min-w-0 rounded-sm border border-outline-variant bg-surface px-3 text-xs text-on-surface focus:border-primary"
                >
                  {CHANNEL_PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {PLATFORM_META[p].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleStartZernioConnect()}
                  disabled={startingZernioConnect}
                  className="h-9 shrink-0 rounded-sm border border-outline-variant bg-surface px-3 text-xs font-medium text-on-surface hover:bg-surface-container-high disabled:opacity-50"
                >
                  {startingZernioConnect ? "A iniciar..." : "Ligar na Zernio"}
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {zernioLoading ? (
              <p className="text-xs text-on-surface-variant py-2">
                A carregar contas da Zernio...
              </p>
            ) : zernioAccounts.length === 0 ? (
              <p className="text-xs text-on-surface-variant py-2">
                {zernioHasKey
                  ? "Nenhuma conta encontrada na Zernio. Inicia uma ligação acima e atualiza a lista."
                  : "Guarda a tua chave API Zernio para listar e importar contas."}
              </p>
            ) : (
              <>
                <div className="divide-y divide-outline-variant border-t border-b border-outline-variant">
                  {zernioAccounts.map((acc) => {
                    const checked = selectedZernioIds.includes(acc.accountId);
                    return (
                      <label
                        key={acc.accountId}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleZernioAccount(acc.accountId)}
                            className="h-4 w-4 rounded-xs border-outline-variant text-primary focus:ring-primary"
                          />
                          <span className="rounded-xs border border-outline-variant bg-surface-container-low px-2 py-0.5 font-mono text-xs uppercase text-on-surface-variant">
                            {acc.channel}
                          </span>
                          <span className="font-mono text-on-surface truncate">{acc.handle}</span>
                          {acc.displayName && acc.displayName !== acc.handle && (
                            <span className="text-on-surface-variant truncate">
                              ({acc.displayName})
                            </span>
                          )}
                        </div>
                        {acc.alreadyImported && (
                          <span className="shrink-0 rounded-xs border border-success/30 bg-success/10 px-2 py-0.5 font-mono text-xs text-success">
                            Já importada
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs tabular-nums text-on-surface-variant">
                    {selectedZernioIds.length} selecionada(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleImportZernio()}
                    disabled={selectedZernioIds.length === 0 || importingZernio}
                    className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-active disabled:opacity-50"
                  >
                    {importingZernio ? "A importar..." : "Importar selecionadas"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDisconnect !== null}
        title={
          pendingDisconnect
            ? `Desligar ${PLATFORM_META[pendingDisconnect.provider].label}?`
            : "Desligar canal?"
        }
        description="As publicações agendadas para esta conta deixarão de ser enviadas até voltares a ligar o canal."
        confirmLabel="Sim, desligar"
        cancelLabel="Manter ligado"
        variant="danger"
        onConfirm={() => void handleConfirmDisconnect()}
        onCancel={() => setPendingDisconnect(null)}
      />
    </section>
  );
}
