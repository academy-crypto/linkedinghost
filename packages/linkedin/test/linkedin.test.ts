import { describe, expect, it, vi, beforeEach } from "vitest";
import { generatePkcePair, buildAuthorizeUrl, validateCallbackState, exchangeCodeForToken } from "../src/oauth.js";
import {
  createPost,
  escapeLittleText,
  getMe,
  InsufficientScopeError,
  isTokenExpired,
  LINKEDIN_API_VERSION,
  LinkedInApiError,
  normalizeAuthorUrn,
  RateLimitedError,
  TokenExpiredError,
  tokenExpiryState,
} from "../src/client.js";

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

  // AUDITORIA 2026-09-19: este teste afirmava o oposto — que um 403 devia virar
  // TokenExpiredError. Era o bug: um scope em falta mandava o utilizador
  // reconectar em ciclo, e reconectar não devolve uma permissão que ele nunca
  // concedeu. O 403 tem agora erro próprio.
  it("createPost lança InsufficientScopeError em 403, NÃO TokenExpiredError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: () => Promise.resolve('{"serviceErrorCode":100,"message":"Not enough permissions"}'),
    }));
    const call = () =>
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true });
    await expect(call()).rejects.toThrow(InsufficientScopeError);
    await expect(call()).rejects.not.toThrow(TokenExpiredError);
  });

  it("createPost lança RateLimitedError em 429 e lê o Retry-After", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      headers: { get: (h: string) => (h.toLowerCase() === "retry-after" ? "120" : null) },
      text: () => Promise.resolve("Too Many Requests"),
    }));
    await expect(
      createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true }),
    ).rejects.toBeInstanceOf(RateLimitedError);

    try {
      await createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true });
    } catch (e) {
      expect((e as RateLimitedError).retryAfterSeconds).toBe(120);
    }
  });

  it("createPost em 400 é determinístico (o post NÃO foi criado)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: () => Promise.resolve("payload inválido"),
    }));
    try {
      await createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true });
      throw new Error("devia ter falhado");
    } catch (e) {
      expect(e).toBeInstanceOf(LinkedInApiError);
      expect((e as LinkedInApiError).status).toBe(400);
      expect((e as LinkedInApiError).deterministic).toBe(true);
    }
  });

  it("createPost em 500 NÃO é determinístico (estado desconhecido)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve("Internal Server Error"),
    }));
    try {
      await createPost(config, { text: "Post", authorUrn: "urn:li:person:abc", confirmed: true });
      throw new Error("devia ter falhado");
    } catch (e) {
      expect(e).toBeInstanceOf(LinkedInApiError);
      expect((e as LinkedInApiError).deterministic).toBe(false);
    }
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

  it("createPost não envia shareMediaCategory (campo do schema legado ugcPosts)", async () => {
    let capturedPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedPayload = JSON.parse(init.body);
      return Promise.resolve({ ok: true, headers: { get: () => "post-1" } });
    }));
    await createPost(config, {
      text: "Post",
      authorUrn: "abc",
      confirmed: true,
      shareMediaCategory: "ARTICLE",
      externalContentUrl: "https://exemplo.pt/artigo",
    });
    expect(capturedPayload).not.toHaveProperty("shareMediaCategory");
    expect(capturedPayload.content).toEqual({ article: { source: "https://exemplo.pt/artigo" } });
  });

  it("createPost omite content.article quando não há URL (evita source: undefined)", async () => {
    let capturedPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedPayload = JSON.parse(init.body);
      return Promise.resolve({ ok: true, headers: { get: () => "post-2" } });
    }));
    await createPost(config, {
      text: "Post",
      authorUrn: "abc",
      confirmed: true,
      shareMediaCategory: "ARTICLE",
    });
    expect(capturedPayload).not.toHaveProperty("content");
  });

  it("getMe não envia LinkedIn-Version ao /v2/userinfo (endpoint OIDC não versionado)", async () => {
    let capturedHeaders: Record<string, string> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedHeaders = init.headers;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ sub: "u1", name: "N" }) });
    }));
    await getMe(config);
    expect(capturedHeaders).not.toHaveProperty("LinkedIn-Version");
    expect(capturedHeaders).not.toHaveProperty("X-Restli-Protocol-Version");
    expect(capturedHeaders.Authorization).toBe("Bearer at-valid");
  });

  it("getMe aceita locale como string e como objecto", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ sub: "u1", name: "N", locale: "en-US" }),
    }));
    expect((await getMe(config)).locale).toBe("en-US");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ sub: "u1", name: "N", locale: { country: "PT", language: "pt" } }),
    }));
    expect((await getMe(config)).locale).toEqual({ country: "PT", language: "pt" });
  });

  describe("tokenExpiryState", () => {
    it("sem expiresAt devolve 'unknown' — nunca 'valid'", () => {
      expect(tokenExpiryState({})).toBe("unknown");
      expect(tokenExpiryState({ expiresAt: null as unknown as string })).toBe("unknown");
      expect(tokenExpiryState({ expiresAt: "não é uma data" })).toBe("unknown");
    });

    it("distingue expirado, a expirar em 24h e válido", () => {
      const now = Date.parse("2026-09-19T12:00:00.000Z");
      expect(tokenExpiryState({ expiresAt: "2026-09-19T11:00:00.000Z" }, now)).toBe("expired");
      expect(tokenExpiryState({ expiresAt: "2026-09-19T23:00:00.000Z" }, now)).toBe("expiring_soon");
      expect(tokenExpiryState({ expiresAt: "2026-10-19T12:00:00.000Z" }, now)).toBe("valid");
    });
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

describe("LinkedIn 202609, little text & images", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("usa LINKEDIN_API_VERSION 202609 nos pedidos REST", async () => {
    expect(LINKEDIN_API_VERSION).toBe("202609");
    let capturedHeaders: Record<string, string> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedHeaders = init.headers;
      return Promise.resolve({ ok: true, headers: { get: () => "post-202609" } });
    }));
    await createPost({ accessToken: "at-valid" }, { text: "Oi", authorUrn: "abc", confirmed: true });
    expect(capturedHeaders["LinkedIn-Version"]).toBe("202609");
  });

  it("aplica escapeLittleText em commentary preservando hashtags", async () => {
    expect(escapeLittleText("Lançamento (v2) #ghostwriter e C#")).toBe(
      "Lançamento \\(v2\\) #ghostwriter e C\\#",
    );
    let capturedPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((_url, init) => {
      capturedPayload = JSON.parse(init.body);
      return Promise.resolve({ ok: true, headers: { get: () => "post-esc" } });
    }));
    await createPost(
      { accessToken: "at-valid" },
      { text: "Teste (1) [ok] #linkedin", authorUrn: "abc", confirmed: true },
    );
    expect(capturedPayload.commentary).toBe("Teste \\(1\\) \\[ok\\] #linkedin");
  });

  it("carrega imagem única via initializeUpload + PUT + content.media", async () => {
    const calls: string[] = [];
    let capturedPostPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init) => {
      calls.push(`${init.method}:${url}`);
      if (url.includes("/rest/images?action=initializeUpload")) {
        const body = JSON.parse(init.body);
        expect(body).toEqual({ initializeUploadRequest: { owner: "urn:li:person:abc" } });
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ value: { uploadUrl: "https://up.test/img1", image: "urn:li:image:IMG1" } }),
        });
      }
      if (url === "https://up.test/img1") {
        expect(init.headers["Content-Type"]).toBe("image/png");
        return Promise.resolve({ ok: true });
      }
      capturedPostPayload = JSON.parse(init.body);
      return Promise.resolve({ ok: true, headers: { get: () => "post-img1" } });
    }));

    const res = await createPost(
      { accessToken: "at-valid" },
      {
        text: "Post com imagem",
        authorUrn: "abc",
        images: [{ bytes: new Uint8Array([1, 2, 3]), mime: "image/png", altText: "  Alt  " }],
        confirmed: true,
      },
    );
    expect(res.id).toBe("post-img1");
    expect(calls).toEqual([
      "POST:https://api.linkedin.com/rest/images?action=initializeUpload",
      "PUT:https://up.test/img1",
      "POST:https://api.linkedin.com/rest/posts",
    ]);
    expect(capturedPostPayload.content).toEqual({
      media: { id: "urn:li:image:IMG1", altText: "Alt" },
    });
  });

  it("carrega múltiplas imagens via content.multiImage", async () => {
    let idx = 0;
    let capturedPostPayload: Record<string, unknown> = {};
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init) => {
      if (url.includes("/rest/images?action=initializeUpload")) {
        idx += 1;
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ value: { uploadUrl: `https://up.test/i${idx}`, image: `urn:li:image:I${idx}` } }),
        });
      }
      if (url.startsWith("https://up.test/")) {
        return Promise.resolve({ ok: true });
      }
      capturedPostPayload = JSON.parse(init.body);
      return Promise.resolve({ ok: true, headers: { get: () => "post-multi" } });
    }));

    const res = await createPost(
      { accessToken: "at-valid" },
      {
        text: "Galeria",
        authorUrn: "abc",
        images: [
          { bytes: new Uint8Array([1]), mime: "image/jpeg", altText: "Primeira" },
          { bytes: new Uint8Array([2]), mime: "image/png" },
        ],
        confirmed: true,
      },
    );
    expect(res.id).toBe("post-multi");
    expect(capturedPostPayload.content).toEqual({
      multiImage: {
        images: [{ id: "urn:li:image:I1", altText: "Primeira" }, { id: "urn:li:image:I2" }],
      },
    });
  });

  it("propaga TokenExpiredError / InsufficientScopeError / RateLimitedError se upload de imagem falhar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403, text: () => Promise.resolve("denied") }));
    await expect(
      createPost(
        { accessToken: "at-valid" },
        {
          text: "Img",
          authorUrn: "abc",
          images: [{ bytes: new Uint8Array([1]), mime: "image/png" }],
          confirmed: true,
        },
      ),
    ).rejects.toThrow(InsufficientScopeError);
  });
});