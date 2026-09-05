// Verifica o estado do utilizador criado pelo probe (signIn agora).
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
if (!supabaseUrl || !anonKey || !email || !password) {
  console.log("MISSING_ENV: define VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, TEST_EMAIL, TEST_PASSWORD no .env");
  process.exit(2);
}

const resp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
});
const text = await resp.text();
console.log("SIGNIN status:", resp.status);
try { console.log("BODY:", JSON.stringify(JSON.parse(text))); } catch { console.log("RAW:", text.slice(0, 300)); }
