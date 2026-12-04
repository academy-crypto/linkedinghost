import type { PublishResult } from "./publishService";
import { mensagemDeErro } from "./copy";

/**
 * Texto e acção para cada tipo de recusa de publicação.
 *
 * AUDITORIA 2026-09-19 — fecho do contrato `failureKind`. A classificação já
 * existia server-side; o que faltava era a interface fazer alguma coisa com
 * ela. Mostrar sempre a mesma caixa vermelha com a mesma string trata quatro
 * situações diferentes como se fossem uma, e três delas têm uma acção óbvia que
 * o utilizador não estava a receber.
 *
 * A separação entre `message` e `hint` não é decorativa: a primeira diz o que
 * aconteceu, a segunda diz o que fazer a seguir. Quando as duas vêm coladas
 * numa frase só, a segunda perde-se.
 */
export interface PublishFailureCopy {
  title: string;
  hint: string;
  /** true quando faz sentido oferecer um atalho para as Definições. */
  offersReconnect: boolean;
  /** true quando repetir agora não ajuda — o botão de tentar de novo fica escondido. */
  retryIsPointless: boolean;
}

/** Formata a espera de um rate limit em linguagem de pessoa. */
function formatWait(seconds?: number): string {
  if (typeof seconds !== "number" || seconds <= 0) {
    return "Os limites do LinkedIn repõem-se diariamente, à meia-noite UTC.";
  }
  if (seconds < 120) return "Podes tentar de novo daqui a cerca de um minuto.";
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `Podes tentar de novo daqui a cerca de ${minutes} minutos.`;
  const hours = Math.round(minutes / 60);
  return `Podes tentar de novo daqui a cerca de ${hours} hora${hours === 1 ? "" : "s"}.`;
}

export function publishFailureCopy(result: Pick<PublishResult, "failureKind" | "error" | "retryAfterSeconds">): PublishFailureCopy {
  switch (result.failureKind) {
    case "reauth":
      return {
        title: "A ligação ao LinkedIn expirou.",
        hint: "Vai a Definições > Conexão LinkedIn e clica em Reconectar LinkedIn. O post fica guardado e podes publicá-lo a seguir.",
        offersReconnect: true,
        retryIsPointless: true,
      };
    case "scope":
      return {
        title: "A ligação ao LinkedIn não tem permissão para publicar.",
        hint:
          "Reconecta a conta em Definições e, no ecrã do LinkedIn, aceita a permissão de publicação. Só reconectar sem aceitar essa permissão deixa tudo na mesma.",
        offersReconnect: true,
        retryIsPointless: true,
      };
    case "rate_limit":
      return {
        title: "Atingiste o limite de publicações da API do LinkedIn. O post não saiu.",
        hint: formatWait(result.retryAfterSeconds),
        offersReconnect: false,
        retryIsPointless: true,
      };
    case "rejected":
      return {
        title: "O LinkedIn recusou esta publicação. O post não foi criado.",
        hint:
          "Isto é um problema da aplicação, não do teu conteúdo nem da tua conta. O detalhe técnico ficou registado no diagnóstico.",
        offersReconnect: false,
        retryIsPointless: false,
      };
    default:
      return {
        title: mensagemDeErro(result.error, "Não foi possível publicar."),
        hint: "Podes tentar de novo daqui a pouco.",
        offersReconnect: false,
        retryIsPointless: false,
      };
  }
}
