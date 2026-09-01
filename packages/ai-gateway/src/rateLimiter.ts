/**
 * Rate limiter de janela deslizante (in-memory) para chamadas de IA.
 *
 * Limites por workspace:
 *   - 10 requisições / minuto
 *   - 100 requisições / dia
 *
 * Uso: antes de cada chamada ao provedor, verificar com `checkRateLimit`.
 * Se excedido, devolve `{ allowed: false, retryAfterMs }` para gerar 429.
 */

export interface RateLimitConfig {
  /** Máximo de requisições por janela. */
  limit: number;
  /** Duração da janela em milissegundos. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Número de ms até o próximo reset (útil para header Retry-After). */
  retryAfterMs: number;
  /** Quantas requisições foram usadas nesta janela. */
  used: number;
  /** Limite configurado. */
  limit: number;
}

export const DEFAULT_MINUTE_CONFIG: RateLimitConfig = { limit: 10, windowMs: 60_000 };
export const DEFAULT_DAY_CONFIG: RateLimitConfig = { limit: 100, windowMs: 86_400_000 };

/**
 * Rate limiter por workspace com janela deslizante.
 * Thread-safe no contexto single-thread do Node.js (não partilhado entre processos).
 */
export class SlidingWindowRateLimiter {
  /** workspaceId → [timestamps das requisições] */
  private minuteWindows = new Map<string, number[]>();
  private dayWindows = new Map<string, number[]>();

  constructor(
    private minuteConfig: RateLimitConfig = DEFAULT_MINUTE_CONFIG,
    private dayConfig: RateLimitConfig = DEFAULT_DAY_CONFIG,
  ) {}

  /**
   * Verifica se a requisição pode passar. Se sim, regista o timestamp.
   * Se não, devolve quantos ms esperar.
   */
  check(workspaceId: string): RateLimitResult {
    const now = Date.now();

    // Janela de minuto
    const minuteTimestamps = this.getWindow(this.minuteWindows, workspaceId, now, this.minuteConfig.windowMs);
    const minuteUsed = minuteTimestamps.length;
    if (minuteUsed >= this.minuteConfig.limit) {
      const retryAfter = this.minuteConfig.windowMs - (now - minuteTimestamps[0]!);
      return { allowed: false, retryAfterMs: Math.max(retryAfter, 1_000), used: minuteUsed, limit: this.minuteConfig.limit };
    }

    // Janela de dia
    const dayTimestamps = this.getWindow(this.dayWindows, workspaceId, now, this.dayConfig.windowMs);
    const dayUsed = dayTimestamps.length;
    if (dayUsed >= this.dayConfig.limit) {
      const retryAfter = this.dayConfig.windowMs - (now - dayTimestamps[0]!);
      return { allowed: false, retryAfterMs: Math.max(retryAfter, 1_000), used: dayUsed, limit: this.dayConfig.limit };
    }

    // Registar
    minuteTimestamps.push(now);
    dayTimestamps.push(now);
    this.minuteWindows.set(workspaceId, minuteTimestamps);
    this.dayWindows.set(workspaceId, dayTimestamps);

    return { allowed: true, retryAfterMs: 0, used: minuteUsed + 1, limit: this.minuteConfig.limit };
  }

  /**
   * Remove timestamps expirados e devolve os válidos.
   */
  private getWindow(
    store: Map<string, number[]>,
    workspaceId: string,
    now: number,
    windowMs: number,
  ): number[] {
    const timestamps = store.get(workspaceId) ?? [];
    const cutoff = now - windowMs;
    const valid = timestamps.filter((t) => t > cutoff);
    store.set(workspaceId, valid);
    return valid;
  }

  /** Reinicia (útil para testes). */
  reset(workspaceId?: string): void {
    if (workspaceId) {
      this.minuteWindows.delete(workspaceId);
      this.dayWindows.delete(workspaceId);
    } else {
      this.minuteWindows.clear();
      this.dayWindows.clear();
    }
  }
}