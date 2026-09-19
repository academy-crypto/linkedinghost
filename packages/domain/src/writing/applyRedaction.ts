/**
 * Aplicação das regras de redação de dados confidenciais a texto arbitrário.
 *
 * AUDITORIA 2026-09-19 — porque é que isto passou a viver no domínio.
 *
 * Até aqui a única implementação estava PRIVADA dentro de
 * `packages/content-engine/src/generate.ts` e só corria sobre o texto que o
 * motor gerava. Tudo o que entrava no produto por outra porta escapava-lhe — em
 * concreto, os campos `Headline` e `Summary` importados do `Profile.csv`, que
 * são exactamente onde um executivo escreve o nome do empregador. O resultado
 * era incoerente consigo próprio: o utilizador definia no onboarding que
 * "Empresa X" nunca podia aparecer, e no mesmo ecrã importava um About cheio de
 * "Empresa X" que ficava persistido em claro e seguia depois para o prompt da
 * IA.
 *
 * A regra é de minimização de dados, não de estilo: aplica-se à origem do
 * texto, não ao seu destino.
 *
 * @module writing/applyRedaction
 */

/** Forma mínima de uma regra de redação, para não obrigar a importar a entidade inteira. */
export interface RedactionRuleLike {
  forbiddenTerm: string;
  substituteTerm: string;
  isActive?: boolean;
}

/** Escapa um termo para uso literal dentro de uma expressão regular. */
function escapeRegExp(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Substitui, de forma case-insensitive e global, cada termo proibido pelo seu
 * substituto. Regras inativas ou com termo vazio são ignoradas.
 *
 * Regras com `isActive` indefinido contam como ativas: a ausência do campo não
 * é uma desativação, e tratá-la como tal seria falhar em aberto no lado errado.
 */
export function applyRedactionRules(text: string, rules: RedactionRuleLike[]): string {
  if (!text) return text;
  let out = text;
  for (const rule of rules) {
    if (rule.isActive === false) continue;
    const term = rule.forbiddenTerm?.trim();
    if (!term) continue;
    out = out.replace(new RegExp(escapeRegExp(term), "gi"), rule.substituteTerm?.trim() ?? "");
  }
  return out;
}

/** Campos de perfil sujeitos a redação quando vêm de importação. */
export interface RedactableProfileFields {
  headline?: string;
  summary?: string;
  industry?: string;
  location?: string;
}

/**
 * Aplica as regras a um perfil importado, devolvendo o perfil já redigido e a
 * lista de campos que foram efectivamente alterados.
 *
 * A lista de alterados existe para a UI poder dizer ao utilizador o que mudou:
 * uma redação silenciosa sobre texto que ele acabou de importar pareceria um
 * erro de importação.
 */
export function redactImportedProfile(
  profile: RedactableProfileFields,
  rules: RedactionRuleLike[],
): { profile: RedactableProfileFields; redactedFields: string[] } {
  const redactedFields: string[] = [];
  const out: RedactableProfileFields = { ...profile };

  for (const key of ["headline", "summary", "industry", "location"] as const) {
    const original = profile[key];
    if (!original) continue;
    const next = applyRedactionRules(original, rules);
    if (next !== original) redactedFields.push(key);
    out[key] = next;
  }

  return { profile: out, redactedFields };
}
