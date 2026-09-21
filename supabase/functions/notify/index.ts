// Edge Function: notify — fronteira server-side para email transacional (Brevo primário + Resend fallback).
//
// SEC-02: as chaves Brevo e Resend NUNCA vivem no renderer/bundle. O cliente (desktop)
// chama esta função com o JWT da sessão; só aqui, server-side, as chaves são lidas
// (Deno.env / Vault) e usadas para contactar a API do provedor.
//
// Invariantes (PLR §4 / SECURITY.md / governance.md §3):
//  1. Exige autenticação (Bearer JWT válido) antes de qualquer envio.
//  2. O destinatário é o email do utilizador autenticado — o cliente NÃO pode
//     enviar para endereços arbitrários (evita usar o endpoint como spam).
//  3. As chaves vivem só em secret (BREVO_API_KEY / RESEND_API_KEY / Vault) — nunca no bundle.
//  4. Erros do provedor são genéricos ao cliente (sem detalhes internos).
//
// Deploy: supabase functions deploy notify --no-verify-jwt
// (a verificação de JWT é feita aqui explicitamente para 401 claro).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildEmail, sendEmailWithFallback, type NotificationEvent } from "./mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const ENV_BREVO_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME");

const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM");

// Client apenas para validação do token (auth.getUser não precisa de RLS).
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault). Só criado se o service_role existir —
// sem fallback para anon.
const adminClient = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

Deno.serve(async (req: Request) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // 1) Autenticação obrigatória.
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) {
    return json({ error: "autenticação exigida (RF-01)" }, 401, cors);
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "token inválido" }, 401, cors);
  }
  if (!user.email) {
    return json({ error: "sessão sem email — impossível notificar" }, 400, cors);
  }

  // 2) Corpo: apenas o evento. O destinatário vem da sessão, nunca do cliente.
  let body: { event?: NotificationEvent };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  const event = body.event;
  if (!event || !isValidEvent(event)) {
    return json({ error: "evento inválido" }, 400, cors);
  }

  // 3) Resolver chaves (Deno.env com fallback para Vault).
  let brevoKey = ENV_BREVO_KEY;
  let resendKey = ENV_RESEND_KEY;
  if (!brevoKey || !resendKey) {
    if (adminClient) {
      if (!brevoKey) {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "BREVO_API_KEY" });
        brevoKey = vKey ?? undefined;
      }
      if (!resendKey) {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "RESEND_API_KEY" });
        resendKey = vKey ?? undefined;
      }
    }
  }

  // 4) Enviar com fallback (Brevo primário -> Resend fallback).
  const emailData = buildEmail(event);
  const result = await sendEmailWithFallback(
    { to: user.email, ...emailData },
    {
      brevoKey,
      brevoFromEmail: BREVO_FROM_EMAIL,
      brevoFromName: BREVO_FROM_NAME,
      resendKey,
      resendFrom: RESEND_FROM,
    },
  );

  return json(result, 200, cors);
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

// PLANO-A / item 8: alargar a billing_request_decided (antes só publish_*).
// Validação por variante — rejeita qualquer evento que não case com um dos
// formatos conhecidos do NotificationEvent, sem aceitar tipos a mais.
function isValidEvent(event: unknown): event is NotificationEvent {
  if (typeof event !== "object" || event === null) return false;
  const e = event as Record<string, unknown>;
  switch (e.type) {
    case "publish_success":
      return typeof e.topic === "string" && typeof e.entryId === "string" && typeof e.contentId === "string";
    case "publish_failure":
      return typeof e.topic === "string" && typeof e.entryId === "string" && typeof e.error === "string";
    case "billing_request_submitted":
      return typeof e.plan === "string" && typeof e.amountKz === "number" && typeof e.paymentRef === "string";
    case "billing_request_decided":
      return typeof e.plan === "string" && typeof e.amountKz === "number" && typeof e.approved === "boolean";
    default:
      return false;
  }
}
