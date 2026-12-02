// Edge Function: submit-support
// Deploy: supabase functions deploy submit-support --no-verify-jwt
//
// SEC-02: autenticação obrigatória + email do utilizador vem da sessão, nunca do cliente.
// - POST: cria pedido de suporte/demonstração/faturação/privacidade (`status='pending'`),
//   envia alerta interno (marcando apenas `notified=true` e `notification_sent_at`, nunca
//   alterando `status` para 'sent') e envia confirmação automática ao requerente.
// - PATCH: permite a um platform_admin (AAL2) enviar notificação/resposta por e-mail ao requerente.

import { createClient } from "jsr:@supabase/supabase-js@2";
import { escapeHtml, sendEmailWithFallback, type EmailPayload } from "../notify/mailer.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const ENV_BREVO_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME");

const ENV_RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM");

const INTERNAL_SUPPORT_EMAIL = Deno.env.get("INTERNAL_SUPPORT_EMAIL") || "comercial@ghostprofile.app";
const INTERNAL_PRIVACY_EMAIL = Deno.env.get("INTERNAL_PRIVACY_EMAIL") || "privacidade@ghostprofile.app";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://linkedinghost-desktop.vercel.app",
  "https://ghostprofile.app",
  "https://www.ghostprofile.app",
  "tauri://localhost",
  "https://tauri.localhost",
];

type SupportType = "demo" | "suporte" | "faturacao" | "privacidade";

