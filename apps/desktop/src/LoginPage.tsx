import { useState } from "react";
import { useAppStore } from "./lib/appState";
import { signIn, signUp, hasSupabaseConfig } from "./lib/authService";

/**
 * Ecrã de autenticação (RF-01): nada é mostrado antes de iniciar sessão.
 * Com cloud configurada usa Supabase Auth (entrar / criar conta); em demo
 * (sem cloud), aceita qualquer email+password não vazios.
 */
export default function LoginPage() {
  const setUser = useAppStore((s) => s.setUser);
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
      setUser(result.user);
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
      if (login.user) setUser(login.user);
      else setError(login.error ?? "Não foi possível entrar.");
    } else if (result.error) {
      setError(result.error);
    } else if (result.user) {
      setUser(result.user);
    }
    setLoading(false);
  };

  return (
    <div className="mx-auto mt-16 max-w-sm rounded-lg border bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <h1 className="mb-1 text-xl font-bold text-slate-800 dark:text-slate-100">Ghost Profile LinkedIn</h1>
      <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
        Inicia sessão para ver os teus dados (RF-01).
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="exemplo@email.com"
            className="mt-1 w-full rounded border p-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            data-testid="login-email"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="mt-1 w-full rounded border p-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            data-testid="login-password"
          />
        </div>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading || !email.trim() || !password}
          className="w-full rounded bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-700 dark:hover:bg-slate-600"
        >
          {loading ? "A entrar..." : "Entrar"}
        </button>
        {cloud && (
          <button
            type="button"
            onClick={handleSignUp}
            disabled={loading || !email.trim() || !password}
            className="w-full rounded border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
            data-testid="login-signup"
          >
            Criar conta
          </button>
        )}
      </form>
      <p className="mt-4 text-[11px] text-slate-400 dark:text-slate-500">
        {cloud
          ? "Autenticação via Supabase Auth (RF-01). A tua sessão é usada no sync e nas Edge Functions."
          : "Modo demo: sem Supabase configurado e com VITE_DEMO_MODE=true, qualquer email/password abre uma sessão local."}
      </p>
    </div>
  );
}
