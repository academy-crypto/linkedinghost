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
// Fase 0.2 (plano de correção) — esta função deixou de aceitar `text` arbitrário:
//  7. O cliente envia `contentItemId`, não o corpo do post. O texto publicado vem
//     da linha em BD, lida com o JWT do utilizador (logo sob RLS). Isto resolve
//     duas coisas de uma vez: o servidor deixa de confiar em conteúdo que não
//     conhece, e o isolamento multi-tenant passa a ser feito pela RLS em vez de
//     por uma comparação de workspace_id que o cliente podia contornar.
//  8. O item tem de estar num estado publicável. A BD já garante, pelo trigger
//     `content_gate_guard` (20260106000000_content_and_gate.sql:72-100), que
//     nenhuma linha sai de `draft` sem um `content_gate_results` com
//     status='approved' — portanto exigir o estado é, na prática, exigir o gate.
//  9. Idempotência por `Idempotency-Key`. A UNIQUE (workspace_id, idempotency_key)
//     em `publish_attempts` é o que impede publicar o mesmo post duas vezes num
//     retry após timeout. Um timeout deixa a tentativa em `ambiguous` e NÃO é
//     republicado automaticamente — exige confirmação humana (decisão do plano).
// 10. `authorUrn` deixou de ser aceite do cliente: o autor é sempre resolvido
//     server-side via /userinfo, com o token da ligação. Era o último valor do
//     contrato que permitia ao cliente declarar outra identidade.
//
// Deploy: supabase functions deploy linkedin-publish --no-verify-jwt

/// <reference path="../ambient.d.ts" />

import { createClient } from "jsr:@supabase/supabase-js@2";
import { createPost, getMe, normalizeAuthorUrn, TokenExpiredError } from "../../../packages/linkedin/src/index.deno.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

/** Estados de `content_items` a partir dos quais publicar é legítimo. */
const PUBLISHABLE_STATUSES = ["approved", "scheduled"];

/** Estados de `publish_attempts` que não devem ser repetidos automaticamente. */
const NON_RETRYABLE_ATTEMPT_STATUSES = ["succeeded", "claimed", "ambiguous"];

// Client apenas para validação do token.
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault). Sem fallback para anon — sem service_role, falha.
const adminClient = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

interface PublishAttempt {
  id: string;
  status: string;
  restli_id: string | null;
  error: string | null;
}

