// Edge Function: notify — fronteira server-side para email transacional (Resend).
//
// SEC-02: a chave Resend NUNCA vive no renderer/bundle. O cliente (desktop)
// chama esta função com o JWT da sessão; só aqui, server-side, a chave é lida
// (Deno.env / Vault) e usada para contactar a API do Resend.
//
// Invariantes (PLR §4 / SECURITY.md / governance.md §3):
//  1. Exige autenticação (Bearer JWT válido) antes de qualquer envio.
//  2. O destinatário é o email do utilizador autenticado — o cliente NÃO pode
//     enviar para endereços arbitrários (evita usar o endpoint como spam).
//  3. A chave Resend vive só em secret (RESEND_API_KEY / Vault) — nunca no bundle.
//  4. Erros do provedor são genéricos ao cliente (sem detalhes internos).
//
// Deploy: supabase functions deploy notify --no-verify-jwt
// (a verificação de JWT é feita aqui explicitamente para 401 claro).

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "Ghost Profile <noreply@ghostprofile.app>";

// Client apenas para validação do token (auth.getUser não precisa de RLS).
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault). Só criado se o service_role existir —
// sem fallback para anon.
const adminClient = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

type NotificationEvent =
  | { type: "publish_success"; entryId: string; topic: string; contentId: string }
  | { type: "publish_failure"; entryId: string; topic: string; error: string };

function buildEmail(event: NotificationEvent): { subject: string; text: string } {
  if (event.type === "publish_success") {
    return {
      subject: `✅ Publicado: ${event.topic}`,
      text: `O seu conteúdo "${event.topic}" foi publicado com sucesso no LinkedIn.\n\nID: ${event.contentId}`,
    };
  }
  return {
    subject: `❌ Falha na publicação: ${event.topic}`,
    text: `O conteúdo "${event.topic}" falhou ao publicar.\n\nErro: ${event.error}`,
  };
}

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
  if (!event || (event.type !== "publish_success" && event.type !== "publish_failure") || !event.topic) {
    return json({ error: "evento inválido" }, 400, cors);
  }

  // 3) Chave Resend só server-side (env → Vault). Sem chave: não envia, falha aberta.
  let resendKey = ENV_RESEND_KEY;
  if (!resendKey) {
    if (!adminClient) {
      return json({ sent: false, channel: "none", error: "RESEND_API_KEY não configurada no servidor" }, 200, cors);
    }
    const { data: vaultKey } = await adminClient.rpc("get_vault_secret", { secret_name: "RESEND_API_KEY" });
    resendKey = vaultKey ?? undefined;
  }
  if (!resendKey) {
    return json({ sent: false, channel: "none", error: "RESEND_API_KEY não configurada no servidor" }, 200, cors);
  }

  // 4) Enviar via Resend (chave nunca exposta ao cliente).
  const { subject, text } = buildEmail(event);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: RESEND_FROM, to: [user.email], subject, text }),
    });
    if (!res.ok) {
      // API-02: detalhe interno fica no log do servidor, não vai para o cliente.
      console.error("notify: erro do Resend", res.status, await res.text().catch(() => "sem corpo"));
      return json({ sent: false, channel: "email", error: "falha ao enviar o email" }, 200, cors);
    }
    return json({ sent: true, channel: "email" }, 200, cors);
  } catch (err) {
    console.error("notify: exceção no envio", err);
    return json({ sent: false, channel: "email", error: "falha ao enviar o email" }, 200, cors);
  }
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
