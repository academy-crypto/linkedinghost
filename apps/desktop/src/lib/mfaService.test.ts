// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as authService from "./authService";
import AdminMfaGate from "../components/AdminMfaGate";
import {
  challengeTotp,
  enrollTotp,
  getMfaStatus,
  listTotpFactors,
  unenrollTotp,
  verifyTotpChallenge,
  verifyTotpCode,
} from "./mfaService";

function createMfaMockClient(overrides?: Partial<{
  getAuthenticatorAssuranceLevel: ReturnType<typeof vi.fn>;
  listFactors: ReturnType<typeof vi.fn>;
  enroll: ReturnType<typeof vi.fn>;
  challenge: ReturnType<typeof vi.fn>;
  verify: ReturnType<typeof vi.fn>;
  unenroll: ReturnType<typeof vi.fn>;
}>) {
  const mfa = {
    getAuthenticatorAssuranceLevel:
      overrides?.getAuthenticatorAssuranceLevel ??
      vi.fn().mockResolvedValue({
        data: { currentLevel: "aal1", nextLevel: "aal2", currentAuthenticationMethods: ["password"] },
        error: null,
      }),
    listFactors:
      overrides?.listFactors ??
      vi.fn().mockResolvedValue({
        data: { all: [], totp: [], phone: [], webauthn: [] },
        error: null,
      }),
    enroll:
      overrides?.enroll ??
      vi.fn().mockResolvedValue({
        data: {
          id: "factor-new-1",
          type: "totp",
          friendly_name: "Ghost Profile Admin",
          totp: {
            qr_code: "<svg><rect/></svg>",
            secret: "JBSWY3DPEHPK3PXP",
            uri: "otpauth://totp/Ghost%20Profile?secret=JBSWY3DPEHPK3PXP",
          },
        },
        error: null,
      }),
    challenge:
      overrides?.challenge ??
      vi.fn().mockResolvedValue({
        data: { id: "challenge-1", type: "totp", expires_at: 9999999999 },
        error: null,
      }),
    verify:
      overrides?.verify ??
      vi.fn().mockResolvedValue({
        data: { access_token: "jwt-aal2" },
        error: null,
      }),
    unenroll:
      overrides?.unenroll ??
      vi.fn().mockResolvedValue({
        data: { id: "factor-old-1" },
        error: null,
      }),
  };

  return {
    client: { auth: { mfa } } as unknown as SupabaseClient,
    mfa,
  };
}

