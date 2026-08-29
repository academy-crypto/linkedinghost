/**
 * Lista de clichês proibidos (check `no_forbidden_cliches` do gate).
 * Separada por idioma. O objetivo é evitar o tom genérico de "post viral"
 * e manter a voz autêntica da conta.
 *
 * Estas listas são configuração de voz do produto (nunca hardcoded por conta),
 * mas a lista base é fornecida pelo motor para todos — o utilizador pode
 * acrescentar os seus próprios via RedactionRule.
 */
export interface ClichéList {
  [language: string]: readonly string[];
}

export const FORBIDDEN_CLICHES: ClichéList = {
  "pt-PT": [
    "é com imensa alegria",
    "é com enorme alegria",
    "tenho o prazer de anunciar",
    "estou muito feliz em anunciar",
    "estou extremamente feliz em anunciar",
    "se este post ajudar uma pessoa, já valeu a pena",
    "se esse post ajudar uma pessoa, já valeu a pena",
    "se ajudar uma pessoa, já valeu a pena",
    "partilhe para ajudar mais pessoas",
    "compartilhe para ajudar mais pessoas",
    "segue abaixo",
    "segue o post",
    "neste post vou falar sobre",
    "neste post quero falar sobre",
    "hoje venho falar sobre",
    "grande abraço",
    "um grande abraço",
    "curte e partilha",
    "curte e compartilha",
    "não acredito que estou a escrever isto",
    "sem mais, sem menos",
    "agradeço a todos os que tornaram isto possível",
    "os pontos de vista são meus",
  ],
  "pt-BR": [
    "é com imensa alegria",
    "é com enorme alegria",
    "tenho o prazer de anunciar",
    "estou muito feliz em anunciar",
    "se esse post ajudar uma pessoa, já valeu a pena",
    "se este post ajudar uma pessoa, já valeu a pena",
    "compartilhe para ajudar mais pessoas",
    "segue abaixo",
    "segue o post",
    "nesse post vou falar sobre",
    "neste post vou falar sobre",
    "hoje vim falar sobre",
    "grande abraço",
    "um grande abraço",
    "curte e compartilha",
    "não acredito que estou escrevendo isso",
    "sem mais, sem menos",
    "agradeço a todos que tornaram isso possível",
    "as opiniões são minhas",
  ],
  "en-US": [
    "i am thrilled to announce",
    "i am excited to announce",
    "it is with great pleasure",
    "if this post helps one person, it was worth it",
    "share to help more people",
    "below is",
    "in this post i will talk about",
    "in this post i want to talk about",
    "big hug",
    "like and share",
    "i can't believe i'm writing this",
    "without further ado",
  ],
};

export const DEFAULT_CLICHES_LANGUAGE = "pt-PT";

export function getForbiddenClichés(language = DEFAULT_CLICHES_LANGUAGE): readonly string[] {
  return FORBIDDEN_CLICHES[language] ?? FORBIDDEN_CLICHES[DEFAULT_CLICHES_LANGUAGE] ?? [];
}
