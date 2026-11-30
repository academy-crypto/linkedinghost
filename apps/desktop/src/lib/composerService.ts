import {
  THREAD_DELIMITER,
  flattenThreadBody,
  splitTextIntoSegments,
  type PlatformId,
} from "@ghost/publishers";
import type { ComposerMediaItem } from "../components/composer/types";
import { generateWithAiBridge } from "./aiBridge";
import { useAppStore } from "./appState";
import { getSupabaseClient } from "./authService";
import { isDeliveryWorkerConfigured, listLiveConnections } from "./channelOAuthService";
import { registerSessionResetHook } from "./store";
import {
  listChannelConnections,
  seedMemoryPublishTargets,
  type PublishTargetRecord,
} from "./multichannelService";

export interface AdaptPlatformVariantInput {
  workspaceId: string;
  accessToken?: string;
  sourceBody: string;
  targetPlatform: PlatformId;
  maxChars: number;
  threadMode: "single" | "thread";
  feedback?: string;
}

export type AdaptPlatformVariantResult =
  | {
      text: string;
      source: "ai";
      model?: string;
      runId: string;
      promptVersion: string;
      profileWarnings?: string[];
    }
  | {
      text: string;
      source: "fallback";
      fallbackReason: string;
      errorCode?: "offline" | "quota" | "unsupported_evidence" | "error";
      warning?: string;
      unsupportedNumbers?: string[];
    };

export interface ContentVariantDraft {
  platform: PlatformId;
  body: string;
  optionsJson?: Record<string, unknown>;
}

export interface PersistContentVariantsResult {
  persisted: "cloud" | "local";
  count: number;
  variantIds?: Partial<Record<PlatformId, string>>;
}

export interface CreatePublishTargetsInput {
  contentItemId: string;
  platforms: PlatformId[];
  gatePassed: boolean;
  calendarEntryId?: string | null;
  scheduledFor?: string | null;
  variantIds?: Partial<Record<PlatformId, string>>;
}

export interface CreatePublishTargetsResult {
  created: number;
  missingPlatforms: PlatformId[];
  mode: "cloud" | "local";
}

export interface PersistPostMediaResult {
  persisted: "cloud" | "local";
  count: number;
}

const localVariantsStore = new Map<string, ContentVariantDraft[]>();
const localMediaStore = new Map<string, ComposerMediaItem[]>();

function localDraftKey(workspaceId: string, contentItemId: string): string {
  return `${workspaceId}:${contentItemId}`;
}

export function resetComposerMemoryStore(): void {
  localVariantsStore.clear();
  localMediaStore.clear();
}

registerSessionResetHook(resetComposerMemoryStore);

function isConnectionNotExpired(expiresAt: unknown): boolean {
  if (typeof expiresAt !== "string" || !expiresAt.trim()) return true;
  const ts = new Date(expiresAt).getTime();
  if (Number.isNaN(ts)) return true;
  return ts > Date.now();
}

function safeGetSupabaseClient() {
  try {
    return getSupabaseClient();
  } catch {
    return null;
  }
}

function isDemoMode(): boolean {
  return Boolean(useAppStore.getState().user?.demo) || import.meta.env?.VITE_DEMO_MODE === "true";
}

function deterministicAdapt(
  sourceBody: string,
  targetPlatform: PlatformId,
  maxChars: number,
  threadMode: "single" | "thread",
): string {
  if (!sourceBody.trim()) return "";
  if (threadMode === "single") {
    return flattenThreadBody(sourceBody);
  }
  const segments = splitTextIntoSegments(sourceBody, {
    platform: targetPlatform,
    maxChars,
  });
  return segments.join(THREAD_DELIMITER);
}

/**
 * Adapta o rascunho base para uma plataforma de destino via Edge Function
 * `ai-gateway` (`adapt_platform_variant`), com fallback determinístico offline
 * e propagação explícita de avisos para `unsupported_evidence` e `quota`.
 */
