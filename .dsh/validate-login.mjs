// Validacao do fluxo de login Supabase (script de desenvolvimento).
// Lê URL, anon key e credenciais do .env local — NUNCA hardcoded (SECURITY.md / governance.md §3).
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

const anonKey = env("VITE_SUPABASE_ANON_KEY");
const supabaseUrl = env("VITE_SUPABASE_URL");
const email = env("TEST_EMAIL");
const password = env("TEST_PASSWORD");
if (!anonKey) {
  console.log("RESULT: anon key nao encontrada no .env");
  process.exit(2);
}
if (!supabaseUrl || !email || !password) {
  console.log("MISSING_ENV: define VITE_SUPABASE_URL, TEST_EMAIL, TEST_PASSWORD no .env");
  process.exit(2);
}
const url = `${supabaseUrl}/auth/v1/token?grant_type=password`;

const body = JSON.stringify({ email, password });

try {
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      "Content-Type": "application/json",
    },
    body,
  });
  const text = await resp.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* nao JSON */ }
  console.log("HTTP_STATUS:", resp.status);
  if (resp.ok && parsed?.access_token) {
    console.log("LOGIN_OK: true");
    console.log("USER_ID:", parsed.user?.id ?? "?");
    console.log("EMAIL:", parsed.user?.email ?? "?");
    console.log("EMAIL_CONFIRMED:", parsed.user?.email_confirmed_at ? true : false);
    console.log("ACCESS_TOKEN_LEN:", parsed.access_token.length);
    console.log("REFRESH_TOKEN_LEN:", parsed.refresh_token?.length ?? 0);
  } else {
    console.log("LOGIN_OK: false");
    console.log("ERROR:", parsed?.error_description ?? parsed?.msg ?? parsed?.error ?? text.slice(0, 300));
  }
} catch (err) {
  console.log("NETWORK_ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}
