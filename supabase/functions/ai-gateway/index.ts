// Edge Function: ai-gateway (Fase 3 - IA segura).
//
// Invariantes do PLR secção 4:
//  1. Exige autenticação (Bearer JWT válido) antes de qualquer token.
//  2. Verifica a quota da conta ANTES do primeiro token (bloqueia se esgotada).
//  3. A chave da IA vive SÓ em secret (AI_PROVIDER_API_KEY / Vault) - nunca no cliente.
//  4. Regista o AiRun (idempotente por idempotency_key) e aplica a quota.
//
// Deploy: supabase functions deploy ai-gateway --no-verify-jwt
// (a verificação de JWT é feita aqui explicitamente para 401 claro).

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? SUPABASE_ANON_KEY;
const ENV_AI_KEY = Deno.env.get("AI_PROVIDER_API_KEY");
const ENV_AI_BASE_URL = Deno.env.get("AI_BASE_URL");
const ENV_AI_MODEL = Deno.env.get("AI_MODEL");

const PROMPT_VERSION = "1.0.0";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});

const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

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

  let body: { workspaceId: string; operation: string; variables: Record<string, string>; idempotencyKey?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400, cors);
  }
  if (!body.workspaceId || !body.operation || !body.variables) {
    return json({ error: "faltam workspaceId/operation/variables" }, 400, cors);
  }

  // 2) Membro do workspace?
  const { data: member } = await supabase
    .rpc("is_workspace_member", { ws: body.workspaceId });
  if (!member) {
    return json({ error: "não és membro deste workspace" }, 403, cors);
  }

  // 3) Quota ANTES do primeiro token.
  const { data: ws } = await supabase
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
    const { data: existing } = await supabase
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
    const { data: vaultKey } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_PROVIDER_API_KEY" });
    apiKey = vaultKey ?? undefined;
  }
  if (!apiKey) {
    return json({ error: "AI_PROVIDER_API_KEY não configurada no servidor" }, 500, cors);
  }

  let model = ENV_AI_MODEL;
  if (!model) {
    const { data: vaultModel } = await adminClient.rpc("get_vault_secret", { secret_name: "AI_MODEL" });
    model = vaultModel ?? (apiKey.startsWith("gsk_") ? "llama-3.3-70b-versatile" : "gpt-4o-mini");
  }

  const baseUrl = ENV_AI_BASE_URL ?? (apiKey.startsWith("gsk_") ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions");

  const userPrompt = body.operation === "generate_content"
    ? `Tema: ${body.variables.topic ?? ""}\nHistória: ${body.variables.story ?? ""}\nKeywords: ${body.variables.keywords ?? ""}\nRegras: ${body.variables.redaction ?? ""}\nGera o rascunho.`
    : Object.entries(body.variables).map(([k, v]) => `${k}: ${v}`).join("\n");

  let completion: { text: string; inputTokens: number; outputTokens: number };
  try {
    completion = await callProvider(baseUrl, apiKey, model, userPrompt);
  } catch (err) {
    return json({ error: `provedor falhou: ${(err as Error).message}` }, 502, cors);
  }

  // 6) Registar AiRun e aplicar quota (transação simples via RPC/update).
  runId = crypto.randomUUID();
  const now = new Date().toISOString();
  await supabase.from("ai_runs").insert({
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
  await supabase
    .from("workspaces")
    .update({ ai_quota_used_tokens: used + completion.inputTokens + completion.outputTokens })
    .eq("id", body.workspaceId);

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