export async function adaptPlatformVariant(
  input: AdaptPlatformVariantInput,
): Promise<AdaptPlatformVariantResult> {
  if (!input.sourceBody.trim()) {
    return {
      text: "",
      source: "fallback",
      fallbackReason: "Texto base vazio.",
      errorCode: "offline",
    };
  }

  const variables: Record<string, string> = {
    sourceBody: input.sourceBody,
    targetPlatform: input.targetPlatform,
    maxChars: String(input.maxChars),
    threadMode: input.threadMode,
  };
  if (input.feedback?.trim()) {
    variables.feedback = input.feedback.trim();
  }

  const bridgeRes = await generateWithAiBridge({
    workspaceId: input.workspaceId,
    accessToken: input.accessToken ?? "",
    operation: "adapt_platform_variant",
    variables,
  });

  if (bridgeRes.status === "ok") {
    return {
      text: bridgeRes.text,
      source: "ai",
      model: bridgeRes.model,
      runId: bridgeRes.runId,
      promptVersion: bridgeRes.promptVersion,
      ...(bridgeRes.profileWarnings ? { profileWarnings: bridgeRes.profileWarnings } : {}),
    };
  }

  const fallbackText = deterministicAdapt(
    input.sourceBody,
    input.targetPlatform,
    input.maxChars,
    input.threadMode,
  );

  if (bridgeRes.status === "offline") {
    return {
      text: fallbackText,
      source: "fallback",
      fallbackReason:
        bridgeRes.reason === "no_token"
          ? "Sessão sem token de IA."
          : "Servidor de IA offline.",
      errorCode: "offline",
    };
  }

  if (bridgeRes.code === "unsupported_evidence") {
    const numbersText = bridgeRes.unsupportedNumbers?.length
      ? bridgeRes.unsupportedNumbers.join(", ")
      : "não especificados";
    const warning = `IA recusada por falta de evidência registada (${numbersText}). Aplicada adaptação local sem inventar números.`;
    return {
      text: fallbackText,
      source: "fallback",
      fallbackReason: warning,
      errorCode: "unsupported_evidence",
      warning,
      unsupportedNumbers: bridgeRes.unsupportedNumbers,
    };
  }

  if (bridgeRes.code === "quota") {
    const warning =
      "Quota mensal de IA esgotada. Aplicada adaptação local sem inventar números.";
    return {
      text: fallbackText,
      source: "fallback",
      fallbackReason: warning,
      errorCode: "quota",
      warning,
    };
  }

  return {
    text: fallbackText,
    source: "fallback",
    fallbackReason: bridgeRes.message || "Falha ao adaptar variante via IA.",
    errorCode: "error",
  };
}

/**
 * Persiste variantes de plataforma em `public.content_variants` quando há
 * sessão cloud real; em modo demo/offline devolve contagem local.
 */
export async function persistContentVariants(
  workspaceId: string,
  contentItemId: string,
  variants: ContentVariantDraft[],
  gateResultId?: string | null,
): Promise<PersistContentVariantsResult> {
  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();

  if (variants.length === 0) {
    return { persisted: cloudActive ? "cloud" : "local", count: 0 };
  }

  if (!supabase || !cloudActive) {
    localVariantsStore.set(
      localDraftKey(workspaceId, contentItemId),
      variants.map((v) => ({ ...v })),
    );
    return { persisted: "local", count: variants.length };
  }

  const now = new Date().toISOString();
  const rows = variants.map((variant) => ({
    workspace_id: workspaceId,
    content_item_id: contentItemId,
    platform: variant.platform,
    body: variant.body,
    options_json: variant.optionsJson ?? {},
    gate_result_id: gateResultId ?? null,
    updated_at: now,
  }));

  const upsertBuilder = supabase
    .from("content_variants")
    .upsert(rows, { onConflict: "content_item_id,platform" }) as unknown as Promise<{
    data?: Array<{ id?: string; platform?: string }> | null;
    error: { message: string } | null;
  }> & {
    select?: (columns: string) => Promise<{
      data?: Array<{ id?: string; platform?: string }> | null;
      error: { message: string } | null;
    }>;
  };

  const { data, error } =
    typeof upsertBuilder.select === "function"
      ? await upsertBuilder.select("id, platform")
      : await upsertBuilder;

  if (error) {
    throw new Error(`Erro ao guardar variantes: ${error.message}`);
  }

  const variantIds: Partial<Record<PlatformId, string>> = {};
  if (Array.isArray(data)) {
    for (const row of data) {
      if (row.id && row.platform) {
        variantIds[row.platform as PlatformId] = row.id;
      }
    }
  }

  return {
    persisted: "cloud",
    count: rows.length,
    ...(Object.keys(variantIds).length > 0 ? { variantIds } : {}),
  };
}

/**
 * Cria alvos de publicação em `public.publish_targets` após confirmação explícita
 * RF-05 e Content Gate aprovado. Recusa sempre que `!input.gatePassed`.
 */
