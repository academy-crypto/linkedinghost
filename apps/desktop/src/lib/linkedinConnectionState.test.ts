import { describe, expect, it } from "vitest";
import { linkedInConnectionState } from "./linkedinConnect";

const NOW = Date.parse("2026-09-19T12:00:00.000Z");
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

/**
 * AUDITORIA 2026-09-19 — o caso que se esquece sempre e é o perigoso.
 *
 * `expires_at` nulo não é boa notícia: acontece em ligações anteriores ao campo
 * existir e sempre que o callback OAuth grava o token mas falha a actualizar a
 * linha. O cálculo anterior (`expiresAt ? ... : false`) resolvia isso para "não
 * expirado", e a UI mostrava "Ligação ativa" por cima de um token que podia
 * estar morto há semanas — a publicação agendada falhava em silêncio.
 */
describe("linkedInConnectionState", () => {
  it("connected sem expiresAt NÃO é 'active' — é 'needs_reconnect'", () => {
    expect(linkedInConnectionState({ status: "connected" }, NOW)).toBe("needs_reconnect");
    expect(linkedInConnectionState({ status: "connected", expiresAt: null }, NOW)).toBe("needs_reconnect");
  });

  it("expiresAt ilegível também não passa por válido", () => {
    expect(linkedInConnectionState({ status: "connected", expiresAt: "ontem" }, NOW)).toBe("needs_reconnect");
  });

  it("token expirado é needs_reconnect", () => {
    expect(linkedInConnectionState({ status: "connected", expiresAt: inHours(-1) }, NOW)).toBe("needs_reconnect");
  });

  it("menos de 24h para expirar conta como aviso de reautenticação", () => {
    expect(linkedInConnectionState({ status: "connected", expiresAt: inHours(5) }, NOW)).toBe("expiring_soon");
    expect(linkedInConnectionState({ status: "connected", expiresAt: inHours(23) }, NOW)).toBe("expiring_soon");
  });

  it("token com folga é 'active'", () => {
    expect(linkedInConnectionState({ status: "connected", expiresAt: inHours(48) }, NOW)).toBe("active");
  });

  it("estados não-conectados são traduzidos sem ambiguidade", () => {
    expect(linkedInConnectionState(null, NOW)).toBe("not_connected");
    expect(linkedInConnectionState({ status: "pending" }, NOW)).toBe("not_connected");
    expect(linkedInConnectionState({ status: "revoked" }, NOW)).toBe("needs_reconnect");
    expect(linkedInConnectionState({ status: "expired" }, NOW)).toBe("needs_reconnect");
    expect(linkedInConnectionState({ status: "error" }, NOW)).toBe("needs_reconnect");
  });
});