describe("mfaService", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("retorna modo demo verificado apenas quando client é null, e falha fechado quando client existe sem auth.mfa", async () => {
    expect(await getMfaStatus(null)).toEqual({
      mode: "demo",
      verified: true,
      currentLevel: null,
      nextLevel: null,
      factors: [],
      needsEnrollment: false,
    });
    expect(await listTotpFactors(null)).toEqual([]);

    const partialMock = { from: vi.fn() } as unknown as SupabaseClient;
    await expect(getMfaStatus(partialMock)).rejects.toThrow(/indisponível/i);
    await expect(listTotpFactors(partialMock)).rejects.toThrow(/indisponível/i);
  });

  it("identifica sessão cloud aal2 como verificada", async () => {
    const { client } = createMfaMockClient({
      getAuthenticatorAssuranceLevel: vi.fn().mockResolvedValue({
        data: { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: ["password", "totp"] },
        error: null,
      }),
      listFactors: vi.fn().mockResolvedValue({
        data: {
          all: [{ id: "f-1", factor_type: "totp", status: "verified", friendly_name: "Admin Key", created_at: "2026-09-20T00:00:00Z" }],
          totp: [{ id: "f-1", factor_type: "totp", status: "verified", friendly_name: "Admin Key", created_at: "2026-09-20T00:00:00Z" }],
        },
        error: null,
      }),
    });

    const status = await getMfaStatus(client);
    expect(status.mode).toBe("cloud");
    expect(status.verified).toBe(true);
    expect(status.currentLevel).toBe("aal2");
    expect(status.needsEnrollment).toBe(false);
    expect(status.factors).toHaveLength(1);
    expect(status.factors[0]!.id).toBe("f-1");
  });

  it("identifica sessão cloud aal1 com fator TOTP como pendente de verificação", async () => {
    const { client } = createMfaMockClient({
      listFactors: vi.fn().mockResolvedValue({
        data: {
          all: [{ id: "f-1", factor_type: "totp", status: "verified", friendly_name: "Admin Key" }],
          totp: [{ id: "f-1", factor_type: "totp", status: "verified", friendly_name: "Admin Key" }],
        },
        error: null,
      }),
    });

    const status = await getMfaStatus(client);
    expect(status.mode).toBe("cloud");
    expect(status.verified).toBe(false);
    expect(status.currentLevel).toBe("aal1");
    expect(status.nextLevel).toBe("aal2");
    expect(status.needsEnrollment).toBe(false);
  });

  it("identifica sessão cloud aal1 sem fatores verificados como needsEnrollment=true", async () => {
    const { client } = createMfaMockClient();
    const status = await getMfaStatus(client);
    expect(status.mode).toBe("cloud");
    expect(status.verified).toBe(false);
    expect(status.needsEnrollment).toBe(true);
  });

  it("enrollTotp remove fatores não verificados conflitantes e inicia enrollment TOTP", async () => {
    const unenroll = vi.fn().mockResolvedValue({ data: { id: "stale-1" }, error: null });
    const { client, mfa } = createMfaMockClient({
      listFactors: vi.fn().mockResolvedValue({
        data: {
          all: [{ id: "stale-1", factor_type: "totp", status: "unverified", friendly_name: "Ghost Profile Admin" }],
        },
        error: null,
      }),
      unenroll,
    });

    const enrolled = await enrollTotp("Ghost Profile Admin", client);
    expect(unenroll).toHaveBeenCalledWith({ factorId: "stale-1" });
    expect(mfa.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: "Ghost Profile Admin" });
    expect(enrolled.factorId).toBe("factor-new-1");
    expect(enrolled.secret).toBe("JBSWY3DPEHPK3PXP");
    expect(enrolled.qrCode).toContain("<svg");
  });

  it("enrollTotp adiciona sufixo ao friendlyName se já existir um fator verificado com o mesmo nome", async () => {
    const { client, mfa } = createMfaMockClient({
      listFactors: vi.fn().mockResolvedValue({
        data: {
          all: [{ id: "verified-1", factor_type: "totp", status: "verified", friendly_name: "Ghost Profile Admin" }],
        },
        error: null,
      }),
    });

    await enrollTotp("Ghost Profile Admin", client);
    expect(mfa.enroll).toHaveBeenCalledTimes(1);
    const callArg = mfa.enroll.mock.calls[0]![0] as { factorType: string; friendlyName: string };
    expect(callArg.factorType).toBe("totp");
    expect(callArg.friendlyName).not.toBe("Ghost Profile Admin");
    expect(callArg.friendlyName.startsWith("Ghost Profile Admin (")).toBe(true);
  });

  it("verifyTotpCode valida 6 dígitos e encadeia challenge + verify", async () => {
    const { client, mfa } = createMfaMockClient();

    await expect(verifyTotpCode("f-1", "12ab", client)).rejects.toThrow(/6 dígitos/);
    expect(mfa.challenge).not.toHaveBeenCalled();

    await verifyTotpCode("f-1", "123 456", client);
    expect(mfa.challenge).toHaveBeenCalledWith({ factorId: "f-1" });
    expect(mfa.verify).toHaveBeenCalledWith({
      factorId: "f-1",
      challengeId: "challenge-1",
      code: "123456",
    });
  });

  it("challengeTotp, verifyTotpChallenge e unenrollTotp propagam erros do Supabase", async () => {
    const { client } = createMfaMockClient({
      challenge: vi.fn().mockResolvedValue({ data: null, error: { message: "fator não encontrado" } }),
      verify: vi.fn().mockResolvedValue({ data: null, error: { message: "código expirado" } }),
      unenroll: vi.fn().mockResolvedValue({ data: null, error: { message: "sem permissão" } }),
    });

    await expect(challengeTotp("f-1", client)).rejects.toThrow(/fator não encontrado/);
    await expect(verifyTotpChallenge("f-1", "c-1", "654321", client)).rejects.toThrow(/código expirado/);
    await expect(unenrollTotp("f-1", client)).rejects.toThrow(/sem permissão/);
  });
});

