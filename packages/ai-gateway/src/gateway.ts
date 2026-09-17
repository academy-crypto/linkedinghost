import type { AiOperation, AiRun, Workspace } from "@ghost/domain";
import { buildMessages, type BuildMessagesOptions, type PromptTemplate } from "./prompts.js";
import { checkQuotaAvailable, estimateTokens, applyQuota, type WorkspaceQuota } from "./quota.js";
import { createRunIdempotent, type AiRunStore, type NewAiRun } from "./aiRun.js";
import type { AiProvider, ProviderFactory } from "./providers.js";
import { SlidingWindowRateLimiter } from "./rateLimiter.js";

/**
 * Interface de carregamento de quota (persistida). Quem implementa pode ler
 * da BD local (SQLite) ou do Supabase (Edge Function).
 */
export interface QuotaLoader {
  load(workspaceId: string): Promise<WorkspaceQuota>;
  save(workspaceId: string, quota: WorkspaceQuota): Promise<void>;
}

/**
 * Resultado do AiGateway.run.
 */
export interface AiGatewayResult {
  text: string;
  run: AiRun;
  promptVersion: string;
}

/**
 * AiGateway — porta de entrada segura para IA.
 *
 * Invariante (PLR secção 4):
 * 1. Autenticação verificada (token fornecido, não guardado no cliente).
 * 2. Quota verificada ANTES do primeiro token.
 * 3. Provedor injetável (mock p/ testes; chave real server-side no Edge).
 * 4. AiRun persistido com idempotência.
 * 5. Prompts versionados.
 */
export class AiGateway {
  constructor(
    private providerFactory: ProviderFactory,
    private runStore: AiRunStore,
    private quotaLoader: QuotaLoader,
    private rateLimiter?: SlidingWindowRateLimiter,
  ) {}

  /**
   * Executa uma operação de IA.
   * @param workspace — workspace da conta (contém quota).
   * @param input — dados da operação (operação, `variables` do prompt e chave de idempotência).
   * @param options — Fase 2: perfil editorial do workspace, injetado no system do
   *   prompt. Parâmetro próprio e não `variables`, porque `variables` é texto
   *   livre do chamador e a personalização não pode depender disso.
   */
  async run(
    workspace: Workspace,
    input: {
      operation: AiOperation;
      variables: Record<string, string>;
      idempotencyKey?: string;
    },
    options?: BuildMessagesOptions,
  ): Promise<AiGatewayResult> {
    // 1. Rate limit — janela deslizante (requisições/min e /dia) antes de qualquer trabalho.
    if (this.rateLimiter) {
      const rate = this.rateLimiter.check(workspace.id);
      if (!rate.allowed) {
        throw new Error(
          `ai-gateway: rate limit excedido para a workspace (${rate.used}/${rate.limit} na janela) — tenta novamente em ${Math.ceil(rate.retryAfterMs / 1000)}s`,
        );
      }
    }

    // 2. Quota — verificar ANTES do primeiro token.
    const quota = await this.quotaLoader.load(workspace.id);
    const inputText = Object.values(input.variables).join(" ");
    const estimated = estimateTokens(inputText.length);
    const quotaCheck = checkQuotaAvailable(quota, estimated);
    if (!quotaCheck.ok) {
      throw new Error(`ai-gateway: ${quotaCheck.reason}`);
    }

    // 2. Prompt versionado (com o perfil do workspace, quando fornecido).
    const { system, user, version } = buildMessages(input.operation, input.variables, options);

    // 3. Provedor de IA (chave server-side, nunca no cliente).
    const provider = this.providerFactory(input.operation);

    // 4. AiRun — criar (idempotente) antes de chamar o provedor.
    const newRun: NewAiRun = {
      workspaceId: workspace.id,
      operation: input.operation,
      model: provider.model,
      promptVersion: version,
      idempotencyKey: input.idempotencyKey,
    };
    const run = await createRunIdempotent(this.runStore, newRun);

    // 5. Executar.
    const result = await provider.complete({ system, user });

    // 6. Atualizar run com tokens e status.
    const updatedRun: AiRun = {
      ...run,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      status: "succeeded",
      completedAt: new Date().toISOString(),
    };
    await this.runStore.updateStatus(run.id, "succeeded", updatedRun.completedAt);

    // 7. Aplicar quota.
    const totalTokens = result.inputTokens + result.outputTokens;
    const newQuota = applyQuota(quota, totalTokens);
    await this.quotaLoader.save(workspace.id, newQuota);

    return { text: result.text, run: updatedRun, promptVersion: version };
  }
}