// Fronteira partilhada de publicação (Fase 1).
//
// Porque é que este módulo existe: a Fase 1 acrescenta um SEGUNDO caminho que
// publica no LinkedIn — a função agendada `publish-scheduled`, disparada pelo
// pg_cron sem utilizador nenhum. Se esse caminho fosse uma cópia do caminho
// interactivo, passariam a existir duas implementações da mesma decisão, e a
// segunda a divergir seria a que ninguém está a olhar. Este módulo é a
// implementação única; `linkedin-publish` e `publish-scheduled` diferem apenas na
// AUTORIZAÇÃO (quem pode chamar) e não na publicação (o que acontece depois).
//
// Isso é deliberado e não é o mesmo que "misturar modelos de autorização": cada
// endpoint tem o seu modelo, fechado e exclusivo. O que se partilha é o que
// acontece DEPOIS de a autorização ter sido decidida.
//
// Responsabilidades daqui:
//   1. Idempotência por `Idempotency-Key` (UNIQUE por workspace na BD).
//   2. Registo de auditoria em `publish_attempts`, com `triggered_by` a
//      distinguir 'interactive' de 'scheduled' e `actor_user_id` nulo quando não
//      há utilizador — é a resposta em BD a "o que é que o sistema publicou sem
//      eu estar a ver?".
//   3. Resolução do token de acesso, delegando a renovação no ÚNICO sítio que
//      a faz (`refresh_linkedin_token`, em SQL, sob advisory lock por workspace).
//   4. Tratamento do estado `ambiguous`: o LinkedIn pode ter recebido o post.
//      Nunca se republica automaticamente — duplicar um post no perfil do
//      utilizador é o dano mais visível que este sistema pode causar.

import {
  createPost,
  getMe,
  InsufficientScopeError,
  LinkedInApiError,
  normalizeAuthorUrn,
  RateLimitedError,
  TokenExpiredError,
} from "../../../packages/linkedin/src/index.deno.ts";

/** Estados de `content_items` a partir dos quais publicar é legítimo. */
export const PUBLISHABLE_STATUSES = ["approved", "scheduled"];

/** Quem pediu a publicação. Vai para `publish_attempts.triggered_by`. */
export type PublishTrigger = "interactive" | "scheduled";

export interface PublishContentInput {
  workspaceId: string;
  contentItemId: string;
  calendarEntryId?: string | null;
  idempotencyKey: string;
  triggeredBy: PublishTrigger;
  /** Nulo quando a publicação é agendada — não há utilizador por trás. */
  actorUserId?: string | null;
  /** Texto já validado e lido da BD por quem chama. */
  text: string;
  /** Media opcional (imagens) a anexar ao post LinkedIn. */
  media?: Array<{ bytes: Uint8Array; mime: string; altText?: string }>;
  /**
   * `expires_at` da ligação LinkedIn.
   *
   * OPCIONAL, e é importante que seja: só serve para escolher a mensagem de erro
   * quando a resolução do token falha, e só o caminho interactivo o conhece (lê a
   * ligação para o efeito antes de chamar isto). O caminho agendado passa nulo, e
   * nesse caso a mensagem é "não encontrado no servidor" — a descrição honesta do
   * que a cron sabe, já que não fez essa leitura. As duas mensagens mandam o
   * utilizador fazer o mesmo; distinguem só a razão.
   */
  connectionExpiresAt?: string | null;
}

/**
 * Consequência da publicação, para o chamador decidir o que fazer com a entrada
 * do calendário. Deliberadamente mais rica que o JSON devolvido ao cliente: a
 * cron precisa de saber distinguir "falhou, podes tentar outra vez" de "não
 * sabemos se saiu, não voltes a tentar", e o cliente só precisa da mensagem.
 */