export async function createPublishTargetsForDraft(
  workspaceId: string,
  input: CreatePublishTargetsInput,
): Promise<CreatePublishTargetsResult> {
  if (!input.gatePassed) {
    throw new Error(
      "RF-05: não é possível criar alvos de publicação sem confirmação explícita e Content Gate aprovado.",
    );
  }

  const platforms = Array.from(new Set(input.platforms));
  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();

  if (platforms.length === 0) {
    return {
      created: 0,
      missingPlatforms: [],
      mode: cloudActive ? "cloud" : "local",
    };
  }

  if (!supabase || !cloudActive) {
    const store = useAppStore.getState().store;
    const contentList = await store.listContent(workspaceId).catch(() => []);
    const matchedItem = contentList.find((c) => c.id === input.contentItemId);
    const now = new Date().toISOString();
    const status = input.scheduledFor ? "scheduled" : "pending";
    const localVariants = localVariantsStore.get(localDraftKey(workspaceId, input.contentItemId)) ?? [];

    const memoryTargets: PublishTargetRecord[] = platforms.map((platform) => {
      const variant = localVariants.find((v) => v.platform === platform);
      return {
        id: `${input.contentItemId}:${platform}`,
        workspaceId,
        contentItemId: input.contentItemId,
        calendarEntryId: input.calendarEntryId ?? null,
        connectionId: `local-${platform}`,
        variantId: input.variantIds?.[platform] ?? null,
        platform,
        transport: "direct",
        handle: null,
        displayName: platform,
        contentTopic: matchedItem?.topic ?? null,
        contentBody: variant?.body ?? matchedItem?.body ?? null,
        status,
        scheduledFor: input.scheduledFor ?? null,
        nextRetryAt: null,
        attemptCount: 0,
        remotePostId: null,
        remoteUrl: null,
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      };
    });

    seedMemoryPublishTargets(memoryTargets);

    return {
      created: platforms.length,
      missingPlatforms: [],
      mode: "local",
    };
  }

  const { data: connections, error: connError } = await supabase
    .from("integration_connections")
    .select("id, provider, status, expires_at")
    .eq("workspace_id", workspaceId)
    .eq("status", "connected")
    .in("provider", platforms);

  if (connError) {
    throw new Error(`Erro ao consultar ligações ativas: ${connError.message}`);
  }

  const connectedByPlatform = new Map<PlatformId, string[]>();
  for (const conn of connections ?? []) {
    const provider = conn.provider as PlatformId;
    if (!platforms.includes(provider) || typeof conn.id !== "string") continue;
    if (!isConnectionNotExpired((conn as { expires_at?: unknown }).expires_at)) continue;
    const list = connectedByPlatform.get(provider) ?? [];
    list.push(conn.id);
    connectedByPlatform.set(provider, list);
  }

  const missingPlatforms = platforms.filter((platform) => !connectedByPlatform.has(platform));
  const status = input.scheduledFor ? "scheduled" : "pending";

  const rows = platforms.flatMap((platform) => {
    const connectionIds = connectedByPlatform.get(platform) ?? [];
    const variantId = input.variantIds?.[platform] ?? null;
    return connectionIds.map((connectionId) => ({
      workspace_id: workspaceId,
      content_item_id: input.contentItemId,
      calendar_entry_id: input.calendarEntryId ?? null,
      connection_id: connectionId,
      variant_id: variantId,
      status,
      scheduled_for: input.scheduledFor ?? null,
    }));
  });

  if (rows.length === 0) {
    return {
      created: 0,
      missingPlatforms,
      mode: "cloud",
    };
  }

  const { error: upsertError } = await supabase.from("publish_targets").upsert(rows);
  if (upsertError) {
    throw new Error(`Erro ao criar alvos de publicação: ${upsertError.message}`);
  }

  return {
    created: rows.length,
    missingPlatforms,
    mode: "cloud",
  };
}

/**
 * Persiste metadados de anexos em `public.media_items` e `public.post_media`
 * (incluindo colunas R2 `storage_provider`, `storage_key`, `cover_storage_key`,
 * `alt_text`, `segment_index`, `video_meta_json`).
 */
