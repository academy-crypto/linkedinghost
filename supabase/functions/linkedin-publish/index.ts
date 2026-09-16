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
//  4. Recusa token expirado E tenta refresh automático antes de desistir — se o
//     refresh falhar, marca a ligação como `expired` e pede reconexão (Fase 0.6:
//     este comentário dizia "sem refresh automático", contradizendo tryRefreshToken).
//  5. Erros do provedor são genéricos ao cliente (detalhe só no log do servidor).
//  6. Nunca fabrica sucesso: só devolve `success:true` com o `x-restli-id` real.
//
// Deploy: supabase functions deploy linkedin-publish --no-verify-jwt

/// <reference path="../ambient.d.ts" />

import { createClient } from "jsr:@supabase/supabase-js@2";
import { createPost, getMe, normalizeAuthorUrn, TokenExpiredError } from "../../../packages/linkedin/src/index.deno.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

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
  // 5) Token real só server-side (Vault, por nome convencionado no OAuth).
  if (!adminClient) {
    return json({ success: false, error: "erro interno: service_role não configurado" }, 500, cors);
  }

  let accessToken: string | undefined;

  // Se o token estiver perto de expirar (menos de 5 minutos) ou já expirado, tenta refresh automático
  const isNearExpiration = conn.expires_at && Date.now() >= new Date(conn.expires_at).getTime() - 5 * 60_000;

  if (isNearExpiration) {
    const refreshRes = await tryRefreshToken(body.workspaceId, adminClient);
    if (!refreshRes.success) {
      // Refresh falhou: marca status 'expired' no banco para visibilidade honesta do utilizador
      await adminClient
        .from("integration_connections")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("workspace_id", body.workspaceId)
        .eq("provider", "linkedin");

      return json({ success: false, error: "token LinkedIn expirado e renovação falhou — reconectar" }, 200, cors);
    }
    accessToken = refreshRes.accessToken;
  } else {
    const { data: vaultToken } = await adminClient.rpc("get_vault_secret", {
      secret_name: `linkedin_token_${body.workspaceId}`,
    });
    accessToken = vaultToken ?? undefined;
    if (!accessToken) {
      return json({ success: false, error: "token LinkedIn não encontrado no servidor" }, 200, cors);
    }
  }

  // 6) Autor (urn:li:person:<sub>) — se o cliente não passou, obtém do /userinfo via getMe.
  let authorUrn: string | null | undefined = body.authorUrn;
  if (!authorUrn) {
    try {
      const me = await getMe({ accessToken });
      authorUrn = me.sub;
    } catch {
      authorUrn = null;
    }
    if (!authorUrn) {
      return json({ success: false, error: "não foi possível determinar o autor LinkedIn" }, 200, cors);
    }
  }

  // 7) Publicar na API autorizada do LinkedIn via pacote oficial @ghost/linkedin.
  try {
    const post = await createPost(
      { accessToken },
      {
        text: body.text,
        authorUrn: normalizeAuthorUrn(authorUrn),
        confirmed: true,
      },
    );
    return json({ success: true, id: post.id }, 200, cors);
  } catch (err) {
    if (err instanceof TokenExpiredError) {
      return json({ success: false, error: "token LinkedIn inválido/expirado — reconectar" }, 200, cors);
    }
    console.error("linkedin-publish: erro ao publicar", err);
    return json({ success: false, error: "falha ao publicar no LinkedIn" }, 200, cors);
  }
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function tryRefreshToken(
  workspaceId: string,
  admin: any,
): Promise<{ success: true; accessToken: string } | { success: false; error: string }> {
  try {
    // 1. Ler refresh_token do Vault
    const { data: refSecret } = await admin.rpc("get_vault_secret", {
      secret_name: `linkedin_refresh_token_${workspaceId}`,
    });
    if (!refSecret) return { success: false, error: "sem refresh token no Vault" };

    // 2. Obter credenciais do LinkedIn (env ou Vault)
    let clientId = Deno.env.get("LINKEDIN_CLIENT_ID");
    let clientSecret = Deno.env.get("LINKEDIN_CLIENT_SECRET");
    if (!clientId) {
      const { data: vId } = await admin.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_ID" });
      clientId = vId ?? undefined;
    }
    if (!clientSecret) {
      const { data: vSec } = await admin.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_SECRET" });
      clientSecret = vSec ?? undefined;
    }
    if (!clientId || !clientSecret) {
      return { success: false, error: "credenciais do LinkedIn não configuradas" };
    }

    // 3. Renovar token na API do LinkedIn
    const resp = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refSecret,
        client_id: clientId,
        client_secret: clientSecret,
      }).toString(),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { success: false, error: `erro no refresh (${resp.status}): ${errText}` };
    }

    const tokenData = await resp.json();
    const newAccessToken: string = tokenData.access_token;
    const newRefreshToken: string | undefined = tokenData.refresh_token;
    const expiresIn: number = tokenData.expires_in ?? 86_400;

    if (!newAccessToken) {
      return { success: false, error: "resposta sem access_token" };
    }

    // 4. Atualizar no Vault com vault_upsert_secret
    await admin.rpc("vault_upsert_secret", {
      name: `linkedin_token_${workspaceId}`,
      secret: newAccessToken,
    });

    if (newRefreshToken) {
      await admin.rpc("vault_upsert_secret", {
        name: `linkedin_refresh_token_${workspaceId}`,
        secret: newRefreshToken,
      });
    }

    // 5. Atualizar na tabela integration_connections
    await admin
      .from("integration_connections")
      .update({
        expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
        status: "connected",
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", workspaceId)
      .eq("provider", "linkedin");

    return { success: true, accessToken: newAccessToken };
  } catch (err) {
    return { success: false, error: (err as Error).message || "falha inesperada no refresh" };
  }
}

