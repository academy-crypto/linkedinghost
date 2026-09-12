import { describe, expect, it, vi, beforeEach } from "vitest";
import { generatePkcePair, buildAuthorizeUrl, validateCallbackState, exchangeCodeForToken } from "../src/oauth.js";
import { createPost, getMe, isTokenExpired, normalizeAuthorUrn, TokenExpiredError } from "../src/client.js";

const CLIENT_ID = "test-client-id";
const REDIRECT_URI = "http://localhost:3080/callback";

describe("OAuth", () => {
  it("generatePkcePair devolve verifier e challenge diferentes", async () => {
    const pair = await generatePkcePair();
    expect(pair.verifier).toBeTruthy();
    expect(pair.challenge).toBeTruthy();
    expect(pair.verifier).not.toBe(pair.challenge);
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(pair.challenge).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("buildAuthorizeUrl inclui parâmetros obrigatórios", async () => {
    const pair = await generatePkcePair();
    const url = buildAuthorizeUrl({
      clientId: CLIENT_ID,
      redirectUri: REDIRECT_URI,
      scopes: ["w_member_social", "profile"],
      state: "state-123",
      codeChallenge: pair.challenge,
    });
    expect(url).toContain("response_type=code");
    expect(url).toContain("client_id=test-client-id");
    expect(url).toContain("redirect_uri=http%3A%2F%2Flocalhost%3A3080%2Fcallback");
    expect(url).toContain("state=state-123");
    expect(url).toContain("code_challenge=" + encodeURIComponent(pair.challenge));
    expect(url).toContain("code_challenge_method=S256");
  });

  it("validateCallbackState aceita match", () => {
    expect(validateCallbackState("abc", "abc")).toBe(true);
    expect(validateCallbackState("abc", "xyz")).toBe(false);
    expect(validateCallbackState("", "abc")).toBe(false);
  });
});

describe("exchangeCodeForToken", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("troca código por token com sucesso", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ access_token: "at-123", expires_in: 86_400, scope: "w_member_social" }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const result = await exchangeCodeForToken({
      clientId: CLIENT_ID,
      redirectUri: REDIRECT_URI,
      scopes: ["w_member_social"],
      code: "code-xyz",
      codeVerifier: "verifier-123",
    });
    expect(result.accessToken).toBe("at-123");
    expect(result.expiresIn).toBe(86_400);
  });

  it("lança erro se a troca falhar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: () => Promise.resolve("invalid_grant"),
    }));
    await expect(
      exchangeCodeForToken({
        clientId: CLIENT_ID,
        redirectUri: REDIRECT_URI,
        scopes: [],
        code: "bad",
        codeVerifier: "v",
      }),
    ).rejects.toThrow(/linkedin oauth/);
  });
});

describe("LinkedIn client", () => {
  const config = { accessToken: "at-valid" };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("isTokenExpired", () => {
    it("retorna false sem expiresAt", () => {
      expect(isTokenExpired({})).toBe(false);
    });

    it("retorna true se o token já expirou", () => {
      expect(isTokenExpired({ expiresAt: "2020-01-01T00:00:00.000Z" })).toBe(true);
    });

    it("retorna true se faltam menos de 60s", () => {
      const soon = new Date(Date.now() + 30_000).toISOString();
      expect(isTokenExpired({ expiresAt: soon })).toBe(true);
    });

    it("retorna false se o token é válido", () => {
      const future = new Date(Date.now() + 3_600_000).toISOString();
      expect(isTokenExpired({ expiresAt: future })).toBe(false);
    });
  });

  it("getMe devolve perfil", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ sub: "u1", name: "Teste", email: "teste@exemplo.com", picture: null }),
    }));
    const user = await getMe(config);
    expect(user.sub).toBe("u1");
    expect(user.email).toBe("teste@exemplo.com");
  });

  it("getMe lança TokenExpiredError em 401", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    await expect(getMe(config)).rejects.toThrow(TokenExpiredError);
  });

  it("createPost publica com confirmação (RF-05)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => "post-456" },
    }));
    const result = await createPost(config, {
      text: "Post de teste",
      authorUrn: "urn:li:person:abc",
      confirmed: true,
    });
    expect(result.id).toBe("post-456");
  });

  it("createPost bloqueia sem confirmação (RF-05)", async () => {
    await expect(
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: false }),
    ).rejects.toThrow(/RF-05/);
  });

  it("createPost lança TokenExpiredError em 401", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    await expect(
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true }),
    ).rejects.toThrow(TokenExpiredError);
  });

  it("createPost lança TokenExpiredError em 403", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true }),
    ).rejects.toThrow(TokenExpiredError);
  });

  it("createPost lança erro genérico em 500", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve("Internal Server Error"),
    }));
    await expect(
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true }),
    ).rejects.toThrow(/linkedin createPost falhou \(500\)/);
  });

  it("createPost lança TokenExpiredError se token está expirado (sem rede)", async () => {
    const expiredConfig = { accessToken: "at-expired", expiresAt: "2020-01-01T00:00:00.000Z" };
    await expect(
      createPost(expiredConfig, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true }),
    ).rejects.toThrow(TokenExpiredError);
  });

  it("createPost normaliza authorUrn sem prefixo e com prefixo sem duplicar", async () => {
    let capturedPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedPayload = JSON.parse(init.body);
      return Promise.resolve({
        ok: true,
        headers: { get: () => "post-123" },
      });
    }));

    // Caso 1: Chamador passa apenas o sub sem prefixo
    await createPost(config, { text: "Post 1", authorUrn: "user_sub_999", confirmed: true });
    expect(capturedPayload.author).toBe("urn:li:person:user_sub_999");

    // Caso 2: Chamador passa já com prefixo urn:li:person:
    await createPost(config, { text: "Post 2", authorUrn: "urn:li:person:user_sub_999", confirmed: true });
    expect(capturedPayload.author).toBe("urn:li:person:user_sub_999");

    // Caso 3: Armadilha de formato com prefixo duplicado
    await createPost(config, { text: "Post 3", authorUrn: "urn:li:person:urn:li:person:user_sub_999", confirmed: true });
    expect(capturedPayload.author).toBe("urn:li:person:user_sub_999");
  });
});

describe("normalizeAuthorUrn", () => {
  it("adiciona prefixo a sub cru", () => {
    expect(normalizeAuthorUrn("abc123xyz")).toBe("urn:li:person:abc123xyz");
  });

  it("mantém intacto quando já prefixado", () => {
    expect(normalizeAuthorUrn("urn:li:person:abc123xyz")).toBe("urn:li:person:abc123xyz");
  });

  it("remove espaços em branco nos extremos", () => {
    expect(normalizeAuthorUrn("  urn:li:person:abc123xyz  ")).toBe("urn:li:person:abc123xyz");
    expect(normalizeAuthorUrn("  abc123xyz  ")).toBe("urn:li:person:abc123xyz");
  });

  it("evita duplicação se receber prefixo duplicado (armadilha de formato)", () => {
    expect(normalizeAuthorUrn("urn:li:person:urn:li:person:abc123xyz")).toBe("urn:li:person:abc123xyz");
    expect(normalizeAuthorUrn("urn:li:person:urn:li:person:urn:li:person:abc123xyz")).toBe("urn:li:person:abc123xyz");
  });
});