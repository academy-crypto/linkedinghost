// Edge Function: publish-scheduled — o ciclo de publicação server-side (Fase 1).
//
// Porque é que esta função existe: até aqui o ciclo corria em
// `setInterval(60_000)` no renderer (`apps/desktop/src/App.tsx:229`), logo
// publicar dependia de a aplicação desktop estar aberta. Se o utilizador fechasse
// a app, um post agendado para as 09:00 não saía às 09:00. A Fase 0.3 resolveu a
// duplicação entre instâncias, mas não este problema: um lock perfeito dentro de
// um processo que não está a correr não publica nada.
//
// MODELO DE AUTORIZAÇÃO — diferente em natureza do caminho interactivo, não só
// em forma:
//   * A cron não recebe pedidos de ninguém. Corre por relógio. Não há sessão, não
//     há utilizador, não há workspace no pedido.
//   * Por isso autentica-se com um segredo interno próprio, `PUBLISH_CRON_SECRET`,
//     e RECUSA explicitamente qualquer pedido que traga um JWT de utilizador.
//     Não é uma questão de conveniência: dois modelos de autorização a conviver
//     no mesmo caminho significam que o mais fraco passa a ser o que conta. Aqui
//     só há um, e é o segredo.
//   * Corre com service_role e varre todos os workspaces activos. O tenant de cada
//     publicação NUNCA vem do pedido — vem do `workspace_id` da própria entrada
//     reclamada. Um pedido não consegue nomear um workspace que não lhe pertença,
//     porque um pedido não nomeia workspace nenhum.
//
// Porque é que o segredo é comparado em tempo constante: `===` sobre strings
// aborta no primeiro byte diferente, o que permite a um atacante descobrir o
// segredo byte a byte medindo o tempo de resposta. É barato de evitar e caro de
// ignorar.
//
// Deploy: supabase functions deploy publish-scheduled --no-verify-jwt
// Requer os secrets PUBLISH_CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY,
// LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET. Sem service_role a função FALHA
// FECHADO: nunca publica sem confirmar a chave.

/// <reference path="../ambient.d.ts" />

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  markContentItemPublished,
  PUBLISHABLE_STATUSES,
  publishContentItem,
} from "../_shared/publish.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const PUBLISH_CRON_SECRET = Deno.env.get("PUBLISH_CRON_SECRET");

/** Máximo de entradas reclamadas por ciclo. */
const BATCH_SIZE = 25;

/**
 * Entradas reclamadas pela cron, tal como `claim_due_calendar_entries_cron` as devolve.
 *
 * Reparar no que NÃO está aqui: o token de acesso. A função SQL não o devolve de
 * propósito — quem publica resolve-o por `refresh_linkedin_token`, o único sítio
 * que renova sob advisory lock por workspace. Um token que chegasse por este
 * caminho teria sido lido fora desse lock, que é precisamente a corrida que a
 * Fase 1 existe para fechar.
 */
interface ClaimedEntry {
  entry_id: string;
  workspace_id: string;
  content_item_id: string;
  scheduled_for: string;
  claim_id: string;
}

