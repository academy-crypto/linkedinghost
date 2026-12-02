// Edge Function: ai-gateway (Fase 3 - IA segura).
//
// Invariantes do PLR secção 4:
//  1. Exige autenticação (Bearer JWT válido) antes de qualquer token.
//  2. Verifica a quota da conta ANTES do primeiro token (bloqueia se esgotada).
//  3. A chave da IA vive SÓ em secret (AI_PROVIDER_API_KEY / Vault) - nunca no cliente.
//  4. Regista o AiRun (idempotente por idempotency_key) e aplica a quota.
//
// Segurança (auditoria 2026-09-01, achados IA-08/BA-01a/API-02):
//  - As operações RLS (is_workspace_member, workspaces, ai_runs) usam um client
//    autenticado com o JWT do utilizador (Authorization: Bearer <user token>),
//    NUNCA a anon key — caso contrário auth.uid() é NULL e toda a operação é
//    bloqueada por RLS (funcionalidade partida) ou, pior, executada sem
//    isolamento se RLS falhar.
//  - O service_role deixa de ter fallback para anon: sem service_role, a função
//    falha com 500 (não degrada privilégios).
//  - Erros do provedor são genéricos ao cliente (sem detalhes internos).
//
// Deploy: supabase functions deploy ai-gateway --no-verify-jwt
// (a verificação de JWT é feita aqui explicitamente para 401 claro).

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  applyRedactionRulesSafe,
  buildMessages,
  findRedactionHitsSafe,
  validatePromptVariables,
  validateWritingServer,
  workspacePromptProfile,
  writingOutputTypeForOperation,
  type AiOperation,
} from "../../../packages/ai-gateway/src/index.deno.ts";
// O gate de evidência vive no pacote (não no domínio) porque este ficheiro
// corre sob Deno e `@ghost/domain` não resolve em runtime — ver o cabeçalho de
// packages/ai-gateway/src/evidenceGate.ts, que explica a paridade com o gate
// canónico do domínio e como é verificada.
import { unsupportedNumbersMessage } from "../../../packages/ai-gateway/src/evidenceGate.ts";
import { evaluateEvidence } from "../../../packages/ai-gateway/src/evidenceVerdict.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const ENV_AI_KEY = Deno.env.get("AI_PROVIDER_API_KEY");
const ENV_AI_BASE_URL = Deno.env.get("AI_BASE_URL");
const ENV_AI_MODEL = Deno.env.get("AI_MODEL");

// ── Rate limiter server-side (in-memory por instância Deno) ─────────────
// Janela deslizante: 10 req/min, 100 req/dia por userId.
// NOTA: não partilhado entre instâncias — suficiente para abuso acidental.
const WINDOW_MIN_MS = 60_000;
const WINDOW_MIN_LIMIT = 10;
const WINDOW_DAY_MS = 86_400_000;
const WINDOW_DAY_LIMIT = 100;
const windowsMin = new Map<string, number[]>();
const windowsDay = new Map<string, number[]>();

function checkRateLimit(userId: string): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const trim = (entries: number[], windowMs: number) => entries.filter((t) => t > now - windowMs);
  const min = trim(windowsMin.get(userId) ?? [], WINDOW_MIN_MS);
  const day = trim(windowsDay.get(userId) ?? [], WINDOW_DAY_MS);
  if (min.length >= WINDOW_MIN_LIMIT) {
    return { ok: false, retryAfter: Math.ceil((WINDOW_MIN_MS - (now - min[0]!)) / 1000) };
  }
  if (day.length >= WINDOW_DAY_LIMIT) {
    return { ok: false, retryAfter: Math.ceil((WINDOW_DAY_MS - (now - day[0]!)) / 1000) };
  }
  min.push(now);
  day.push(now);
  windowsMin.set(userId, min);
  windowsDay.set(userId, day);
  return { ok: true };
} // ─────────────────────────────────────────────────────────────────

// Client apenas para validação do token (auth.getUser não precisa de RLS).
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

