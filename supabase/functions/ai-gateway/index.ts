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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const ENV_AI_KEY = Deno.env.get("AI_PROVIDER_API_KEY");
const ENV_AI_BASE_URL = Deno.env.get("AI_BASE_URL");
const ENV_AI_MODEL = Deno.env.get("AI_MODEL");

const PROMPT_VERSION = "1.0.0";

// Versões de prompt por operação — invariante partilhado com o cliente
// (packages/ai-gateway/src/prompts.ts). Verificado por
// edge-function-contract.test.ts (contrato R24/A2).
//
// Divergência intencional: a Edge Function usa um SYSTEM_PROMPT genérico +
// userPrompt genérico em vez dos templates por operação do cliente. As versões
// abaixo só garantem que as operações e as suas versões batem nos dois lados.
const OPERATION_PROMPT_VERSIONS: Record<string, string> = {
  audit_profile: "1.0.0",
  generate_content: "1.0.0",
  suggest_story: "1.0.0",
  generate_calendar: "1.0.0",
  concierge_package: "1.0.0",
  maturity_coaching: "1.1.0",
  generate_cold_connection: "1.0.0",
  generate_follow_up: "1.0.0",
  generate_post_connect_dm: "1.0.0",
  generate_dm_conversion: "1.0.0",
  generate_strategic_comment: "1.0.0",
  generate_headline: "1.0.0",
  generate_about: "1.0.0",
  generate_hashtags: "1.0.0",
};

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

const SYSTEM_PROMPT = `És o Ghost Profile, um ghostwriter especialista em LinkedIn.
Escreve em português europeu, primeira pessoa, com a estrutura: hook, desenvolvimento, conclusão e CTA-pergunta.
Respeita as keywords e nunca uses termos proibidos.`;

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

  // 3) Quota ANTES do primeiro token.
  const { data: ws } = await userClient
    .from("workspaces")
    .select("ai_quota_monthly_tokens, ai_quota_used_tokens")
    .eq("id", body.workspaceId)
    .single();
  const monthly = Number(ws?.ai_quota_monthly_tokens ?? 0);
  const used = Number(ws?.ai_quota_used_tokens ?? 0);
  if (monthly <= 0 || used >= monthly) {
    return json({ error: "quota esgotada ou não configurada" }, 429, cors);
  }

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
  let apiKey = ENV_AI_KEY;
  if (!apiKey) {
    if (!adminClient) {
      return json({ error: "AI_PROVIDER_API_KEY não configurada no servidor" }, 500, cors);
    }
    const { data: vaultKey } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_PROVIDER_API_KEY" });
    apiKey = vaultKey ?? undefined;
  }
  if (!apiKey) {
    return json({ error: "AI_PROVIDER_API_KEY não configurada no servidor" }, 500, cors);
  }

  let model = ENV_AI_MODEL;
  if (!model) {
    if (adminClient) {
      const { data: vaultModel } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_MODEL" });
      model = vaultModel ?? undefined;
    }
    if (!model) {
      model = apiKey.startsWith("gsk_") ? "llama-3.3-70b-versatile" : "gpt-4o-mini";
    }
  }

  const baseUrl = ENV_AI_BASE_URL ?? (apiKey.startsWith("gsk_") ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions");

  const userPrompt = body.operation === "generate_content"
    ? `Tema: ${body.variables.topic ?? ""}\nHistória: ${body.variables.story ?? ""}\nKeywords: ${body.variables.keywords ?? ""}\nRegras: ${body.variables.redaction ?? ""}\nGera o rascunho.`
    : Object.entries(body.variables).map(([k, v]) => `${k}: ${v}`).join("\n");

  let completion: { text: string; inputTokens: number; outputTokens: number };
  try {
    completion = await callProvider(baseUrl, apiKey, model, userPrompt);
  } catch (err) {
    // API-02: nunca devolver detalhes internos do provedor ao cliente.
    console.error("ai-gateway: erro do provedor", err);
    return json({ error: "provedor de IA indisponível" }, 502, cors);
  }

  // 6) Registar AiRun e aplicar quota (transação simples via RPC/update).
  // O registo do AiRun usa userClient (RLS como o utilizador — o membro vê o
  // seu próprio run). A actualização da quota usa adminClient (service_role)
  // porque a política workspace_owner_update só permite que o owner edite a
  // workspace; a contabilização de tokens é uma operação de servidor sobre a
  // qual o utilizador já foi autorizado (passos 1-2). Sem adminClient, a quota
  // não pode ser aplicada (falha fechada).
  runId = crypto.randomUUID();
  const now = new Date().toISOString();
  const { error: insertError } = await userClient.from("ai_runs").insert({
    id: runId,
    workspace_id: body.workspaceId,
    operation: body.operation,
    model: model,
    prompt_version: PROMPT_VERSION,
    input_tokens: completion.inputTokens,
    output_tokens: completion.outputTokens,
    status: "succeeded",
    idempotency_key: body.idempotencyKey ?? null,
    started_at: now,
    completed_at: now,
  });
  if (insertError) {
    return json({ error: "falha ao registar a execução" }, 500, cors);
  }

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

  return json({ text: completion.text, runId, promptVersion: PROMPT_VERSION }, 200, cors);
});

async function callProvider(baseUrl: string, apiKey: string, model: string, userPrompt: string): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const resp = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  const usage = data?.usage ?? {};
  return {
    text: data?.choices?.[0]?.message?.content ?? "",
    inputTokens: usage.prompt_tokens ?? 0,
    outputTokens: usage.completion_tokens ?? 0,
  };
}

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
