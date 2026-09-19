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
  buildMessages,
  workspacePromptProfile,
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

  let body: { workspaceId: string; operation: string; variables: Record<string, string>; idempotencyKey?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (!body.workspaceId || !body.operation || !body.variables) {
    return json({ error: "faltam workspaceId/operation/variables" }, 400, cors);
  }

  // Client autenticado como o utilizador (IA-08): todas as operações RLS
  // usam o JWT do utilizador, para auth.uid() refletir a identidade real.
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // 2) Membro do workspace?
  const { data: member } = await userClient
    .rpc("is_workspace_member", { ws: body.workspaceId });
  if (!member) {
    return json({ error: "não és membro deste workspace" }, 403, cors);
  }

  // 3) Quota ANTES do primeiro token, e perfil editorial na mesma leitura
  //    (Fase 2): nicho, tom, frases banidas, público alvo, nível de carreira.
  //    Vem do servidor e não das `variables` do cliente por desenho — ver a
  //    nota em packages/ai-gateway/src/profileContext.ts.
  const { data: ws } = await userClient
    .from("workspaces")
    .select("ai_quota_monthly_tokens, ai_quota_used_tokens, persona, voice, profile")
    .eq("id", body.workspaceId)
    .single();
  const monthly = Number(ws?.ai_quota_monthly_tokens ?? 0);
  const used = Number(ws?.ai_quota_used_tokens ?? 0);
  if (monthly <= 0 || used >= monthly) {
    return json({ error: "quota esgotada ou não configurada" }, 429, cors);
  }

  // 3b) Banco de evidências do workspace (Fase 2). RLS de `workspace_evidence`
  //     restringe ao membro; a leitura usa o JWT do utilizador, nunca service_role.
  const { data: evidenceRows } = await userClient
    .from("workspace_evidence")
    .select("claim, number, source, occurred_on")
    .eq("workspace_id", body.workspaceId)
    .order("occurred_on", { ascending: false })
    .limit(50);

  const promptProfile = workspacePromptProfile(ws, evidenceRows);

  // 4) Idempotência por chave (persistida em ai_runs).
  let runId: string | null = null;
  if (body.idempotencyKey) {
    const { data: existing } = await userClient
      .from("ai_runs")
      .select("id")
      .eq("workspace_id", body.workspaceId)
      .eq("idempotency_key", body.idempotencyKey)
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

  let messages: { system: string; user: string; version: string };
  try {
    // Fase 2: o perfil lido do workspace entra no system do prompt. Sem isto,
    // o `GENERATION_SYSTEM` continuaria a pedir "tom definido pelo utilizador"
    // sem que nada do utilizador chegasse ao modelo.
    messages = buildMessages(body.operation as AiOperation, body.variables, {
      profile: promptProfile.context,
    });
  } catch {
    return json({ error: `operação desconhecida ou inválida: ${body.operation}` }, 400, cors);
  }

  // 5b) Registar AiRun com status inicial 'running' ANTES do primeiro token (Fase 1 / F1).
  // Garante que mesmo que o provedor falhe ou demore, a execução está registada.
  runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const { error: insertError } = await userClient.from("ai_runs").insert({
    id: runId,
    workspace_id: body.workspaceId,
    operation: body.operation,
    model: model,
    prompt_version: messages.version,
    input_tokens: 0,
    output_tokens: 0,
    status: "running",
    idempotency_key: body.idempotencyKey ?? null,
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

  // 6) Atualizar AiRun com o resultado real e aplicar quota.
  const completedAt = new Date().toISOString();

  // 5d) Gate de evidência (Fase 2): recusar números citados sem evidência
  //     registada. É a defesa que não depende da boa vontade do modelo — o
  //     prompt diz-lhe para só usar números do banco de evidências, mas um
  //     prompt é uma instrução, não uma garantia, e o modelo produz um número
  //     plausível sempre que lhe pedem um.
  //
  //     A decisão vive em `evaluateEvidence` (pacote) e não aqui, para poder
  //     ser provada em CI sem Deno nem base de dados: verifica o texto do modelo
  //     E o que o cliente enviou nas `variables` — um número inventado a
  //     montante do modelo é igualmente inventado quando aparece no post.
  //
  //     O AiRun é fechado ANTES de recusar, com os tokens reais: a chamada ao
  //     provedor aconteceu e a quota tem de a refletir. Um run queimado em
  //     silêncio já foi um bug real deste repositório (ver a migration
  //     20260912000000) e não se repete aqui.
  const verdict = evaluateEvidence(
    completion.text,
    body.variables,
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

  if (!adminClient) {
    return json({ error: "erro interno: service_role não configurado para quota" }, 500, cors);
  }
  const newUsed = used + completion.inputTokens + completion.outputTokens;
  const { error: updateError } = await adminClient
    .from("workspaces")
    .update({ ai_quota_used_tokens: newUsed })
    .eq("id", body.workspaceId);
  if (updateError) {
    return json({ error: "falha ao aplicar a quota" }, 500, cors);
  }

  // B-001: Dedução server-side de créditos de IA com lock e idempotência (1 crédito por operação)
  try {
    await adminClient.rpc("deduct_workspace_credits", {
      p_workspace_id: body.workspaceId,
      p_amount: 1,
      p_reason: `ai_run:${body.operation}`,
      p_client_operation_id: body.idempotencyKey ? crypto.randomUUID() : null,
      p_user_id: user.id,
    });
  } catch (creditErr) {
    console.warn("ai-gateway: aviso ao debitar créditos server-side:", creditErr);
  }

  // Avisos do perfil: uma voz ou evidência malformada não impede a geração,
  // mas fica registada. Sem isto, o utilizador (e quem depurar) nunca saberia
  // que a personalização não foi aplicada — falharia em silêncio.
  if (promptProfile.warnings.length > 0) {
    console.warn(`ai-gateway: avisos de perfil (ws ${body.workspaceId}):`, promptProfile.warnings);
  }

  return json(
    {
      text: completion.text,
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

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}