// Client administrativo (Vault). Só criado se o service_role existir —
// sem fallback para anon (S-11).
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
  if (!token) {
    return json({ error: "autenticação exigida (RF-01)" }, 401, cors);
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "token inválido" }, 401, cors);
  }

  // 1b) Rate limit server-side por JWT (antes do body e da quota).
  const rate = checkRateLimit(user.id);
  if (!rate.ok) {
    return json(
      { error: `demasiados pedidos — tenta novamente em ${rate.retryAfter}s` },
      429,
      { ...cors, "Retry-After": String(rate.retryAfter) },
    );
  }

  let body: {
    workspaceId?: unknown;
    operation?: unknown;
    variables?: unknown;
    idempotencyKey?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (
    typeof body?.workspaceId !== "string" ||
    !UUID_RE.test(body.workspaceId) ||
    typeof body.operation !== "string" ||
    body.variables === undefined
  ) {
    return json({ error: "workspaceId/operation/variables inválidos" }, 400, cors);
  }
  if (
    body.idempotencyKey !== undefined &&
    (typeof body.idempotencyKey !== "string" ||
      body.idempotencyKey.trim().length === 0 ||
      body.idempotencyKey.length > 100)
  ) {
    return json({ error: "idempotencyKey inválida" }, 400, cors);
  }
  const varCheck = validatePromptVariables(body.operation, body.variables);
  if (!varCheck.ok) {
    return json({ error: varCheck.error }, 400, cors);
  }
  const validVariables = varCheck.variables;
  const workspaceId = body.workspaceId;
  const operationName = body.operation;
  const idempotencyKey =
    typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined;

  // Client autenticado como o utilizador (IA-08): todas as operações RLS
  // usam o JWT do utilizador, para auth.uid() refletir a identidade real.
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // 2) Membro do workspace?
  const { data: member } = await userClient
    .rpc("is_workspace_member", { ws: workspaceId });
  if (!member) {
    return json({ error: "não és membro deste workspace" }, 403, cors);
  }

  if (!adminClient) {
    return json({ error: "erro interno: service_role não configurado para quota" }, 500, cors);
  }

  // 3) Quota ANTES do primeiro token, e perfil editorial na mesma leitura
  //    (Fase 2): nicho, tom, frases banidas, público alvo, nível de carreira.
  //    Vem do servidor e não das `variables` do cliente por desenho — ver a
  //    nota em packages/ai-gateway/src/profileContext.ts.
  const { data: ws } = await userClient
    .from("workspaces")
    .select("ai_quota_monthly_tokens, ai_quota_used_tokens, persona, voice, profile")
    .eq("id", workspaceId)
    .single();

  // 3a) Pré-validação de créditos e plano efetivo antes do provedor LLM (P1-5).
  //     Leitura com service_role já DEPOIS de confirmada a pertença ao workspace
  //     (passo 2) e estritamente filtrada por workspace_id: o RLS do ledger
  //     pode esconder linhas a um membro comum, o que falsearia o saldo.
  const creditCheck = await hasAvailableWorkspaceCredits(adminClient, workspaceId);
  if (!creditCheck.ok) {
    return json({ error: creditCheck.error }, creditCheck.status, cors);
  }

  const planMinTokens = PLAN_MONTHLY_TOKENS[creditCheck.activePlan] ?? 100_000;
  const monthly = Math.max(Number(ws?.ai_quota_monthly_tokens ?? 0), planMinTokens);
  const used = Number(ws?.ai_quota_used_tokens ?? 0);
  if (creditCheck.activePlan !== "platinum" && (monthly <= 0 || used >= monthly)) {
    return json({ error: "quota esgotada ou não configurada" }, 429, cors);
  }

  // 3b) Banco de evidências, guias de referência e regras de redação do workspace (Fase 2 / P1-6 / P2).
  //     RLS restringe ao membro; a leitura usa sempre o JWT do utilizador.
  const { data: evidenceRows } = await userClient
    .from("workspace_evidence")
    .select("claim, number, source, occurred_on")
    .eq("workspace_id", workspaceId)
    .order("occurred_on", { ascending: false })
    .limit(50);

  const { data: referenceRows } = await userClient
    .from("reference_documents")
    .select("title, description, content_type, file_url, is_active")
    .eq("workspace_id", workspaceId)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(10);

  const { data: redactionRows, error: redactionError } = await userClient
    .from("redaction_rules")
    .select("forbidden_term, substitute_term, is_active")
    .eq("workspace_id", workspaceId)
    .eq("is_active", true);
  if (redactionError) {
    console.error("ai-gateway: erro ao carregar redaction_rules", redactionError);
    return json({ error: "falha ao carregar regras de redação" }, 500, cors);
  }
  const activeRedactionRules = (redactionRows ?? []).map((r: {
    forbidden_term?: string | null;
    substitute_term?: string | null;
    is_active?: boolean | null;
  }) => ({
    forbiddenTerm: String(r.forbidden_term ?? ""),
    substituteTerm: String(r.substitute_term ?? ""),
    isActive: r.is_active !== false,
  }));

  const promptProfile = workspacePromptProfile(ws, evidenceRows, referenceRows);

  // 4) Idempotência por chave (persistida em ai_runs).
  let runId: string | null = null;
  if (idempotencyKey) {
    const { data: existing } = await userClient
      .from("ai_runs")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existing?.id) {
      return json({ error: "operação já processada", runId: existing.id }, 409, cors);
    }
  }

  // 5) Chamar o provedor (chave só server-side).
  // Prioridade: Vault (base de dados viva configurada pelo utilizador) > Deno.env (fallback legado)
  let apiKey: string | undefined;
  if (adminClient) {
    const { data: vaultKey } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_PROVIDER_API_KEY" });
    apiKey = vaultKey ?? undefined;
  }
  if (!apiKey) {
    apiKey = ENV_AI_KEY;
  }
  if (!apiKey) {
    return json({ error: "AI_PROVIDER_API_KEY não configurada no servidor" }, 500, cors);
  }

  let model: string | undefined;
  if (adminClient) {
    const { data: vaultModel } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_MODEL" });
    model = vaultModel ?? undefined;
  }
  if (!model) {
    model = ENV_AI_MODEL;
  }
  if (!model) {
    // CONC-04: fallback de 3.º nível — só ativo se Vault e ENV_AI_MODEL estiverem ambos ausentes.
    // Prioridade: 1.º Vault (AI_MODEL secret) → 2.º ENV_AI_MODEL → 3.º hardcode por tipo de chave.
    // llama-3.3-70b-versatile é o modelo Groq de produção (chaves gsk_*); gpt-4o-mini para OpenAI.
    model = apiKey.startsWith("sk-or-")
      ? "nvidia/nemotron-3.5-lightning:free"
      : apiKey.startsWith("gsk_")
        ? "llama-3.3-70b-versatile"
        : "gpt-4o-mini";
  }

  let baseUrl: string | undefined;
  if (adminClient) {
    const { data: vaultBaseUrl } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_BASE_URL" });
    baseUrl = vaultBaseUrl ?? undefined;
  }
  if (!baseUrl) {
    baseUrl = ENV_AI_BASE_URL;
  }
  if (!baseUrl) {
    baseUrl = apiKey.startsWith("sk-or-")
      ? "https://openrouter.ai/api/v1/chat/completions"
      : apiKey.startsWith("gsk_")
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";
  }
  if (!baseUrl.endsWith("/chat/completions")) {
    baseUrl = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  }

  // Sanitização NDA pré-LLM (P0): nenhum termo proibido ou lista de termos proibidos
  // em claro pode chegar ao provedor LLM na nuvem.
  const sanitizedVariables: Record<string, string> = {};
  for (const [key, value] of Object.entries(validVariables)) {
    if (key === "redaction") {
      sanitizedVariables[key] =
        activeRedactionRules.length > 0
          ? "Termos confidenciais sanitizados antes do envio. Nunca menciones nomes reais de clientes ou empregadores."
          : "—";
    } else {
      sanitizedVariables[key] = applyRedactionRulesSafe(value, activeRedactionRules);
    }
  }
  const sanitizedProfileContext = {
    ...promptProfile.context,
    niche: applyRedactionRulesSafe(promptProfile.context.niche, activeRedactionRules),
    tone: applyRedactionRulesSafe(promptProfile.context.tone, activeRedactionRules),
    audience: applyRedactionRulesSafe(promptProfile.context.audience, activeRedactionRules),
    bannedFramings: promptProfile.context.bannedFramings.map((item) =>
      applyRedactionRulesSafe(item, activeRedactionRules),
    ),
    outsideTopics: promptProfile.context.outsideTopics.map((item) =>
      applyRedactionRulesSafe(item, activeRedactionRules),
    ),
    evidence: promptProfile.context.evidence.map((item) => ({
      ...item,
      claim: applyRedactionRulesSafe(item.claim, activeRedactionRules),
      source: applyRedactionRulesSafe(item.source, activeRedactionRules),
    })),
    references: (promptProfile.context.references ?? []).map((ref) => ({
      ...ref,
      title: applyRedactionRulesSafe(ref.title, activeRedactionRules),
      summary: applyRedactionRulesSafe(ref.summary, activeRedactionRules),
    })),
  };

  let messages: { system: string; user: string; version: string };
  try {
    // Fase 2: o perfil lido do workspace entra no system do prompt. Sem isto,
    // o `GENERATION_SYSTEM` continuaria a pedir "tom definido pelo utilizador"
    // sem que nada do utilizador chegasse ao modelo.
    messages = buildMessages(body.operation as AiOperation, sanitizedVariables, {
      profile: sanitizedProfileContext,
    });
  } catch {
    return json({ error: `operação desconhecida ou inválida: ${operationName}` }, 400, cors);
  }

  // 5b) Registar AiRun com status inicial 'running' ANTES do primeiro token (Fase 1 / F1).
  // Garante que mesmo que o provedor falhe ou demore, a execução está registada.
  runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const { error: insertError } = await userClient.from("ai_runs").insert({
    id: runId,
    workspace_id: workspaceId,
    operation: operationName,
    model: model,
    prompt_version: messages.version,
    input_tokens: 0,
    output_tokens: 0,
    status: "running",
    idempotency_key: idempotencyKey ?? null,
    started_at: startedAt,
  });
  if (insertError) {
    console.error("ai-gateway: erro ao inicializar ai_run", insertError);
    return json({ error: "falha ao registar a execução" }, 500, cors);
  }

  // 5c) Chamar o provedor LLM.
  let completion: { text: string; inputTokens: number; outputTokens: number };
  try {
    completion = await callProvider(baseUrl, apiKey, model, messages.system, messages.user);
  } catch (err) {
    // API-02: nunca devolver detalhes internos do provedor ao cliente.
    console.error("ai-gateway: erro do provedor", err);
    await userClient
      .from("ai_runs")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
      })
      .eq("id", runId);
    return json({ error: "provedor de IA indisponível" }, 502, cors);
  }

  // 6) Validar output server-side (redação + escrita + evidência) e aplicar quota/créditos.
  const completedAt = new Date().toISOString();

  // 5d-1) Redação e regras de escrita server-side (P1-6).
  const outputText = applyRedactionRulesSafe(completion.text, activeRedactionRules);
  const redactionHits = findRedactionHitsSafe(outputText, activeRedactionRules);
  if (redactionHits.length > 0) {
    const errMsg = `Termos confidenciais proibidos no output: ${redactionHits.join(", ")}`;
    await userClient
      .from("ai_runs")
      .update({
        status: "failed",
        input_tokens: completion.inputTokens,
        output_tokens: completion.outputTokens,
        completed_at: completedAt,
        error: errMsg,
      })
      .eq("id", runId);
    return json(
      { error: errMsg, code: "redaction_violation", redactionHits, runId },
      422,
      cors,
    );
  }

  const writingType = writingOutputTypeForOperation(operationName);
  if (writingType !== null) {
    const blockingViolations = validateWritingServer(outputText, writingType).filter(
      (v) => v.blocking,
    );
    if (blockingViolations.length > 0) {
      const errMsg = `Regras de escrita violadas: ${blockingViolations.map((v) => v.message).join("; ")}`;
      await userClient
        .from("ai_runs")
        .update({
          status: "failed",
          input_tokens: completion.inputTokens,
          output_tokens: completion.outputTokens,
          completed_at: completedAt,
          error: errMsg,
        })
        .eq("id", runId);
      return json(
        {
          error: errMsg,
          code: "writing_validation_failed",
          violations: blockingViolations,
          runId,
        },
        422,
        cors,
      );
    }
  }

  // 5d-2) Gate de evidência (Fase 2): recusar números citados sem evidência
  //       registada. Verifica o texto redigido do modelo E as `variables` do cliente.
  const verdict = evaluateEvidence(
    outputText,
    sanitizedVariables,
    promptProfile.evidence,
  );
  const unsupportedNumbers = verdict.unsupportedNumbers;

  if (unsupportedNumbers.length > 0) {
    await userClient
      .from("ai_runs")
      .update({
        status: "failed",
        input_tokens: completion.inputTokens,
        output_tokens: completion.outputTokens,
        completed_at: completedAt,
        error: unsupportedNumbersMessage(unsupportedNumbers),
      })
      .eq("id", runId);

    // B-002: Não debitar quota de tokens do workspace quando a geração é rejeitada
    // pelo Evidence Gate (evita penalizar o utilizador por números alucinados do modelo).
    // O ai_run acima já foi atualizado com status 'failed' para histórico e auditoria.

    return json(
      {
        error: unsupportedNumbersMessage(unsupportedNumbers),
        code: "unsupported_evidence",
        unsupportedNumbers,
        runId,
      },
      422,
      cors,
    );
  }

  await userClient
    .from("ai_runs")
    .update({
      status: "succeeded",
      input_tokens: completion.inputTokens,
      output_tokens: completion.outputTokens,
      completed_at: completedAt,
    })
    .eq("id", runId);

  const newUsed = used + completion.inputTokens + completion.outputTokens;
  const { error: updateError } = await adminClient
    .from("workspaces")
    .update({ ai_quota_used_tokens: newUsed })
    .eq("id", workspaceId);
  if (updateError) {
    return json({ error: "falha ao aplicar a quota" }, 500, cors);
  }

  // B-001 / P1-5: Dedução server-side de créditos de IA com lock, UUID
  // determinístico derivado de idempotencyKey e verificação estrita de `{ error }`.
  const creditOperationId = idempotencyKey
    ? await deterministicUuid(`${workspaceId}:${idempotencyKey}`)
    : runId;
  let creditError: { message?: string } | null = null;
  try {
    const rpcRes = await adminClient.rpc("deduct_workspace_credits", {
      p_workspace_id: workspaceId,
      p_amount: 1,
      p_reason: `ai_run:${operationName}`,
      p_client_operation_id: creditOperationId,
      p_user_id: user.id,
    });
    creditError = rpcRes.error;
  } catch (err) {
    creditError = { message: err instanceof Error ? err.message : String(err) };
  }
  if (creditError) {
    console.error("ai-gateway: falha ao debitar créditos server-side:", creditError);
    await userClient
      .from("ai_runs")
      .update({
        status: "failed",
        input_tokens: completion.inputTokens,
        output_tokens: completion.outputTokens,
        completed_at: completedAt,
        error: creditError.message ?? "falha ao debitar créditos",
      })
      .eq("id", runId);
    const isInsufficient = /cr[eé]ditos insuficientes|insufficient/i.test(
      creditError.message ?? "",
    );
    return json(
      {
        error: isInsufficient
          ? "créditos insuficientes para esta operação"
          : "falha ao debitar créditos do workspace",
        runId,
      },
      isInsufficient ? 402 : 500,
      cors,
    );
  }

  // Avisos do perfil: uma voz ou evidência malformada não impede a geração,
  // mas fica registada. Sem isto, o utilizador (e quem depurar) nunca saberia
  // que a personalização não foi aplicada — falharia em silêncio.
  if (promptProfile.warnings.length > 0) {
    console.warn(`ai-gateway: avisos de perfil (ws ${workspaceId}):`, promptProfile.warnings);
  }

  return json(
    {
      text: outputText,
      runId,
      model,
      promptVersion: messages.version,
      profileWarnings: promptProfile.warnings,
    },
    200,
    cors,
  );
});

