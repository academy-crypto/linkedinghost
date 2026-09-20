import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useAppStore, type SessionUser } from "./lib/appState";
import { mensagemDeErro } from "./lib/copy";
import { useOnboardingStore } from "./stores/onboarding";
import { signIn, signUp, signInWithLinkedIn, hasSupabaseConfig, fetchWorkspaceFromCloud, hydrateFromCloud } from "./lib/authService";
import Icon from "./components/Icon";

/**
 * Ecrã de autenticação (RF-01): nada é mostrado antes de iniciar sessão.
 * Com cloud configurada usa Supabase Auth (entrar / criar conta); em demo
 * (sem cloud), aceita qualquer email+password não vazios.
 * `onBackToLanding` devolve o visitante à landing pública (chegou pelo CTA
 * "Começar agora" e pode querer voltar sem perder o contexto).
 */
export default function LoginPage({ onBackToLanding }: { onBackToLanding?: () => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [linkedinRedirecting, setLinkedinRedirecting] = useState(false);
  const cloud = hasSupabaseConfig();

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
    const { setUser, setWorkspace, setCurrentUserRole, setIsPlatformAdmin, setPage, store } = useAppStore.getState();
    store.bindUser(user.id);
    setWorkspace(null);
    setCurrentUserRole(null);
    setIsPlatformAdmin(false);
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
    <div className="flex min-h-screen items-center justify-center bg-surface px-4">
      <main className="w-full max-w-md">
        {onBackToLanding && (
          <button
            type="button"
            onClick={onBackToLanding}
            data-testid="login-back"
            className="mb-6 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-on-surface-variant transition-colors hover:text-primary"
          >
            <Icon icon={ArrowLeft} size={14} />
            Voltar ao site
          </button>
        )}
        {/* Logo + título */}
        <div className="mb-10 flex flex-col items-center text-center">
          <img
            src="/logo.png"
            alt="Ghost Profile Brand Logo"
            className="mb-6 h-20 w-20 object-contain"
          />
          <h1 className="font-serif text-4xl font-bold tracking-tight text-on-surface">
            Ghost Profile
          </h1>
          <p className="mt-2 font-mono text-xs uppercase tracking-widest text-on-surface-variant">
            Infraestrutura Editorial
          </p>
        </div>

        {/* Card de login */}
        <div className="relative rounded-2xl border border-outline-variant/80 bg-surface-container p-8 shadow-xl">
          {/* Acorde de coral Claude no topo com gradiente */}
          <span
            className="absolute left-0 top-0 h-[2px] w-full rounded-t-2xl bg-gradient-to-r from-transparent via-primary/70 to-transparent"
            aria-hidden="true"
          />

          {/* Alternância de Modo (Entrar vs Criar Conta) */}
          <div className="mb-6 flex rounded-xl bg-surface-container-lowest p-1 border border-outline-variant/60">
            <button
              type="button"
              onClick={() => { setMode("signin"); setError(null); setSuccessMessage(null); }}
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
              className={`flex-1 min-h-[44px] flex items-center justify-center rounded-lg py-2 text-xs font-semibold tracking-wider transition-all ${
                mode === "signup"
                  ? "bg-primary text-white shadow-sm"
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
            className="flex w-full items-center justify-center gap-3 rounded-xl border border-outline-variant bg-surface-container-high px-4 py-3 text-sm font-medium text-on-surface shadow-sm transition-all hover:border-outline hover:bg-surface-bright focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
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

          {/* Divisor */}
          <div className="relative my-6 flex items-center justify-center">
            <div className="w-full border-t border-outline-variant/60" />
            <span className="absolute bg-surface-container px-3 font-mono text-[10px] uppercase tracking-widest text-on-surface-variant">
              {mode === "signin" ? "ou entrar com email" : "ou registar com email"}
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
              >
                E-mail Corporativo
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemplo@email.com"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                data-testid="login-email"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                >
                  {mode === "signin" ? "Credencial de Acesso" : "Criar Palavra-passe"}
                </label>
                {mode === "signin" && (
                  <a
                    href="#"
                    className="font-mono text-xs uppercase tracking-widest text-on-surface-variant hover:text-primary transition-colors"
                  >
                    Recuperar
                  </a>
                )}
              </div>
              <input
                id="login-password"
                type="password"
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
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

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading || !email.trim() || !password}
                data-testid={mode === "signup" ? "login-signup" : undefined}
                className="group flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-white shadow-md transition-all hover:bg-primary-active hover:shadow-glow disabled:opacity-50 disabled:shadow-none"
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
                  className="font-medium text-primary hover:text-primary-active transition-colors"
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
                  className="font-medium text-primary hover:text-primary-active transition-colors"
                  data-testid="toggle-signin"
                >
                  Entrar agora
                </button>
              </p>
            )}
          </div>
        </div>

        <p className="mt-8 text-center font-mono text-[10px] uppercase tracking-widest text-on-surface-variant/60">
          {cloud
            ? "A tua sessão fica ligada a esta conta e é o que mantém tudo sincronizado entre o desktop e a web."
            : "Modo de demonstração: qualquer email e palavra-passe abrem uma sessão local, sem dados reais."}
        </p>
      </main>
    </div>
  );
}
