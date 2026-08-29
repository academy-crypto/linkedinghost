import type { AiRun, AiOperation, AiRunStatus } from "@ghost/domain";

/**
 * Registo persistido de execuções de IA (AiRun) com idempotência.
 * A guarda de idempotência vive numa base de dados (nunca só em memória —
 * PLR secção 4). A implementação concreta é injetada (BD local/Supabase).
 */

export interface AiRunStore {
  /** Cria ou devolve o run existente para a mesma idempotencyKey. */
  createRun(run: AiRun): Promise<AiRun>;
  findByKey(workspaceId: string, idempotencyKey: string): Promise<AiRun | null>;
  updateStatus(id: string, status: AiRunStatus, completedAt: string | null, error?: string | null): Promise<void>;
}

export interface NewAiRun {
  workspaceId: string;
  operation: AiOperation;
  model: string;
  promptVersion: string;
  idempotencyKey?: string;
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * Cria um AiRun de forma idempotente: se já existir um run com a mesma chave
 * (por conta+operação), devolve-o em vez de duplicar.
 */
export async function createRunIdempotent(store: AiRunStore, input: NewAiRun): Promise<AiRun> {
  if (input.idempotencyKey) {
    const existing = await store.findByKey(input.workspaceId, input.idempotencyKey);
    if (existing) return existing;
  }

  const now = new Date().toISOString();
  const run: AiRun = {
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    operation: input.operation,
    model: input.model,
    promptVersion: input.promptVersion,
    inputTokens: input.inputTokens ?? 0,
    outputTokens: input.outputTokens ?? 0,
    status: "queued",
    error: null,
    idempotencyKey: input.idempotencyKey ?? null,
    startedAt: now,
    completedAt: null,
    createdAt: now,
  };
  return store.createRun(run);
}
