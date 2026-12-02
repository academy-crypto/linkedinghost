import { toDbRow, tableFor } from "./map.js";
import type { CloudGateway } from "./gateway.js";

/**
 * Fonte do outbox local. Desacoplada da tecnologia de armazenamento para permitir
 * testes com fakes e implementações em memória. O outbox sincronizado é o único
 * mecanismo de persistência e envio assíncrono para a cloud entre sessões;
 * fora dele, o MemoryStore é intencionalmente volátil (ADR-001).
 */
export interface OutboxSource {
  /** Lê entradas pendentes/falhadas, mais antigas primeiro. */
  pending(limit?: number): Promise<PendingOperation[]>;
  markSent(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

export type SyncOperation = "insert" | "update" | "delete" | "upsert";

export interface PendingOperation {
  id: string;
  operation: SyncOperation;
  entity: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export interface SyncResult {
  sent: number;
  failed: number;
  errors: { entryId: string; message: string }[];
}

/**
 * Motor de sincronização outbox → cloud.
 * - Por cada entrada pendente, converte o payload para snake_case e faz
 *   upsert/delete com on_conflict no id (idempotente na cloud).
 * - Sucesso → markSent; falha → markFailed (retry na próxima execução).
 * - Nunca guarda estado em memória (PLR secção 4).
 */
export class SyncEngine {
  constructor(
    private outbox: OutboxSource,
    private gateway: CloudGateway,
  ) {}

  async runOnce(limit = 100): Promise<SyncResult> {
    const entries = await this.outbox.pending(limit);
    const result: SyncResult = { sent: 0, failed: 0, errors: [] };

    for (const entry of entries) {
      try {
        await this.send(entry);
        await this.outbox.markSent(entry.id);
        result.sent += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.outbox.markFailed(entry.id, message);
        result.failed += 1;
        result.errors.push({ entryId: entry.id, message });
      }
    }

    return result;
  }

  private async send(entry: PendingOperation): Promise<void> {
    const table = tableFor(entry.entity);

    if (entry.operation === "delete") {
      await this.gateway.delete(table, entry.entityId);
      return;
    }

    if (entry.operation === "update" && entry.entity === "workspace" && this.gateway.update) {
      const row = toDbRow(entry.payload, { preserveNulls: true });
      delete row.id;
      delete row.owner_id;
      await this.gateway.update(table, entry.entityId, row);
      return;
    }

    // insert/update/upsert convergem para upsert idempotente por id (ou client_operation_id para credit_transaction).
    // Preserva null em update e upsert para que limpar campos opcionais (ex: commentActivityStartedAt = null)
    // limpe efetivamente a coluna na cloud em vez de ressuscitar após F5.
    const row = toDbRow(entry.payload, {
      preserveNulls: entry.operation === "update" || entry.operation === "upsert",
    });
    if (!row.id) row.id = entry.entityId;
    const onConflict =
      entry.entity === "credit_transaction" && row.client_operation_id
        ? "client_operation_id"
        : // AUDITORIA 2026-09-20: `profile` é 1:1 com o workspace, e o `id` do
          // domínio muda a cada `saveProfile` (gerado de novo no onboarding e em
          // cada recalibração). Um onConflict em "id" criaria uma linha nova por
          // cada gravação em vez de actualizar a existente — o conflito certo é
          // o que a tabela garante ser único de verdade: workspace_id.
          entry.entity === "profile"
          ? "workspace_id"
          : "id";
    await this.gateway.upsert(table, row, onConflict);
  }
}