async function callProvider(
  baseUrl: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  const isOpenRouter = baseUrl.includes("openrouter.ai");
  if (isOpenRouter) {
    headers["HTTP-Referer"] = "https://ghostprofile.app";
    headers["X-Title"] = "Ghost Profile LinkedIn";
  }
  const resp = await fetch(baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      // CORREÇÃO (raciocínio a vazar para o post): modelos de raciocínio na
      // OpenRouter (ex.: nvidia/nemotron-3.5-lightning:free) podem devolver o
      // "pensamento" dentro de `message.content` em vez de só a resposta
      // final — foi o que aconteceu em produção (o rascunho mostrado ao
      // utilizador era o raciocínio bruto do modelo, não o post).
      // `reasoning.exclude` pede à OpenRouter para não incluir esse
      // raciocínio na resposta. `max_tokens` sobe de 1200 para 2000 porque o
      // raciocínio continua a consumir tokens de output mesmo quando
      // excluído da resposta — com o limite antigo o modelo podia esgotar o
      // orçamento a "pensar" e nunca chegar a escrever o post final.
      max_tokens: 2000,
      ...(isOpenRouter ? { reasoning: { exclude: true } } : {}),
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    console.error(`ai-gateway: erro do provedor HTTP ${resp.status}`, errText);
    throw new Error(`HTTP ${resp.status}: ${errText}`);
  }
  const data = await resp.json();
  const usage = data?.usage ?? {};
  const rawText: string = data?.choices?.[0]?.message?.content ?? "";
  return {
    // Rede de segurança: alguns modelos/provedores não respeitam
    // `reasoning.exclude` de forma limpa e devolvem o raciocínio embrulhado
    // em <think>...</think> (ou variantes) dentro do próprio `content`.
    // `stripReasoning` garante que isso nunca chega ao cliente, mesmo que a
    // OpenRouter mude de comportamento ou o modelo seja trocado.
    text: stripReasoning(rawText),
    inputTokens: usage.prompt_tokens ?? 0,
    outputTokens: usage.completion_tokens ?? 0,
  };
}

