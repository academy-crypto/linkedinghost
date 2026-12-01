import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { KeyRound, QrCode, RefreshCw, ShieldCheck, AlertTriangle, Copy, Check } from "lucide-react";
import { subscribeAuth } from "../lib/authService";
import {
  enrollTotp,
  getMfaStatus,
  verifyTotpCode,
  type MfaStatus,
  type TotpEnrollmentData,
} from "../lib/mfaService";
import { LoadingState } from "./ui";
import Icon from "./Icon";

interface AdminMfaGateProps {
  children: ReactNode;
}

function toQrImageSrc(qrCode: string): string {
  const trimmed = qrCode.trim();
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

/**
 * Guarda de verificação em dois passos (2FA TOTP) para a consola administrativa.
 * Fail-closed: nunca renderiza os filhos sem um estado validado (demo ou 2FA verificado).
 */
export default function AdminMfaGate({ children }: AdminMfaGateProps) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [enrollment, setEnrollment] = useState<TotpEnrollmentData | null>(null);
  const [enrolling, setEnrolling] = useState(false);

  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  const errorAlertId = useId();
  const helperDescId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await getMfaStatus();
      if (!mountedRef.current || reqId !== requestIdRef.current) return;
      setStatus(next);
    } catch (err) {
      if (!mountedRef.current || reqId !== requestIdRef.current) return;
      const message =
        err instanceof Error ? err.message : "Não foi possível verificar o estado de 2FA.";
      setStatus(null);
      setLoadError(message);
    } finally {
      if (mountedRef.current && reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const unsub = subscribeAuth(() => {
      void refreshStatus();
    });
    return () => {
      unsub();
    };
  }, [refreshStatus]);

  const handleStartEnrollment = async () => {
    setEnrolling(true);
    setActionError(null);
    try {
      const data = await enrollTotp("Ghost Profile Admin");
      if (!mountedRef.current) return;
      setEnrollment(data);
      setCode("");
      setCopiedSecret(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(err instanceof Error ? err.message : "Falha ao iniciar o registo TOTP.");
    } finally {
      if (mountedRef.current) {
        setEnrolling(false);
      }
    }
  };

  const handleCancelEnrollment = () => {
    setEnrollment(null);
    setCode("");
    setActionError(null);
    setCopiedSecret(false);
  };

  const handleCopySecret = async () => {
    if (!enrollment?.secret) return;
    try {
      await navigator.clipboard?.writeText(enrollment.secret);
      if (!mountedRef.current) return;
      setCopiedSecret(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopiedSecret(false);
      }, 2000);
    } catch {
      // Clipboard API indisponível no ambiente
    }
  };

  const verifiedFactor = status?.factors.find((f) => f.status === "verified") ?? null;
  const activeFactorId = enrollment?.factorId ?? verifiedFactor?.id ?? null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFactorId) {
      setActionError("Nenhum fator TOTP selecionado para verificação.");
      return;
    }

    setVerifying(true);
    setActionError(null);
    try {
      await verifyTotpCode(activeFactorId, code);
      if (!mountedRef.current) return;
      setEnrollment(null);
      setCode("");
      await refreshStatus();
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(err instanceof Error ? err.message : "Código TOTP inválido. Tenta novamente.");
    } finally {
      if (mountedRef.current) {
        setVerifying(false);
      }
    }
  };

  if (loading) {
    return (
      <div className="py-8">
        <LoadingState message="A verificar autenticação em dois passos (2FA)..." />
      </div>
    );
  }

  if (loadError || !status) {
    return (
      <section
        role="alert"
        className="max-w-lg mx-auto my-8 bg-surface-container border border-outline-variant rounded-md p-6 space-y-4"
      >
        <div className="flex items-start gap-3">
          <Icon icon={AlertTriangle} size={20} className="text-error shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h1 className="font-sans text-lg font-semibold text-on-surface">
              Verificação em dois passos (2FA) indisponível
            </h1>
            <p className="text-sm text-on-surface-variant leading-relaxed">
              {loadError ?? "Não foi possível confirmar a verificação em dois passos."}
            </p>
          </div>
        </div>
        <div className="pt-3 border-t border-outline-variant flex justify-end">
          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-sm font-medium transition-colors"
          >
            <Icon icon={RefreshCw} size={15} />
            <span>Tentar novamente</span>
          </button>
        </div>
      </section>
    );
  }

  if (status.mode === "demo" || status.verified) {
    return <>{children}</>;
  }

  const showingEnrollment = Boolean(enrollment) || status.needsEnrollment;
  const describedBy = [helperDescId, actionError ? errorAlertId : null].filter(Boolean).join(" ");

  return (
    <section
      aria-label="Verificação em dois passos (2FA) obrigatória para administração"
      className="max-w-lg mx-auto my-8 bg-surface-container border border-outline-variant rounded-md p-6 space-y-5"
    >
      <div className="space-y-2 border-b border-outline-variant pb-4">
        <div className="flex items-center gap-2.5 text-on-surface">
          <Icon icon={ShieldCheck} size={20} className="text-primary shrink-0" />
          <h1 className="font-sans text-xl font-semibold tracking-tight text-on-surface">
            Verificação em dois passos (2FA)
          </h1>
        </div>
        <p id={helperDescId} className="text-sm text-on-surface-variant leading-relaxed">
          {showingEnrollment
            ? "A consola de operações da plataforma exige autenticação TOTP ativa. Associa uma aplicação autenticadora antes de continuar."
            : "Introduz o código de 6 dígitos da tua aplicação autenticadora para desbloquear a consola de administração."}
        </p>
      </div>

      {actionError && (
        <div
          id={errorAlertId}
          role="alert"
          className="rounded-sm border border-error/30 bg-error/10 px-3.5 py-2.5 text-sm text-error font-medium"
        >
          {actionError}
        </div>
      )}

      {status.needsEnrollment && !enrollment ? (
        <div className="space-y-4">
          <div className="rounded-md bg-surface-container-low p-4 text-sm text-on-surface-variant leading-relaxed">
            Ainda não tens nenhum fator TOTP verificado nesta conta de administrador.
          </div>
          <button
            type="button"
            onClick={() => void handleStartEnrollment()}
            disabled={enrolling}
            className="w-full inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Icon icon={QrCode} size={16} />
            <span>{enrolling ? "A gerar segredo TOTP..." : "Configurar autenticador TOTP"}</span>
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleVerify(e)} className="space-y-5">
          {enrollment && (
            <div className="space-y-4 rounded-md bg-surface-container-low p-4">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="bg-white p-2 rounded-sm border border-outline-variant shrink-0">
                  <img
                    src={toQrImageSrc(enrollment.qrCode)}
                    alt="Código QR para aplicação autenticadora TOTP"
                    className="w-36 h-36 block"
                  />
                </div>
                <div className="space-y-2.5 text-sm text-on-surface-variant min-w-0 flex-1">
                  <p className="text-on-surface font-medium">
                    1. Lê o código QR na tua aplicação autenticadora (1Password, Authy, Google Authenticator).
                  </p>
                  <p className="text-xs">
                    Se não conseguires ler o QR, introduz manualmente a chave secreta abaixo:
                  </p>
                  <div className="rounded-sm bg-surface-container border border-outline-variant px-2.5 py-2 font-mono text-xs text-on-surface break-all select-all">
                    {enrollment.secret}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySecret()}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-sm bg-surface-container border border-outline-variant text-xs font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                  >
                    <Icon icon={copiedSecret ? Check : Copy} size={14} className={copiedSecret ? "text-success" : undefined} />
                    <span>{copiedSecret ? "Copiado" : "Copiar chave"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="admin-totp-code"
              className="block text-sm font-medium text-on-surface"
            >
              {enrollment ? "2. Introduz o código de 6 dígitos para confirmar" : "Código TOTP (6 dígitos)"}
            </label>
            <div className="relative">
              <Icon
                icon={KeyRound}
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant"
              />
              <input
                id="admin-totp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                required
                aria-invalid={Boolean(actionError)}
                aria-describedby={describedBy || undefined}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-full pl-9 pr-3 min-h-[44px] rounded-sm bg-surface-container border border-outline-variant text-on-surface font-mono tabular-nums text-sm tracking-widest focus:border-primary transition-colors"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant">
            {!status.needsEnrollment && !enrollment ? (
              <button
                type="button"
                onClick={() => void handleStartEnrollment()}
                disabled={enrolling}
                className="inline-flex items-center min-h-[44px] px-2 text-sm text-on-surface-variant hover:text-on-surface underline underline-offset-4 transition-colors"
              >
                Configurar novo autenticador
              </button>
            ) : !status.needsEnrollment && enrollment ? (
              <button
                type="button"
                onClick={handleCancelEnrollment}
                className="inline-flex items-center justify-center px-4 min-h-[44px] rounded-sm bg-surface-container border border-outline-variant text-sm font-medium text-on-surface hover:bg-surface-container-low transition-colors"
              >
                Cancelar
              </button>
            ) : (
              <span className="text-xs text-on-surface-variant">
                Passo obrigatório para acesso administrativo
              </span>
            )}

            <button
              type="submit"
              disabled={verifying || code.length !== 6}
              className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-sm font-medium transition-colors disabled:opacity-50"
            >
              <Icon icon={ShieldCheck} size={15} />
              <span>{verifying ? "A verificar..." : "Validar e aceder"}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
