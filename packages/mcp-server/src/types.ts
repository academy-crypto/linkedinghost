/**
 * Derived in part from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

export const MCP_SCOPES = [
  "read",
  "draft:write",
  "schedule:write",
  "publish:approved",
] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export type McpPlatform = "linkedin" | "x" | "threads" | "bluesky" | "mastodon";

export interface McpAuthContext {
  workspaceId: string;
  actorUserId: string | null;
  scopes: readonly McpScope[];
}

export interface McpConnectionSummary {
  id: string;
  platform: string;
  handle: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  status?: string;
}

export interface McpConnection {
  id: string;
  workspaceId: string;
  platform: string;
  displayName: string | null;
  handle: string | null;
  avatarUrl: string | null;
  instanceUrl: string | null;
  status: string;
  metaJson: Record<string, unknown>;
  createdAt: string;
}

export interface McpVariant {
  id: string;
  workspaceId?: string;
  draftId: string;
  platform: string;
  body: string | null;
  optionsJson: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface McpMedia {
  id: string;
  draftId: string;
  storageKey: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  sortOrder: number;
  segmentIndex: number;
  createdAt: string;
}

export interface McpTarget {
  id: string;
  workspaceId?: string;
  draftId: string;
  connectionId: string;
  variantId: string | null;
  status: string;
  scheduledFor: string | null;
  remotePostId: string | null;
  remoteUrl: string | null;
  errorMessage: string | null;
  attemptCount: number;
  jobId: string | null;
  createdAt: string;
  updatedAt: string;
  connection?: McpConnectionSummary;
}

export interface McpDraft {
  id: string;
  workspaceId: string;
  userId: string;
  title: string | null;
  baseBody: string;
  selectedConnectionIds: string[] | null;
  status: string;
  gateStatus?: "approved" | "failed" | "pending" | null;
  createdAt: string;
  updatedAt: string;
  variants: McpVariant[];
  media: McpMedia[];
  targets: McpTarget[];
}

export interface McpQueueDraft {
  id: string;
  title: string | null;
  baseBody: string;
  status: string;
  media: McpMedia[];
}

export interface McpQueueTarget {
  id: string;
  workspaceId?: string;
  status: string;
  scheduledFor: string | null;
  updatedAt: string;
  remoteUrl: string | null;
  errorMessage: string | null;
  draft: McpQueueDraft;
  connection: {
    id: string;
    platform: string;
    handle: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    status: string;
  };
}

export interface McpPublishTargetResult {
  targetId: string;
  connectionId: string;
  platform: string;
  handle: string | null;
  displayName: string | null;
  status: string;
  permalink: string | null;
  error: string | null;
  skipped: boolean;
  inFlight?: boolean;
  deferred?: boolean;
}

export interface McpVariantOptions {
  visibility?: "public" | "unlisted" | "private" | "direct";
  spoilerText?: string;
  langs?: string[];
  poll?: {
    options: string[];
    expiresIn: number;
    multiple?: boolean;
    hideTotals?: boolean;
  } | null;
  threadSegments?: string[];
}

export interface McpCreateDraftInput {
  title?: string | null;
  baseBody?: string;
  selectedConnectionIds?: string[] | null;
}

export interface McpUpdateDraftInput {
  title?: string | null;
  baseBody?: string;
  selectedConnectionIds?: string[] | null;
}

export interface McpSetDraftVariantInput {
  platform: McpPlatform;
  body?: string | null;
  options?: McpVariantOptions;
}

export interface McpValidatePostInput {
  text: string;
  platform?: McpPlatform;
  maxCharacters?: number;
}

export interface McpValidationCheck {
  ok: boolean;
  length: number;
  max: number;
  message?: string;
}

export interface McpValidatePostResult {
  graphemes: number;
  mastodonLength: number;
  bluesky: McpValidationCheck;
  mastodon: McpValidationCheck;
  linkedin: McpValidationCheck;
  threads: McpValidationCheck;
  x: McpValidationCheck;
  issues: Array<{ field?: string; message: string; code?: string }>;
}

export interface McpBackendPort {
  listConnections(ctx: McpAuthContext): Promise<{
    connections: McpConnection[];
    configured: Record<string, boolean>;
    appUrl: string;
  }>;
  listDrafts(
    ctx: McpAuthContext,
    limit: number,
  ): Promise<{ drafts: McpDraft[]; hasMore: boolean }>;
  getDraft(ctx: McpAuthContext, draftId: string): Promise<{ draft: McpDraft } | null>;
  createDraft(ctx: McpAuthContext, input: McpCreateDraftInput): Promise<{ draft: McpDraft }>;
  updateDraft(
    ctx: McpAuthContext,
    draftId: string,
    patch: McpUpdateDraftInput,
  ): Promise<{ ok: true }>;
  duplicateDraft(ctx: McpAuthContext, draftId: string): Promise<{ draft: McpDraft }>;
  deleteDraft(ctx: McpAuthContext, draftId: string): Promise<{ ok: true }>;
  setDraftVariant(
    ctx: McpAuthContext,
    draftId: string,
    input: McpSetDraftVariantInput,
  ): Promise<{ variant: McpVariant }>;
  deleteDraftVariant(
    ctx: McpAuthContext,
    draftId: string,
    platform: McpPlatform,
  ): Promise<{ ok: true }>;
  validatePost?(input: McpValidatePostInput): Promise<McpValidatePostResult> | McpValidatePostResult;
  publishDraft(
    ctx: McpAuthContext,
    draftId: string,
    input: { connectionIds: string[] },
  ): Promise<{
    results: McpPublishTargetResult[];
    stopped?: boolean;
    stoppedError?: string;
    draft: McpDraft | null;
  }>;
  scheduleDraft(
    ctx: McpAuthContext,
    draftId: string,
    input: { connectionIds: string[]; runAt: string; cancelOthers?: boolean },
  ): Promise<{
    targets: McpTarget[];
    scheduledFor: string;
    cancelled?: string[];
  }>;
  listQueue(
    ctx: McpAuthContext,
    limit: number,
  ): Promise<{ targets: McpQueueTarget[]; hasMore: boolean }>;
  getTarget?(ctx: McpAuthContext, targetId: string): Promise<{ target: McpTarget } | null>;
  cancelDelivery(ctx: McpAuthContext, targetId: string): Promise<{ target: McpTarget }>;
  retryDelivery(
    ctx: McpAuthContext,
    targetId: string,
  ): Promise<{
    status: string;
    remotePostId?: string;
    error?: string;
    skipped?: boolean;
  }>;
  rescheduleDelivery(
    ctx: McpAuthContext,
    targetId: string,
    input: { runAt: string },
  ): Promise<{ ok: true; scheduledFor: string }>;
}

export class McpOperationError extends Error {
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = "McpOperationError";
    this.status = status;
    this.details = details;
  }
}
