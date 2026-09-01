import { validateWriting, type WritingViolation, type WritingOutputType } from "@ghost/domain";
import type { AiOperation, AiRun, Workspace } from "@ghost/domain";
import type { AiGateway, AiGatewayResult } from "./gateway.js";

/**
 * Geração com validação determinística (RF-1.2) — orquestra o loop de
 * regeneração no `ai-gateway` (a lógica pura vive em `@ghost/domain`):
 *
 * 1. Corre `gateway.run(...)` (quota antes do primeiro token, AiRun
 *    idempotente, prompt versionado — invariantes do gateway).
 * 2. Chama `validateWriting(text, outputType)` sobre o output.
 * 3. Se houver violações BLOQUEANTES e restarem tentativas, volta a correr
 *    com `variables.feedback` = descrição das violações (uma string) e
 *    decrementa as tentativas restantes.
 * 4. Devolve sempre o resultado final (mesmo se as violações persistirem):
 *    texto, run, promptVersion, violações finais e número de iterações.
 *
 * Cada chamada a `gateway.run` passa pela quota normal — as regenerações
 * contam como chamadas completas (RF-1.2). Com MockProvider o output é
 * determinístico, pelo que o loop é observável nos testes.
 *
 * Idempotência: quando o caller fornece `idempotencyKey`, cada iteração usa
 * uma chave distinta (`<key>-<n>`), porque cada regeneração é um AiRun novo
 * (prompt diferente — com feedback). Sem sufixo, a store idempotente
 * devolveria o run da 1ª iteração para todas as restantes.
 */

export interface GenerateWithValidationInput {
  operation: AiOperation;
  variables: Record<string, string>;
  idempotencyKey?: string;
}

export interface GenerateWithValidationResult {
  text: string;
  run: AiRun;
  promptVersion: string;
  violations: WritingViolation[];
  /** Número de iterações (chamadas ao gateway) efetivamente executadas. */
  iterations: number;
}

export async function generateWithValidation(
  gateway: AiGateway,
  workspace: Workspace,
  input: GenerateWithValidationInput,
  outputType: WritingOutputType,
  maxAttempts = 2,
): Promise<GenerateWithValidationResult> {
  let variables = { ...input.variables };
  let iterations = 0;
  let last: AiGatewayResult | null = null;

  while (iterations < maxAttempts) {
    iterations++;
    // Cada iteração usa uma idempotencyKey distinta (ver doc do módulo).
    const idempotencyKey =
      input.idempotencyKey === undefined
        ? undefined
        : `${input.idempotencyKey}-${iterations}`;

    const result = await gateway.run(workspace, {
      operation: input.operation,
      variables,
      idempotencyKey,
    });
    last = result;

    const violations = validateWriting(result.text, outputType);
    const blocking = violations.filter((v) => v.blocking);

    // Sem violações bloqueantes → pronto; devolve o resultado desta iteração.
    if (blocking.length === 0) {
      return {
        text: result.text,
        run: result.run,
        promptVersion: result.promptVersion,
        violations,
        iterations,
      };
    }

    // Violações bloqueantes: se ainda houver tentativas, injeta feedback e
    // regenera; senão, devolve o texto com as violações finais.
    if (iterations < maxAttempts) {
      variables = {
        ...variables,
        feedback: blocking
          .map((v) => `${v.message} (posição ${v.position})`)
          .join(" "),
      };
    }
  }

  const final = last!;
  return {
    text: final.text,
    run: final.run,
    promptVersion: final.promptVersion,
    violations: validateWriting(final.text, outputType),
    iterations,
  };
}