export async function persistPostMedia(
  workspaceId: string,
  postId: string,
  items: ComposerMediaItem[],
): Promise<PersistPostMediaResult> {
  if (items.length === 0) {
    return { persisted: "local", count: 0 };
  }

  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();

  if (!supabase || !cloudActive) {
    localMediaStore.set(
      localDraftKey(workspaceId, postId),
      items.map((item) => ({ ...item })),
    );
    const store = useAppStore.getState().store;
    try {
      const createdIds: string[] = [];
      for (const item of items) {
        const media = await store.createMediaItem({
          workspaceId,
          kind: item.kind === "image" ? "post_image" : "other",
          mime: item.mime.slice(0, 100),
          originalName: item.name.slice(0, 300),
          size: Math.max(0, Math.round(item.size)),
        });
        createdIds.push(media.id);
      }
      if (createdIds.length > 0) {
        await store.setPostMedia(workspaceId, postId, createdIds);
      }
    } catch {
      // Em testes unitários sem workspace hidratada na store, localMediaStore preserva os anexos.
    }
    return { persisted: "local", count: items.length };
  }

  const now = new Date().toISOString();
  const mediaItemRows = items.map((item) => ({
    id: item.id,
    workspace_id: workspaceId,
    kind: item.kind === "image" ? "post_image" : "other",
    mime: item.mime.slice(0, 100),
    original_name: item.name.slice(0, 300),
    size: Math.max(0, Math.round(item.size)),
    local_path: `pending:${item.id}`,
    remote_url: (item.storageKey ?? item.url ?? null)?.slice(0, 1000) ?? null,
    updated_at: now,
  }));

  const { error: mediaError } = await supabase
    .from("media_items")
    .upsert(mediaItemRows, { onConflict: "id" });

  if (mediaError) {
    throw new Error(`Erro ao guardar registos de media: ${mediaError.message}`);
  }

  const postMediaTable = supabase.from("post_media") as unknown as {
    delete?: () => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
    upsert: (
      rows: unknown[],
      opts?: { onConflict?: string },
    ) => Promise<{ error: { message: string } | null }>;
  };

  if (typeof postMediaTable.delete === "function") {
    const { error: delError } = await postMediaTable.delete().eq("post_id", postId);
    if (delError) {
      throw new Error(`Erro ao atualizar anexos do post: ${delError.message}`);
    }
  }

  const postMediaRows = items.map((item, index) => ({
    workspace_id: workspaceId,
    post_id: postId,
    media_id: item.id,
    position: index,
    segment_index: Math.max(0, item.segmentIndex ?? 0),
    alt_text: item.altText.trim() ? item.altText.trim().slice(0, 4086) : null,
    width: item.width && item.width > 0 ? Math.round(item.width) : null,
    height: item.height && item.height > 0 ? Math.round(item.height) : null,
    storage_provider: item.storageProvider === "r2" ? "r2" : "supabase",
    storage_key: item.storageKey ?? null,
    cover_storage_key: item.coverStorageKey ?? null,
    video_meta_json:
      item.kind === "video"
        ? {
            durationMs:
              typeof item.durationSeconds === "number" && item.durationSeconds > 0
                ? Math.round(item.durationSeconds * 1000)
                : null,
            videoCodec: item.codec ?? null,
            audioCodec: item.hasAudio ? "aac" : null,
            faststart: item.fastStart ?? null,
          }
        : null,
    updated_at: now,
  }));

  const { error: pmError } = await postMediaTable.upsert(postMediaRows, {
    onConflict: "post_id,media_id",
  });

  if (pmError) {
    throw new Error(`Erro ao associar media ao post: ${pmError.message}`);
  }

  return {
    persisted: "cloud",
    count: postMediaRows.length,
  };
}

/**
 * Carrega variantes guardadas (cloud ou local) para restaurar rascunho ao abrir o Compositor.
 */
export async function loadContentVariants(
  workspaceId: string,
  contentItemId: string,
): Promise<ContentVariantDraft[]> {
  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();

  if (!supabase || !cloudActive) {
    return (localVariantsStore.get(localDraftKey(workspaceId, contentItemId)) ?? []).map((v) => ({
      ...v,
    }));
  }

  try {
    const { data, error } = await supabase
      .from("content_variants")
      .select("platform, body, options_json")
      .eq("workspace_id", workspaceId)
      .eq("content_item_id", contentItemId);
    if (error || !Array.isArray(data)) {
      return localVariantsStore.get(localDraftKey(workspaceId, contentItemId)) ?? [];
    }
    return data.map((row) => ({
      platform: row.platform as PlatformId,
      body: typeof row.body === "string" ? row.body : "",
      optionsJson:
        row.options_json && typeof row.options_json === "object"
          ? (row.options_json as Record<string, unknown>)
          : undefined,
    }));
  } catch {
    return localVariantsStore.get(localDraftKey(workspaceId, contentItemId)) ?? [];
  }
}

