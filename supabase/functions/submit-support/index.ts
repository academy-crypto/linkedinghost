// Edge Function: submit-support
//
// SEC-02: autenticação obrigatória + email do utilizador vem da sessão, nunca do cliente.
// Armazena o pedido na tabela `support_requests` e dispara notificação para a equipa.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendEmailWithFallback, type EmailPayload } from "../notify/mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const ENV_BREVO_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME");

const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM");

const INTERNAL_EMAIL = Deno.env.get("INTERNAL_SUPPORT_EMAIL") || "comercial@ghostprofile.app";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

interface SupportRequest {
  type: "demo" | "suporte";
  name: string;
  message: string;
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
    return json({ error: "autenticação exigida" }, 401, cors);
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "token inválido" }, 401, cors);
  }
  if (!user.email) {
    return json({ error: "sessão sem email" }, 400, cors);
  }

  // 2) Validar corpo.
  let body: SupportRequest;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  const cleanName = typeof body.name === "string" ? body.name.trim() : "";
  const cleanMessage = typeof body.message === "string" ? body.message.trim() : "";
  if (!body.type || !cleanName || !cleanMessage) {
    return json({ error: "campos obrigatórios em falta" }, 400, cors);
  }
  if (!["demo", "suporte"].includes(body.type)) {
    return json({ error: "tipo inválido" }, 400, cors);
  }

  // 3) Guardar pedido na BD via cliente autenticado com o JWT do utilizador (RLS auth.uid() = user_id).
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: request, error: insertError } = await userClient
    .from("support_requests")
    .insert({
      user_id: user.id,
      email: user.email,
      name: cleanName,
      type: body.type,
      message: cleanMessage,
      status: "pending",
    })
    .select()
    .single();

  if (insertError || !request) {
    console.error("submit-support: falha ao guardar na BD:", insertError);
    return json({ error: "falha ao guardar pedido" }, 500, cors);
  }

  // 4) Resolver chaves com fallback ao Vault e enviar email para a equipa interna.
  let brevoKey = ENV_BREVO_KEY;
  let resendKey = ENV_RESEND_KEY;
  if ((!brevoKey || !resendKey) && SUPABASE_SERVICE_ROLE_KEY) {
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    if (!brevoKey) {
      try {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "BREVO_API_KEY" });
        if (typeof vKey === "string" && vKey.trim()) brevoKey = vKey.trim();
      } catch {
        // ignora
      }
    }
    if (!resendKey) {
      try {
        const { data: vKey } = await adminClient.rpc("get_vault_secret", { secret_name: "RESEND_API_KEY" });
        if (typeof vKey === "string" && vKey.trim()) resendKey = vKey.trim();
      } catch {
        // ignora
      }
    }
  }

  const emailPayload: EmailPayload = {
    to: INTERNAL_EMAIL,
    subject: body.type === "demo" ? "📥 Novo pedido de demonstração" : "📥 Novo ticket de suporte",
    text: `
Pedido de ${body.type === "demo" ? "demonstração" : "suporte"}

Nome: ${body.name}
Email: ${user.email}
Tipo: ${body.type}
Mensagem:
${body.message}
---
ID do pedido: ${request.id}
`.trim(),
    html: `
<h3>📥 Pedido de ${body.type === "demo" ? "demonstração" : "suporte"}</h3>
<table>
  <tr><td><strong>Nome:</strong></td><td>${escapeHtml(body.name)}</td></tr>
  <tr><td><strong>Email:</strong></td><td>${escapeHtml(user.email)}</td></tr>
  <tr><td><strong>Tipo:</strong></td><td>${body.type}</td></tr>
</table>
<p><strong>Mensagem:</strong></p>
<p>${escapeHtml(body.message)}</p>
<hr>
<p><small>ID do pedido: ${request.id}</small></p>
`.trim(),
  };

  const result = await sendEmailWithFallback(
    emailPayload,
    {
      brevoKey,
      brevoFromEmail: BREVO_FROM_EMAIL,
      brevoFromName: BREVO_FROM_NAME,
      resendKey,
      resendFrom: RESEND_FROM,
    },
  );

  if (result.sent && SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const { error: statusErr } = await adminClient
        .from("support_requests")
        .update({ status: "sent" })
        .eq("id", request.id);
      if (statusErr) {
        console.error("submit-support: falha ao atualizar status para sent:", statusErr);
      }
    } catch (statusEx) {
      console.error("submit-support: excepção ao atualizar status para sent:", statusEx);
    }
  }

  return json(
    {
      success: true,
      requestId: request.id,
      notified: result.sent,
    },
    200,
    cors,
  );
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (m) => {
    switch (m) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      case "'": return "&#39;";
      default: return m;
    }
  });
}
