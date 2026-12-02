import { useCallback, useEffect, useState } from "react";
import { Check, Copy, KeyRound, Lock, QrCode, ShieldCheck, Trash2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { updateAccountPassword } from "../../lib/authService";
import { mensagemDeErro } from "../../lib/copy";
import {
  enrollTotp,
  getMfaStatus,
  unenrollTotp,
  verifyTotpCode,
  type MfaStatus,
  type TotpEnrollmentData,
} from "../../lib/mfaService";

interface AccountSecurityPanelProps {
  isDemo?: boolean;
  userProvider?: "email" | "linkedin";
}

function toQrImageSrc(qrCode: string): string {
  const trimmed = qrCode.trim();
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

export default function AccountSecurityPanel({
  isDemo = false,
  userProvider,
}: AccountSecurityPanelProps) {
  const toast = useToast();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [enrollment, setEnrollment] = useState<TotpEnrollmentData | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [pendingUnenrollId, setPendingUnenrollId] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await getMfaStatus();
      setStatus(next);
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível consultar o estado da autenticação em 2 passos."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleStartEnroll = async () => {
    setEnrolling(true);
    setError(null);
    try {
      const data = await enrollTotp("Ghost Profile");
      setEnrollment(data);
      setCode("");
      setCopiedSecret(false);
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível iniciar a configuração da autenticação em 2 passos."));
    } finally {
      setEnrolling(false);
    }
  };

  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await verifyTotpCode(enrollment.factorId, code);
      setEnrollment(null);
      setCode("");
      toast.success("Autenticação em 2 passos ativada com sucesso.");
      await loadStatus();
    } catch (err) {
      setError(mensagemDeErro(err, "Código inválido. Confirma os 6 dígitos da tua aplicação autenticadora."));
    } finally {
      setVerifying(false);
    }
  };

  const handleConfirmUnenroll = async () => {
    if (!pendingUnenrollId) return;
    const factorId = pendingUnenrollId;
    setPendingUnenrollId(null);
    setError(null);
    try {
      await unenrollTotp(factorId);
      toast.success("Autenticação em 2 passos desativada.");
      await loadStatus();
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível remover o fator de segurança."));
    }
  };

  const handleCopySecret = async () => {
    if (!enrollment?.secret) return;
    try {
      await navigator.clipboard?.writeText(enrollment.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2500);
      toast.success("Chave secreta copiada.");
    } catch {
      toast.error("Não foi possível copiar a chave secreta.");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemo || savingPassword) return;
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError("A palavra-passe precisa de pelo menos 8 caracteres com letra e número.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("As palavras-passe não coincidem.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await updateAccountPassword(newPassword);
      if (!res.ok) {
        setPasswordError(res.error);
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess("Palavra-passe atualizada com sucesso.");
      toast.success("Palavra-passe atualizada.");
    } catch (err) {
      setPasswordError(mensagemDeErro(err, "Não foi possível atualizar a palavra-passe."));
    } finally {
      setSavingPassword(false);
    }
  };

  const verifiedFactors = (status?.factors ?? []).filter((f) => f.status === "verified");
  const isCloudAvailable = !isDemo && status?.mode === "cloud";

  return (
    <section
      aria-labelledby="account-security-heading"
      className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={ShieldCheck} size={18} className="text-primary" />
            <h2
              id="account-security-heading"
              className="font-serif text-xl font-medium text-on-surface"
            >
              Segurança da Conta (Autenticação em 2 Passos)
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant leading-relaxed max-w-2xl">
            Protege o acesso ao teu workspace com um código temporário de 6 dígitos gerado numa
            aplicação autenticadora (Google Authenticator, 1Password ou Authy).
          </p>
        </div>

        {!loading && (
          <span
            className={`px-2.5 py-1 rounded-md border text-xs font-medium ${
              verifiedFactors.length > 0
                ? "bg-success/10 text-success border-success/30"
                : "bg-surface-container-low text-on-surface-variant border-outline-variant"
            }`}
          >
            {isDemo || status?.mode === "demo"
              ? "Modo demonstração"
              : verifiedFactors.length > 0
                ? "Ativa"
                : "Desativada"}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p role="status" className="text-xs text-on-surface-variant">
          A verificar estado de segurança da conta...
        </p>
      ) : !isCloudAvailable ? (
        <div className="flex items-start gap-3 rounded-md bg-surface-container-low p-4 text-xs text-on-surface-variant">
          <Icon icon={Lock} size={16} className="mt-0.5 shrink-0 text-outline" />
          <p className="leading-relaxed">
            A autenticação em 2 passos fica disponível quando acedes com uma conta cloud autenticada.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {verifiedFactors.length > 0 && (
            <div className="divide-y divide-outline-variant border-t border-b border-outline-variant">
              {verifiedFactors.map((factor) => (
                <div
                  key={factor.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-medium text-on-surface">
                      {factor.friendlyName || "Aplicação autenticadora"}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Código temporário (TOTP) · Verificado
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingUnenrollId(factor.id)}
                    aria-label={`Desativar ${factor.friendlyName || "autenticação em 2 passos"}`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-error/30 bg-surface px-3 py-1.5 text-xs font-medium text-error hover:bg-error/10 transition-colors"
                  >
                    <Icon icon={Trash2} size={14} />
                    <span>Desativar</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {!enrollment ? (
            <div className="flex items-center justify-between flex-wrap gap-3">
              <p className="text-xs text-on-surface-variant">
                {verifiedFactors.length > 0
                  ? "Podes adicionar uma segunda aplicação autenticadora como cópia de segurança."
                  : "Ativa a verificação em 2 passos para impedir acessos não autorizados ao teu perfil executivo."}
              </p>
              <button
                type="button"
                onClick={() => void handleStartEnroll()}
                disabled={enrolling}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors disabled:opacity-60"
              >
                <Icon icon={QrCode} size={15} />
                <span>{enrolling ? "A preparar..." : "Configurar 2 passos"}</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleVerifyEnroll(e)}
              className="rounded-md bg-surface-container-low p-4 space-y-4 border border-outline-variant"
            >
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <img
                  src={toQrImageSrc(enrollment.qrCode)}
                  alt="Código QR para aplicação autenticadora"
                  className="h-36 w-36 rounded-md border border-outline-variant bg-white p-1.5 shrink-0"
                />
                <div className="space-y-2.5 flex-1 min-w-0">
                  <p className="text-xs font-semibold text-on-surface">
                    1. Lê o código QR na tua aplicação autenticadora
                  </p>
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    Se preferires introduzir manualmente, usa a chave de configuração abaixo:
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-md border border-outline-variant bg-surface px-2.5 py-1.5 font-mono text-xs text-on-surface break-all">
                      {enrollment.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopySecret()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container transition-colors"
                    >
                      <Icon icon={copiedSecret ? Check : Copy} size={13} />
                      <span>{copiedSecret ? "Copiada" : "Copiar chave"}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-2 border-t border-outline-variant">
                <div className="flex-1">
                  <label
                    htmlFor="mfa-verify-code"
                    className="block text-xs font-medium text-on-surface mb-1"
                  >
                    2. Introduz o código de 6 dígitos para confirmar
                  </label>
                  <input
                    id="mfa-verify-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="h-[38px] w-full sm:max-w-[200px] rounded-md border border-outline/40 bg-surface px-3 font-mono text-sm tracking-widest text-on-surface focus:border-primary"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEnrollment(null);
                      setCode("");
                    }}
                    className="min-h-[38px] rounded-md border border-outline-variant bg-surface px-3.5 text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={verifying || code.length !== 6}
                    className="min-h-[38px] rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors disabled:opacity-60"
                  >
                    {verifying ? "A confirmar..." : "Ativar 2 passos"}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="border-t border-outline-variant pt-5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={KeyRound} size={16} className="text-primary" />
            <h3 className="font-sans text-sm font-semibold text-on-surface">
              Alterar Palavra-Passe
            </h3>
          </div>
          <p className="text-xs text-on-surface-variant leading-relaxed">
            {userProvider === "linkedin"
              ? "Entraste via LinkedIn. Definir uma palavra-passe permite-te também iniciar sessão com o teu e-mail e palavra-passe."
              : "Usa pelo menos 8 caracteres combinando letras e números."}
          </p>
        </div>

        {passwordError && (
          <div
            role="alert"
            className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
          >
            {passwordError}
          </div>
        )}
        {passwordSuccess && (
          <div
            role="status"
            className="rounded-md border border-success/40 bg-success/10 px-3.5 py-2.5 text-xs text-success"
          >
            {passwordSuccess}
          </div>
        )}

        {isDemo ? (
          <p className="text-xs text-on-surface-variant">
            A alteração de palavra-passe fica disponível em sessões cloud autenticadas.
          </p>
        ) : (
          <form onSubmit={(e) => void handleChangePassword(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label
                htmlFor="account-new-password"
                className="block text-xs font-medium text-on-surface mb-1"
              >
                Nova palavra-passe
              </label>
              <input
                id="account-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary"
              />
            </div>
            <div>
              <label
                htmlFor="account-confirm-password"
                className="block text-xs font-medium text-on-surface mb-1"
              >
                Confirmar palavra-passe
              </label>
              <input
                id="account-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repete a palavra-passe"
                className="h-[38px] w-full rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface focus:border-primary"
              />
            </div>
            <button
              type="submit"
              disabled={savingPassword || !newPassword || !confirmPassword}
              className="h-[38px] rounded-md border border-outline-variant bg-surface px-4 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-60"
            >
              {savingPassword ? "A atualizar..." : "Atualizar palavra-passe"}
            </button>
          </form>
        )}
      </div>

      <ConfirmDialog
        open={pendingUnenrollId !== null}
        title="Desativar autenticação em 2 passos?"
        description="A tua conta passará a pedir apenas palavra-passe ao entrar. Podes voltar a ativar quando quiseres."
        confirmLabel="Sim, desativar"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={() => void handleConfirmUnenroll()}
        onCancel={() => setPendingUnenrollId(null)}
      />
    </section>
  );
}
