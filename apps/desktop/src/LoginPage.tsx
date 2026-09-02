import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useAppStore, type SessionUser } from "./lib/appState";
import { signIn, signUp, hasSupabaseConfig, fetchWorkspaceFromCloud } from "./lib/authService";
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