/**
 * Carrega anexos de media guardados (cloud ou local) para um rascunho existente.
 */
export async function loadPostMediaForComposer(
  workspaceId: string,
  postId: string,
): Promise<ComposerMediaItem[]> {
  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();

  if (!supabase || !cloudActive) {
    return (localMediaStore.get(localDraftKey(workspaceId, postId)) ?? []).map((m) => ({ ...m }));
  }

  try {
    const { data: pmRows, error } = await supabase
      .from("post_media")
      .select("media_id, position, segment_index, alt_text, width, height, storage_provider, storage_key, cover_storage_key, video_meta_json")
      .eq("workspace_id", workspaceId)
      .eq("post_id", postId)
      .order("position", { ascending: true });

    if (error || !Array.isArray(pmRows) || pmRows.length === 0) {
      return localMediaStore.get(localDraftKey(workspaceId, postId)) ?? [];
    }

    const mediaIds = pmRows.map((r) => String(r.media_id));
    const { data: mediaRows } = await supabase
      .from("media_items")
      .select("id, mime, original_name, size, remote_url")
      .in("id", mediaIds);
    const byId = new Map((mediaRows ?? []).map((m) => [String(m.id), m]));

    return pmRows.map((pm) => {
      const m = byId.get(String(pm.media_id));
      const mime = typeof m?.mime === "string" ? m.mime : "image/png";
      const isVideo = mime.startsWith("video/");
      const videoMeta =
        pm.video_meta_json && typeof pm.video_meta_json === "object"
          ? (pm.video_meta_json as Record<string, unknown>)
          : null;
      return {
        id: String(pm.media_id),
        name: typeof m?.original_name === "string" ? m.original_name : "Anexo",
        mime,
        size: typeof m?.size === "number" ? m.size : 0,
        altText: typeof pm.alt_text === "string" ? pm.alt_text : "",
        kind: isVideo ? "video" : "image",
        segmentIndex: typeof pm.segment_index === "number" ? pm.segment_index : 0,
        storageProvider: pm.storage_provider === "r2" ? "r2" : "supabase",
        storageKey: typeof pm.storage_key === "string" ? pm.storage_key : undefined,
        coverStorageKey: typeof pm.cover_storage_key === "string" ? pm.cover_storage_key : undefined,
        url: typeof m?.remote_url === "string" ? m.remote_url : undefined,
        width: typeof pm.width === "number" ? pm.width : undefined,
        height: typeof pm.height === "number" ? pm.height : undefined,
        durationSeconds:
          typeof videoMeta?.durationMs === "number" ? videoMeta.durationMs / 1000 : undefined,
        uploadStatus: pm.storage_key ? "uploaded" : undefined,
        uploadProgress: pm.storage_key ? 100 : undefined,
      };
    });
  } catch {
    return localMediaStore.get(localDraftKey(workspaceId, postId)) ?? [];
  }
}

/**
 * Devolve os canais com conta OAuth válida (sem expiração) em modo cloud;
 * em modo demo devolve `null` para não bloquear simulação local.
 */
export async function listActiveConnectedPlatforms(
  workspaceId: string,
  accessToken?: string,
): Promise<PlatformId[] | null> {
  const supabase = safeGetSupabaseClient();
  const cloudActive = Boolean(supabase) && !isDemoMode();
  if (!supabase || !cloudActive) {
    return null;
  }

  const active = new Set<PlatformId>();

  if (isDeliveryWorkerConfigured()) {
    try {
      const live = await listLiveConnections(workspaceId, accessToken ? { accessToken } : undefined);
      for (const c of live) {
        if (c.status === "connected" && isConnectionNotExpired(c.expiresAt)) {
          active.add(c.provider);
        }
      }
    } catch {
      // fallback abaixo
    }
  }

  try {
    const channelConns = await listChannelConnections(workspaceId);
    for (const c of channelConns) {
      if (c.status === "connected" && isConnectionNotExpired(c.expiresAt)) {
        active.add(c.provider);
      }
    }
  } catch {
    // ignore
  }

  try {
    const { data } = await supabase
      .from("integration_connections")
      .select("provider, status, expires_at")
      .eq("workspace_id", workspaceId)
      .eq("status", "connected");
    if (Array.isArray(data)) {
      for (const row of data) {
        if (isConnectionNotExpired((row as { expires_at?: unknown }).expires_at)) {
          active.add(row.provider as PlatformId);
        }
      }
    }
  } catch {
    // ignore
  }

  return Array.from(active);
}
