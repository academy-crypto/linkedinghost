declare namespace Deno {
  export const env: {
    get(key: string): string | undefined;
    toObject(): Record<string, string>;
  };
  export function serve(handler: (req: Request) => Promise<Response> | Response): void;
}

declare module "jsr:@supabase/supabase-js@2" {
  export function createClient(
    supabaseUrl: string,
    supabaseKey?: string,
    options?: any
  ): any;
  export type SupabaseClient<T = any, S = any, Schema = any> = any;
  export type User = any;
  export type Session = any;
  export type AuthError = any;
}

declare module "jsr:@ghost/ai-gateway" {
  export const buildMessages: typeof import("../../packages/ai-gateway/dist/index.d.ts").buildMessages;
  export const promptFor: typeof import("../../packages/ai-gateway/dist/index.d.ts").promptFor;
  export const listPromptVersions: typeof import("../../packages/ai-gateway/dist/index.d.ts").listPromptVersions;
  export const PROMPT_VERSION: typeof import("../../packages/ai-gateway/dist/index.d.ts").PROMPT_VERSION;
  export type AiOperation = import("@ghost/domain").AiOperation;
}

declare module "@ghost/ai-gateway" {
  export const buildMessages: typeof import("../../packages/ai-gateway/dist/index.d.ts").buildMessages;
  export const promptFor: typeof import("../../packages/ai-gateway/dist/index.d.ts").promptFor;
  export const listPromptVersions: typeof import("../../packages/ai-gateway/dist/index.d.ts").listPromptVersions;
  export const PROMPT_VERSION: typeof import("../../packages/ai-gateway/dist/index.d.ts").PROMPT_VERSION;
  export type AiOperation = import("@ghost/domain").AiOperation;
}

declare module "jsr:@ghost/linkedin" {
  export const createPost: typeof import("../../packages/linkedin/dist/index.d.ts").createPost;
  export const getMe: typeof import("../../packages/linkedin/dist/index.d.ts").getMe;
  export const normalizeAuthorUrn: typeof import("../../packages/linkedin/dist/index.d.ts").normalizeAuthorUrn;
  export const isTokenExpired: typeof import("../../packages/linkedin/dist/index.d.ts").isTokenExpired;
  export const TokenExpiredError: typeof import("../../packages/linkedin/dist/index.d.ts").TokenExpiredError;
  export type LinkedInConfig = import("../../packages/linkedin/dist/index.d.ts").LinkedInConfig;
  export type CreatePostInput = import("../../packages/linkedin/dist/index.d.ts").CreatePostInput;
  export type LinkedInUser = import("../../packages/linkedin/dist/index.d.ts").LinkedInUser;
}

declare module "@ghost/linkedin" {
  export const createPost: typeof import("../../packages/linkedin/dist/index.d.ts").createPost;
  export const getMe: typeof import("../../packages/linkedin/dist/index.d.ts").getMe;
  export const normalizeAuthorUrn: typeof import("../../packages/linkedin/dist/index.d.ts").normalizeAuthorUrn;
  export const isTokenExpired: typeof import("../../packages/linkedin/dist/index.d.ts").isTokenExpired;
  export const TokenExpiredError: typeof import("../../packages/linkedin/dist/index.d.ts").TokenExpiredError;
  export type LinkedInConfig = import("../../packages/linkedin/dist/index.d.ts").LinkedInConfig;
  export type CreatePostInput = import("../../packages/linkedin/dist/index.d.ts").CreatePostInput;
  export type LinkedInUser = import("../../packages/linkedin/dist/index.d.ts").LinkedInUser;
}
