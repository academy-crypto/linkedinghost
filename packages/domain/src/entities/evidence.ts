import { z } from "zod";

/**
 * Referência de evidência tal como entra no prompt: o mínimo verificável, sem
 * ids nem timestamps. É a forma que uma linha do banco de evidências assume
 * quando é injetada no motor — e contra a qual o gate compara números citados.
 */
export const EvidenceRefSchema = z.object({
  claim: z.string().min(1).max(500),
  /** O número citável ("+35%", "3 semanas"). null = evidência qualitativa. */
  number: z.string().max(120).nullable().default(null),
  /** Onde se verifica. Obrigatório: sem fonte não é evidência. */
  source: z.string().min(1).max(300),
  /** Data a que o número se refere (ISO date, ex.: "2026-03-31"). */
  date: z.string().min(1).max(10),
});
export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;

/**
 * Banco de evidências do workspace (Fase 2 — roadmap `novas-features.md` §1,
 * "Banco de evidências e métricas próprias").
 *
 * Porque existe: o `GENERATION_SYSTEM` exige "caso real ou número" no
 * desenvolvimento do post e o modelo não tem como saber o que é real. Sem um
 * registo do que o utilizador pode afirmar, "usa um número real" é um convite
 * a métrica inventada — o dano mais difícil de detetar depois de publicado.
 *
 * Desenho: uma linha por evidência registada pelo utilizador, com a fonte. É
 * a FONTE DE VERDADE contra a qual o gate de geração valida qualquer número
 * citado num rascunho (`findUnsupportedNumbers`, em `gate/evidence.ts`).
 *
 * Regra de fronteira: `source` é obrigatório. Uma evidência sem fonte não
 * serve para defender nada — é exatamente o que o gate precisa de recusar.
 */
export const WorkspaceEvidenceSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  /**
   * O que se está a afirmar, em texto ("reduzi o tempo de onboarding de 3
   * semanas para 5 dias"). É isto que dá contexto ao número.
   */
  claim: z.string().min(1).max(500),
  /**
   * O número citável, tal como pode aparecer no post ("+35%", "3 semanas",
   * "1,2 M€"). Opcional: nem toda a evidência é quantitativa. Uma evidência
   * sem número não autoriza nenhum número — o gate só compara contra as que
   * têm `number` preenchido.
   */
  number: z.string().max(120).nullable().default(null),
  /** Onde se pode verificar. Obrigatório: sem fonte não é evidência. */
  source: z.string().min(1).max(300),
  /** Data a que o número se refere (ISO date, ex.: "2026-03-31"). */
  date: z.string().min(1).max(10),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WorkspaceEvidence = z.infer<typeof WorkspaceEvidenceSchema>;

/** Evidência pronta a injetar no prompt (subset estável, sem ids). */
export const PromptEvidenceSchema = EvidenceRefSchema;
export type PromptEvidence = EvidenceRef;
