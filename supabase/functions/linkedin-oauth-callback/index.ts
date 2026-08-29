// Edge Function: linkedin-oauth-callback (Fase 4 - Integrações).
//
// Fluxo:
//  1. O cliente (desktop) abre o URL de autorização (ver packages/linkedin).
//  2. O LinkedIn redireciona para /functions/v1/linkedin-oauth-callback?code=...&state=...
//  3. Esta função valida o state (persistido em integration_connections),
//     troca o código por token SERVER-SIDE e guarda o token cifrado em
//     integration_connections (nunca exposto ao cliente).
//
// Invariantes:
//  - ADR-004: só API autorizada, sem scraping.
//  - Token só server-side (coluna token_ref, cifrada pelo Supabase Vault).
//  - RF-01: o state é por utilizador autenticado.

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ENV_LINKEDIN_CLIENT_ID = Deno.env.get("LINKEDIN_CLIENT_ID");
const ENV_LINKEDIN_CLIENT_SECRET = Deno.env.get("LINKEDIN_CLIENT_SECRET");
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/linkedin-oauth-callback`;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error || !code || !state) {
    return json({ error: error ?? "faltam code/state" }, 400, cors);
  }

  // Obter credenciais do LinkedIn (env ou Vault)
  let clientId = ENV_LINKEDIN_CLIENT_ID;
  let clientSecret = ENV_LINKEDIN_CLIENT_SECRET;
  if (!clientId) {
    const { data: vId } = await supabase.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_ID" });
    clientId = vId ?? undefined;
  }
  if (!clientSecret) {
    const { data: vSecret } = await supabase.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_SECRET" });
    clientSecret = vSecret ?? undefined;
  }

  if (!clientId || !clientSecret) {
    return json({ error: "credenciais LinkedIn não configuradas no servidor" }, 500, cors);
  }

  // 1) Localizar o registo de estado persistido (criado pelo cliente no início
  //    do fluxo). A troca só avança se o state bater (proteção CSRF).
  const { data: conn, error: connError } = await supabase
    .from("integration_connections")
    .select("id, workspace_id, oauth_state, code_verifier, token_ref")
    .eq("oauth_state", state)
    .maybeSingle();

  if (connError || !conn || !conn.oauth_state || conn.token_ref) {
    return json({ error: "state inválido ou já utilizado" }, 403, cors);
  }

  // 2) Trocar o código por token (server-side, com client secret).
  const tokenResp = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: conn.code_verifier,
    }).toString(),
  });
  if (!tokenResp.ok) {
    return json({ error: "troca de token falhou" }, 502, cors);
  }
  const token = await tokenResp.json();
  const accessToken: string = token.access_token;
  const expiresIn: number = token.expires_in ?? 86_400;

  // 3) Guardar o token CIFRADO (Vault) - só o ref fica na tabela.
  const { data: secret, error: secretError } = await supabase.rpc("vault_create_secret", {
    name: `linkedin_token_${conn.workspace_id}`,
    secret: accessToken,
  });
  if (secretError) {
    return json({ error: "falha a guardar token no Vault" }, 500, cors);
  }
  const secretId = typeof secret === "string" ? secret : secret?.id;

  const { error: updateError } = await supabase
    .from("integration_connections")
    .update({
      token_ref: secretId,
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      status: "connected",
      oauth_state: null,
      code_verifier: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", conn.id);

  if (updateError) {
    return json({ error: "falha a atualizar a ligação" }, 500, cors);
  }

  return json({ ok: true, message: "LinkedIn ligado" }, 200, cors);
});

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}