import { SyncEngine, createSupabaseGateway, type CloudGateway } from "@ghost/sync";
import type { AppStore } from "./store";
import type { SessionUser } from "./appState";

/**
 * Gateway "demo": não contacta nenhuma cloud; marca as entradas como enviadas.
 * Usado quando não há Supabase configurado (dev/E2E offline).
 */
class DemoGateway implements CloudGateway {
  private sent: string[] = [];
  async upsert(table: string, _row: Record<string, unknown>): Promise<void> {
    this.sent.push(table);
  }
  async delete(_table: string, _id: string): Promise<void> {
    /* noop */
  }
}

export interface SyncSummary {
  sent: number;
  failed: number;
  demo: boolean;
  error?: string;
}

function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && anonKey ? { url, anonKey } : null;
}

/**
 * Corre o sync do outbox local → cloud.
 * - Com cloud configurada: SupabaseGateway real com o token da sessão (RLS por
 *   utilizador — nunca anon).
 * - Sem cloud: DemoGateway (dev/E2E), tudo marcado como enviado.
 */
export async function runSync(store: AppStore, user?: SessionUser | null): Promise<SyncSummary> {
  const config = supabaseConfig();
  const demo = !config;
  try {
    const outbox = store.asOutboxSource();
    const gateway: CloudGateway = config
      ? createSupabaseGateway({ url: config.url, anonKey: config.anonKey, accessToken: user?.accessToken })
      : new DemoGateway();
    const engine = new SyncEngine(outbox, gateway);
    const result = await engine.runOnce();
    return { sent: result.sent, failed: result.failed, demo };
  } catch (err) {
    return {
      sent: 0,
      failed: 0,
      demo,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