export interface PublishOutcome {
  status: "succeeded" | "failed" | "ambiguous" | "already_done" | "in_progress";
  /** Identificador devolvido pelo LinkedIn (`x-restli-id`). Só quando houve post real. */
  restliId?: string;
  /** Mensagem genérica, segura para devolver ao cliente. */
  error?: string;
  /** Motivo real, para o log do servidor. Nunca vai para o cliente. */
  detail?: string;
  /**
   * true quando a falha é do SERVIDOR (base de dados inacessível, service_role em
   * falta), não da publicação. O caminho interactivo devolve 500 nestes casos e
   * 200 com `success:false` nos restantes — distinção que já existia antes desta
   * fase e que se preserva: um erro de infraestrutura escondido atrás de um 200
   * parece uma recusa de negócio, e leva a procurar o problema no sítio errado.
   */
  infrastructureFailure?: boolean;
  /**
   * Classificação da falha do lado do LinkedIn, quando `status === "failed"`.
   *
   * AUDITORIA 2026-09-19: sem isto, o cliente recebia uma string e tratava tudo
   * como o mesmo problema. As três causas exigem acções diferentes do
   * utilizador: `reauth` manda reconectar, `scope` manda rever a autorização da
   * app (reconectar não resolve), `rate_limit` manda esperar. `rejected` é uma
   * recusa do pedido (payload/estado) e é problema nosso, não dele.
   */
  failureKind?: "reauth" | "scope" | "rate_limit" | "rejected";
  /** Segundos a esperar, quando o LinkedIn envia `Retry-After` num 429. */
  retryAfterSeconds?: number;
}

export interface PublishContext {
  /**
   * Client com o JWT do utilizador (caminho interactivo) ou com service_role
   * (caminho agendado). Todas as escritas passam por aqui.
   */
  client: any;
  /** Client de serviço, só para o Vault. Ausente = sem service_role configurado. */
  admin: any | null;
}

/** Margem de renovação, igual à que o caminho interactivo já usava. */
const REFRESH_MARGIN_MS = 5 * 60_000;

/**
 * Lê o token de acesso à ligação LinkedIn, renovando-o se estiver perto de
 * expirar.
 *
 * A decisão de renovar NÃO é tomada aqui. É pedida a `refresh_linkedin_token`,
 * que a toma dentro de um `pg_advisory_xact_lock` por workspace e faz o POST ao
 * LinkedIn dentro do mesmo lock. A razão está escrita por extenso na migration
 * `20260918120000`: o LinkedIn rotaciona refresh tokens, logo dois consumidores
 * concorrentes do mesmo refresh_token queimam a ligação do utilizador. Um
 * segundo sítio a renovar — mesmo "só quando falta pouco" — reintroduziria
 * exactamente essa corrida, agora com a agravante de acontecer entre a cron e o
 * utilizador ao mesmo tempo.
 */
export async function resolveAccessToken(
  ctx: PublishContext,
  workspaceId: string,
  connectionExpiresAt?: string | null,
): Promise<
  | { ok: true; token: string }
  | { ok: false; error: string; detail: string }
> {
  if (!ctx.admin) {
    return {
      ok: false,
      error: "erro interno: service_role não configurado",
      detail: "SUPABASE_SERVICE_ROLE_KEY ausente no ambiente da função",
    };
  }

  const { data, error } = await ctx.admin.rpc("refresh_linkedin_token", {
    p_workspace_id: workspaceId,
  });

  if (error) {
    return {
      ok: false,
      error: "não foi possível confirmar o token do LinkedIn",
      detail: `refresh_linkedin_token falhou: ${error.message ?? String(error)}`,
    };
  }

  const result = data as
    | { ok?: boolean; refreshed?: boolean; token?: string | null; error?: string; detail?: string }
    | null;

  if (!result || result.ok !== true || !result.token) {
    const raw = result?.error ?? "resposta sem token";

    // OPEN-PERMISSIONS-NOTE: Em Open Permissions (self-serve), o LinkedIn não
    // devolve refresh_token. Ao fim de 60 dias o access_token expira e
    // refresh_linkedin_token devolve {ok: false, error: 'reauth_required'}.
    // Este código é distinto de erros internos (credenciais em falta, etc.)
    // e deve produzir uma mensagem clara que indique ao utilizador o que fazer.
    if (raw === "reauth_required") {
      return {
        ok: false,
        error:
          "O teu token LinkedIn expirou (duração de 60 dias). " +
          "Vai a Definições > Conexão LinkedIn e clica em \"Reconectar LinkedIn\" para retomar a publicação.",
        detail: result?.detail ?? raw,
      };
    }

    // Para outros erros (credenciais em falta, falha de rede, ligação em estado
    // inválido), distinguir por proximidade de expiração para dar contexto útil.
    const wasNearExpiry =
      !!connectionExpiresAt &&
      Date.now() >= new Date(connectionExpiresAt).getTime() - REFRESH_MARGIN_MS;

    return {
      ok: false,
      error: wasNearExpiry
        ? "token LinkedIn expirado e renovação falhou — reconectar"
        : "token LinkedIn não encontrado no servidor — reconectar",
      detail: raw,
    };
  }

  return { ok: true, token: result.token };
}

