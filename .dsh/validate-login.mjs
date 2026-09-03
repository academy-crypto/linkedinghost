// Validacao temporaria do fluxo de login Supabase (nao commitado).
// Lê a anon key do .env e faz signIn com as credenciais de teste.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envRaw = readFileSync(join(root, ".env"), "utf8");
const m = envRaw.match(/VITE_SUPABASE_ANON_KEY\s*=\s*["']?([^"'\r\n]+)/);
if (!m) {
  console.log("RESULT: anon key nao encontrada no .env");
  process.exit(2);
}
const anonKey = m[1].trim();
const url = "https://grpxjyubijnueirmoinp.supabase.co/auth/v1/token?grant_type=password";

const body = JSON.stringify({ email: "teste.e2e@example.com", password: "Teste123!" });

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
