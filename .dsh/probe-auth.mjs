// Sonda: verifica se o email ja existe (signup devolve erro diferente).
// Credenciais e URL do projeto vêm do .env local — NUNCA hardcoded (SECURITY.md / governance.md §3).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let envRaw = "";
try { envRaw = readFileSync(join(root, ".env"), "utf8"); } catch { /* .env opcional */ }
function env(name) {
  const prefix = name + "=";
  for (const line of envRaw.split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith(prefix)) return t.slice(prefix.length).trim().replace(/^["']|["']$/g, "");
  }
  return (process.env[name] ?? "").trim();
}

const supabaseUrl = env("VITE_SUPABASE_URL");
const anonKey = env("VITE_SUPABASE_ANON_KEY");
const email = env("TEST_EMAIL");
const password = env("TEST_PASSWORD");
const emailAlt = env("TEST_EMAIL_ALT");
if (!supabaseUrl || !anonKey || !email || !password) {
  console.log("MISSING_ENV: define VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, TEST_EMAIL, TEST_PASSWORD no .env");
  process.exit(2);
}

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
const s = await post(`${supabaseUrl}/auth/v1/signup`, { email, password });
console.log("SIGNUP_PROBE status:", s.status);
console.log("SIGNUP_PROBE body:", s.parsed?.msg ?? s.parsed?.error_description ?? s.text);

// 2. SignIn com email variante (opcional) so para confirmar que a API nao e o problema
if (emailAlt) {
  const g = await post(`${supabaseUrl}/auth/v1/token?grant_type=password`, { email: emailAlt, password });
  console.log("SIGNIN_ALT status:", g.status, "->", g.parsed?.error_description ?? g.parsed?.msg ?? "n/a");
} else {
  console.log("SIGNIN_ALT: skipped (define TEST_EMAIL_ALT no .env)");
}
