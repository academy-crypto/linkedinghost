// Verifica o estado do utilizador criado pelo probe (signIn agora).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envRaw = readFileSync(join(root, ".env"), "utf8");
const anonKey = envRaw.match(/VITE_SUPABASE_ANON_KEY\s*=\s*["']?([^"'\r\n]+)/)[1].trim();

const resp = await fetch("https://grpxjyubijnueirmoinp.supabase.co/auth/v1/token?grant_type=password", {
  method: "POST",
  headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({ email: "teste.e2e@example.com", password: "Teste123!" }),
});
const text = await resp.text();
console.log("SIGNIN status:", resp.status);
try { console.log("BODY:", JSON.stringify(JSON.parse(text))); } catch { console.log("RAW:", text.slice(0, 300)); }
