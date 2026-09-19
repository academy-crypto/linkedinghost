import { describe, expect, it } from "vitest";
import { publishFailureCopy } from "./publishFailureCopy";

describe("publishFailureCopy", () => {
  it("scope não se resume a 'reconectar' — explica a permissão", () => {
    const copy = publishFailureCopy({ failureKind: "scope" });
    expect(copy.offersReconnect).toBe(true);
    expect(copy.hint).toMatch(/permissão de publicação/i);
    // O ponto do achado: dizer só "reconecta" punha o utilizador em ciclo.
    expect(copy.hint).toMatch(/aceita/i);
  });

  it("reauth oferece o atalho e esconde o botão de repetir", () => {
    const copy = publishFailureCopy({ failureKind: "reauth" });
    expect(copy.offersReconnect).toBe(true);
    expect(copy.retryIsPointless).toBe(true);
  });

  it("rate_limit diz que o post NÃO saiu e quanto esperar", () => {
    const copy = publishFailureCopy({ failureKind: "rate_limit", retryAfterSeconds: 1800 });
    expect(copy.title).toMatch(/não saiu/i);
    expect(copy.hint).toMatch(/30 minutos/);
    expect(copy.offersReconnect).toBe(false);
  });

  it("rate_limit sem Retry-After não inventa um tempo", () => {
    const copy = publishFailureCopy({ failureKind: "rate_limit" });
    expect(copy.hint).toMatch(/diariamente/i);
    expect(copy.hint).not.toMatch(/\d+ minutos/);
  });

  it("rejected assume a culpa em vez de a atirar ao utilizador", () => {
    const copy = publishFailureCopy({ failureKind: "rejected" });
    expect(copy.hint).toMatch(/problema da aplicação/i);
    expect(copy.offersReconnect).toBe(false);
  });

  it("sem classificação usa a mensagem do servidor tal como veio", () => {
    const copy = publishFailureCopy({ error: "falha ao publicar no LinkedIn" });
    expect(copy.title).toBe("falha ao publicar no LinkedIn");
    expect(copy.offersReconnect).toBe(false);
  });
});
