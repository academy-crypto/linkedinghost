import { describe, expect, it } from "vitest";
import { buildAuthorizeRedirect } from "./linkedinConnect";

describe("buildAuthorizeRedirect", () => {
  it("devolve erro quando não há clientId", async () => {
    const result = await buildAuthorizeRedirect({ redirectUri: "http://localhost/callback" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("client_id");
    }
  });

  it("devolve URL com state, response_type=code e code_challenge quando há clientId", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "test-client-123",
      redirectUri: "http://localhost/oauth/callback",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("response_type")).toBe("code");
      expect(url.searchParams.get("client_id")).toBe("test-client-123");
      expect(url.searchParams.get("state")).toBe(result.state);
      expect(url.searchParams.get("code_challenge")).toBeTruthy();
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(result.verifier).toBeTruthy();
    }
  });

  it("usa o clientId do config em vez do env", async () => {
    const result = await buildAuthorizeRedirect({
      clientId: "explicit-client",
      redirectUri: "http://localhost/callback",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const url = new URL(result.url);
      expect(url.searchParams.get("client_id")).toBe("explicit-client");
    }
  });
});