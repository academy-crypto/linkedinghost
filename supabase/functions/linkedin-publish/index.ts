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
// Fase 1 (agendamento sai do cliente) — o que mudou aqui e porque:
// 11. A publicação em si (idempotência, registo de auditoria, resolução do token
//     e tratamento do estado `ambiguous`) passou para
//     `../_shared/publish.ts`, porque a Fase 1 acrescentou um SEGUNDO caminho que
//     publica — a função agendada `publish-scheduled` — e duas implementações da
//     mesma decisão divergem sempre, com a segunda a ser a que ninguém está a
//     olhar. O que se partilha é o que acontece DEPOIS da autorização.
// 12. O refresh automático do token deixou de acontecer aqui. Passou a ser o
//     `refresh_linkedin_token` em SQL, que corre sob `pg_advisory_xact_lock` por
//     workspace com o POST ao LinkedIn DENTRO do lock. A razão é uma corrida
//     real: o LinkedIn rotaciona refresh tokens, e com a cron a publicar em
//     paralelo ao utilizador, dois consumos concorrentes do mesmo refresh_token
//     queimavam a ligação. Um segundo sítio a renovar reintroduziria essa
//     corrida, agora precisamente quando a cron e o utilizador coincidem.
//     A AUTORIZAÇÃO deste endpoint não mudou: continua a exigir JWT de
//     utilizador e a validar a pertença ao workspace.
//
// Deploy: supabase functions deploy linkedin-publish --no-verify-jwt

