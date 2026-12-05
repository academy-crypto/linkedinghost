import { describe, expect, it } from "vitest";
import { buildAvatarCandidates, isExpiringLinkedInCdnUrl } from "./avatarFallback";

describe("avatarFallback", () => {
  it("deteta URLs do CDN licdn.com como expiravéis", () => {
    expect(isExpiringLinkedInCdnUrl("https://media.licdn.com/dms/image/v2/abc/profile.jpg")).toBe(true);
    expect(isExpiringLinkedInCdnUrl("https://licdn.com/avatar.png")).toBe(true);
    expect(isExpiringLinkedInCdnUrl("https://cdn.example.com/avatar.png")).toBe(false);
    expect(isExpiringLinkedInCdnUrl("")).toBe(false);
    expect(isExpiringLinkedInCdnUrl(null)).toBe(false);
  });

  it("prioriza o avatar da sessão quando o do perfil é um CDN licdn.com potencialmente expirado", () => {
    const stale = "https://media.licdn.com/dms/image/v2/stale-token/photo.jpg";
    const fresh = "https://media.licdn.com/dms/image/v2/fresh-token/photo.jpg";
    expect(buildAvatarCandidates(stale, fresh)).toEqual([fresh, stale]);
  });

  it("prioriza URL customizado do perfil quando não é licdn.com", () => {
    const custom = "https://example.com/luciano.webp";
    const session = "https://media.licdn.com/dms/image/v2/fresh-token/photo.jpg";
    expect(buildAvatarCandidates(custom, session)).toEqual([custom, session]);
  });

  it("deduplica URLs idênticos e ignora vazios ou espaços", () => {
    const url = "https://media.licdn.com/dms/image/v2/same/photo.jpg";
    expect(buildAvatarCandidates(url, url)).toEqual([url]);
    expect(buildAvatarCandidates("   ", `  ${url}  `)).toEqual([url]);
    expect(buildAvatarCandidates(null, undefined)).toEqual([]);
  });
});