/**
 * Remove blocos de raciocínio (<think>...</think>, <thinking>...</thinking>)
 * que alguns modelos/provedores devolvem dentro de `message.content` em vez
 * de os separar no campo `message.reasoning`. Idempotente para texto sem
 * esses blocos — não faz nada se não encontrar nenhum.
 */
function stripReasoning(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .trim();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PLAN_BASE_CREDITS: Readonly<Record<string, number>> = {
  free: 10,
  bronze: 50,
  silver: 200,
  gold: 500,
  platinum: 999_999,
};

const PLAN_MONTHLY_TOKENS: Readonly<Record<string, number>> = {
  free: 100_000,
  bronze: 250_000,
  silver: 1_000_000,
  gold: 2_500_000,
  platinum: 100_000_000,
};

async function deterministicUuid(seed: string): Promise<string> {
  const bytes = new TextEncoder().encode(seed);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  const hash = new Uint8Array(hashBuffer).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x50;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function hasAvailableWorkspaceCredits(
  client: ReturnType<typeof createClient>,
  workspaceId: string,
): Promise<{ ok: true; activePlan: string } | { ok: false; status: number; error: string }> {
  const { data: billingRows, error: billingErr } = await client
    .from("billing_requests")
    .select("plan, request_type, booster_id, decided_at, created_at")
    .eq("workspace_id", workspaceId)
    .eq("status", "approved");
  if (billingErr) {
    console.error("ai-gateway: erro ao ler billing_requests", billingErr);
    return { ok: false, status: 500, error: "falha ao validar saldo de créditos" };
  }

  let activePlan: string | null = null;
  if (billingRows && billingRows.length > 0) {
    const planRows = billingRows.filter((row: { plan?: string | null; request_type?: string | null; booster_id?: string | null }) => {
      const reqType = String(row.request_type ?? "plan").toLowerCase();
      if (reqType === "booster") return false;
      if (String(row.plan ?? "").toLowerCase() === "free" && Boolean(row.booster_id)) return false;
      return true;
    });
    if (planRows.length > 0) {
      const sorted = [...planRows].sort((a, b) =>
        String(b.decided_at ?? b.created_at ?? "").localeCompare(
          String(a.decided_at ?? a.created_at ?? ""),
        ),
      );
      activePlan = typeof sorted[0]?.plan === "string" ? sorted[0].plan : null;
    }
  }

  if (!activePlan) {
    const { data: subRow, error: subErr } = await client
      .from("subscriptions")
      .select("plan")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (subErr) {
      console.error("ai-gateway: erro ao ler subscriptions", subErr);
      return { ok: false, status: 500, error: "falha ao validar saldo de créditos" };
    }
    activePlan = typeof subRow?.plan === "string" ? subRow.plan : null;
  }

  const effectivePlan = (activePlan ?? "free").toLowerCase();
  const baseCredits = PLAN_BASE_CREDITS[effectivePlan] ?? PLAN_BASE_CREDITS.free!;
  const { data: txRows, error: txErr } = await client
    .from("credit_transactions")
    .select("amount")
    .eq("workspace_id", workspaceId);
  if (txErr) {
    console.error("ai-gateway: erro ao ler credit_transactions", txErr);
    return { ok: false, status: 500, error: "falha ao validar saldo de créditos" };
  }
  const totalTx = (txRows ?? []).reduce(
    (sum: number, row: { amount?: number | string | null }) => sum + Number(row.amount ?? 0),
    0,
  );
  if (effectivePlan !== "platinum" && baseCredits + totalTx < 1) {
    return { ok: false, status: 402, error: "créditos insuficientes para esta operação" };
  }
  return { ok: true, activePlan: effectivePlan };
}

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}