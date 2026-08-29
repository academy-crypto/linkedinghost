import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { encryptString, decryptString } from "./crypto.js";

/**
 * Outbox de sincronização: fila local persistida de operações que ainda não
 * foram sincronizadas com a cloud (Supabase — Fase 2). Persiste em BD, nunca
 * em memória (PLR secção 4).
 */

export type OutboxOperation = "insert" | "update" | "delete" | "upsert";
export type OutboxStatus = "pending" | "sending" | "failed" | "sent";

export interface OutboxEntry {
  id: string;
  operation: OutboxOperation;
  entity: string;
  entityId: string;
  payload: unknown;
  status: OutboxStatus;
  attempts: number;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

interface OutboxRow {
  id: string;
  operation: string;
  entity: string;
  entity_id: string;
  payload: string;
  status: string;
  attempts: number;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}

export class Outbox {
  constructor(
    private db: DatabaseSync,
    private cipherKey: CryptoKey,
  ) {}

  private async encryptPayload(payload: unknown): Promise<string> {
    return encryptString(this.cipherKey, JSON.stringify(payload));
  }

  private async decryptPayload(payload: string): Promise<unknown> {
    return JSON.parse(await decryptString(this.cipherKey, payload)) as unknown;
  }

  private rowToEntry(row: OutboxRow): Promise<OutboxEntry> {
    return this.decryptPayload(row.payload).then((payload) => ({
      id: row.id,
      operation: row.operation as OutboxOperation,
      entity: row.entity,
      entityId: row.entity_id,
      payload,
      status: row.status as OutboxStatus,
      attempts: row.attempts,
      error: row.error,
      createdAt: row.created_at,
      sentAt: row.sent_at,
    }));
  }

  /** Adiciona uma operação à fila. Devolve o id da entrada. */
  async enqueue(
    operation: OutboxOperation,
    entity: string,
    entityId: string,
    payload: unknown,
  ): Promise<string> {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const encrypted = await this.encryptPayload(payload);
    this.db
      .prepare(
        `INSERT INTO outbox (id, operation, entity, entity_id, payload, status, attempts, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', 0, ?)`,
      )
      .run(id, operation, entity, entityId, encrypted, createdAt);
    return id;
  }

  /** Lê entradas pendentes/falhadas (mais antigas primeiro). */
  async pending(limit = 100): Promise<OutboxEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM outbox WHERE status IN ('pending', 'failed') ORDER BY created_at ASC LIMIT ?`,
      )
      .all(limit) as unknown as OutboxRow[];
    return Promise.all(rows.map((r) => this.rowToEntry(r)));
  }

  /** Marca como enviada. */
  markSent(id: string): void {
    this.db
      .prepare(
        `UPDATE outbox SET status = 'sent', sent_at = ?, error = NULL WHERE id = ?`,
      )
      .run(new Date().toISOString(), id);
  }

  /** Marca como falhada, incrementa tentativas e regista o erro. */
  markFailed(id: string, error: string): void {
    this.db
      .prepare(
        `UPDATE outbox SET status = 'failed', attempts = attempts + 1, error = ? WHERE id = ?`,
      )
      .run(error, id);
  }

  /** Conta entradas não enviadas. */
  countPending(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM outbox WHERE status IN ('pending', 'failed')`)
      .get() as { n: number };
    return Number(row.n);
  }

  /** Remove entradas já enviadas (limpeza). */
  pruneSent(before: Date): void {
    this.db
      .prepare(`DELETE FROM outbox WHERE status = 'sent' AND sent_at < ?`)
      .run(before.toISOString());
  }
}