/** Resultado por entrada, devolvido no corpo — é o que torna o ciclo auditável. */
interface EntryReport {
  entryId: string;
  outcome: string;
  restliId?: string;
  error?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json({ error: "método não permitido" }, 405);
  }

  // 1) Autorização. Um só modelo: o segredo.
  //
  //    Um JWT de utilizador aqui NÃO é aceite, mesmo que fosse válido — não é
  //    "aceite mas ignorado", é recusado. Se alguém tentar usar este endpoint
  //    como se fosse o caminho interactivo, tem de receber um não imediato e
  //    inequívoco, senão passam a existir duas portas para a mesma operação e a
  //    autorização mais fraca é a que passa a valer.
  if (!PUBLISH_CRON_SECRET || PUBLISH_CRON_SECRET.length < 32) {
    // Fail closed. Sem segredo configurado (ou com um segredo demasiado curto
    // para ser um segredo) esta função não publica nada. Não se inventa um
    // caminho alternativo de autenticação em nome da disponibilidade: publicar
    // no LinkedIn de alguém é irreversível, e um post duplicado não se apaga.
    console.error(
      "publish-scheduled: PUBLISH_CRON_SECRET ausente ou com menos de 32 caracteres — a função recusa correr",
    );
    return json({ error: "cron não configurada" }, 503);
  }

  const auth = req.headers.get("Authorization") ?? "";
  const provided = auth.replace(/^Bearer\s+/i, "").trim();

  if (!provided) {
    return json({ error: "autenticação exigida" }, 401);
  }

  // Um JWT tem três segmentos separados por ponto. O caminho interactivo usa
  // `Bearer <jwt>`; este endpoint usa `Bearer <segredo-opaco>`. Recusar a forma
  // de JWT explicitamente torna o modelo de autorização visível no código, em vez
  // de depender de o segredo "por acaso" não parecer um JWT.
  if (provided.split(".").length === 3) {
    console.error("publish-scheduled: pedido com JWT de utilizador recusado neste endpoint");
    return json(
      { error: "este endpoint não aceita sessões de utilizador — usa linkedin-publish" },
      403,
    );
  }

  if (!constantTimeEqual(provided, PUBLISH_CRON_SECRET)) {
    console.error("publish-scheduled: segredo inválido");
    return json({ error: "não autorizado" }, 401);
  }

  // 2) Sem service_role não há publicação. Falha fechado ANTES de reclamar
  //    qualquer entrada: reclamar e depois não conseguir publicar gastaria uma
  //    das tentativas da entrada e deixaria o utilizador com um erro que não é
  //    dele.
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    console.error("publish-scheduled: SUPABASE_SERVICE_ROLE_KEY ausente — a função recusa correr");
    return json({ error: "cron não configurada" }, 503);
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // 3) Reivindicar o lote. A autorização vem do próprio segredo de serviço (a
  //    função RPC recusa qualquer chamador com JWT); a exclusão mútua entre duas
  //    instâncias da cron vem do `for update skip locked` dentro da RPC.
  const { data: claimed, error: claimError } = await admin.rpc(
    "claim_due_calendar_entries_cron",
    { p_limit: BATCH_SIZE },
  );

  if (claimError) {
    console.error("publish-scheduled: falha ao reclamar entradas", claimError);
    await recordHeartbeat(admin, {
      claimedCount: 0,
      publishedCount: 0,
      failedCount: 0,
      error: claimError.message ?? "falha ao reclamar entradas do calendário",
    });
    return json({ error: "falha ao reclamar entradas do calendário" }, 500);
  }

  const entries = (claimed ?? []) as ClaimedEntry[];

  if (entries.length === 0) {
    // Caminho normal e frequente: nada vencido. Não é erro e não se inventa
    // trabalho para parecer ocupado.
    await recordHeartbeat(admin, {
      claimedCount: 0,
      publishedCount: 0,
      failedCount: 0,
      error: null,
    });
    return json({ claimed: 0, published: 0, failed: 0, ambiguous: 0, entries: [] }, 200);
  }

  const reports: EntryReport[] = [];

  // Sequencial de propósito: o custo desta função é dominado por round-trips ao
  // LinkedIn e ao Vault, e publicar em paralelo dentro de uma função de borda
  // multiplicaria a pressão por ligações sem ganho real num lote desta dimensão.
  for (const entry of entries) {
    reports.push(await processEntry(admin, entry));
  }

  const published = reports.filter((r) => r.outcome === "published").length;
  const failed = reports.filter((r) => r.outcome === "failed").length;
  const ambiguous = reports.filter((r) => r.outcome === "ambiguous").length;

  await recordHeartbeat(admin, {
    claimedCount: entries.length,
    publishedCount: published,
    failedCount: failed,
    error: null,
  });

  return json(
    { claimed: entries.length, published, failed, ambiguous, entries: reports },
    200,
  );
});

async function recordHeartbeat(
  // deno-lint-ignore no-explicit-any
  admin: any,
  stats: {
    claimedCount: number;
    publishedCount: number;
    failedCount: number;
    error: string | null;
  },
): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    let overdueCount = 0;
    let stuckCount = 0;

    try {
      const { data: diag, error: diagError } = await admin.rpc("publish_health_diagnostics");
      if (!diagError && diag && typeof diag === "object") {
        const record = diag as Record<string, unknown>;
        if (typeof record.scheduled_due_now === "number") {
          overdueCount = record.scheduled_due_now;
        }
        if (typeof record.claims_stuck === "number") {
          stuckCount = record.claims_stuck;
        }
      }
    } catch (diagEx) {
      console.warn("publish-scheduled: falha ao ler publish_health_diagnostics para heartbeat", diagEx);
    }

    const row: Record<string, unknown> = {
      worker_id: "publish-scheduled-cron",
      last_tick_at: nowIso,
      claimed_count: stats.claimedCount,
      published_count: stats.publishedCount,
      failed_count: stats.failedCount,
      overdue_count: overdueCount,
      stuck_count: stuckCount,
      error: stats.error,
      updated_at: nowIso,
    };

    if (!stats.error) {
      row.last_ok_at = nowIso;
    }

    const { error: upsertError } = await admin
      .from("scheduler_heartbeats")
      .upsert(row, { onConflict: "worker_id" });

    if (upsertError) {
      console.error("publish-scheduled: falha ao gravar heartbeat em scheduler_heartbeats", upsertError);
    }
  } catch (err) {
    console.error("publish-scheduled: excepção ao gravar heartbeat", err);
  }
}

