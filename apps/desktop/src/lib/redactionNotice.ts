/**
 * A confirmação de proteção de dados do fim do onboarding (achado 3.2).
 *
 * Porque é que vive fora do JSX: a mensagem tinha de deixar de ser uma frase de
 * cortesia e passar a ser uma **afirmação verificada** sobre o texto que o motor
 * devolveu. Uma afirmação verificada é uma função pura — e só como função pura
 * se pode testar o caso em que a proteção **falhou**, que é exatamente aquele
 * em que anunciar sucesso seria mentir. Dentro do `handleGenerate` esse ramo é
 * inalcançável: o `content-engine` aplica a redação antes de devolver o texto.
 */

import { ROTULOS_CAMPO_PERFIL } from "./copy";

export interface RedactionProofInput {
  /** Termo proibido tal como a pessoa o escreveu (pode ser vazio). */
  forbiddenTerm: string;
  /** Substituto amigável, se a pessoa deu um. */
  substituteTerm: string;
  /**
   * Campos do perfil em que a redação atuou **e** que esta gravação escreveu.
   *
   * Não basta "a redação alterou o texto importado": se a pessoa apagou esse
   * campo depois do import, ele não chega ao perfil, e nomeá-lo seria a app a
   * afirmar que protegeu algo que no fim nem guardou. A lista é por isso
   * calculada no chamador, sobre o patch que vai ser gravado.
   */
  protectedFields: readonly string[];
  /** O texto efetivamente gerado e guardado — corpo e CTA. */
  generatedText: string;
}

export interface RedactionNotice {
  ok: boolean;
  message: string;
}

/** Escapa um termo para uso literal dentro de uma RegExp. */
function escapeRegExp(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** O termo proibido sobreviveu ao texto que vai ser mostrado/publicado? */
export function contemTermoProibido(text: string, term: string): boolean {
  const t = term.trim();
  if (!t) return false;
  return new RegExp(escapeRegExp(t), "i").test(text);
}

/**
 * Constrói a confirmação a partir do que aconteceu, não do que gostávamos que
 * tivesse acontecido. Devolve `null` quando não há nada honesto para afirmar
 * (sem termo proibido, sem campos importados alterados).
 */
export function buildRedactionNotice(input: RedactionProofInput): RedactionNotice | null {
  const termo = input.forbiddenTerm.trim();

  // 1. A proteção não segurou: isto é um problema real e tem de aparecer como
  //    tal — nunca como "está tudo protegido".
  if (termo && contemTermoProibido(input.generatedText, termo)) {
    return {
      ok: false,
      message: `Atenção: o termo «${termo}» ainda aparece no rascunho gerado. Revista o texto antes de publicar.`,
    };
  }

  const partes: string[] = [];

  if (input.protectedFields.length > 0) {
    partes.push(
      `aplicámos as tuas regras ao que ficou no teu perfil (${input.protectedFields
        .map((f) => ROTULOS_CAMPO_PERFIL[f] ?? f)
        .join(", ")})`,
    );
  }

  if (termo) {
    const substituto = input.substituteTerm.trim();
    partes.push(
      `o rascunho não contém «${termo}»${
        substituto ? `, que sai como «${substituto}»` : ""
      }`,
    );
  }

  if (partes.length === 0) return null;
  return { ok: true, message: `Proteção verificada: ${partes.join("; ")}.` };
}