Deno.serve(async (req: Request) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // 1) Autenticação obrigatória.
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "autenticação exigida (RF-01)" }, 401, cors);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return json({ error: "token inválido" }, 401, cors);

  // 2) Corpo. Fase 0.2: `contentItemId` substitui `text` (ver invariante 7).
  let body: { workspaceId?: string; contentItemId?: string; calendarEntryId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (!body.workspaceId || !body.contentItemId) {
    return json({ error: "faltam workspaceId/contentItemId" }, 400, cors);
  }

  // Chave de idempotência: header preferido, corpo aceite por conveniência.
  const idempotencyKey =
    req.headers.get("Idempotency-Key")?.trim() ||
    req.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey) {
    return json({ error: "faltam header Idempotency-Key (obrigatório desde a Fase 0.2)" }, 400, cors);
  }
  if (idempotencyKey.length > 100) {
    return json({ error: "Idempotency-Key excede 100 caracteres" }, 400, cors);
  }

  // Client autenticado como o utilizador (todas as operações RLS com o JWT real).
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // 3) Membro do workspace?
  const { data: member } = await userClient.rpc("is_workspace_member", { ws: body.workspaceId });
  if (!member) return json({ error: "não és membro deste workspace" }, 403, cors);

  // 4) Fase 0.2 — o conteúdo tem de existir, ser deste workspace e estar num
  //    estado publicável. A leitura é feita com o JWT do utilizador: se a RLS
  //    não deixar ver a linha, não há publicação. Não há `text` do cliente.
  const { data: item, error: itemError } = await userClient
    .from("content_items")
    .select("id, workspace_id, status, body, topic")
    .eq("id", body.contentItemId)
    .maybeSingle();

  if (itemError) {
    console.error("linkedin-publish: erro ao ler content_items", itemError);
    return json({ success: false, error: "não foi possível validar o conteúdo" }, 500, cors);
  }
  if (!item) {
    return json(
      { success: false, error: "conteúdo não encontrado ou sem permissão neste workspace" },
      200,
      cors,
    );
  }
  if (item.workspace_id !== body.workspaceId) {
    // Defesa em profundidade: a RLS já devia impedir, mas falhamos explícito em
    // vez de publicar conteúdo de outro tenant.
    return json({ success: false, error: "conteúdo não pertence a este workspace" }, 200, cors);
  }
  if (!PUBLISHABLE_STATUSES.includes(item.status)) {
    return json(
      {
        success: false,
        error: `conteúdo em estado "${item.status}" — só é possível publicar a partir de approved ou scheduled`,
      },
      200,
      cors,
    );
  }
  const text: string = (item.body ?? "").trim();
  if (!text) {
    return json({ success: false, error: "conteúdo vazio — nada a publicar" }, 200, cors);
  }

  // 5) Idempotência (Fase 0.2). Consulta antes de tocar no LinkedIn.
  const { data: existingAttempt, error: attemptReadError } = await userClient
    .from("publish_attempts")
    .select("id, status, restli_id, error")
    .eq("workspace_id", body.workspaceId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (attemptReadError) {
    console.error("linkedin-publish: erro ao ler publish_attempts", attemptReadError);
    return json({ success: false, error: "não foi possível verificar a idempotência" }, 500, cors);
  }

  if (existingAttempt) {
    const attempt = existingAttempt as PublishAttempt;
    if (attempt.status === "succeeded" && attempt.restli_id) {
      // Mesma chave, mesmo resultado: não republica.
      return json(
        { success: true, id: attempt.restli_id, idempotent: true },
        200,
        cors,
      );
    }
    if (attempt.status === "ambiguous") {
      return json(
        {
          success: false,
          ambiguous: true,
          error:
            "tentativa anterior ficou em estado incerto: o LinkedIn pode ter recebido o post. Confirma no teu perfil antes de tentar de novo.",
        },
        200,
        cors,
      );
    }
    return json(
      {
        success: false,
        inProgress: attempt.status === "claimed",
        error:
          attempt.status === "claimed"
            ? "já existe uma publicação em curso para este conteúdo"
            : `tentativa anterior falhou (${attempt.error ?? "sem detalhe"}) — usa uma chave nova para tentar de novo`,
      },
      200,
      cors,
    );
  }

  // Reclamar a chave ANTES de contactar o LinkedIn. É a UNIQUE que garante que
  // duas chamadas concorrentes não passam ambas daqui.
  const { data: claimed, error: claimError } = await userClient
    .from("publish_attempts")
    .insert({
      workspace_id: body.workspaceId,
      content_item_id: item.id,
      calendar_entry_id: body.calendarEntryId ?? null,
      triggered_by: "interactive",
      actor_user_id: user.id,
      idempotency_key: idempotencyKey,
      status: "claimed",
    })
    .select("id")
    .single();

  if (claimError) {
    // 23505 = unique_violation: outra chamada ganhou a corrida.
    const code = (claimError as { code?: string }).code;
    if (code === "23505") {
      return json(
        { success: false, inProgress: true, error: "já existe uma publicação em curso para este conteúdo" },
        200,
        cors,
      );
    }
    console.error("linkedin-publish: erro ao reclamar idempotência", claimError);
    return json({ success: false, error: "falha ao registar a tentativa de publicação" }, 500, cors);
  }

  const attemptId: string = (claimed as { id: string }).id;

  const finishAttempt = async (patch: Record<string, unknown>) => {
    const { error } = await userClient
      .from("publish_attempts")
      .update({ ...patch, completed_at: new Date().toISOString() })
      .eq("id", attemptId);
    if (error) {
      // Não falha a publicação por causa do registo de auditoria, mas não fica em silêncio.
      console.error("linkedin-publish: erro ao fechar publish_attempt", error);
    }
  };

  // 6) Ligação LinkedIn ativa?
  const { data: conn } = await userClient
    .from("integration_connections")
    .select("status, token_ref, expires_at")
    .eq("workspace_id", body.workspaceId)
    .eq("provider", "linkedin")
    .maybeSingle();
  if (!conn || conn.status !== "connected" || !conn.token_ref) {
    await finishAttempt({ status: "failed", error: "sem ligação LinkedIn ativa" });
    return json({ success: false, error: "sem ligação LinkedIn ativa" }, 200, cors);
  }

  // 7) Token real só server-side (Vault, por nome convencionado no OAuth).
  if (!adminClient) {
    await finishAttempt({ status: "failed", error: "service_role não configurado" });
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

      await finishAttempt({ status: "failed", error: "token expirado e renovação falhou" });
      return json({ success: false, error: "token LinkedIn expirado e renovação falhou — reconectar" }, 200, cors);
    }
    accessToken = refreshRes.accessToken;
  } else {
    const { data: vaultToken } = await adminClient.rpc("get_vault_secret", {
      secret_name: `linkedin_token_${body.workspaceId}`,
    });
    accessToken = vaultToken ?? undefined;
    if (!accessToken) {
      await finishAttempt({ status: "failed", error: "token não encontrado no servidor" });
      return json({ success: false, error: "token LinkedIn não encontrado no servidor" }, 200, cors);
    }
  }

  // 8) Autor: sempre resolvido server-side (Fase 0.2 — o cliente deixou de poder
  //    declarar `authorUrn`).
  let authorUrn: string | null = null;
  try {
    const me = await getMe({ accessToken });
    authorUrn = me.sub;
  } catch {
    authorUrn = null;
  }
  if (!authorUrn) {
    await finishAttempt({ status: "failed", error: "não foi possível determinar o autor" });
    return json({ success: false, error: "não foi possível determinar o autor LinkedIn" }, 200, cors);
  }

  // 9) Publicar na API autorizada do LinkedIn via pacote oficial @ghost/linkedin.
  try {
    const post = await createPost(
      { accessToken },
      {
        text,
        authorUrn: normalizeAuthorUrn(authorUrn),
        confirmed: true,
      },
    );
    await finishAttempt({ status: "succeeded", restli_id: post.id });
    return json({ success: true, id: post.id }, 200, cors);
  } catch (err) {
    if (err instanceof TokenExpiredError) {
      await finishAttempt({ status: "failed", error: "token inválido/expirado" });
      return json({ success: false, error: "token LinkedIn inválido/expirado — reconectar" }, 200, cors);
    }
    // Falha de rede/timeout depois do pedido sair: NÃO sabemos se o LinkedIn
    // recebeu. Marcar `failed` convidaria a republicar e duplicar o post; marcar
    // `succeeded` seria mentira. `ambiguous` + confirmação humana (decisão do plano).
    const message = err instanceof Error ? err.message : String(err);
    console.error("linkedin-publish: erro ao publicar", err);
    await finishAttempt({
      status: "ambiguous",
      error: `resposta do LinkedIn não confirmada: ${message}`.slice(0, 1000),
    });
    return json(
      {
        success: false,
        ambiguous: true,
        error:
          "não foi possível confirmar se o post saiu. Verifica o teu perfil LinkedIn antes de tentar de novo — não vamos republicar às cegas.",
      },
      200,
      cors,
    );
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
