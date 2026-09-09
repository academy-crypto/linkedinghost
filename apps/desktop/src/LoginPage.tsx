import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useAppStore, type SessionUser } from "./lib/appState";
import { signIn, signUp, signInWithLinkedIn, hasSupabaseConfig, fetchWorkspaceFromCloud } from "./lib/authService";
import Icon from "./components/Icon";

/**
 * Ecrã de autenticação (RF-01): nada é mostrado antes de iniciar sessão.
 * Com cloud configurada usa Supabase Auth (entrar / criar conta); em demo
 * (sem cloud), aceita qualquer email+password não vazios.
 *
 * Design GHOST dark-only: grafite/ouro/oliva, cantos retos, sem sombra.
 */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [linkedinRedirecting, setLinkedinRedirecting] = useState(false);
  const cloud = hasSupabaseConfig();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const result = await signIn(email, password);
    if (result.error) {
      setError(result.error);
    } else if (result.user) {
      void afterAuth(result.user);
    }
    setLoading(false);
  };

  const handleSignUp = async () => {
    setLoading(true);
    setError(null);
    const result = await signUp(email, password);
    if (result.error === "already_registered") {
      // Conta já existe — tenta entrar diretamente.
      const login = await signIn(email, password);
      if (login.user) void afterAuth(login.user);
      else setError(login.error ?? "Não foi possível entrar.");
    } else if (result.error) {
      setError(result.error);
    } else if (result.user) {
      void afterAuth(result.user);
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
      setError(err instanceof Error ? err.message : "Falha ao autenticar com o LinkedIn.");
      setLoading(false);
    }
  };

  /**
   * Após autenticação bem-sucedida, carrega o workspace da cloud (se existir)
   * e salta o onboarding para contas existentes.
   */
  const afterAuth = async (user: SessionUser) => {
    const { setUser, setWorkspace, setPage } = useAppStore.getState();
    setUser(user);
    if (!user.demo) {
      try {
        const ws = await fetchWorkspaceFromCloud(user);
        if (ws) {
          setWorkspace(ws);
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
        <div className="relative border border-outline-variant bg-surface-container p-8">
          {/* Acorde de ouro no topo */}
          <span
            className="absolute left-0 top-0 h-px w-full bg-primary/50"
            aria-hidden="true"
          />

          {/* Botão de Autenticação LinkedIn */}
          <button
            type="button"
            onClick={() => void handleLinkedInLogin()}
            disabled={loading}
            aria-label="Continuar com LinkedIn"
            data-testid="login-linkedin-btn"
            className="flex w-full items-center justify-center gap-3 border border-outline-variant bg-surface-container px-4 py-3 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-high focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
          >
            {linkedinRedirecting ? (
              <>
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-on-surface border-t-transparent" aria-hidden="true" />
                <span>A redirecionar para o LinkedIn…</span>
              </>
            ) : (
              <>
                <svg className="h-5 w-5 fill-current shrink-0 text-on-surface" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.2V10.9H6.46M7.83 6.45a1.62 1.62 0 1 0 0 3.24 1.62 1.62 0 0 0 0-3.24Z" />
                </svg>
                <span>{loading ? "A autenticar..." : "Continuar com LinkedIn"}</span>
              </>
            )}
          </button>

          {/* Divisor */}
          <div className="relative my-6 flex items-center justify-center">
            <div className="w-full border-t border-outline-variant" />
            <span className="absolute bg-surface-container px-3 font-mono text-[10px] uppercase tracking-widest text-on-surface-variant">
              ou entrar com email
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label
                htmlFor="login-email"
                className="mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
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
                className="w-full border-0 border-b border-outline-variant bg-transparent pb-2 text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary focus:outline-none"
                data-testid="login-email"
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label
                  htmlFor="login-password"
                  className="block font-mono text-xs uppercase tracking-widest text-on-surface-variant"
                >
                  Credencial de Acesso
                </label>
                <a
                  href="#"
                  className="font-mono text-xs uppercase tracking-widest text-on-surface-variant hover:text-primary"
                >
                  Recuperar
                </a>
              </div>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border-0 border-b border-outline-variant bg-transparent pb-2 text-on-surface placeholder:text-on-surface-variant/50 focus:border-primary focus:outline-none"
                data-testid="login-password"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="border-l-[3px] border-error bg-surface-container-high px-3 py-2 text-xs text-on-surface-variant"
              >
                {error}
              </p>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading || !email.trim() || !password}
                className="group flex w-full items-center justify-center gap-2 bg-primary px-4 py-3 font-mono text-xs uppercase tracking-widest text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                {loading ? "A entrar..." : "Entrar"}
                <Icon
                  icon={ArrowRight}
                  size={16}
                  className="transition-transform duration-300 group-hover:translate-x-1"
                />
              </button>
            </div>
          </form>

          {cloud && (
            <div className="mt-8 text-center">
              <p className="text-sm text-on-surface-variant">
                Sem autorização de acesso?{" "}
                <button
                  type="button"
                  onClick={handleSignUp}
                  disabled={loading || !email.trim() || !password}
                  className="mt-1 font-mono text-xs uppercase tracking-widest text-primary hover:text-primary/80 disabled:opacity-50"
                  data-testid="login-signup"
                >
                  Solicitar convite
                </button>
              </p>
            </div>
          )}
        </div>

        <p className="mt-8 text-center font-mono text-[10px] uppercase tracking-widest text-on-surface-variant/60">
          {cloud
            ? "Autenticação via Supabase Auth (RF-01). A tua sessão é usada no sync e nas Edge Functions."
            : "Modo demo: sem Supabase configurado e com VITE_DEMO_MODE=true, qualquer email/password abre uma sessão local."}
        </p>
      </main>
    </div>
  );
}
