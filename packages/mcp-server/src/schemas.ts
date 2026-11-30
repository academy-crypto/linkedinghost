/**
 * Derived from CogSend (MIT License)
 * Copyright (c) 2026 DeepakNess
 */

import { z } from "zod";

export const idSchema = z.string().min(1).max(128);
export const boundedLimitSchema = z.number().int().min(1).max(100).default(50);
export const platformSchema = z.enum(["mastodon", "bluesky", "linkedin", "threads", "x"]);
export const runAtSchema = z.string().min(1).max(64);
export const connectionIdsSchema = z.array(idSchema).min(1).max(10);
export const confirmedTrueSchema = z.literal(true, {
  errorMap: () => ({ message: "Explicit confirmation (confirmed: true) is required (RF-05)" }),
});

export const draftFieldsSchema = {
  title: z.string().max(200).nullable().optional(),
  baseBody: z.string().max(100_000).optional(),
  selectedConnectionIds: z.array(idSchema).max(10).nullable().optional(),
};

export const variantOptionsSchema = z
  .object({
    visibility: z.enum(["public", "unlisted", "private", "direct"]).optional(),
    spoilerText: z.string().max(100_000).optional(),
    langs: z.array(z.string().max(100)).max(100).optional(),
    poll: z
      .object({
        options: z.array(z.string().max(50)).min(2).max(4),
        expiresIn: z.number().int().min(300).max(604_800),
        multiple: z.boolean().optional(),
        hideTotals: z.boolean().optional(),
      })
      .nullable()
      .optional(),
    threadSegments: z.array(z.string().max(100_000)).max(100).optional(),
  })
  .strict()
  .optional();

export const mcpInputSchemas = {
  list_connections: z.object({}).strict(),
  list_drafts: z.object({ limit: boundedLimitSchema }).strict(),
  get_draft: z.object({ draftId: idSchema }).strict(),
  create_draft: z.object(draftFieldsSchema).strict(),
  update_draft: z.object({ draftId: idSchema, ...draftFieldsSchema }).strict(),
  duplicate_draft: z.object({ draftId: idSchema }).strict(),
  delete_draft: z.object({ draftId: idSchema }).strict(),
  set_draft_variant: z
    .object({
      draftId: idSchema,
      platform: platformSchema,
      body: z.string().max(100_000).nullable().optional(),
      options: variantOptionsSchema,
    })
    .strict(),
  delete_draft_variant: z.object({ draftId: idSchema, platform: platformSchema }).strict(),
  validate_post: z
    .object({
      text: z.string().max(200_000),
      platform: platformSchema.optional(),
      maxCharacters: z.number().int().min(1).max(100_000).optional(),
    })
    .strict(),
  publish_draft: z
    .object({
      draftId: idSchema,
      connectionIds: connectionIdsSchema,
      confirmed: confirmedTrueSchema,
    })
    .strict(),
  schedule_draft: z
    .object({
      draftId: idSchema,
      connectionIds: connectionIdsSchema,
      runAt: runAtSchema,
      cancelOthers: z.boolean().optional(),
      confirmed: confirmedTrueSchema,
    })
    .strict(),
  list_queue: z.object({ limit: boundedLimitSchema }).strict(),
  cancel_delivery: z.object({ targetId: idSchema }).strict(),
  retry_delivery: z.object({ targetId: idSchema, confirmed: confirmedTrueSchema }).strict(),
  reschedule_delivery: z.object({ targetId: idSchema, runAt: runAtSchema }).strict(),
} as const;

export const toolAnnotations = {
  read: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  create: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  update: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  delete: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  publish: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
} as const;

export type JsonSchema = Record<string, unknown>;

/** Minimal Web-Standards Zod-to-JSON-Schema converter for MCP tool metadata. */
export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchema {
  if (schema instanceof z.ZodOptional) {
    return zodToJsonSchema(schema.unwrap());
  }
  if (schema instanceof z.ZodDefault) {
    return {
      ...zodToJsonSchema(schema._def.innerType),
      default: schema._def.defaultValue(),
    };
  }
  if (schema instanceof z.ZodNullable) {
    const inner = zodToJsonSchema(schema.unwrap());
    return { anyOf: [inner, { type: "null" }] };
  }
  if (schema instanceof z.ZodString) {
    const out: JsonSchema = { type: "string" };
    for (const check of schema._def.checks) {
      if (check.kind === "min") out.minLength = check.value;
      if (check.kind === "max") out.maxLength = check.value;
    }
    return out;
  }
  if (schema instanceof z.ZodNumber) {
    const isInt = schema._def.checks.some((c) => c.kind === "int");
    const out: JsonSchema = { type: isInt ? "integer" : "number" };
    for (const check of schema._def.checks) {
      if (check.kind === "min") out.minimum = check.value;
      if (check.kind === "max") out.maximum = check.value;
    }
    return out;
  }
  if (schema instanceof z.ZodBoolean) {
    return { type: "boolean" };
  }
  if (schema instanceof z.ZodEnum) {
    return { type: "string", enum: [...schema._def.values] };
  }
  if (schema instanceof z.ZodLiteral) {
    return { const: schema._def.value };
  }
  if (schema instanceof z.ZodArray) {
    const out: JsonSchema = {
      type: "array",
      items: zodToJsonSchema(schema._def.type),
    };
    if (schema._def.minLength !== null) out.minItems = schema._def.minLength.value;
    if (schema._def.maxLength !== null) out.maxItems = schema._def.maxLength.value;
    return out;
  }
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, z.ZodTypeAny>;
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const [key, field] of Object.entries(shape)) {
      properties[key] = zodToJsonSchema(field);
      if (!(field instanceof z.ZodOptional) && !(field instanceof z.ZodDefault)) {
        required.push(key);
      }
    }
    const out: JsonSchema = {
      type: "object",
      properties,
      ...(required.length ? { required } : {}),
    };
    if (schema._def.unknownKeys === "strict") {
      out.additionalProperties = false;
    }
    return out;
  }
  return {};
}