/**
 * Publica um item de conteúdo, com idempotência e registo de auditoria.
 *
 * Pré-condições (validadas por quem chama, porque só quem chama sabe sob que
 * autorização o fez): o item existe, pertence ao workspace, está num estado
 * publicável, e `text` é o corpo lido da BD.
 */
export async function publishContentItem(
  ctx: PublishContext,
  input: PublishContentInput,
): Promise<PublishOutcome> {
  const triggeredBy = input.triggeredBy;
  const actorUserId = triggeredBy === "scheduled" ? null : (input.actorUserId ?? null);

  // 1) Idempotência, antes de tocar no LinkedIn.
  const { data: existingAttempt, error: attemptReadError } = await ctx.client
    .from("publish_attempts")
    .select("id, status, restli_id, error")
    .eq("workspace_id", input.workspaceId)
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();

  if (attemptReadError) {
    return {
      status: "failed",
      error: "não foi possível verificar a idempotência",
      detail: `leitura de publish_attempts falhou: ${attemptReadError.message}`,
      infrastructureFailure: true,
    };
  }

  if (existingAttempt) {
    const attempt = existingAttempt as {
      status: string;
      restli_id: string | null;
      error: string | null;
    };

    if (attempt.status === "succeeded" && attempt.restli_id) {
      // Mesma chave, mesmo resultado: não republica.
      return { status: "already_done", restliId: attempt.restli_id };
    }

    if (attempt.status === "ambiguous") {
      // Decisão do plano: nunca republicar automaticamente. O post pode ter
      // saído, e um segundo post duplicado é pior do que um post que o
      // utilizador confirma à mão.
      return {
        status: "ambiguous",
        error:
          "tentativa anterior ficou em estado incerto: o LinkedIn pode ter recebido o post. Confirma no teu perfil antes de tentar de novo.",
      };
    }

    if (attempt.status === "claimed") {
      // Duas razões possíveis, indistinguíveis daqui: outra tentativa está a
      // correr agora, ou um processo morreu a meio. Em nenhum dos casos é seguro
      // repetir — no segundo, o post pode já ter saído.
      return {
        status: "in_progress",
        error: "já existe uma publicação em curso para este conteúdo",
      };
    }

    return {
      status: "failed",
      error: `tentativa anterior falhou (${attempt.error ?? "sem detalhe"}) — usa uma chave nova para tentar de novo`,
    };
  }

  // 2) Reclamar a chave ANTES de contactar o LinkedIn. É a UNIQUE
  //    (workspace_id, idempotency_key) que garante que duas chamadas
  //    concorrentes não passam ambas daqui.
  const { data: claimed, error: claimError } = await ctx.client
    .from("publish_attempts")
    .insert({
      workspace_id: input.workspaceId,
      content_item_id: input.contentItemId,
      calendar_entry_id: input.calendarEntryId ?? null,
      triggered_by: triggeredBy,
      actor_user_id: actorUserId,
      idempotency_key: input.idempotencyKey,
      status: "claimed",
    })
    .select("id")
    .single();

  if (claimError) {
    // 23505 = unique_violation: outra chamada ganhou a corrida.
    const code = (claimError as { code?: string }).code;
    if (code === "23505") {
      return {
        status: "in_progress",
        error: "já existe uma publicação em curso para este conteúdo",
      };
    }
    return {
      status: "failed",
      error: "falha ao registar a tentativa de publicação",
      detail: `insert em publish_attempts falhou: ${claimError.message}`,
      infrastructureFailure: true,
    };
  }

  const attemptId: string = (claimed as { id: string }).id;

  const finishAttempt = async (patch: Record<string, unknown>) => {
    const { error } = await ctx.client
      .from("publish_attempts")
      .update({ ...patch, completed_at: new Date().toISOString() })
      .eq("id", attemptId);
    if (error) {
      // Não se falha a publicação por causa do registo de auditoria, mas também
      // não se deixa em silêncio: um registo em falta é uma publicação sem
      // rasto, que é o que esta fase existe para impedir.
      console.error("publish: erro ao fechar publish_attempt", error);
    }
  };

  // 3) Ligação LinkedIn ativa? A leitura é feita com o client de quem chama —
  //    no caminho interactivo sob RLS, no agendado com service_role.
  //
  //    `expires_at` não é lido aqui de propósito: o vencimento só serve para
  //    escolher a mensagem de erro, e quem o conhece é quem chama (ver
  //    `PublishContentInput.connectionExpiresAt`). Ler aqui dois valores para
  //    usar um seria ruído.
  //
  //    `profile_snapshot` é lido aqui por uma razão de limite de taxa: os
  //    limites do LinkedIn são diários e contam POR MEMBRO, e chamar
  //    `/v2/userinfo` a cada publicação duplicava o consumo para obter um `sub`
  //    que é estável e já foi apanhado no callback OAuth. O `getMe` continua
  //    como recurso — mas deixa de ser o caminho normal.
  const { data: conn } = await ctx.client
    .from("integration_connections")
    .select("status, token_ref, profile_snapshot")
    .eq("workspace_id", input.workspaceId)
    .eq("provider", "linkedin")
    .maybeSingle();

  if (!conn || conn.status !== "connected" || !conn.token_ref) {
    await finishAttempt({ status: "failed", error: "sem ligação LinkedIn ativa" });
    return { status: "failed", error: "sem ligação LinkedIn ativa" };
  }

  // 4) Token, com a renovação delegada no único sítio que a faz.
  const tokenRes = await resolveAccessToken(
    ctx,
    input.workspaceId,
    input.connectionExpiresAt,
  );
  if (!tokenRes.ok) {
    // Um falhanço de renovação é visível na ligação: manter 'connected' faria o
    // utilizador acreditar que estava tudo bem. Fase 0.6 já corrigiu a copy que
    // dizia o contrário.
    await markConnectionExpired(ctx, input.workspaceId);
    await finishAttempt({ status: "failed", error: tokenRes.detail });
    return {
      status: "failed",
      error: tokenRes.error,
      detail: tokenRes.detail,
      // "service_role não configurado" é uma falha de configuração do servidor, não
      // uma recusa de publicação: o caminho interactivo devolve 500, como sempre.
      infrastructureFailure: tokenRes.error.startsWith("erro interno:"),
    };
  }
  const accessToken = tokenRes.token;

  // 5) Autor sempre resolvido server-side. O cliente nunca declara quem é.
  //
  //    A ordem importa por causa do limite de taxa: o `sub` do membro é estável
  //    e já foi apanhado no callback OAuth, portanto o snapshot é a fonte
  //    normal. `getMe` fica como recurso para ligações anteriores ao LINK-01 ou
  //    para o caso de o snapshot ter falhado — e quando falha, falha com a
  //    mesma classificação de erro que a publicação, não com um "não foi
  //    possível determinar o autor" que esconde um 401 ou um 429.
  const snapshotSub =
    typeof (conn as { profile_snapshot?: { sub?: unknown } }).profile_snapshot?.sub === "string"
      ? ((conn as { profile_snapshot: { sub: string } }).profile_snapshot.sub || "").trim()
      : "";

  let authorUrn: string | null = snapshotSub || null;
  if (!authorUrn) {
    try {
      const me = await getMe({ accessToken });
      authorUrn = (me.sub ?? "").trim() || null;
    } catch (e) {
      console.error("publish: falha ao resolver o autor", e);
      const classified = classifyLinkedInError(e);
      if (classified) {
        await finishAttempt({ status: "failed", error: (classified.detail ?? classified.error ?? "").slice(0, 1000) });
        return { status: "failed", ...classified };
      }
      // Sem resposta HTTP do LinkedIn: não chegámos a publicar nada, logo isto
      // é uma falha limpa — o `ambiguous` está reservado para o momento em que
      // o pedido de publicação já saiu.
      await finishAttempt({ status: "failed", error: "não foi possível contactar o LinkedIn" });
      return {
        status: "failed",
        error: "não foi possível contactar o LinkedIn para confirmar a tua identidade. Tenta novamente.",
        detail: e instanceof Error ? e.message : String(e),
      };
    }
  }
  if (!authorUrn) {
    await finishAttempt({ status: "failed", error: "não foi possível determinar o autor" });
    return {
      status: "failed",
      error: "não foi possível determinar o autor LinkedIn",
      detail: "nem o snapshot nem o /userinfo devolveram um sub",
    };
  }

  // 6) Publicar.
  try {
    const post = await createPost(
      { accessToken },
      {
        text: input.text,
        authorUrn: normalizeAuthorUrn(authorUrn),
        ...(input.media?.length ? { images: input.media } : {}),
        confirmed: true,
      },
    );
    await finishAttempt({ status: "succeeded", restli_id: post.id });
    return { status: "succeeded", restliId: post.id };
  } catch (err) {
    console.error("publish: erro ao publicar", err);

    // AUDITORIA 2026-09-19 — a correcção central desta passagem.
    //
    // Até aqui, tudo o que não fosse `TokenExpiredError` era marcado
    // `ambiguous`. Isso metia no mesmo saco duas coisas opostas: um timeout de
    // rede, onde o LinkedIn PODE ter recebido o post, e um 429 ou um 400, onde
    // o LinkedIn recusou o pedido e não criou nada. A consequência prática era
    // séria: um rate limit deixava a chave de idempotência presa em `ambiguous`
    // para sempre e obrigava o utilizador a ir confirmar ao perfil um post que
    // nunca existiu.
    //
    // O critério passa a ser o que a API disse, não se houve erro: uma resposta
    // HTTP de recusa (4xx) é determinística e fecha como `failed`; um 5xx ou
    // uma falha sem resposta nenhuma continuam `ambiguous`, porque aí a dúvida
    // é real.
    const classified = classifyLinkedInError(err);
    if (classified) {
      if (classified.failureKind === "reauth" || classified.failureKind === "scope") {
        // A ligação deixa de servir para publicar. Manter `connected` fazia o
        // utilizador acreditar que estava tudo bem até ao próximo agendamento.
        await markConnectionExpired(ctx, input.workspaceId);
      }
      await finishAttempt({ status: "failed", error: (classified.detail ?? classified.error ?? "").slice(0, 1000) });
      return { status: "failed", ...classified };
    }

    // Falha de rede/timeout ou 5xx DEPOIS de o pedido sair: não sabemos se o
    // LinkedIn recebeu. Marcar `failed` convidaria a republicar e a duplicar o
    // post; marcar `succeeded` seria mentira. `ambiguous` + confirmação humana.
    const message = err instanceof Error ? err.message : String(err);
    await finishAttempt({
      status: "ambiguous",
      error: `resposta do LinkedIn não confirmada: ${message}`.slice(0, 1000),
    });
    return {
      status: "ambiguous",
      error:
        "não foi possível confirmar se o post saiu. Verifica o teu perfil LinkedIn antes de tentar de novo — não vamos republicar às cegas.",
      detail: message,
    };
  }
}

