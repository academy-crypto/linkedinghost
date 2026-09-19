/**
 * Tradução de falhas de sincronização para linguagem humana.
 *
 * AUDITORIA 2026-09-19 — SYNC-ERR-01. O `syncService` estava a encaminhar para
 * a interface, em texto cru, o que o Postgres devolvia:
 *
 *   new row violates row-level security policy for table "workspaces"
 *
 * Um utilizador que lê isto não fica a saber o que fazer e fica a saber coisas
 * que não lhe dizem respeito — o nome das tabelas e o mecanismo de
 * autorização. O detalhe técnico continua a existir, inteiro, na consola de
 * diagnóstico; o que muda é quem o lê.
 *
 * A tradução é por CAUSA, não por tabela: a mesma falha de permissão diz o
 * mesmo venha de onde vier, e o que distingue as mensagens é a acção que o
 * utilizador pode tomar a seguir.
 */

export type SyncErrorKind = "permission" | "offline" | "conflict" | "internal" | "unknown";

export interface FriendlySyncError {
  kind: SyncErrorKind;
  /** Mensagem para a interface. Nunca contém SQL, nomes de tabelas ou códigos. */
  message: string;
  /** Texto original, para o log e para a consola de diagnóstico. Nunca vai para a UI. */
  detail: string;
}

const PERMISSION = /row-level security|violates row-level security|42501|permission denied|not authorized|JWT|insufficient_privilege/i;
const OFFLINE = /failed to fetch|networkerror|network request failed|fetch failed|ECONNREFUSED|ETIMEDOUT|timeout/i;
const CONFLICT = /duplicate key|23505|conflict/i;
const INTERNAL = /entidade desconhecida|column .* does not exist|42703|invalid input syntax|22P02|violates not-null|23502|violates check constraint|23514/i;

/**
 * Converte a mensagem crua de uma falha de sync na mensagem que o utilizador vê.
 *
 * A ordem dos testes importa: uma falha de permissão pode trazer a palavra
 * "conflict" no corpo, e o que interessa ao utilizador é a permissão.
 */
export function friendlySyncError(raw: string | null | undefined): FriendlySyncError | null {
  if (!raw || !raw.trim()) return null;
  const detail = raw.trim();

  if (PERMISSION.test(detail)) {
    return {
      kind: "permission",
      message:
        "Não tens permissão para guardar esta alteração. Se acabaste de mudar de conta, volta a iniciar sessão.",
      detail,
    };
  }

  if (OFFLINE.test(detail)) {
    return {
      kind: "offline",
      message: "Sem ligação ao servidor. As alterações ficam guardadas e voltamos a tentar.",
      detail,
    };
  }

  if (CONFLICT.test(detail)) {
    return {
      kind: "conflict",
      message: "Esta alteração já tinha sido guardada. Não foi preciso repetir.",
      detail,
    };
  }

  if (INTERNAL.test(detail)) {
    // Erro nosso, não do utilizador — e dizer-lhe isso poupa-lhe o tempo de
    // procurar o que fez de errado.
    return {
      kind: "internal",
      message:
        "Uma alteração não pôde ser sincronizada por um problema da aplicação. Os teus dados estão seguros no dispositivo e a equipa consegue ver o detalhe no diagnóstico.",
      detail,
    };
  }

  return {
    kind: "unknown",
    message: "Não foi possível sincronizar uma alteração. Vamos tentar novamente.",
    detail,
  };
}
