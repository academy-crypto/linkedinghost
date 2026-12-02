export * from "./prompts.ts";
export * from "./profileContext.ts";
export * from "./models.ts";

// `./evidenceGate.ts` fica FORA desta entrada de propósito: a Edge Function
// importa-o por caminho direto e não há razão para o impor a quem consome os
// prompts (a deteção de números não é precisa para montar mensagens).
//
// `AiOperation` continua a ser um import de TIPO: é apagado na transpilação e
// nunca é resolvido pelo Deno em runtime, que é o que torna este especificador
// nu seguro (ver o cabeçalho de ./profileContext.ts).
export type { AiOperation } from "@ghost/domain";