describe("AdminMfaGate", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("desbloqueia conteúdo em modo demo sem pedir TOTP", async () => {
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(null);

    render(
      createElement(AdminMfaGate, null, createElement("div", null, "Conteúdo Admin Protegido")),
    );

    expect(await screen.findByText("Conteúdo Admin Protegido")).toBeTruthy();
  });

  it("pede código TOTP em sessão cloud aal1 com fator verificado e desbloqueia após validar para aal2", async () => {
    let currentLevel: "aal1" | "aal2" = "aal1";
    const { client } = createMfaMockClient({
      getAuthenticatorAssuranceLevel: vi.fn().mockImplementation(async () => ({
        data: { currentLevel, nextLevel: "aal2", currentAuthenticationMethods: ["password"] },
        error: null,
      })),
      listFactors: vi.fn().mockResolvedValue({
        data: {
          all: [{ id: "f-verified", factor_type: "totp", status: "verified", friendly_name: "Admin Key" }],
          totp: [{ id: "f-verified", factor_type: "totp", status: "verified", friendly_name: "Admin Key" }],
        },
        error: null,
      }),
      verify: vi.fn().mockImplementation(async () => {
        currentLevel = "aal2";
        return { data: { access_token: "jwt-aal2" }, error: null };
      }),
    });
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(client);

    render(
      createElement(AdminMfaGate, null, createElement("div", null, "Conteúdo Admin Protegido")),
    );

    expect(await screen.findByText(/Verificação em dois passos \(2FA\)/i)).toBeTruthy();
    expect(screen.queryByText("Conteúdo Admin Protegido")).toBeNull();

    const input = screen.getByLabelText(/Código TOTP/i);
    fireEvent.change(input, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /Validar e aceder/i }));

    await waitFor(() => {
      expect(screen.getByText("Conteúdo Admin Protegido")).toBeTruthy();
    });
  });

  it("guia enrollment TOTP (QR + segredo + verificação) quando cloud aal1 não tem fatores", async () => {
    let currentLevel: "aal1" | "aal2" = "aal1";
    let enrolledVerified = false;
    const { client } = createMfaMockClient({
      getAuthenticatorAssuranceLevel: vi.fn().mockImplementation(async () => ({
        data: { currentLevel, nextLevel: "aal2", currentAuthenticationMethods: ["password"] },
        error: null,
      })),
      listFactors: vi.fn().mockImplementation(async () => ({
        data: {
          all: enrolledVerified
            ? [{ id: "factor-new-1", factor_type: "totp", status: "verified" }]
            : [],
          totp: enrolledVerified
            ? [{ id: "factor-new-1", factor_type: "totp", status: "verified" }]
            : [],
        },
        error: null,
      })),
      verify: vi.fn().mockImplementation(async () => {
        currentLevel = "aal2";
        enrolledVerified = true;
        return { data: { access_token: "jwt-aal2" }, error: null };
      }),
    });
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(client);

    render(
      createElement(AdminMfaGate, null, createElement("div", null, "Conteúdo Admin Protegido")),
    );

    fireEvent.click(await screen.findByRole("button", { name: /Configurar autenticador TOTP/i }));
    expect(await screen.findByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
    expect(screen.getByAltText(/Código QR/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Introduz o código de 6 dígitos/i), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Validar e aceder/i }));

    await waitFor(() => {
      expect(screen.getByText("Conteúdo Admin Protegido")).toBeTruthy();
    });
  });

  it("falha fechado no AdminMfaGate quando o cliente Supabase existe mas auth.mfa está ausente", async () => {
    const partialClient = { from: vi.fn() } as unknown as SupabaseClient;
    vi.spyOn(authService, "getSupabaseClient").mockReturnValue(partialClient);

    render(
      createElement(AdminMfaGate, null, createElement("div", null, "Conteúdo Admin Protegido")),
    );

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Conteúdo Admin Protegido")).toBeNull();
  });
});
