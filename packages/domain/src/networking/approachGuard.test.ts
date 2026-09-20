import { describe, expect, it } from "vitest";
import {
  APPROACH_MIN_COMMENT_DAYS,
  canRequestConnection,
  type ApproachGuardInput,
} from "./approachGuard.js";

const NOW = "2026-09-01T00:00:00.000Z";

function daysAgo(days: number): string {
  return new Date(new Date(NOW).getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

function input(contact: ApproachGuardInput["contact"]): ApproachGuardInput {
  return { contact, now: NOW };
}

describe("ApproachGuardService (RF-4.2)", () => {
  it("bloqueia convite a tier 1 sem atividade de comentário registada", () => {
    const r = canRequestConnection(
      input({ tier: 1, connectionPhase: "observing", commentActivityStartedAt: null }),
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBeDefined();
  });

  it("permite convite a tier 1 com atividade de comentário há ≥14 dias", () => {
    const r = canRequestConnection(
      input({
        tier: 1,
        connectionPhase: "commenting",
        commentActivityStartedAt: daysAgo(APPROACH_MIN_COMMENT_DAYS),
      }),
    );
    expect(r.allowed).toBe(true);
  });

  it("bloqueia convite a tier 2 com atividade de comentário <14 dias", () => {
    const r = canRequestConnection(
      input({
        tier: 2,
        connectionPhase: "commenting",
        commentActivityStartedAt: daysAgo(APPROACH_MIN_COMMENT_DAYS - 1),
      }),
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBeDefined();
  });

  it("permite convite a tier 3 mesmo sem atividade de comentário", () => {
    const r = canRequestConnection(
      input({ tier: 3, connectionPhase: "observing", commentActivityStartedAt: null }),
    );
    expect(r.allowed).toBe(true);
  });

  it("bloqueia convite duplicado quando connectionPhase já é connect_requested", () => {
    const r = canRequestConnection(
      input({ tier: 3, connectionPhase: "connect_requested", commentActivityStartedAt: null }),
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBe("já conectado");
  });

  it("DOMAIN-01: timestamp corrompido (NaN) NÃO autoriza o convite", () => {
    // Antes: `NaN < 14` é false → devolvia allowed: true silenciosamente.
    const r = canRequestConnection(
      input({
        tier: 1,
        connectionPhase: "commenting",
        commentActivityStartedAt: "nao-e-uma-data",
      }),
    );
    expect(r.allowed).toBe(false);
    expect(r.reason).toBeDefined();
  });

  it("DOMAIN-01: `now` inválido (NaN) também não autoriza o convite", () => {
    const r = canRequestConnection({
      contact: {
        tier: 1,
        connectionPhase: "commenting",
        commentActivityStartedAt: daysAgo(APPROACH_MIN_COMMENT_DAYS),
      },
      now: "tambem-nao-e-uma-data",
    });
    expect(r.allowed).toBe(false);
  });
});
