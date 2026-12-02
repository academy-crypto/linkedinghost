import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Gateway para a cloud. O SyncEngine depende desta interface — os testes
 * usam uma implementação fake; a produção usa SupabaseGateway.
 */
export interface CloudGateway {
  /** Upsert de uma linha (por PK) numa tabela. */
  upsert(table: string, row: Record<string, unknown>, onConflict: string): Promise<void>;
  /** Update direto (PATCH) por id sem passar por INSERT/WITH CHECK de criação. */
  update?(table: string, id: string, row: Record<string, unknown>): Promise<void>;
  /** Delete de uma linha por id. */
  delete(table: string, id: string): Promise<void>;
}

export interface SupabaseGatewayOptions {
  url: string;
  anonKey: string;
  /** Token de sessão do utilizador autenticado (RF-01) — usado para RLS por utilizador. */
  accessToken?: string;
  /**
   * Cliente Supabase já existente, a reutilizar.
   *
   * AUDITORIA 2026-09-19 — CLIENT-02. Este gateway era construído de novo a
   * CADA ciclo de sincronização (a cada 2s após uma mutação, e a cada 60s pelo
   * timer de segurança), e cada construção chamava `createClient`. Cada
   * `createClient` traz consigo um `GoTrueClient` próprio, com o seu
   * BroadcastChannel e o seu listener de `storage` sobre a MESMA chave de
   * sessão no localStorage — daí o aviso "Multiple GoTrueClient instances
   * detected in the same browser context", que aparecia repetido e com
   * timestamps diferentes porque era literalmente uma instância nova por ciclo.
   *
   * O aviso não é cosmético: várias instâncias a disputar a mesma chave de
   * sessão podem emitir eventos de auth cruzados e refrescar o token em
   * paralelo. Quem chama passa agora o singleton da app.
   */
  client?: SupabaseClient;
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
    // Reutilizar sempre que houver um cliente. Criar só quando não há nenhum
    // (testes, contextos sem app à volta) — e nesse caso é uma instância só,
    // não uma por ciclo.
    this.client =
      options.client ??
      createClient(options.url, options.anonKey, {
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

  async update(table: string, id: string, row: Record<string, unknown>): Promise<void> {
    const patch = { ...row };
    delete patch.id;
    delete patch.owner_id;
    const { error } = await this.client.from(table).update(patch).eq("id", id);
    if (error) throw new Error(`sync: update ${table} falhou: ${error.message}`);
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