/// <reference path="../ambient.d.ts" />

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  markContentItemPublished,
  PUBLISHABLE_STATUSES,
  publishContentItem,
} from "../_shared/publish.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");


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
  //    P1-2: exige confirmação explícita humana (`confirmed === true`, RF-05).
  let body: {
    workspaceId?: string;
    contentItemId?: string;
    calendarEntryId?: string;
    confirmed?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (!body.workspaceId || !body.contentItemId) {
    return json({ error: "faltam workspaceId/contentItemId" }, 400, cors);
  }
  if (body.confirmed !== true) {
    return json(
      { error: "publicação exige confirmação explícita (confirmed: true, RF-05)" },
      400,
      cors,
    );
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
    .select("id, workspace_id, status, body, topic, published_at")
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

  // 4b) P1-2 — se a publicação está associada a uma entrada do calendário,
  //     adquirir o claim exclusivo via `claim_due_calendar_entry` para eliminar
  //     corrida com `publish-scheduled` (e fechá-lo em todos os desfechos).
  let calendarClaimId: string | null = null;
  if (body.calendarEntryId) {
    const { data: claimData, error: claimError } = await userClient.rpc(
      "claim_due_calendar_entry",
      { entry_id: body.calendarEntryId },
    );
    if (claimError) {
      console.error("linkedin-publish: erro ao reclamar entrada do calendário", claimError);
      return json(
        { success: false, error: "não foi possível adquirir o lock da entrada do calendário" },
        500,
        cors,
      );
    }
    if (typeof claimData !== "string" || !claimData) {
      return json(
        {
          success: false,
          inProgress: true,
          error: "entrada do calendário já está em publicação ou não está elegível",
        },
        200,
        cors,
      );
    }
    calendarClaimId = claimData;
  }

  const finishCalendarClaim = async (success: boolean, errorMessage?: string | null) => {
    if (!body.calendarEntryId || !calendarClaimId) return;
    const { error } = await userClient.rpc("finish_calendar_publish", {
      entry_id: body.calendarEntryId,
      claim_id: calendarClaimId,
      p_success: success,
      p_error: errorMessage ?? null,
    });
    if (error) {
      console.error("linkedin-publish: erro ao fechar claim do calendário", error);
    }
  };

  // 5a) Vencimento da ligação, lido com o JWT do utilizador (logo sob RLS).
  //
  //     Não é usado para decidir nada — quem decide o refresh é o SQL, sob lock.
  //     É usado só para a MENSAGEM quando a resolução do token falha, e é por isso
  //     que a leitura acontece aqui e não dentro do módulo partilhado: é o único
  //     valor que o contrato desta função distingue ("token expirado e renovação
  //     falhou" vs "token não encontrado no servidor"). O módulo partilhado fica
  //     sem leituras próprias e cada caminho passa o que sabe.
  const { data: conn } = await userClient
    .from("integration_connections")
    .select("expires_at")
    .eq("workspace_id", body.workspaceId)
    .eq("provider", "linkedin")
    .maybeSingle();

  // 5) Publicação — delegada em `_shared/publish.ts` (Fase 1).
  //
  //    Tudo o que decide e regista uma publicação vive no módulo partilhado,
  //    porque a Fase 1 acrescentou um SEGUNDO caminho que publica (a função
  //    agendada, sem utilizador nenhum) e duas cópias desta lógica divergem
  //    sempre — com a segunda a ser a que ninguém está a olhar. O que fica aqui é
  //    só o que é específico DESTE endpoint: a autorização por JWT de utilizador,
  //    já aplicada acima, e a tradução do desfecho para o contrato HTTP que o
  //    cliente desktop já conhece.
  //
  //    A leitura do token continua a ser feita com o JWT do utilizador
  //    (`userClient`), para continuar sujeita à RLS no que toca à ligação
  //    LinkedIn. A RENOVAÇÃO do token é o único passo que não corre aqui: corre
  //    em `refresh_linkedin_token`, sob advisory lock por workspace, porque é o
  //    único sítio que pode renovar sem arriscar consumir o mesmo refresh_token
  //    em paralelo com a cron.
  let outcome;
  try {
    outcome = await publishContentItem(
      { client: userClient, admin: adminClient },
      {
        workspaceId: body.workspaceId,
        contentItemId: item.id,
        calendarEntryId: body.calendarEntryId ?? null,
        idempotencyKey,
        triggeredBy: "interactive",
        actorUserId: user.id,
        text,
        // O módulo partilhado lê a ligação; passar o vencimento aqui é o que
        // preserva a distinção de mensagens que esta função já tinha.
        connectionExpiresAt: (conn?.expires_at as string | null) ?? null,
      },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("linkedin-publish: excepção inesperada ao publicar", e);
    await finishCalendarClaim(false, `falha inesperada: ${message}`.slice(0, 1000));
    return json({ success: false, error: "erro interno ao publicar no LinkedIn" }, 500, cors);
  }

  // O mapeamento preserva exactamente as respostas que já existiam. Não é
  // cosmético: o cliente desktop e os testes de regressão da Fase 0.2 dependem
  // destes campos (incluindo `idempotent` e `inProgress`).
  switch (outcome.status) {
    case "succeeded":
    case "already_done":
      await markContentItemPublished(
        userClient,
        body.workspaceId,
        item.id,
        (item.published_at as string | null) ?? null,
      );
      await finishCalendarClaim(true, null);
      return json(
        { success: true, id: outcome.restliId, idempotent: outcome.status === "already_done" },
        200,
        cors,
      );
    case "ambiguous":
      await finishCalendarClaim(false, outcome.error ?? "estado incerto na publicação");
      return json({ success: false, ambiguous: true, error: outcome.error }, 200, cors);
    case "in_progress":
      await finishCalendarClaim(false, outcome.error ?? "já existe uma publicação em curso");
      return json({ success: false, inProgress: true, error: outcome.error }, 200, cors);
    default:
      await finishCalendarClaim(false, outcome.error ?? "falha na publicação");
      console.error("linkedin-publish: publicação falhou:", outcome.detail ?? outcome.error);
      // AUDITORIA 2026-09-19 — fecho do contrato. `failureKind` existia no
      // `PublishOutcome` desde a passagem anterior mas morria aqui: o cliente
      // recebia uma string e tinha de adivinhar o que oferecer a seguir. As
      // quatro causas pedem coisas diferentes ao utilizador — reconectar,
      // rever a permissão, esperar, ou nada (o erro é nosso) — e uma string
      // não distingue nenhuma delas de forma fiável.
      //
      // Acrescentar campos não parte quem já lia `error`: o contrato só cresce.
      // Uma falha de SERVIDOR (leitura da idempotência, registo da tentativa,
      // service_role em falta) mantém o 500 que esta função sempre devolveu. Uma
      // falha da publicação é 200 com `success:false`. A distinção não é
      // decorativa: esconder um erro de infraestrutura atrás de um 200 fá-lo
      // parecer uma recusa de negócio e manda procurar o problema no sítio errado.
      return json(
        {
          success: false,
          error: outcome.error,
          ...(outcome.failureKind ? { failureKind: outcome.failureKind } : {}),
          ...(typeof outcome.retryAfterSeconds === "number"
            ? { retryAfterSeconds: outcome.retryAfterSeconds }
            : {}),
        },
        outcome.infrastructureFailure ? 500 : 200,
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
