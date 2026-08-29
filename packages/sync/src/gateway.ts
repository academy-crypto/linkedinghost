import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Gateway para a cloud. O SyncEngine depende desta interface — os testes
 * usam uma implementação fake; a produção usa SupabaseGateway.
 */
export interface CloudGateway {
  /** Upsert de uma linha (por PK) numa tabela. */
  upsert(table: string, row: Record<string, unknown>, onConflict: string): Promise<void>;
  /** Delete de uma linha por id. */
  delete(table: string, id: string): Promise<void>;
}

export interface SupabaseGatewayOptions {
  url: string;
  anonKey: string;
  /** Token de sessão do utilizador autenticado (RF-01) — usado para RLS por utilizador. */
  accessToken?: string;
}

/**
 * Gateway Supabase via REST (supabase-js).
 * O upsert usa on_conflict no id para ser idempotente (RF: guardas
 * idempotentes persistidas em BD; aqui a cloud nunca duplica por chave).
 * Se `accessToken` for fornecido, é usado como Authorization — o que faz o
 * Supabase aplicar o RLS para esse utilizador (nunca anon).
 */
export class SupabaseGateway implements CloudGateway {
  private client: SupabaseClient;

  constructor(options: SupabaseGatewayOptions) {
    this.client = createClient(options.url, options.anonKey, {
      global: {
        headers: options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {},
      },
    });
  }

  async upsert(table: string, row: Record<string, unknown>, onConflict: string): Promise<void> {
    const { error } = await this.client
      .from(table)
      .upsert(row, { onConflict, ignoreDuplicates: false });
    if (error) throw new Error(`sync: upsert ${table} falhou: ${error.message}`);
  }

  async delete(table: string, id: string): Promise<void> {
    const { error } = await this.client.from(table).delete().eq("id", id);
    if (error) throw new Error(`sync: delete ${table} falhou: ${error.message}`);
  }
}

/** Fábrica usada pela UI/desktop. */
export function createSupabaseGateway(options: SupabaseGatewayOptions): CloudGateway {
  return new SupabaseGateway(options);
}

export { toDbRow, tableFor } from "./map.js";
