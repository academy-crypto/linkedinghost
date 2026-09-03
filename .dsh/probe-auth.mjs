// Sonda: verifica se o email ja existe (signup devolve erro diferente).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envRaw = readFileSync(join(root, ".env"), "utf8");
const m = envRaw.match(/VITE_SUPABASE_ANON_KEY\s*=\s*["']?([^"'\r\n]+)/);
const anonKey = m[1].trim();

async function post(url, body, extra = {}) {
  const resp = await fetch(url, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json", ...extra },
    body: JSON.stringify(body),
  });
  const text = await resp.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* nao JSON */ }
  return { status: resp.status, parsed, text: text.slice(0, 400) };
}

// 1. Signup sonda: se o email ja existe -> "User already registered"
const s = await post("https://grpxjyubijnueirmoinp.supabase.co/auth/v1/signup", {
  email: "teste.e2e@example.com",
  password: "Teste123!",
});
console.log("SIGNUP_PROBE status:", s.status);
console.log("SIGNUP_PROBE body:", s.parsed?.msg ?? s.parsed?.error_description ?? s.text);

// 2. SignIn com email variante (gmail) so para confirmar que a API nao e o problema
const g = await post("https://grpxjyubijnueirmoinp.supabase.co/auth/v1/token?grant_type=password", {
  email: "teste.e2e@gmail.com",
  password: "Teste123!",
});
console.log("SIGNIN_GMAIL status:", g.status, "->", g.parsed?.error_description ?? g.parsed?.msg ?? "n/a");
