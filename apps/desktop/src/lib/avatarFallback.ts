/**
 * Verifica se um URL de imagem pertence ao CDN do LinkedIn (licdn.com),
 * cujos URLs assinados expiram ao fim de alguns dias/semanas.
 */
export function isExpiringLinkedInCdnUrl(url?: string | null): boolean {
  const trimmed = url?.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === "licdn.com" || host.endsWith(".licdn.com");
  } catch {
    return /(?:^|\/|\.)licdn\.com(?:\/|$)/i.test(trimmed);
  }
}

/**
 * Constrói a lista ordenada e deduplicada de URLs candidatos para avatar:
 * - Se `profilePhotoUrl` for um URL de CDN do LinkedIn potencialmente expirado
 *   e existir um `sessionAvatarUrl` diferente (obtido no login OAuth recente),
 *   prioriza `[sessionAvatarUrl, profilePhotoUrl]` para evitar flicker e queda.
 * - Caso contrário (URL customizado ou único), preserva `[profilePhotoUrl, sessionAvatarUrl]`.
 */
export function buildAvatarCandidates(
  profilePhotoUrl?: string | null,
  sessionAvatarUrl?: string | null,
): string[] {
  const cleanProfile = profilePhotoUrl?.trim() || "";
  const cleanSession = sessionAvatarUrl?.trim() || "";

  const rawOrder =
    cleanProfile && cleanSession && cleanProfile !== cleanSession && isExpiringLinkedInCdnUrl(cleanProfile)
      ? [cleanSession, cleanProfile]
      : [cleanProfile, cleanSession];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of rawOrder) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    out.push(candidate);
  }
  return out;
}