const TYPE_LABELS: Record<SupportType, string> = {
  demo: "Demonstração ou Plano Platinum",
  suporte: "Suporte Técnico",
  faturacao: "Faturação & Kwanzas",
  privacidade: "Privacidade & Dados Pessoais (Lei 22/11 / RGPD)",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RATE_LIMIT_MAX_PER_HOUR = 5;

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

interface SupportRequestBody {
  type?: SupportType;
  name?: string;
  message?: string;
  workspaceId?: string | null;
}

interface AdminReplyPatchBody {
  requestId?: string;
  status?: "sent" | "archived";
  publicReply?: string | null;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin")?.trim() ?? "";
  const extra = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedSet = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);

  let allowOrigin = DEFAULT_ALLOWED_ORIGINS[0]!;
  if (origin) {
    if (
      allowedSet.has(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
    ) {
      allowOrigin = origin;
    }
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, PATCH, OPTIONS",
  };
}

async function resolveMailerConfig() {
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
  return {
    brevoKey,
    brevoFromEmail: BREVO_FROM_EMAIL,
    brevoFromName: BREVO_FROM_NAME,
    resendKey,
    resendFrom: RESEND_FROM,
  };
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  if (req.method !== "POST" && req.method !== "PATCH") {
    return json({ error: "Método não suportado. Usa POST ou PATCH." }, 405, cors);
  }

  // 1) Autenticação obrigatória.
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) {
    return json({ error: "Autenticação exigida." }, 401, cors);
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "Sessão inválida ou expirada." }, 401, cors);
  }
  if (!user.email) {
    return json({ error: "A sessão autenticada não contém endereço de e-mail." }, 400, cors);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // PATCH: envio de resposta / confirmação de resolução pela equipa admin (AAL2)
  if (req.method === "PATCH") {
    const { data: isAdminAal2, error: adminErr } = await userClient.rpc("is_platform_admin_aal2");
    if (adminErr || !isAdminAal2) {
      return json({ error: "Acesso reservado a administradores com MFA (AAL2)." }, 403, cors);
    }

    let patchBody: AdminReplyPatchBody;
    try {
      patchBody = await req.json();
    } catch {
      return json({ error: "JSON inválido." }, 400, cors);
    }

    const requestId = typeof patchBody.requestId === "string" ? patchBody.requestId.trim() : "";
    if (!requestId || !UUID_RE.test(requestId)) {
      return json({ error: "ID do pedido inválido." }, 400, cors);
    }

    if (!SUPABASE_SERVICE_ROLE_KEY) {
      return json({ error: "Serviço sem permissão administrativa configurada." }, 500, cors);
    }
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: ticket, error: fetchErr } = await adminClient
      .from("support_requests")
      .select("id, email, name, type, status, public_reply")
      .eq("id", requestId)
      .single();

    if (fetchErr || !ticket) {
      return json({ error: "Pedido de suporte não encontrado." }, 404, cors);
    }

    const cleanReply = typeof patchBody.publicReply === "string"
      ? patchBody.publicReply.trim().slice(0, 4000)
      : (typeof ticket.public_reply === "string" ? ticket.public_reply.trim() : "");
    const shortRef = ticket.id.slice(0, 8).toUpperCase();
    const replyTarget = ticket.type === "privacidade" ? INTERNAL_PRIVACY_EMAIL : INTERNAL_SUPPORT_EMAIL;
    const typeLabel = TYPE_LABELS[(ticket.type as SupportType) ?? "suporte"] ?? "Suporte";

    const mailerCfg = await resolveMailerConfig();
    const userRes = await sendEmailWithFallback(
      {
        to: ticket.email,
        replyTo: replyTarget,
        subject: `Ghost Profile — Atualização do pedido #${shortRef} (${typeLabel})`,
        text: [
          `Olá ${ticket.name || ""},`,
          "",
          `O teu pedido #${shortRef} (${typeLabel}) foi marcado como ${patchBody.status === "archived" ? "arquivado" : "respondido"} pela nossa equipa.`,
          ...(cleanReply ? ["", "Resposta da equipa:", cleanReply] : []),
          "",
          `Se precisares de acrescentar algum detalhe, responde diretamente a este e-mail (${replyTarget}).`,
        ].join("\n"),
        html: `
<div style="font-family:Inter,Arial,sans-serif;color:#141413;line-height:1.6;">
  <h3 style="margin:0 0 12px;">Atualização do pedido #${escapeHtml(shortRef)}</h3>
  <p style="margin:0 0 12px;">O teu pedido (<strong>${escapeHtml(typeLabel)}</strong>) foi assinalado como <strong>${patchBody.status === "archived" ? "arquivado" : "respondido"}</strong>.</p>
  ${cleanReply ? `<div style="margin:12px 0;padding:12px;border:1px solid #e6e4df;border-radius:6px;background:#f9f8f6;"><strong style="display:block;margin-bottom:6px;">Resposta da equipa:</strong><p style="margin:0;white-space:pre-line;">${escapeHtml(cleanReply)}</p></div>` : ""}
  <p style="margin:12px 0 0;font-size:13px;color:#57554f;">Para continuar a conversa, responde para ${escapeHtml(replyTarget)} indicando a referência #${escapeHtml(shortRef)}.</p>
</div>`.trim(),
      },
      mailerCfg,
    );

    if (userRes.sent) {
      await adminClient
        .from("support_requests")
        .update({ user_notified_at: new Date().toISOString() })
        .eq("id", ticket.id);
    }

    return json({ success: true, userNotified: userRes.sent }, 200, cors);
  }

  // 2) POST: Validar corpo do pedido do utilizador
  let body: SupportRequestBody;
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido." }, 400, cors);
  }

  const cleanName = typeof body.name === "string" ? body.name.trim() : "";
  const cleanMessage = typeof body.message === "string" ? body.message.trim() : "";
  const reqType = body.type;
  const workspaceId = typeof body.workspaceId === "string" && body.workspaceId.trim()
    ? body.workspaceId.trim()
    : null;

  if (!reqType || !cleanName || !cleanMessage) {
    return json({ error: "Preenche o nome e a mensagem antes de enviar." }, 400, cors);
  }
  if (!["demo", "suporte", "faturacao", "privacidade"].includes(reqType)) {
    return json({ error: "Categoria de pedido inválida." }, 400, cors);
  }
  if (cleanName.length > 120) {
    return json({ error: "O nome não pode exceder 120 caracteres." }, 400, cors);
  }
  if (cleanMessage.length > 4000) {
    return json({ error: "A mensagem não pode exceder 4000 caracteres." }, 400, cors);
  }
  if (workspaceId && !UUID_RE.test(workspaceId)) {
    return json({ error: "Identificador de workspace inválido." }, 400, cors);
  }

  // 3) Rate limit por utilizador autenticado (máx. 5 pedidos por hora)
  const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount, error: rateErr } = await userClient
    .from("support_requests")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", oneHourAgoIso);

  if (!rateErr && typeof recentCount === "number" && recentCount >= RATE_LIMIT_MAX_PER_HOUR) {
    return json(
      {
        error:
          "Atingiste o limite temporário de pedidos por hora. Tenta novamente mais tarde ou escreve diretamente por e-mail.",
      },
      429,
      cors,
    );
  }

  // 4) Guardar pedido na BD via cliente autenticado com o JWT do utilizador (status inicial = 'pending').
  const { data: request, error: insertError } = await userClient
    .from("support_requests")
    .insert({
      user_id: user.id,
      workspace_id: workspaceId,
      email: user.email,
      name: cleanName,
      type: reqType,
      message: cleanMessage,
      status: "pending",
    })
    .select()
    .single();

  if (insertError || !request) {
    console.error("submit-support: falha ao guardar na BD:", insertError);
    return json({ error: "Não foi possível registar o pedido na base de dados." }, 500, cors);
  }

  const shortRef = String(request.id).slice(0, 8).toUpperCase();
  const typeLabel = TYPE_LABELS[reqType];
  const internalTarget = reqType === "privacidade" ? INTERNAL_PRIVACY_EMAIL : INTERNAL_SUPPORT_EMAIL;

  // 5) Resolver chaves com fallback ao Vault e enviar alerta interno + confirmação ao requerente.
  const mailerCfg = await resolveMailerConfig();

  const internalPayload: EmailPayload = {
    to: internalTarget,
    replyTo: user.email,
    subject: `[#${shortRef}] Novo pedido (${typeLabel})`,
    text: [
      `Referência: #${shortRef}`,
      `Categoria: ${typeLabel}`,
      `Nome: ${cleanName}`,
      `E-mail: ${user.email}`,
      ...(workspaceId ? [`Workspace ID: ${workspaceId}`] : []),
      "",
      "Mensagem:",
      cleanMessage,
      "---",
      `ID completo: ${request.id}`,
    ].join("\n"),
    html: `
<div style="font-family:Inter,Arial,sans-serif;color:#141413;line-height:1.5;">
  <h3 style="margin:0 0 10px;">Novo pedido #${escapeHtml(shortRef)} — ${escapeHtml(typeLabel)}</h3>
  <table style="border-collapse:collapse;margin-bottom:12px;">
    <tr><td style="padding:2px 10px 2px 0;"><strong>Nome:</strong></td><td>${escapeHtml(cleanName)}</td></tr>
    <tr><td style="padding:2px 10px 2px 0;"><strong>E-mail:</strong></td><td>${escapeHtml(user.email)}</td></tr>
    <tr><td style="padding:2px 10px 2px 0;"><strong>Categoria:</strong></td><td>${escapeHtml(typeLabel)}</td></tr>
    ${workspaceId ? `<tr><td style="padding:2px 10px 2px 0;"><strong>Workspace:</strong></td><td><code>${escapeHtml(workspaceId)}</code></td></tr>` : ""}
  </table>
  <p style="margin:0 0 6px;"><strong>Mensagem:</strong></p>
  <p style="margin:0;white-space:pre-line;padding:10px;background:#f9f8f6;border:1px solid #e6e4df;border-radius:4px;">${escapeHtml(cleanMessage)}</p>
  <hr style="margin:14px 0;border:none;border-top:1px solid #e6e4df;">
  <p style="margin:0;font-size:12px;color:#57554f;">ID completo: ${escapeHtml(String(request.id))}</p>
</div>`.trim(),
  };

  const result = await sendEmailWithFallback(internalPayload, mailerCfg);

  // CRÍTICO (P0): nunca mudar `status` para 'sent' aqui; apenas assinalar `notified=true`.
  if (result.sent && SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const { error: notifyErr } = await adminClient
        .from("support_requests")
        .update({
          notified: true,
          notification_sent_at: new Date().toISOString(),
        })
        .eq("id", request.id);
      if (notifyErr) {
        console.error("submit-support: falha ao atualizar notified:", notifyErr);
      }
    } catch (notifyEx) {
      console.error("submit-support: exceção ao atualizar notified:", notifyEx);
    }
  }

  // Confirmação automática para o utilizador requerente
  const isPrivacy = reqType === "privacidade";
  const confirmationRes = await sendEmailWithFallback(
    {
      to: user.email,
      replyTo: internalTarget,
      subject: `Ghost Profile — Confirmação do pedido #${shortRef}`,
      text: [
        `Olá ${cleanName},`,
        "",
        `Recebemos o teu pedido na categoria "${typeLabel}" com a referência #${shortRef}.`,
        isPrivacy
          ? "Os pedidos ao abrigo da Lei n.º 22/11 (Angola) e do RGPD são tratados pela nossa equipa de privacidade no prazo legal aplicável (e com resposta inicial até 24 horas úteis)."
          : "A nossa equipa responderá no prazo máximo de 24 horas úteis.",
        "",
        "Resumo enviado:",
        cleanMessage,
        "",
        `Contacto direto: ${internalTarget}`,
      ].join("\n"),
      html: `
<div style="font-family:Inter,Arial,sans-serif;color:#141413;line-height:1.6;">
  <h3 style="margin:0 0 10px;">Pedido registado (#${escapeHtml(shortRef)})</h3>
  <p style="margin:0 0 10px;">Olá ${escapeHtml(cleanName)}, recebemos o teu contacto na categoria <strong>${escapeHtml(typeLabel)}</strong>.</p>
  <p style="margin:0 0 12px;">${
    isPrivacy
      ? "A nossa equipa de privacidade analisa pedidos ao abrigo da Lei n.º 22/11 e do RGPD com prioridade (resposta inicial até 24 horas úteis)."
      : "Responderemos no prazo máximo de <strong>24 horas úteis</strong>."
  }</p>
  <div style="margin:12px 0;padding:10px;background:#f9f8f6;border:1px solid #e6e4df;border-radius:4px;">
    <p style="margin:0;white-space:pre-line;font-size:13px;color:#57554f;">${escapeHtml(cleanMessage)}</p>
  </div>
  <p style="margin:12px 0 0;font-size:12px;color:#57554f;">Contacto direto: ${escapeHtml(internalTarget)}</p>
</div>`.trim(),
    },
    mailerCfg,
  );

  return json(
    {
      success: true,
      requestId: request.id,
      shortRef,
      notified: result.sent,
      confirmationSent: confirmationRes.sent,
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
