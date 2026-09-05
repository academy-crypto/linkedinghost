// Edge Function: linkedin-publish — fronteira server-side de publicação (PUB-01).
//
// O token LinkedIn vive SÓ no Vault (gravado por linkedin-oauth-callback sob o
// nome `linkedin_token_${workspace_id}`). O renderer NUNCA vê nem envia o token
// do LinkedIn: chama esta função com o JWT da sessão Supabase, e é aqui,
// server-side, que o token é lido e usado contra a API do LinkedIn.
//
// Invariantes (PLR §4 / SECURITY.md / ADR-004 / RF-05):
//  1. Exige autenticação (Bearer JWT válido).
//  2. Exige ser membro do workspace (is_workspace_member) — RLS-consistente.
//  3. Só publica se houver ligação LinkedIn `connected` com token no Vault.
//  4. Recusa token expirado (falha fechada; sem refresh automático — ver tracker).
//  5. Erros do provedor são genéricos ao cliente (detalhe só no log do servidor).
//  6. Nunca fabrica sucesso: só devolve `success:true` com o `x-restli-id` real.
//
// Deploy: supabase functions deploy linkedin-publish --no-verify-jwt

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

const POSTS_URL = "https://api.linkedin.com/rest/posts";
const ME_URL = "https://api.linkedin.com/v2/userinfo";
const LINKEDIN_VERSION = "202401";

// Client apenas para validação do token.
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault). Sem fallback para anon — sem service_role, falha.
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
  if (!token) return json({ error: "autenticação exigida (RF-01)" }, 401, cors);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return json({ error: "token inválido" }, 401, cors);

  // 2) Corpo.
  let body: { workspaceId?: string; text?: string; authorUrn?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (!body.workspaceId || !body.text) {
    return json({ error: "faltam workspaceId/text" }, 400, cors);
  }

  // Client autenticado como o utilizador (todas as operações RLS com o JWT real).
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // 3) Membro do workspace?
  const { data: member } = await userClient.rpc("is_workspace_member", { ws: body.workspaceId });
  if (!member) return json({ error: "não és membro deste workspace" }, 403, cors);

  // 4) Ligação LinkedIn ativa?
  const { data: conn } = await userClient
    .from("integration_connections")
    .select("status, token_ref, expires_at")
    .eq("workspace_id", body.workspaceId)
    .eq("provider", "linkedin")
    .maybeSingle();
  if (!conn || conn.status !== "connected" || !conn.token_ref) {
    return json({ success: false, error: "sem ligação LinkedIn ativa" }, 200, cors);
  }
  if (conn.expires_at && Date.now() >= new Date(conn.expires_at).getTime() - 60_000) {
    return json({ success: false, error: "token LinkedIn expirado — reconectar" }, 200, cors);
  }

  // 5) Token real só server-side (Vault, por nome convencionado no OAuth).
  if (!adminClient) {
    return json({ success: false, error: "erro interno: service_role não configurado" }, 500, cors);
  }
  const { data: vaultToken } = await adminClient.rpc("get_vault_secret", {
    secret_name: `linkedin_token_${body.workspaceId}`,
  });
  const accessToken: string | undefined = vaultToken ?? undefined;
  if (!accessToken) {
    return json({ success: false, error: "token LinkedIn não encontrado no servidor" }, 200, cors);
  }

  // 6) Autor (urn:li:person:<sub>) — se o cliente não passou, obtém do /userinfo.
  let authorUrn = body.authorUrn;
  if (!authorUrn) {
    authorUrn = await fetchAuthorSub(accessToken);
    if (!authorUrn) {
      return json({ success: false, error: "não foi possível determinar o autor LinkedIn" }, 200, cors);
    }
  }

  // 7) Publicar na API autorizada do LinkedIn.
  const payload = {
    author: `urn:li:person:${authorUrn}`,
    commentary: body.text,
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };

  let resp: Response;
  try {
    resp = await fetch(POSTS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "LinkedIn-Version": LINKEDIN_VERSION,
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error("linkedin-publish: erro de rede", err);
    return json({ success: false, error: "falha ao publicar no LinkedIn" }, 200, cors);
  }

  if (resp.status === 401 || resp.status === 403) {
    return json({ success: false, error: "token LinkedIn inválido/expirado — reconectar" }, 200, cors);
  }
  if (!resp.ok) {
    console.error("linkedin-publish: API", resp.status, await resp.text().catch(() => ""));
    return json({ success: false, error: "falha ao publicar no LinkedIn" }, 200, cors);
  }

  // Nunca fabrica sucesso: exige o ID real devolvido pela API.
  const postId = resp.headers.get("x-restli-id");
  if (!postId) {
    console.error("linkedin-publish: sem x-restli-id na resposta");
    return json({ success: false, error: "LinkedIn não confirmou a publicação" }, 200, cors);
  }
  return json({ success: true, id: postId }, 200, cors);
});

async function fetchAuthorSub(accessToken: string): Promise<string | null> {
  try {
    const resp = await fetch(ME_URL, {
      headers: { Authorization: `Bearer ${accessToken}`, "LinkedIn-Version": LINKEDIN_VERSION },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { sub?: string };
    return data.sub ?? null;
  } catch {
    return null;
  }
}

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
