import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  KeyRound,
  Mail,
  RefreshCw,
  Save,
  Send,
  Shield,
  ShieldPlus,
  Trash2,
} from "lucide-react";
import { PAYMENT_METHODS, type PaymentMethod } from "@ghost/domain";
import { useAppStore } from "../../lib/appState";
import {
  checkEmailServiceHealth,
  sendAdminTestEmail,
  type AdminTestEmailResult,
  type EmailServiceHealth,
} from "../../lib/notifications";
import type {
  AppStore,
  PlatformAdminUser,
  PlatformSettings,
} from "../../lib/store";
import {
  listTotpFactors,
  unenrollTotp,
  type TotpFactorSummary,
} from "../../lib/mfaService";
import { mensagemDeErro } from "../../lib/copy";
import { useToast } from "../ToastProvider";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { formatDateTimePt, type SchedulerHeartbeatRow } from "./adminTypes";

interface AdminSystemConfigTabProps {
  store: AppStore;
  currentUserId: string;
  heartbeat: SchedulerHeartbeatRow | null;
  heartbeatStaleMs: number;
}

const ALL_PAYMENT_METHODS = Object.keys(PAYMENT_METHODS) as PaymentMethod[];

export default function AdminSystemConfigTab({
  store,
  currentUserId,
  heartbeat,
  heartbeatStaleMs,
}: AdminSystemConfigTabProps) {
  const toast = useToast();
  const user = useAppStore((s) => s.user);

  // Platform Admins
  const [admins, setAdmins] = useState<PlatformAdminUser[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [removingAdmin, setRemovingAdmin] = useState<string | null>(null);
  const [pendingRemoveAdmin, setPendingRemoveAdmin] = useState<PlatformAdminUser | null>(null);

  // Global Platform Settings
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [defaultMonthlyTokens, setDefaultMonthlyTokens] = useState("100000");
  const [annualDiscountPct, setAnnualDiscountPct] = useState("20");
  const [enabledMethods, setEnabledMethods] = useState<PaymentMethod[]>([
    "transferencia",
    "multicaixa_express",
    "unitel_money",
    "referencia",
  ]);
  const [publishBatchSize, setPublishBatchSize] = useState("10");
  const [publishMaxAttempts, setPublishMaxAttempts] = useState("5");
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  // 2FA Factors
  const [totpFactors, setTotpFactors] = useState<TotpFactorSummary[]>([]);
  const [pendingUnenrollFactor, setPendingUnenrollFactor] = useState<TotpFactorSummary | null>(
    null,
  );
  const [unenrollingFactor, setUnenrollingFactor] = useState(false);

  // Email Transacional (Brevo)
  const [emailHealth, setEmailHealth] = useState<EmailServiceHealth | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [emailHealthError, setEmailHealthError] = useState<string | null>(null);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [lastTestEmailResult, setLastTestEmailResult] = useState<AdminTestEmailResult | null>(null);

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const loadEmailHealth = useCallback(async () => {
    const token = useAppStore.getState().user?.accessToken;
    if (!token) {
      setEmailHealth(null);
      setEmailHealthError(null);
      return;
    }
    setCheckingEmail(true);
    setEmailHealthError(null);
    try {
      const health = await checkEmailServiceHealth(token);
      setEmailHealth(health);
    } catch (err) {
      setEmailHealthError(
        mensagemDeErro(err, "Não foi possível validar a integração com a Brevo."),
      );
    } finally {
      setCheckingEmail(false);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setConfigError(null);
    try {
      const [adminsList, platformCfg, factors] = await Promise.all([
        store.listPlatformAdmins(),
        store.getPlatformSettings(),
        listTotpFactors(),
      ]);
      setAdmins(adminsList);
      setSettings(platformCfg);
      setDefaultMonthlyTokens(String(platformCfg.defaultMonthlyTokens));
      setAnnualDiscountPct(String(platformCfg.annualDiscountPct));
      setEnabledMethods(platformCfg.enabledPaymentMethods);
      setPublishBatchSize(String(platformCfg.publishBatchSize));
      setPublishMaxAttempts(String(platformCfg.publishMaxAttempts));
      setMaintenanceMode(platformCfg.maintenanceMode);
      setMaintenanceMessage(platformCfg.maintenanceMessage);
      setTotpFactors(factors);
    } catch (err) {
      setConfigError(
        mensagemDeErro(err, "Não foi possível carregar a configuração do sistema."),
      );
    } finally {
      setLoadingConfig(false);
    }
  }, [store]);

  useEffect(() => {
    void loadConfig();
    void loadEmailHealth();
  }, [loadConfig, loadEmailHealth]);

  const handleSendTestEmail = async () => {
    const token = useAppStore.getState().user?.accessToken;
    if (!token) {
      toast.error("Sessão cloud necessária para disparar e-mail de teste.");
      return;
    }
    setSendingTestEmail(true);
    setLastTestEmailResult(null);
    try {
      const res = await sendAdminTestEmail(token, "Verificação manual na Consola de Administração");
      setLastTestEmailResult(res);
      if (res.sent) {
        const providerLabel = res.provider === "brevo" ? "Brevo" : res.provider === "resend" ? "Resend (fallback)" : "e-mail";
        toast.success(`E-mail de teste enviado via ${providerLabel} para ${user?.email ?? "a tua caixa de entrada"}.`);
      } else {
        toast.error(res.brevoError || res.error || "Não foi possível enviar o e-mail de teste.");
      }
    } catch (err) {
      toast.error(mensagemDeErro(err, "Erro ao disparar o e-mail de teste."));
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleAddPlatformAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim();
    if (!email || addingAdmin) return;
    setAddingAdmin(true);
    try {
      const created = await store.addPlatformAdmin(email);
      setAdmins((prev) =>
        prev.some((a) => a.userId === created.userId) ? prev : [...prev, created],
      );
      setNewAdminEmail("");
      toast.success(`Administrador ${created.email} adicionado.`);
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível adicionar o administrador."));
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleRemovePlatformAdmin = async (admin: PlatformAdminUser) => {
    if (admin.userId === currentUserId) {
      toast.error("Não podes remover-te a ti próprio dos administradores da plataforma.");
      return;
    }
    if (admins.length <= 1) {
      toast.error("Deve permanecer pelo menos um administrador na plataforma.");
      return;
    }

    setRemovingAdmin(admin.userId);
    try {
      await store.removePlatformAdmin(admin.userId);
      setAdmins((prev) => prev.filter((a) => a.userId !== admin.userId));
      toast.success(`Administrador ${admin.email} removido.`);
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível remover o administrador."));
    } finally {
      setRemovingAdmin(null);
    }
  };

  const togglePaymentMethod = (method: PaymentMethod) => {
    setEnabledMethods((prev) => {
      if (prev.includes(method)) {
        if (prev.length === 1) {
          toast.error("Mantém pelo menos um método de pagamento ativo.");
          return prev;
        }
        return prev.filter((m) => m !== method);
      }
      return [...prev, method];
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;

    const monthly = Number(defaultMonthlyTokens);
    const discount = Number(annualDiscountPct);
    const batch = Number(publishBatchSize);
    const attempts = Number(publishMaxAttempts);

    if (
      !Number.isFinite(monthly) ||
      monthly < 0 ||
      !Number.isFinite(discount) ||
      discount < 0 ||
      discount > 90 ||
      !Number.isFinite(batch) ||
      batch < 1 ||
      !Number.isFinite(attempts) ||
      attempts < 1
    ) {
      toast.error("Verifica os valores numéricos das definições globais.");
      return;
    }

    setSavingSettings(true);
    try {
      const updated = await store.updatePlatformSettings({
        defaultMonthlyTokens: Math.round(monthly),
        annualDiscountPct: Math.round(discount),
        enabledPaymentMethods: enabledMethods,
        publishBatchSize: Math.round(batch),
        publishMaxAttempts: Math.round(attempts),
        maintenanceMode,
        maintenanceMessage: maintenanceMessage.trim(),
      });
      setSettings(updated);
      toast.success("Configurações globais guardadas.");
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível guardar as configurações globais."));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUnenrollFactor = async (factor: TotpFactorSummary) => {
    setUnenrollingFactor(true);
    try {
      await unenrollTotp(factor.id);
      setTotpFactors((prev) => prev.filter((f) => f.id !== factor.id));
      toast.success("Fator 2FA removido.");
    } catch (err) {
      toast.error(mensagemDeErro(err, "Não foi possível remover o fator 2FA."));
    } finally {
      setUnenrollingFactor(false);
    }
  };

  const heartbeatIsStale = heartbeat
    ? Date.now() - new Date(heartbeat.last_ok_at).getTime() > heartbeatStaleMs
    : false;
  const heartbeatHasIssues = heartbeat
    ? heartbeat.overdue_count > 0 || heartbeat.stuck_count > 0 || heartbeatIsStale
    : false;

  if (loadingConfig) {
    return (
      <div className="space-y-4" role="status" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-32 rounded-md bg-surface-container border border-outline-variant animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (configError) {
    return (
      <div
        role="alert"
        className="bg-surface-container border border-error/30 rounded-md p-6 text-center space-y-3"
      >
        <p className="text-sm text-error font-medium">{configError}</p>
        <button
          type="button"
          onClick={() => void loadConfig()}
          className="px-4 h-9 rounded-sm bg-primary text-primary-foreground text-[13px] font-medium"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="sr-only">Configuração do Sistema</h2>

      {/* 1. Platform Admins Management */}
      <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2">
            <Icon icon={Shield} size={17} className="text-primary" />
            <div>
              <h3 className="font-sans text-base font-semibold text-on-surface">
                Administradores da Plataforma
              </h3>
              <p className="text-xs text-on-surface-variant">
                Contas com acesso integral à consola de operações.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-on-surface-variant tabular-nums">
            {admins.length} {admins.length === 1 ? "admin" : "admins"}
          </span>
        </div>

        <form
          onSubmit={(e) => void handleAddPlatformAdmin(e)}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <label htmlFor="admin-add-platform-admin-email" className="sr-only">
            Email do novo administrador da plataforma
          </label>
          <input
            id="admin-add-platform-admin-email"
            type="email"
            required
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="email@equipa-plataforma.com"
            className="flex-1 px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
          />
          <button
            type="submit"
            disabled={addingAdmin || !newAdminEmail.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 h-[38px] rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors disabled:opacity-50"
          >
            <Icon icon={ShieldPlus} size={15} />
            <span>{addingAdmin ? "A adicionar..." : "Adicionar administrador"}</span>
          </button>
        </form>

        <div className="overflow-x-auto border border-outline-variant rounded-sm">
          <table className="w-full text-left border-collapse text-[13px]">
            <caption className="sr-only">Lista de administradores da plataforma</caption>
            <thead>
              <tr className="bg-surface-container-low border-b border-outline-variant text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                <th scope="col" className="py-2.5 px-4">
                  Administrador
                </th>
                <th scope="col" className="py-2.5 px-4">
                  Adicionado em
                </th>
                <th scope="col" className="py-2.5 px-4 text-right">
                  Ação
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {admins.map((admin) => {
                const isSelf = admin.userId === currentUserId;
                const isLastAdmin = admins.length <= 1;
                return (
                  <tr key={admin.userId}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-on-surface">
                          {admin.fullName || admin.email}
                        </span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded-xs text-xs bg-primary/10 text-primary font-medium">
                            Tu
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-on-surface-variant font-mono">
                        {admin.email}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-on-surface-variant tabular-nums">
                      {formatDateTimePt(admin.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={isSelf || isLastAdmin || removingAdmin === admin.userId}
                        onClick={() => setPendingRemoveAdmin(admin)}
                        aria-label={`Remover administrador ${admin.email}`}
                        title={
                          isSelf
                            ? "Não podes remover a tua própria conta"
                            : isLastAdmin
                              ? "Último administrador não pode ser removido"
                              : "Remover administrador"
                        }
                        className="inline-flex items-center gap-1 px-2.5 h-8 rounded-sm border border-error/30 bg-surface text-error hover:bg-error/10 text-[13px] font-medium transition-colors disabled:opacity-40"
                      >
                        <Icon icon={Trash2} size={13} />
                        <span>Remover</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Global Settings (`platform_settings`) */}
      <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant pb-3">
          <div>
            <h3 className="font-sans text-base font-semibold text-on-surface">
              Definições Globais da Plataforma
            </h3>
            <p className="text-xs text-on-surface-variant">
              Parâmetros operacionais de faturação, quotas padrão e publicação.
            </p>
          </div>
          {settings?.updatedAt && (
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              Atualizado: {formatDateTimePt(settings.updatedAt)}
            </span>
          )}
        </div>

        <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="cfg-default-monthly-tokens"
                className="block text-[13px] font-medium text-on-surface mb-1"
              >
                Tokens mensais padrão
              </label>
              <input
                id="cfg-default-monthly-tokens"
                type="number"
                min={0}
                value={defaultMonthlyTokens}
                onChange={(e) => setDefaultMonthlyTokens(e.target.value)}
                className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-annual-discount"
                className="block text-[13px] font-medium text-on-surface mb-1"
              >
                Desconto anual (%)
              </label>
              <input
                id="cfg-annual-discount"
                type="number"
                min={0}
                max={90}
                value={annualDiscountPct}
                onChange={(e) => setAnnualDiscountPct(e.target.value)}
                className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-publish-batch"
                className="block text-[13px] font-medium text-on-surface mb-1"
              >
                Tamanho do lote de publicação
              </label>
              <input
                id="cfg-publish-batch"
                type="number"
                min={1}
                value={publishBatchSize}
                onChange={(e) => setPublishBatchSize(e.target.value)}
                className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-publish-attempts"
                className="block text-[13px] font-medium text-on-surface mb-1"
              >
                Máx. tentativas de publicação
              </label>
              <input
                id="cfg-publish-attempts"
                type="number"
                min={1}
                value={publishMaxAttempts}
                onChange={(e) => setPublishMaxAttempts(e.target.value)}
                className="w-full px-3 h-[38px] text-[13px] font-mono tabular-nums rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
              />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium text-on-surface">
              Métodos de pagamento ativos
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {ALL_PAYMENT_METHODS.map((method) => {
                const checked = enabledMethods.includes(method);
                return (
                  <label
                    key={method}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-sm border border-outline-variant bg-surface-container-low text-[13px] text-on-surface"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePaymentMethod(method)}
                      className="rounded-xs"
                    />
                    <span>{PAYMENT_METHODS[method]}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-md bg-surface-container-low p-4 space-y-3">
            <label className="flex items-center gap-2.5 text-[13px] font-medium text-on-surface">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
              />
              <span>Modo de manutenção ativo</span>
            </label>

            <div>
              <label
                htmlFor="cfg-maintenance-message"
                className="block text-xs font-medium text-on-surface-variant mb-1"
              >
                Mensagem de manutenção
              </label>
              <input
                id="cfg-maintenance-message"
                type="text"
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                placeholder="Ex.: Manutenção programada em curso. Voltamos dentro de instantes."
                className="w-full px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-[13px] font-medium transition-colors disabled:opacity-50"
            >
              <Icon icon={Save} size={15} />
              <span>{savingSettings ? "A guardar..." : "Guardar configurações"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 3. Scheduler Health & 2FA Factors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Scheduler Health */}
        <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-outline-variant pb-3">
            <div className="flex items-center gap-2">
              <Icon icon={Activity} size={17} className="text-primary" />
              <h3 className="font-sans text-base font-semibold text-on-surface">
                Estado do Scheduler
              </h3>
            </div>
            <span
              className={`px-2 py-0.5 rounded-xs text-xs font-medium border ${
                !heartbeat
                  ? "bg-surface-container-low border-outline-variant text-on-surface-variant"
                  : heartbeatHasIssues
                    ? "bg-warning/10 border-warning/30 text-warning"
                    : "bg-success/10 border-success/30 text-success"
              }`}
            >
              {!heartbeat
                ? "Sem telemetria"
                : heartbeatHasIssues
                  ? "Atenção necessária"
                  : "Operacional"}
            </span>
          </div>

          {heartbeat ? (
            <dl className="grid grid-cols-2 gap-3 text-[13px]">
              <div className="rounded-sm bg-surface-container-low p-3">
                <dt className="text-xs text-on-surface-variant">Worker ID</dt>
                <dd className="mt-1 font-mono text-xs text-on-surface break-all">
                  {heartbeat.worker_id}
                </dd>
              </div>
              <div className="rounded-sm bg-surface-container-low p-3">
                <dt className="text-xs text-on-surface-variant">Último sinal OK</dt>
                <dd className="mt-1 font-mono text-xs text-on-surface tabular-nums">
                  {formatDateTimePt(heartbeat.last_ok_at)}
                </dd>
              </div>
              <div className="rounded-sm bg-surface-container-low p-3">
                <dt className="text-xs text-on-surface-variant">Publicações atrasadas</dt>
                <dd className="mt-1 font-mono font-semibold text-on-surface tabular-nums">
                  {heartbeat.overdue_count}
                </dd>
              </div>
              <div className="rounded-sm bg-surface-container-low p-3">
                <dt className="text-xs text-on-surface-variant">Jobs presos</dt>
                <dd className="mt-1 font-mono font-semibold text-on-surface tabular-nums">
                  {heartbeat.stuck_count}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-[13px] text-on-surface-variant">
              Nenhum registo recente encontrado em <span className="font-mono">scheduler_heartbeats</span>.
            </p>
          )}
        </section>

        {/* 2FA Factor Management */}
        <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-outline-variant pb-3">
            <div className="flex items-center gap-2">
              <Icon icon={KeyRound} size={17} className="text-primary" />
              <h3 className="font-sans text-base font-semibold text-on-surface">
                Fatores 2FA da Tua Conta
              </h3>
            </div>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {totpFactors.length} {totpFactors.length === 1 ? "fator" : "fatores"}
            </span>
          </div>

          {totpFactors.length === 0 ? (
            <p className="text-[13px] text-on-surface-variant">
              Nenhum fator TOTP registado para a sessão atual (ou sessão em modo local).
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant border border-outline-variant rounded-sm">
              {totpFactors.map((factor) => (
                <li
                  key={factor.id}
                  className="px-3.5 py-3 flex items-center justify-between gap-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-on-surface truncate">
                      {factor.friendlyName || "Autenticador TOTP"}
                    </p>
                    <p className="text-xs text-on-surface-variant font-mono">
                      {factor.status === "verified" ? "Verificado" : "Pendente"}
                      {factor.createdAt ? ` · ${formatDateTimePt(factor.createdAt)}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={unenrollingFactor}
                    onClick={() => setPendingUnenrollFactor(factor)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 h-8 rounded-sm border border-error/30 bg-surface text-error hover:bg-error/10 text-[13px] font-medium transition-colors disabled:opacity-50"
                  >
                    <Icon icon={Trash2} size={13} />
                    <span>Remover</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 4. Transactional Email (Brevo) Readiness */}
      <section className="bg-surface-container border border-outline-variant rounded-md p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2">
            <Icon icon={Mail} size={17} className="text-primary" />
            <div>
              <h3 className="font-sans text-base font-semibold text-on-surface">
                Serviço de E-mail Transacional (Brevo)
              </h3>
              <p className="text-xs text-on-surface-variant">
                Notificações de faturação, tickets de suporte e alertas operacionais.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkingEmail || !user?.accessToken}
              onClick={() => void loadEmailHealth()}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-surface border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-50"
            >
              <Icon icon={RefreshCw} size={13} className={checkingEmail ? "animate-spin" : undefined} />
              <span>{checkingEmail ? "A validar..." : "Revalidar estado"}</span>
            </button>
            <button
              type="button"
              disabled={sendingTestEmail || !user?.accessToken}
              onClick={() => void handleSendTestEmail()}
              className="inline-flex items-center gap-1.5 px-3 h-8 rounded-sm bg-primary hover:bg-primary-active text-primary-foreground text-xs font-medium transition-colors disabled:opacity-50"
            >
              <Icon icon={Send} size={13} />
              <span>{sendingTestEmail ? "A enviar teste..." : "Enviar e-mail de teste"}</span>
            </button>
          </div>
        </div>

        {!user?.accessToken ? (
          <p className="text-[13px] text-on-surface-variant">
            Modo local/offline ativo. Inicia sessão na cloud para inspecionar a conta Brevo e enviar e-mails de teste.
          </p>
        ) : emailHealthError ? (
          <div role="alert" className="rounded-sm border border-error/30 bg-error/10 p-3 text-xs text-error">
            {emailHealthError}
          </div>
        ) : emailHealth ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
            <div className="rounded-sm bg-surface-container-low p-3">
              <dt className="text-xs text-on-surface-variant">Ligação Brevo API</dt>
              <dd
                className={`mt-1 font-mono text-xs font-semibold ${
                  emailHealth.brevoValid ? "text-success" : "text-error"
                }`}
              >
                {emailHealth.brevoValid
                  ? `Operacional${emailHealth.brevoPlanType ? ` (${emailHealth.brevoPlanType})` : ""}`
                  : emailHealth.brevoConfigured
                    ? "Chave inválida / erro"
                    : "Não configurada"}
              </dd>
              {(emailHealth.brevoAccountEmail || emailHealth.brevoError) && (
                <dd className="mt-0.5 text-xs text-on-surface-variant break-all">
                  {emailHealth.brevoAccountEmail || emailHealth.brevoError}
                </dd>
              )}
            </div>

            <div className="rounded-sm bg-surface-container-low p-3">
              <dt className="text-xs text-on-surface-variant">Remetente configurado</dt>
              <dd className="mt-1 font-mono text-xs text-on-surface break-all">
                {emailHealth.brevoFromEmail
                  ? `${emailHealth.brevoFromName} <${emailHealth.brevoFromEmail}>`
                  : "Por omissão (noreply@ghostprofile.app)"}
              </dd>
            </div>

            <div className="rounded-sm bg-surface-container-low p-3">
              <dt className="text-xs text-on-surface-variant">Webhook de Faturação</dt>
              <dd
                className={`mt-1 font-mono text-xs font-semibold ${
                  emailHealth.billingWebhookConfigured ? "text-success" : "text-warning"
                }`}
              >
                {emailHealth.billingWebhookConfigured ? "Ativo e sincronizado" : "Pendente de sincronização"}
              </dd>
            </div>

            <div className="rounded-sm bg-surface-container-low p-3">
              <dt className="text-xs text-on-surface-variant">Fallback Resend</dt>
              <dd
                className={`mt-1 font-mono text-xs font-semibold ${
                  emailHealth.resendConfigured ? "text-success" : "text-on-surface-variant"
                }`}
              >
                {emailHealth.resendConfigured ? "Configurado" : "Não configurado"}
              </dd>
              {emailHealth.resendFrom && (
                <dd className="mt-0.5 text-xs text-on-surface-variant break-all">
                  {emailHealth.resendFrom}
                </dd>
              )}
            </div>
          </dl>
        ) : (
          <p className="text-[13px] text-on-surface-variant">A verificar estado da Brevo...</p>
        )}

        {lastTestEmailResult && (
          <div
            role="status"
            className={`rounded-sm border p-3 text-xs space-y-1 ${
              lastTestEmailResult.sent
                ? "border-success/30 bg-success/10 text-success"
                : "border-error/30 bg-error/10 text-error"
            }`}
          >
            <p className="font-semibold">
              {lastTestEmailResult.sent
                ? `Envio concluído com sucesso via ${lastTestEmailResult.provider === "brevo" ? "Brevo" : "Resend (fallback)"} para ${user?.email}.`
                : `Falha no envio de teste: ${lastTestEmailResult.error ?? "erro desconhecido"}`}
            </p>
            {lastTestEmailResult.brevoError && (
              <p className="text-on-surface">
                Detalhe Brevo: <span className="font-mono">{lastTestEmailResult.brevoError}</span>
              </p>
            )}
            {lastTestEmailResult.resendError && !lastTestEmailResult.sent && (
              <p className="text-on-surface">
                Detalhe Resend: <span className="font-mono">{lastTestEmailResult.resendError}</span>
              </p>
            )}
          </div>
        )}
      </section>

      {/* Confirm Remove Platform Admin */}
      <ConfirmDialog
        open={pendingRemoveAdmin !== null}
        title="Remover administrador da plataforma?"
        description={
          pendingRemoveAdmin
            ? `${pendingRemoveAdmin.email} perderá o acesso à Consola de Administração & Governança.`
            : undefined
        }
        variant="danger"
        confirmLabel="Remover administrador"
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingRemoveAdmin) return;
          const target = pendingRemoveAdmin;
          setPendingRemoveAdmin(null);
          void handleRemovePlatformAdmin(target);
        }}
        onCancel={() => setPendingRemoveAdmin(null)}
      />

      {/* Confirm Unenroll TOTP Factor */}
      <ConfirmDialog
        open={pendingUnenrollFactor !== null}
        title="Remover fator 2FA?"
        description={
          pendingUnenrollFactor
            ? `O autenticador "${pendingUnenrollFactor.friendlyName ?? "TOTP"}" será desassociado da tua conta.`
            : undefined
        }
        variant="danger"
        confirmLabel="Remover fator"
        cancelLabel="Cancelar"
        onConfirm={() => {
          if (!pendingUnenrollFactor) return;
          const factor = pendingUnenrollFactor;
          setPendingUnenrollFactor(null);
          void handleUnenrollFactor(factor);
        }}
        onCancel={() => setPendingUnenrollFactor(null)}
      />
    </div>
  );
}
