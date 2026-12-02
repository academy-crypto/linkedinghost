// Edge Function: delete-workspace
// Deploy: supabase functions deploy delete-workspace --no-verify-jwt
//
// Eliminação definitiva de workspace (Art. Rights / Lei 22/11 & RGPD):
//   1. Valida JWT e confirma papel de `owner` no workspace.
//   2. Remove ficheiros de média no bucket Supabase Storage `media` (prefixo `<wsId>`).
//      Mantém `billing_requests` e comprovativos no bucket `receipts` por obrigação
//      fiscal (5 anos — o trigger SQL preserva `workspace_name_snapshot`).
//   3. Chama o Delivery Worker (`/api/media/delete-workspace`) para purgar objetos R2
//      sob `workspaces/<wsId>/` quando configurado.
//   4. Elimina a linha em `public.workspaces` (cascateia tabelas editoriais e limpa
//      segredos em `vault.secrets` via trigger `trg_workspaces_cleanup_before_delete`).

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const DELIVERY_WORKER_URL = Deno.env.get("DELIVERY_WORKER_URL")?.trim().replace(/\/+$/, "") ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DEFAULT_ALLOWED_ORIGINS = [
  "https://linkedinghost-desktop.vercel.app",
  "https://ghostprofile.app",
  "https://www.ghostprofile.app",
  "tauri://localhost",
  "https://tauri.localhost",
];

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin")?.trim() ?? "";
  const extra = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedSet = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);

  let allowOrigin = DEFAULT_ALLOWED_ORIGINS[0]!;
  if (
    origin &&
    (allowedSet.has(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))
  ) {
    allowOrigin = origin;
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function json(payload: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function listAllMediaPaths(
  adminClient: ReturnType<typeof createClient>,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  const queue = [prefix];

  while (queue.length > 0) {
    const current = queue.shift()!;
    let offset = 0;
    const limit = 100;
    while (true) {
      const { data, error } = await adminClient.storage.from("media").list(current, {
        limit,
        offset,
      });
      if (error || !data || data.length === 0) break;

      for (const entry of data) {
        const fullPath = `${current}/${entry.name}`;
        // No Supabase Storage, pastas devolvem `id: null`
        if (entry.id === null) {
          queue.push(fullPath);
        } else {
          paths.push(fullPath);
        }
      }

      if (data.length < limit) break;
      offset += limit;
    }
  }

  return paths;
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return json({ error: "Método não suportado. Usa POST." }, 405, cors);
  }

  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) {
    return json({ error: "Autenticação exigida." }, 401, cors);
  }

  const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
  });
  const { data: { user }, error: authError } = await anonClient.auth.getUser(token);
  if (authError || !user) {
    return json({ error: "Sessão inválida ou expirada." }, 401, cors);
  }

  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: "Configuração do servidor incompleta." }, 500, cors);
  }

  let body: { workspaceId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido." }, 400, cors);
  }

  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
  if (!workspaceId || !UUID_RE.test(workspaceId)) {
    return json({ error: "ID de workspace inválido." }, 400, cors);
  }

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // Confirmar existência do workspace e papel de proprietário
  const { data: ws, error: wsErr } = await adminClient
    .from("workspaces")
    .select("id, owner_id, name")
    .eq("id", workspaceId)
    .maybeSingle();

  if (wsErr) {
    return json({ error: "Falha ao verificar o workspace." }, 500, cors);
  }
  if (!ws) {
    return json({ error: "Workspace não encontrado." }, 404, cors);
  }

  let isOwner = ws.owner_id === user.id;
  if (!isOwner) {
    const { data: member } = await adminClient
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", user.id)
      .maybeSingle();
    isOwner = member?.role === "owner";
  }

  if (!isOwner) {
    return json({ error: "Apenas o proprietário pode eliminar este workspace." }, 403, cors);
  }

  const { count: fiscalCount } = await adminClient
    .from("billing_requests")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId);

  // 1) Purgar objetos do bucket `media` (não toca em `receipts` por obrigação fiscal de 5 anos)
  let purgedStorageCount = 0;
  try {
    const mediaPaths = await listAllMediaPaths(adminClient, workspaceId);
    for (let i = 0; i < mediaPaths.length; i += 100) {
      const chunk = mediaPaths.slice(i, i + 100);
      const { error: rmErr } = await adminClient.storage.from("media").remove(chunk);
      if (!rmErr) purgedStorageCount += chunk.length;
    }
  } catch (storageErr) {
    console.warn("delete-workspace: aviso ao limpar bucket media:", storageErr);
  }

  // 2) Purgar objetos R2 via Delivery Worker quando configurado
  let purgedR2Count = 0;
  if (DELIVERY_WORKER_URL) {
    try {
      const r2Res = await fetch(`${DELIVERY_WORKER_URL}/api/media/delete-workspace`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ workspaceId }),
      });
      if (r2Res.ok) {
        const r2Data = (await r2Res.json().catch(() => ({}))) as { deletedCount?: number };
        if (typeof r2Data.deletedCount === "number") {
          purgedR2Count = r2Data.deletedCount;
        }
      } else {
        console.warn(`delete-workspace: worker R2 respondeu HTTP ${r2Res.status}`);
      }
    } catch (r2Err) {
      console.warn("delete-workspace: falha não bloqueante ao contactar worker R2:", r2Err);
    }
  }

  // 3) Eliminar workspace (trigger SQL preserva billing_requests e limpa vault.secrets)
  const { error: deleteErr } = await adminClient
    .from("workspaces")
    .delete()
    .eq("id", workspaceId);

  if (deleteErr) {
    console.error("delete-workspace: falha ao eliminar workspace:", deleteErr);
    return json({ error: deleteErr.message || "Falha ao eliminar o workspace." }, 500, cors);
  }

  return json(
    {
      ok: true,
      purgedStorageCount,
      purgedR2Count,
      preservedFiscalRecords: fiscalCount ?? 0,
    },
    200,
    cors,
  );
});
