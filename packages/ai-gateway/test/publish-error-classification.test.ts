import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// Importado pelo MESMO caminho que `_shared/publish.ts` usa. Não é detalhe:
// `instanceof` compara identidade de classe, e o `dist/` do pacote e o `src/`
// são dois módulos diferentes — testar contra o `dist/` dava sempre falso e
// escondia exactamente a regressão que este ficheiro existe para apanhar.
import {
  InsufficientScopeError,
  LinkedInApiError,
  RateLimitedError,
  TokenExpiredError,
} from "../../../packages/linkedin/src/index.deno.ts";
import { classifyLinkedInError } from "../../../supabase/functions/_shared/publish.ts";

const PUBLISH_SHARED_PATH = fileURLToPath(
  new URL("../../../supabase/functions/_shared/publish.ts", import.meta.url),
);
const OAUTH_CALLBACK_PATH = fileURLToPath(
  new URL("../../../supabase/functions/linkedin-oauth-callback/index.ts", import.meta.url),
);

/**
 * AUDITORIA 2026-09-19 — o achado mais grave desta passagem.
 *
 * `_shared/publish.ts` tratava tudo o que não fosse `TokenExpiredError` como
 * `ambiguous`, ou seja, "o post pode ter saído, vai confirmar ao teu perfil".
 * Um 429 e um 400 são recusas: o LinkedIn não criou nada. A consequência
 * prática era que um limite de taxa deixava a chave de idempotência presa em
 * `ambiguous` para sempre e mandava o utilizador procurar um post inexistente.
 */
describe("classifyLinkedInError", () => {
  it("429 é recusa determinística com failureKind rate_limit — nunca ambiguous", () => {
    const out = classifyLinkedInError(new RateLimitedError(300));
    expect(out).not.toBeNull();
    expect(out!.failureKind).toBe("rate_limit");
    expect(out!.retryAfterSeconds).toBe(300);
    expect(out!.error).toMatch(/NÃO foi publicado/i);
  });

  it("400 é recusa determinística com failureKind rejected", () => {
    const out = classifyLinkedInError(new LinkedInApiError(400, "payload inválido"));
    expect(out).not.toBeNull();
    expect(out!.failureKind).toBe("rejected");
    expect(out!.error).toMatch(/não foi criado/i);
  });

  it("403 vira 'scope' e a mensagem explica a permissão, não só 'reconectar'", () => {
    const out = classifyLinkedInError(new InsufficientScopeError("Not enough permissions"));
    expect(out!.failureKind).toBe("scope");
    expect(out!.error).toMatch(/w_member_social/);
  });

  it("401 continua a ser 'reauth'", () => {
    expect(classifyLinkedInError(new TokenExpiredError())!.failureKind).toBe("reauth");
  });

  it("500 e falhas de rede devolvem null — só aí o ambiguous é legítimo", () => {
    expect(classifyLinkedInError(new LinkedInApiError(503, "upstream"))).toBeNull();
    expect(classifyLinkedInError(new Error("network timeout"))).toBeNull();
  });
});

describe("contrato do módulo partilhado de publicação", () => {
  const source = readFileSync(PUBLISH_SHARED_PATH, "utf-8");

  it("o catch da publicação classifica antes de considerar ambiguous", () => {
    const catchBlock = source.slice(source.indexOf("// 6) Publicar."));
    const classifyAt = catchBlock.indexOf("classifyLinkedInError(err)");
    const ambiguousAt = catchBlock.indexOf('status: "ambiguous"');
    expect(classifyAt).toBeGreaterThan(-1);
    expect(ambiguousAt).toBeGreaterThan(-1);
    expect(classifyAt).toBeLessThan(ambiguousAt);
  });

  it("uma falha de scope ou de token marca a ligação como expired", () => {
    expect(source).toMatch(/failureKind === "reauth" \|\| classified\.failureKind === "scope"/);
    expect(source).toContain("markConnectionExpired");
  });
});

describe("contrato do callback OAuth", () => {
  const source = readFileSync(OAUTH_CALLBACK_PATH, "utf-8");

  it("o oauth_state tem TTL e é queimado quando expira", () => {
    expect(source).toContain("OAUTH_STATE_TTL_MS");
    expect(source).toMatch(/stateAgeMs > OAUTH_STATE_TTL_MS/);
    // Queimar o state na recusa: sem isto, o mesmo valor podia ser retentado.
    const guard = source.slice(source.indexOf("stateAgeMs"));
    expect(guard.slice(0, 900)).toContain("oauth_state: null");
  });

  it("não envia cabeçalhos versionados ao /v2/userinfo (endpoint OIDC)", () => {
    const call = source.slice(source.indexOf('fetch("https://api.linkedin.com/v2/userinfo"'));
    expect(call.slice(0, 300)).not.toContain("LinkedIn-Version");
    expect(call.slice(0, 300)).not.toContain("X-Restli-Protocol-Version");
  });
});