/** Marca `content_items` como `published` (e preenche `published_at`) após publicação confirmada. */
export async function markContentItemPublished(
  client: any,
  workspaceId: string,
  contentItemId: string,
  existingPublishedAt?: string | null,
): Promise<void> {
  const { error } = await client
    .from("content_items")
    .update({
      status: "published",
      published_at: existingPublishedAt ?? new Date().toISOString(),
    })
    .eq("id", contentItemId)
    .eq("workspace_id", workspaceId);

  if (error) {
    console.error("publish: erro ao atualizar content_items para published", error);
  }
}

/** Marca a ligação LinkedIn como `expired`, quando há service_role para isso. */
async function markConnectionExpired(ctx: PublishContext, workspaceId: string): Promise<void> {
  if (!ctx.admin) return;
  const { error } = await ctx.admin
    .from("integration_connections")
    .update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("provider", "linkedin");
  if (error) console.error("publish: erro a marcar ligação como expired", error);
}

/**
 * Traduz um erro do cliente LinkedIn na parte do `PublishOutcome` que descreve
 * uma recusa DETERMINÍSTICA (o post não foi criado).
 *
 * Devolve `null` quando a falha não é determinística — rede, timeout, 5xx — e
 * nesse caso quem chama decide se o estado certo é `ambiguous`. Esta função é
 * o único sítio onde a tradução acontece, para que o caminho interactivo e a
 * cron não divirjam no que dizem ao utilizador sobre o mesmo erro.
 */
