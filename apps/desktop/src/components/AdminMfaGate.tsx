import { useCallback, useEffect, useState, type ReactNode } from "react";
import { KeyRound, QrCode, RefreshCw, ShieldCheck, AlertTriangle } from "lucide-react";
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
 * Guarda MFA TOTP (`aal2`) para `platform_admins` em sessão cloud.
 * Em modo demo (sem cliente Supabase), permite acesso direto sem bloquear fluxos locais/testes.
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

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const next = await getMfaStatus();
      setStatus(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível verificar o estado MFA.";
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleStartEnrollment = async () => {
    setEnrolling(true);
    setActionError(null);
    try {
      const data = await enrollTotp("Ghost Profile Admin");
      setEnrollment(data);
      setCode("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao iniciar o registo TOTP.");
    } finally {
      setEnrolling(false);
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
      setEnrollment(null);
      setCode("");
      await refreshStatus();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Código TOTP inválido. Tenta novamente.");
    } finally {
      setVerifying(false);
    }
  };

  if (loading) {
    return (
      <div className="py-8">
        <LoadingState message="A verificar nível de autenticação MFA..." />
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="max-w-lg mx-auto my-8 bg-surface-container border border-outline-variant rounded-md p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Icon icon={AlertTriangle} size={20} className="text-error shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-medium text-on-surface">
              Verificação MFA indisponível
            </h2>
            <p className="text-sm text-on-surface-variant leading-relaxed">{loadError}</p>
          </div>
        </div>
        <div className="pt-2 border-t border-outline-variant flex justify-end">
          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="inline-flex items-center gap-2 px-4 h-9 rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-xs font-medium transition-colors"
          >
            <Icon icon={RefreshCw} size={14} />
            <span>Tentar novamente</span>
          </button>
        </div>
      </section>
    );
  }

  if (!status || status.mode === "demo" || status.verified) {
    return <>{children}</>;
  }

  const showingEnrollment = Boolean(enrollment) || status.needsEnrollment;

  return (
    <section
      aria-label="Autenticação MFA obrigatória para administração"
      className="max-w-lg mx-auto my-8 bg-surface-container border border-outline-variant rounded-md p-6 space-y-5"
    >
      <div className="space-y-2 border-b border-outline-variant pb-4">
        <div className="flex items-center gap-2.5 text-on-surface">
          <Icon icon={ShieldCheck} size={20} className="text-primary shrink-0" />
          <h2 className="font-serif text-2xl font-medium tracking-tight">
            {showingEnrollment
              ? "Configurar autenticação TOTP (aal2)"
              : "Confirmar segundo fator (aal2)"}
          </h2>
        </div>
        <p className="text-sm text-on-surface-variant leading-relaxed">
          {showingEnrollment
            ? "A consola de operações da plataforma exige autenticação TOTP ativa. Associa uma aplicação autenticadora antes de continuar."
            : "A sessão atual está em nível aal1. Introduz o código de 6 dígitos da tua aplicação autenticadora para elevar para aal2."}
        </p>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-sm border border-error/30 bg-error/10 px-3.5 py-2.5 text-xs text-error font-medium"
        >
          {actionError}
        </div>
      )}

      {status.needsEnrollment && !enrollment ? (
        <div className="space-y-4">
          <div className="rounded-md bg-surface-container-low p-4 text-xs text-on-surface-variant leading-relaxed">
            Ainda não tens nenhum fator TOTP verificado nesta conta de administrador.
          </div>
          <button
            type="button"
            onClick={() => void handleStartEnrollment()}
            disabled={enrolling}
            className="w-full inline-flex items-center justify-center gap-2 px-4 h-9 rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-xs font-medium transition-colors disabled:opacity-50"
          >
            <Icon icon={QrCode} size={15} />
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
                <div className="space-y-2 text-xs text-on-surface-variant min-w-0 flex-1">
                  <p className="text-on-surface font-medium">
                    1. Lê o código QR na tua aplicação autenticadora (1Password, Authy, Google Authenticator).
                  </p>
                  <p>
                    Se não conseguires ler o QR, introduz manualmente a chave secreta abaixo:
                  </p>
                  <div className="rounded-sm bg-surface border border-outline-variant px-2.5 py-1.5 font-mono text-xs text-on-surface break-all select-all">
                    {enrollment.secret}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="admin-totp-code"
              className="block text-xs font-medium text-on-surface"
            >
              {enrollment ? "2. Introduz o código de 6 dígitos para confirmar" : "Código TOTP (6 dígitos)"}
            </label>
            <div className="relative">
              <Icon
                icon={KeyRound}
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant"
              />
              <input
                id="admin-totp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-full pl-9 pr-3 h-[38px] rounded-sm bg-surface border border-outline-variant text-on-surface font-mono tabular-nums text-sm tracking-widest focus:border-primary transition-colors"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-outline-variant">
            {!status.needsEnrollment && !enrollment ? (
              <button
                type="button"
                onClick={() => void handleStartEnrollment()}
                disabled={enrolling}
                className="text-xs text-on-surface-variant hover:text-on-surface underline underline-offset-4 transition-colors"
              >
                Configurar novo autenticador
              </button>
            ) : (
              <span className="text-xs font-mono text-on-surface-variant tabular-nums">
                Nível atual: {status.currentLevel ?? "aal1"}
              </span>
            )}

            <button
              type="submit"
              disabled={verifying || code.length !== 6}
              className="inline-flex items-center justify-center gap-2 px-4 h-9 rounded-sm bg-primary text-primary-foreground hover:bg-primary-active text-xs font-medium transition-colors disabled:opacity-50"
            >
              <Icon icon={ShieldCheck} size={14} />
              <span>{verifying ? "A verificar..." : "Validar e aceder"}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