/**
 * Processa uma entrada já reclamada.
 *
 * Nunca lança: uma entrada má não pode derrubar o ciclo e impedir as outras de
 * publicar. Devolve sempre um relatório.
 */
async function processEntry(admin: any, entry: ClaimedEntry): Promise<EntryReport> {
  const entryId = entry.entry_id;

  /** Fecha o claim com o desfecho real. */
  const finish = async (success: boolean, errorMessage?: string | null) => {
    const { data, error } = await admin.rpc("finish_calendar_publish", {
      entry_id: entryId,
      claim_id: entry.claim_id,
      p_success: success,
      p_error: errorMessage ?? null,
    });
    if (error) {
      console.error(`publish-scheduled: falha ao fechar claim da entrada ${entryId}`, error);
      return;
    }
    if (data !== true) {
      // O claim já não era nosso (expirou pela janela de staleness, ou outra
      // instância fechou a entrada). Não se reabre nada: o servidor manda.
      console.warn(`publish-scheduled: claim da entrada ${entryId} já não era nosso`);
    }
  };

  // O conteúdo é lido com service_role, a partir do id que veio na LINHA
  // reclamada — nunca de nada que se pareça com um pedido. É esta leitura que
  // estabelece o tenant.
  const { data: item, error: itemError } = await admin
    .from("content_items")
    .select("id, workspace_id, status, body, published_at")
    .eq("id", entry.content_item_id)
    .maybeSingle();

  if (itemError) {
    console.error(`publish-scheduled: erro ao ler conteúdo da entrada ${entryId}`, itemError);
    await finish(false, "não foi possível ler o conteúdo");
    return { entryId, outcome: "failed", error: "não foi possível ler o conteúdo" };
  }

  if (!item) {
    await finish(false, "conteúdo não encontrado para publicar");
    return { entryId, outcome: "failed", error: "conteúdo não encontrado" };
  }

  // Defesa em profundidade: a FK de `calendar_entries.content_item_id` (Fase 0.4)
  // já devia garantir isto, mas uma entrada que aponte para conteúdo de outro
  // workspace é grave demais para depender de uma constraint ficar de pé.
  if (item.workspace_id !== entry.workspace_id) {
    console.error(
      `publish-scheduled: entrada ${entryId} aponta para conteúdo de outro workspace — recusado`,
    );
    await finish(false, "conteúdo não pertence a este workspace");
    return { entryId, outcome: "failed", error: "conteúdo não pertence a este workspace" };
  }

  if (!PUBLISHABLE_STATUSES.includes(item.status)) {
    await finish(false, `conteúdo em estado ${item.status}`);
    return { entryId, outcome: "failed", error: `conteúdo em estado ${item.status}` };
  }

  const text: string = (item.body ?? "").trim();
  if (!text) {
    await finish(false, "conteúdo vazio — nada a publicar");
    return { entryId, outcome: "failed", error: "conteúdo vazio" };
  }

  // Chave de idempotência da cron: estável POR ENTRADA, deliberadamente.
  //
  // Estável porque é ela que impede o post duplicado no cenário mais perigoso
  // desta fase: a cron publica, o processo morre antes de fechar a entrada, o
  // claim expira pela janela de staleness e a entrada volta a ser reclamada. Com
  // uma chave nova por ciclo, essa segunda passagem publicaria outra vez. Com a
  // chave estável, encontra a tentativa anterior já em `succeeded` e fecha a
  // entrada sem tocar no LinkedIn.
  //
  // Distinta da chave do caminho interactivo (`cal-<entrada>`, derivada no
  // renderer) para que as duas nunca colidam: uma tentativa interactiva e uma
  // agendada sobre a mesma entrada são acontecimentos diferentes e têm de ficar
  // registados como tal.
  const idempotencyKey = `sched-${entryId}`;

  let outcome;
  try {
    outcome = await publishContentItem(
      { client: admin, admin },
      {
        workspaceId: entry.workspace_id,
        contentItemId: entry.content_item_id,
        calendarEntryId: entryId,
        idempotencyKey,
        triggeredBy: "scheduled",
        // Nulo: não há utilizador por trás desta publicação. É a resposta em BD a
        // "o que é que o sistema publicou sem eu estar a ver?".
        actorUserId: null,
        text,
        // Vem nulo de propósito: a cron não leu a ligação antes de publicar, e o
        // módulo partilhado faz a sua própria leitura. Sem valor, a mensagem em
        // caso de falha de token é "não encontrado no servidor", que é a
        // descrição honesta do que a cron sabe.
        connectionExpiresAt: null,
      },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`publish-scheduled: excepção ao processar a entrada ${entryId}`, e);
    await finish(false, `falha inesperada: ${message}`.slice(0, 1000));
    return { entryId, outcome: "failed", error: message };
  }

  switch (outcome.status) {
    case "succeeded":
      await markContentItemPublished(
        admin,
        entry.workspace_id,
        entry.content_item_id,
        (item.published_at as string | null) ?? null,
      );
      await finish(true, null);
      return { entryId, outcome: "published", restliId: outcome.restliId };

    case "already_done":
      // O post já existia (recuperação de uma passagem anterior). A entrada é
      // fechada como publicada SEM nova chamada ao LinkedIn — é exactamente o
      // que impede o post duplicado depois de um processo morrer a meio.
      await markContentItemPublished(
        admin,
        entry.workspace_id,
        entry.content_item_id,
        (item.published_at as string | null) ?? null,
      );
      await finish(true, null);
      return { entryId, outcome: "published", restliId: outcome.restliId };

    case "ambiguous":
      // O LinkedIn pode ter recebido o post. A entrada NÃO é fechada como
      // publicada (seria mentira) e é devolvida a `scheduled` com o erro visível,
      // para o utilizador confirmar à mão: "confirmo que saiu" ou "não saiu,
      // tentar de novo".
      //
      // O que impede uma republicação automática NÃO é o claim desta entrada —
      // `finish_calendar_publish` limpa `publish_claim_id` em qualquer dos
      // desfechos (20260917140000_calendar_publish_lock_authz.sql:115-116), logo
      // a entrada volta a ser reclamada no ciclo seguinte. O que impede é a linha
      // em `publish_attempts`: a chave `sched-<entrada>` é estável, portanto a
      // passagem seguinte encontra a tentativa em `ambiguous` e o módulo
      // partilhado devolve `ambiguous` sem tocar no LinkedIn (ver
      // `_shared/publish.ts`, o ramo `attempt.status === "ambiguous"`). Escrevi
      // primeiro nesta linha que "o claim fica ativo"; era falso e ficou
      // corrigido, porque um comentário que descreve o mecanismo errado manda
      // quem vier a seguir procurar a garantia no sítio errado.
      //
      // Cada passagem gasta uma tentativa (`publish_attempt_count`), e às 5 a
      // entrada deixa de ser reclamada. É o travão certo: uma entrada ambígua
      // exige uma decisão humana, e insistir sozinha só gasta ciclos.
      await finish(false, outcome.error ?? "estado incerto na publicação");
      return { entryId, outcome: "ambiguous", error: outcome.error };

    case "in_progress":
      // Outra tentativa está em curso, ou uma morreu a meio. Nos dois casos
      // libertar o claim seria pior: no segundo, o post pode já ter saído.
      return { entryId, outcome: "in_progress", error: outcome.error };

    default:
      await finish(false, outcome.error ?? "falha na publicação");
      return { entryId, outcome: "failed", error: outcome.error };
  }
}

/**
 * Comparação em tempo constante.
 *
 * Um `===` sobre strings aborta no primeiro byte diferente, o que deixa medir o
 * número de bytes correctos pelo tempo de resposta — é assim que se descobre um
 * segredo byte a byte. Comparar o comprimento primeiro é seguro (o comprimento
 * não é o segredo) e permite tratar strings de tamanhos diferentes sem ramificar
 * no conteúdo.
 */
function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);

  if (left.length !== right.length) return false;

  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
