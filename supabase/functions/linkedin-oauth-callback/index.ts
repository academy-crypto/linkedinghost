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
//
// Deploy: supabase functions deploy linkedin-oauth-callback --no-verify-jwt

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ENV_LINKEDIN_CLIENT_ID = Deno.env.get("LINKEDIN_CLIENT_ID");
const ENV_LINKEDIN_CLIENT_SECRET = Deno.env.get("LINKEDIN_CLIENT_SECRET");
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/linkedin-oauth-callback`;

import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("action") === "config") {
    let clientId = Deno.env.get("LINKEDIN_CLIENT_ID") || ENV_LINKEDIN_CLIENT_ID;
    if (!clientId) {
      try {
        const { data: vId } = await supabase.rpc("get_vault_secret", {
          secret_name: "LINKEDIN_CLIENT_ID",
        });
        if (typeof vId === "string" && vId.trim()) clientId = vId.trim();
      } catch {
        // ignora se Vault não tiver a chave
      }
    }
    return json(
      {
        clientId: clientId?.trim() || null,
        redirectUri: REDIRECT_URI,
      },
      200,
      cors,
    );
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  const wantsHtml = req.headers.get("accept")?.includes("text/html");
  const { appOrigin, returnUrl } = resolveAppUrls();

  if (error || !code || !state) {
    const msg = error ?? "faltam code/state na chamada de retorno";
    return wantsHtml
      ? htmlResponse("Erro na Autorização", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 400, cors);
  }

  // Obter credenciais do LinkedIn (env ou Vault)
  let clientId = Deno.env.get("LINKEDIN_CLIENT_ID") || ENV_LINKEDIN_CLIENT_ID;
  let clientSecret = Deno.env.get("LINKEDIN_CLIENT_SECRET") || ENV_LINKEDIN_CLIENT_SECRET;
  if (!clientId) {
    const { data: vId } = await supabase.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_ID" });
    clientId = vId ?? undefined;
  }
  if (!clientSecret) {
    const { data: vSecret } = await supabase.rpc("get_vault_secret", { secret_name: "LINKEDIN_CLIENT_SECRET" });
    clientSecret = vSecret ?? undefined;
  }

  if (!clientId || !clientSecret) {
    const msg = "credenciais LinkedIn não configuradas no servidor";
    return wantsHtml
      ? htmlResponse("Configuração Incompleta", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 500, cors);
  }

  // 1) Localizar o registo de estado persistido (criado pelo cliente no início
  //    do fluxo). A troca só avança se o state bater (proteção CSRF).
  const { data: conn, error: connError } = await supabase
    .from("integration_connections")
    .select("id, workspace_id, oauth_state, code_verifier, token_ref, updated_at")
    .eq("oauth_state", state)
    .maybeSingle();

  if (connError || !conn || !conn.oauth_state || conn.token_ref) {
    const msg = "state inválido ou já utilizado (possível tentativa duplicada)";
    return wantsHtml
      ? htmlResponse("Sessão Expirada", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 403, cors);
  }

  // AUDITORIA 2026-09-19 — validade temporal do `state`.
  //
  // O `state` era aceite sem limite de idade: uma linha `pending` criada há
  // meses continuava a ser uma porta aberta, e um `state` que tivesse fugido
  // (histórico do browser, log de proxy, URL partilhado) podia ser usado a
  // qualquer momento. O código de autorização do LinkedIn vive menos de um
  // minuto, portanto um fluxo legítimo fecha-se em segundos; 15 minutos é
  // folgado para um humano que hesita no ecrã de consentimento e continua a ser
  // uma janela fechada.
  const stateAgeMs = conn.updated_at ? Date.now() - new Date(conn.updated_at).getTime() : Number.NaN;
  if (!Number.isFinite(stateAgeMs) || stateAgeMs > OAUTH_STATE_TTL_MS) {
    // Queimar o `state` no caminho de recusa também: deixá-lo vivo permitiria
    // tentar outra vez com o mesmo valor até acertar noutra condição.
    await supabase
      .from("integration_connections")
      .update({ oauth_state: null, code_verifier: null, status: "error", updated_at: new Date().toISOString() })
      .eq("id", conn.id);
    const msg = "o pedido de autorização expirou — recomeça a ligação a partir de Definições";
    return wantsHtml
      ? htmlResponse("Pedido Expirado", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 403, cors);
  }

  // 2) Trocar o código por token (server-side, com client secret).
  // Nota RFC 6749: como cliente confidencial com client_secret, nunca enviar code_verifier
  // ao LinkedIn (o LinkedIn rejeita com invalid_client se code_verifier for enviado com client_secret).
  const tokenResp = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
  });
  if (!tokenResp.ok) {
    const errText = await tokenResp.text().catch(() => "");
    console.error("linkedin-oauth-callback: troca de token falhou", tokenResp.status, errText);
    const msg = `troca de token falhou com status ${tokenResp.status}`;
    return wantsHtml
      ? htmlResponse("Falha na Troca de Token", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 502, cors);
  }
  const token = await tokenResp.json();
  const accessToken: string = token.access_token;
  const refreshToken: string | undefined = token.refresh_token;
  const expiresIn: number = token.expires_in ?? 86_400;

  // 3) Guardar o token CIFRADO (Vault) - só o ref fica na tabela.
  const { data: secret, error: secretError } = await supabase.rpc("vault_upsert_secret", {
    name: `linkedin_token_${conn.workspace_id}`,
    secret: accessToken,
  });
  if (secretError) {
    console.error("linkedin-oauth-callback: erro ao guardar no Vault", secretError);
    const msg = "falha a guardar token cifrado no servidor";
    return wantsHtml
      ? htmlResponse("Erro Interno", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 500, cors);
  }
  const secretId = typeof secret === "string" ? secret : secret?.id;

  // OPEN-PERMISSIONS-NOTE: Em apps self-serve (Open Permissions, sem aprovação
  // de Partner), o LinkedIn NÃO inclui refresh_token na resposta de token.
  // Este bloco é inócuo — `refreshToken` será sempre `undefined` neste nível de
  // acesso — mas é mantido para compatibilidade futura: se o app obtiver acesso
  // Partner, o LinkedIn começará a devolver refresh_token e este código passa a
  // exercitar-se sem necessitar de alteração. O path de renovação na DB
  // (refresh_linkedin_token) distingue os dois casos via presença/ausência do
  // segredo 'linkedin_refresh_token_<workspace_id>' no Vault.
  if (refreshToken) {
    await supabase.rpc("vault_upsert_secret", {
      name: `linkedin_refresh_token_${conn.workspace_id}`,
      secret: refreshToken,
    });
  }

  // 4) LINK-01: apanhar o snapshot de identidade (GET /v2/userinfo — produto
  // oficial "Sign In with LinkedIn using OpenID Connect"; escopos openid
  // profile email já pedidos no authorize). Só server-side, com o token
  // recém-trocado; NUNCA passa pelo browser. Falha aqui não desfaz a
  // ligação: grava-se `null` e a UI mostra "indisponível" com data.
  const snapshot = await fetchProfileSnapshot(accessToken);

  // LINK-01: só escrever quando há snapshot novo. Enviar `null` numa
  // reconexão com /v2/userinfo degradado APAGAVA o último snapshot bom —
  // o dado oficial da última apanha válida vale mais que o silêncio.
  // Campos omitidos ⇒ PostgREST não toca nas colunas.
  // (Ferramenta: o detector de colunas do deploy-checklist captura o corpo
  // de .update({...}) e lê `chave:` — nada de comentários ou `const` entre
  // .from() e o fim do objeto, e nenhum token "XX-01:" dentro do objeto.)
  const { error: updateError } = await supabase
    .from("integration_connections")
    .update({
      token_ref: secretId,
      expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      connected_at: new Date().toISOString(),
      status: "connected",
      oauth_state: null,
      code_verifier: null,
      ...(snapshot
        ? { profile_snapshot: snapshot, snapshot_synced_at: new Date().toISOString() }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", conn.id);

  if (updateError) {
    console.error("linkedin-oauth-callback: erro ao atualizar conexao", updateError);
    const msg = "falha a atualizar o registo de ligação no banco de dados";
    return wantsHtml
      ? htmlResponse("Erro na Atualização", msg, false, returnUrl, appOrigin)
      : json({ error: msg }, 500, cors);
  }

  return wantsHtml
    ? htmlResponse(
        "LinkedIn Conectado!",
        "A tua conta do LinkedIn foi ligada com sucesso. A redirecionar...",
        true,
        returnUrl,
        appOrigin,
      )
    : json({ ok: true, message: "LinkedIn ligado" }, 200, cors);
});

const DEFAULT_APP_URL = "http://localhost:5173";

function resolveAppUrls(): { appOrigin: string; returnUrl: string } {
  const rawAppUrl =
    Deno.env.get("APP_URL")?.trim() || Deno.env.get("SITE_URL")?.trim() || DEFAULT_APP_URL;
  let parsed: URL;
  try {
    const candidate = new URL(rawAppUrl);
    if (
      (candidate.protocol === "https:" || candidate.protocol === "http:") &&
      candidate.origin !== "null"
    ) {
      parsed = candidate;
    } else {
      parsed = new URL(DEFAULT_APP_URL);
    }
  } catch {
    parsed = new URL(DEFAULT_APP_URL);
  }
  const basePath = parsed.pathname.replace(/\/+$/, "");
  const returnUrl = validateReturnUrl(
    `${parsed.origin}${basePath}/settings?connected=linkedin`,
    parsed.origin,
  );
  return { appOrigin: parsed.origin, returnUrl };
}

function validateReturnUrl(candidateUrl: string, allowedOrigin: string): string {
  try {
    const parsed = new URL(candidateUrl);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.origin === allowedOrigin
    ) {
      return parsed.toString();
    }
  } catch {
    // Fallback para URL seguro dentro da origem permitida.
  }
  return `${allowedOrigin}/settings?connected=linkedin`;
}

function htmlResponse(
  _title: string,
  message: string,
  isSuccess: boolean,
  redirectUrl: string,
  appOrigin: string,
): Response {
  let safeOrigin = DEFAULT_APP_URL;
  try {
    const parsedOrigin = new URL(appOrigin);
    if (
      (parsedOrigin.protocol === "https:" || parsedOrigin.protocol === "http:") &&
      parsedOrigin.origin !== "null"
    ) {
      safeOrigin = parsedOrigin.origin;
    }
  } catch {
    safeOrigin = DEFAULT_APP_URL;
  }

  const safeRedirectUrl = validateReturnUrl(redirectUrl, safeOrigin);
  let finalUrl = safeRedirectUrl;
  if (!isSuccess) {
    try {
      const errUrl = new URL(safeRedirectUrl);
      errUrl.searchParams.delete("connected");
      errUrl.searchParams.set("oauth_error", message.slice(0, 180));
      finalUrl = validateReturnUrl(errUrl.toString(), safeOrigin);
    } catch {
      finalUrl = `${safeOrigin}/settings?oauth_error=${encodeURIComponent(message.slice(0, 180))}`;
    }
  }

  // Redirecionamento HTTP 302 direto evita o sandbox de text/html das Edge Functions Supabase.
  return new Response(null, {
    status: 302,
    headers: {
      Location: finalUrl,
      "Cache-Control": "no-store",
      ...cors,
    },
  });
}

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/**
 * Janela de validade do `state` OAuth. Ver a justificação no ponto onde é
 * aplicado — um `state` sem prazo é uma porta que nunca se fecha.
 */
const OAUTH_STATE_TTL_MS = 15 * 60_000;

async function fetchProfileSnapshot(
  accessToken: string,
): Promise<Record<string, unknown> | null> {
  try {
    // `/v2/userinfo` é o endpoint OIDC e NÃO é versionado: mandar-lhe
    // `LinkedIn-Version` não acrescenta nada e podia devolver 426/400, com o
    // efeito visível de o snapshot de identidade voltar `null` sem razão.
    const resp = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data.sub && !data.name) return null;
    return {
      sub: data.sub ?? "",
      name: data.name ?? "",
      picture: data.picture ?? undefined,
      email: data.email ?? undefined,
      // `locale` vem ora como texto ("en-US"), ora como objecto
      // ({country, language}). Guarda-se tal como chegou; normalizar aqui era
      // inventar um formato que o LinkedIn não garante.
      ...(data.locale ? { locale: data.locale } : {}),
      ...(typeof data.email_verified === "boolean" ? { emailVerified: data.email_verified } : {}),
      source: "linkedin_oidc_userinfo",
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    console.error("linkedin-oauth-callback: /v2/userinfo falhou (ligação mantém-se):", err);
    return null;
  }
}
