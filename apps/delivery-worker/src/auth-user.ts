/**
 * Workspace user authentication (Supabase JWT + workspace_members) and CORS helpers
 * for delivery-worker HTTP API routes.
 */

import type { MediaUploadEnv } from "./media-uploads.js";

export class HttpAuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    status: number,
    message: string,
    code = status === 401 ? "unauthorized" : status === 403 ? "forbidden" : "auth_error",
  ) {
    super(message);
    this.name = "HttpAuthError";
    this.status = status;
    this.code = code;
  }
}

export function isHttpAuthError(err: unknown): err is HttpAuthError {
  return (
    err instanceof HttpAuthError ||
    (typeof err === "object" &&
      err !== null &&
      "status" in err &&
      typeof (err as { status: unknown }).status === "number")
  );
}

export interface CorsEnv {
  CORS_ALLOWED_ORIGINS?: string;
  PUBLIC_APP_URL?: string;
  PUBLIC_BASE_URL?: string;
}

export interface AuthenticatedWorkspaceUser {
  userId: string;
  workspaceId: string;
  role?: string;
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("Authorization") ?? "";
  if (!auth.toLowerCase().startsWith("bearer ")) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function corsHeadersForRequest(request: Request, env?: CorsEnv): Record<string, string> {
  const origin = request.headers.get("Origin")?.trim() ?? "";
  const allowedRaw = env?.CORS_ALLOWED_ORIGINS?.trim() ?? "";

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  };

  if (allowedRaw) {
    const allowed = allowedRaw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (allowed.includes("*")) {
      headers["Access-Control-Allow-Origin"] = "*";
    } else if (origin && allowed.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Vary"] = "Origin";
    } else {
      headers["Vary"] = "Origin";
    }
    return headers;
  }

  headers["Access-Control-Allow-Origin"] = origin || "*";
  if (origin) {
    headers["Vary"] = "Origin";
  }
  return headers;
}

export function withCors(response: Response, request: Request, env?: CorsEnv): Response {
  const cors = corsHeadersForRequest(request, env);
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function handleCorsPreflight(request: Request, env?: CorsEnv): Response {
  return new Response(null, {
    status: 204,
    headers: corsHeadersForRequest(request, env),
  });
}

async function resolveRequestedWorkspaceId(
  request: Request,
  explicitWorkspaceId?: string | null,
): Promise<string | null> {
  const explicit = explicitWorkspaceId?.trim();
  if (explicit) return explicit;

  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("workspaceId")?.trim();
  if (fromQuery) return fromQuery;

  const fromHeader = request.headers.get("X-Workspace-Id")?.trim();
  if (fromHeader) return fromHeader;

  if (
    explicitWorkspaceId === undefined &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    (request.headers.get("Content-Type") ?? "").toLowerCase().includes("application/json")
  ) {
    try {
      const cloned = request.clone();
      const body = (await cloned.json()) as { workspaceId?: unknown } | null;
      if (body && typeof body.workspaceId === "string" && body.workspaceId.trim()) {
        return body.workspaceId.trim();
      }
    } catch {
      // Ignore malformed JSON here; route handler will validate payload.
    }
  }

  return null;
}

export async function authenticateWorkspaceUser(
  request: Request,
  env: MediaUploadEnv & { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string },
  explicitWorkspaceId?: string | null,
): Promise<AuthenticatedWorkspaceUser> {
  const jwt = extractBearerToken(request);
  if (!jwt) {
    throw new HttpAuthError(401, "Missing or invalid Authorization bearer token");
  }

  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new HttpAuthError(500, "Supabase auth is not configured", "server_misconfigured");
  }

  const fetchImpl = env.fetchImpl ?? fetch;

  let userRes: Response;
  try {
    userRes = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${jwt}`,
        Accept: "application/json",
      },
    });
  } catch {
    throw new HttpAuthError(401, "Failed to validate user session");
  }

  if (!userRes.ok) {
    throw new HttpAuthError(401, "Invalid or expired session token");
  }

  const userPayload = (await userRes.json().catch(() => null)) as { id?: unknown } | null;
  const userId = typeof userPayload?.id === "string" ? userPayload.id.trim() : "";
  if (!userId) {
    throw new HttpAuthError(401, "Invalid user session payload");
  }

  const requestedWorkspaceId = await resolveRequestedWorkspaceId(request, explicitWorkspaceId);
  const memberHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: "application/json",
  };

  if (requestedWorkspaceId) {
    const memberUrl =
      `${supabaseUrl}/rest/v1/workspace_members` +
      `?user_id=eq.${encodeURIComponent(userId)}` +
      `&workspace_id=eq.${encodeURIComponent(requestedWorkspaceId)}` +
      `&select=workspace_id,role&limit=1`;

    const memberRes = await fetchImpl(memberUrl, { method: "GET", headers: memberHeaders });
    if (!memberRes.ok) {
      if (memberRes.status === 400) {
        throw new HttpAuthError(403, "Invalid or inaccessible workspace");
      }
      throw new HttpAuthError(500, "Failed to verify workspace membership", "membership_check_failed");
    }

    const rows = (await memberRes.json().catch(() => [])) as Array<{
      workspace_id?: string;
      role?: string;
    }>;
    const match = rows[0];
    if (!match?.workspace_id) {
      throw new HttpAuthError(403, "User is not an active member of the requested workspace");
    }

    return {
      userId,
      workspaceId: match.workspace_id,
      role: match.role,
    };
  }

  const firstMemberUrl =
    `${supabaseUrl}/rest/v1/workspace_members` +
    `?user_id=eq.${encodeURIComponent(userId)}` +
    `&select=workspace_id,role&order=created_at.asc&limit=1`;

  const firstRes = await fetchImpl(firstMemberUrl, { method: "GET", headers: memberHeaders });
  if (!firstRes.ok) {
    throw new HttpAuthError(500, "Failed to resolve workspace membership", "membership_check_failed");
  }

  const rows = (await firstRes.json().catch(() => [])) as Array<{
    workspace_id?: string;
    role?: string;
  }>;
  const first = rows[0];
  if (!first?.workspace_id) {
    throw new HttpAuthError(403, "User has no active workspace membership");
  }

  return {
    userId,
    workspaceId: first.workspace_id,
    role: first.role,
  };
}

export function isWorkspaceAdminRole(role: string | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function requireWorkspaceAdmin(
  auth: AuthenticatedWorkspaceUser,
): AuthenticatedWorkspaceUser {
  if (!isWorkspaceAdminRole(auth.role)) {
    throw new HttpAuthError(
      403,
      "Only workspace owners or admins can manage channel connections",
    );
  }
  return auth;
}

export async function authenticateWorkspaceAdmin(
  request: Request,
  env: MediaUploadEnv & { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string },
  explicitWorkspaceId?: string | null,
): Promise<AuthenticatedWorkspaceUser> {
  const auth = await authenticateWorkspaceUser(request, env, explicitWorkspaceId);
  return requireWorkspaceAdmin(auth);
}
