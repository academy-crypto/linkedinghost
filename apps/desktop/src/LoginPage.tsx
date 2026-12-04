import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useAppStore, type SessionUser } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useOnboardingStore } from "./stores/onboarding";
import {
  signIn,
  signUp,
  signInWithLinkedIn,
  hasSupabaseConfig,
  fetchWorkspaceFromCloud,
  hydrateFromCloud,
  getSupabaseClient,
} from "./lib/authService";
import { resetMultichannelMemoryStore } from "./lib/multichannelService";
import Icon from "./components/Icon";
import BrandMark from "./components/BrandMark";

/**
 * Ecrã de autenticação (RF-01): nada é mostrado antes de iniciar sessão.
 * Com cloud configurada usa Supabase Auth (entrar / criar conta); em demo
 * (sem cloud), aceita qualquer email+password não vazios.
 * `onBackToLanding` devolve o visitante à landing pública (chegou pelo CTA
 * "Começar agora" e pode querer voltar sem perder o contexto).
 */
export default function LoginPage({
  onBackToLanding,
  initialMode = "signin",
  onOpenPublicLegal,
}: {
  onBackToLanding?: () => void;
  initialMode?: "signin" | "signup";
  onOpenPublicLegal?: (target: "terms" | "privacy") => void;
}) {
  const cloud = hasSupabaseConfig();
  const effectiveInitialMode: "signin" | "signup" = cloud ? initialMode : "signin";
  const [mode, setMode] = useState<"signin" | "signup">(effectiveInitialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [linkedinRedirecting, setLinkedinRedirecting] = useState(false);

  useEffect(() => {
    setMode(effectiveInitialMode);
  }, [effectiveInitialMode]);

  const handleRecoverPassword = async () => {
    setError(null);
    setSuccessMessage(null);
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      setError("Indica o teu e-mail acima para receberes o link de recuperação de palavra-passe.");
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setError("A recuperação de palavra-passe só está disponível com ligação à cloud.");
      return;
    }
    setRecovering(true);
    try {
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}${window.location.pathname}`
          : undefined;
      const { error: resetError } = await client.auth.resetPasswordForEmail(normalized, {
        redirectTo,
      });
      if (resetError) {
        setError(resetError.message);
      } else {
        setSuccessMessage(
          "Enviámos um link de recuperação para o teu e-mail. Verifica a tua caixa de entrada.",
        );
      }
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível enviar o e-mail de recuperação. Tenta outra vez."));
    } finally {
      setRecovering(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMessage(null);

    if (mode === "signin") {
      const result = await signIn(email, password);
      if (result.error) {
        setError(result.error);
      } else if (result.user?.demo) {
        void afterAuth(result.user);
      }
      // Nota de arquitetura (LEAK-01 / RELOAD-01): para utilizadores de autenticação real Supabase,
      // o evento SIGNED_IN é capturado pelo subscribeAuth no AppShell, que centraliza bindUser,
      // limpeza de workspace e hidratação sem corridas assíncronas concorrentes.
    } else {
      if (!acceptedLegal) {
        setError("Aceita os Termos de Utilização e a Política de Privacidade para criar conta.");
        setLoading(false);
        return;
      }
      // Modo criar conta (Sign Up)
      const result = await signUp(email, password);
      if (result.error === "already_registered") {
        const login = await signIn(email, password);
        if (login.user?.demo) {
          void afterAuth(login.user);
        } else if (!login.user) {
          setError("Esta conta já existe. Por favor, inicia sessão com a tua palavra-passe.");
          setMode("signin");
        }
      } else if (result.error) {
        if (/confirmação/i.test(result.error) || /check your email/i.test(result.error)) {
          setSuccessMessage(result.error);
        } else {
          setError(result.error);
        }
      } else if (result.user) {
        setSuccessMessage("Conta criada com sucesso! A preparar o teu espaço...");
        if (result.user.demo) {
          void afterAuth(result.user);
        }
      }
    }
    setLoading(false);
  };

  const handleLinkedInLogin = async () => {
    if (mode === "signup" && !acceptedLegal) {
      setError("Aceita os Termos de Utilização e a Política de Privacidade antes de registar com LinkedIn.");
      return;
    }
    setLoading(true);
    setError(null);
    setLinkedinRedirecting(false);
    try {
      const result = await signInWithLinkedIn();
      if (result.error) {
        setError(result.error);
        setLoading(false);
      } else if (result.user) {
        // Modo demo — user já resolvido (sem redirect)
        void afterAuth(result.user);
        setLoading(false);
      } else {
        // Fluxo OAuth real: browser está a ser redirecionado para o LinkedIn.
        // Não reseta loading — mostra estado de redirecionamento.
        setLinkedinRedirecting(true);
        // O setLoading permanece true até o redirect acontecer.
      }
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível entrar com o LinkedIn. Tenta outra vez."));
      setLoading(false);
    }
  };

  /**
   * Tratamento de autenticação para modo demo/fallback.
   * Centraliza bindUser, purga de workspace e reset de onboarding antes de qualquer hidratação.
   */
  const afterAuth = async (user: SessionUser) => {
    const { setUser, setWorkspace, setCurrentUserRole, setIsPlatformAdmin, setNeedsWelcome, setPage, store } = useAppStore.getState();
    store.bindUser(user.id);
    resetMultichannelMemoryStore();
    setWorkspace(null);
    setCurrentUserRole(null);
    setIsPlatformAdmin(false);
    setNeedsWelcome(false);
    useOnboardingStore.getState().resetOnboarding();
    setUser(user);
    if (!user.demo) {
      try {
        const cloudData = await fetchWorkspaceFromCloud(user);
        if (cloudData) {
          const { workspace: ws, role, isPlatformAdmin } = cloudData;
          await hydrateFromCloud(ws.id, store);
          setWorkspace(ws);
          setCurrentUserRole(role);
          setIsPlatformAdmin(isPlatformAdmin);
          setPage("dashboard");
        }
      } catch {
        // Falha ao carregar workspace — fica no onboarding (conta nova).
      }
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface px-4 py-8">
      <main className="w-full max-w-md">
        {onBackToLanding && (
          <button
            type="button"
            onClick={onBackToLanding}
            data-testid="login-back"
            className="mb-6 inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-md px-2 -ml-2 font-mono text-xs uppercase tracking-widest text-on-surface-variant transition-colors hover:text-primary"
          >
            <Icon icon={ArrowLeft} size={14} />
            Voltar ao site
          </button>
        )}
        {/* Logo + título */}
        <div className="mb-10 flex flex-col items-center text-center">
          <div className="mb-4">
            <BrandMark size="lg" showWordmark={false} />
          </div>
          <h1 className="font-serif text-4xl font-bold tracking-tight text-on-surface">
            Ghost Profile
          </h1>
          <p className="mt-2 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
            Estúdio de Posicionamento Executivo
          </p>
        </div>

        {/* Card de login */}
        <div className="relative rounded-2xl border border-outline-variant/80 bg-surface-container p-8 shadow-sm">
          {!cloud && (
            <div
              role="status"
              className="mb-5 rounded-md border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs leading-relaxed text-on-surface-variant"
            >
              Modo demonstração local ativo — o login real com LinkedIn e a IA na cloud requerem ligação à cloud configurada.
            </div>
          )}
          {/* Alternância de Modo (Entrar vs Criar Conta) */}
          <div className="mb-6 flex rounded-xl bg-surface-container-lowest p-1 border border-outline-variant/60">
            <button
              type="button"
              onClick={() => { setMode("signin"); setError(null); setSuccessMessage(null); }}
              data-testid="login-tab-signin"
              aria-pressed={mode === "signin"}
              className={`flex-1 min-h-[44px] flex items-center justify-center rounded-lg py-2 text-xs font-semibold tracking-wider transition-all ${
                mode === "signin"
                  ? "bg-surface-container-high text-on-surface shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              ENTRAR
            </button>
            <button
              type="button"
              onClick={() => { setMode("signup"); setError(null); setSuccessMessage(null); }}
              data-testid="login-tab-signup"
              aria-pressed={mode === "signup"}
              className={`flex-1 min-h-[44px] flex items-center justify-center rounded-lg py-2 text-xs font-semibold tracking-wider transition-all ${
                mode === "signup"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              CRIAR CONTA
            </button>
          </div>

          {/* Botão de Autenticação LinkedIn */}
          <button
            type="button"
            onClick={() => void handleLinkedInLogin()}
            disabled={loading}
            aria-label={mode === "signin" ? "Continuar com LinkedIn" : "Registar com LinkedIn"}
            data-testid="login-linkedin-btn"
            className="flex w-full items-center justify-center gap-3 rounded-xl border border-outline-variant bg-surface-container-high px-4 py-3 text-sm font-medium text-on-surface shadow-sm transition-all hover:border-outline hover:bg-surface-bright focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50"
          >
            {linkedinRedirecting ? (
              <>
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-on-surface border-t-transparent" aria-hidden="true" />
                <span>A redirecionar para o LinkedIn…</span>
              </>
            ) : (
              <>
                <svg className="h-5 w-5 fill-current shrink-0 text-[#0a66c2]" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.2V10.9H6.46M7.83 6.45a1.62 1.62 0 1 0 0 3.24 1.62 1.62 0 0 0 0-3.24Z" />
                </svg>
                <span>{loading ? "A processar..." : mode === "signin" ? "Continuar com LinkedIn" : "Registar com LinkedIn"}</span>
              </>
            )}
          </button>
          <p className="mt-2 text-center text-xs text-on-surface-variant leading-relaxed">
            Nunca publica, comenta ou notifica a tua rede sem a tua aprovação explícita.
          </p>

          {/* Divisor */}
          <div className="relative my-6 flex items-center justify-center">
            <div className="w-full border-t border-outline-variant/60" />
            <span className="absolute bg-surface-container px-3 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
              {mode === "signin" ? "ou entrar com email" : "ou registar com email"}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
              >
                E-mail (pessoal ou profissional)
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemplo@email.com"
                aria-describedby="login-email-privacy"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 transition-colors focus:border-primary"
                data-testid="login-email"
              />
              <p id="login-email-privacy" className="mt-1.5 text-xs text-on-surface-variant leading-relaxed">
                Podes usar o teu e-mail pessoal — nunca partilhamos a tua conta nem a tua atividade com o teu empregador.
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="login-password"
                  className="block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                >
                  {mode === "signin" ? "Palavra-passe" : "Criar Palavra-passe"}
                </label>
                {mode === "signin" && cloud && (
                  <button
                    type="button"
                    onClick={() => void handleRecoverPassword()}
                    disabled={loading || recovering}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-md px-2 -mr-2 font-mono text-xs uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors disabled:opacity-50"
                  >
                    {recovering ? "A enviar..." : "Recuperar"}
                  </button>
                )}
              </div>
              <input
                id="login-password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 transition-colors focus:border-primary"
                data-testid="login-password"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-error/30 bg-error/10 px-3 py-2.5 text-xs text-error"
              >
                {error}
              </p>
            )}

            {successMessage && (
              <div className="flex items-start gap-2.5 rounded-lg border border-success/40 bg-success/10 px-3 py-2.5 text-xs text-success" role="status">
                <Icon icon={CheckCircle2} size={16} className="mt-0.5 shrink-0" />
                <span>{successMessage}</span>
              </div>
            )}

            {mode === "signup" && (
              <div className="rounded-md border border-outline-variant bg-surface-container-low px-3 py-2">
                <label className="flex min-h-[44px] items-start gap-2.5 text-xs text-on-surface-variant leading-relaxed">
                  <input
                    type="checkbox"
                    checked={acceptedLegal}
                    onChange={(e) => setAcceptedLegal(e.target.checked)}
                    data-testid="signup-consent"
                    className="mt-1 h-4 w-4 shrink-0 rounded border-outline-variant accent-primary"
                  />
                  <span>
                    Li e aceito os{" "}
                    <button
                      type="button"
                      onClick={() => onOpenPublicLegal?.("terms")}
                      className="text-primary underline underline-offset-2 hover:text-primary-active"
                    >
                      Termos de Utilização
                    </button>{" "}
                    e a{" "}
                    <button
                      type="button"
                      onClick={() => onOpenPublicLegal?.("privacy")}
                      className="text-primary underline underline-offset-2 hover:text-primary-active"
                    >
                      Política de Privacidade
                    </button>
                    .
                  </span>
                </label>
              </div>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading || !email.trim() || !password || (mode === "signup" && !acceptedLegal)}
                data-testid={mode === "signup" ? "login-signup" : undefined}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground shadow-sm transition-all hover:bg-primary-active disabled:opacity-50 disabled:shadow-none"
              >
                <span>{loading ? "A processar..." : mode === "signin" ? "Entrar" : "Criar Minha Conta"}</span>
                <Icon
                  icon={ArrowRight}
                  size={16}
                  className="transition-transform duration-300 group-hover:translate-x-1"
                />
              </button>
            </div>
          </form>

          <div className="mt-6 text-center">
            {mode === "signin" ? (
              <p className="text-sm text-on-surface-variant">
                Ainda não tens conta?{" "}
                <button
                  type="button"
                  onClick={() => { setMode("signup"); setError(null); setSuccessMessage(null); }}
                  className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-md px-1.5 font-medium text-primary hover:text-primary-active transition-colors"
                  data-testid="toggle-signup"
                >
                  Criar conta agora
                </button>
              </p>
            ) : (
              <p className="text-sm text-on-surface-variant">
                Já tens uma conta registada?{" "}
                <button
                  type="button"
                  onClick={() => { setMode("signin"); setError(null); setSuccessMessage(null); }}
                  className="inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-md px-1.5 font-medium text-primary hover:text-primary-active transition-colors"
                  data-testid="toggle-signin"
                >
                  Entrar agora
                </button>
              </p>
            )}
          </div>
        </div>

        <p className="mt-8 text-center font-mono text-xs uppercase tracking-widest text-on-surface-variant">
          {cloud
            ? "A tua sessão fica ligada a esta conta e é o que mantém tudo sincronizado entre o desktop e a web."
            : "Modo de demonstração: qualquer email e palavra-passe abrem uma sessão local, sem dados reais."}
        </p>
      </main>
    </div>
  );
}