export function classifyLinkedInError(err: unknown): Pick<
  PublishOutcome,
  "error" | "detail" | "failureKind" | "retryAfterSeconds"
> | null {
  if (err instanceof TokenExpiredError) {
    return {
      error:
        "O LinkedIn recusou o token (expirado ou revogado). Vai a Definições > Conexão LinkedIn e reconecta a conta.",
      detail: "HTTP 401 do LinkedIn durante a publicação",
      failureKind: "reauth",
    };
  }

  if (err instanceof InsufficientScopeError) {
    // Reconectar NÃO resolve isto por si só: se a autorização foi concedida sem
    // `w_member_social`, a ligação nova traz a mesma limitação. Dizer
    // "reconectar" e mais nada punha o utilizador num ciclo.
    return {
      error:
        "A ligação LinkedIn não tem permissão para publicar. Reconecta a conta e aceita a permissão de publicação (w_member_social) no ecrã do LinkedIn.",
      detail: `HTTP 403 do LinkedIn: ${err.body || "sem corpo"}`,
      failureKind: "scope",
    };
  }

  if (err instanceof RateLimitedError) {
    const wait =
      typeof err.retryAfterSeconds === "number"
        ? ` Tenta de novo daqui a cerca de ${Math.max(1, Math.round(err.retryAfterSeconds / 60))} minuto(s).`
        : " Os limites do LinkedIn repõem-se diariamente.";
    return {
      error: `Limite de publicações da API do LinkedIn atingido — o post NÃO foi publicado.${wait}`,
      detail: `HTTP 429 do LinkedIn${
        typeof err.retryAfterSeconds === "number" ? ` (retry-after ${err.retryAfterSeconds}s)` : ""
      }`,
      failureKind: "rate_limit",
      ...(typeof err.retryAfterSeconds === "number"
        ? { retryAfterSeconds: err.retryAfterSeconds }
        : {}),
    };
  }

  if (err instanceof LinkedInApiError && err.deterministic) {
    return {
      error: `O LinkedIn recusou a publicação (erro ${err.status}) — o post não foi criado.`,
      detail: `HTTP ${err.status} do LinkedIn: ${err.body || "sem corpo"}`,
      failureKind: "rejected",
    };
  }

  return null;
}
