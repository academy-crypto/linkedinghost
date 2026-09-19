import { describe, expect, it } from "vitest";
import { friendlySyncError } from "./syncErrors";

const RLS_RAW = 'sync: upsert workspaces falhou: new row violates row-level security policy for table "workspaces"';

describe("friendlySyncError", () => {
  it("nunca deixa o texto do Postgres chegar à mensagem do utilizador", () => {
    const out = friendlySyncError(RLS_RAW)!;
    expect(out.kind).toBe("permission");
    expect(out.message).not.toMatch(/row-level security/i);
    expect(out.message).not.toMatch(/workspaces/);
    expect(out.message).not.toMatch(/policy|upsert|table/i);
    // E o detalhe original não se perde — só muda de destinatário.
    expect(out.detail).toBe(RLS_RAW);
  });

  it("a mensagem de permissão é acionável", () => {
    expect(friendlySyncError(RLS_RAW)!.message).toMatch(/permissão/i);
    expect(friendlySyncError(RLS_RAW)!.message).toMatch(/sessão/i);
  });

  it("distingue falta de rede de falta de permissão", () => {
    const offline = friendlySyncError("TypeError: Failed to fetch")!;
    expect(offline.kind).toBe("offline");
    expect(offline.message).toMatch(/ligação/i);
  });

  it("um erro nosso é assumido como nosso, não atirado ao utilizador", () => {
    const internal = friendlySyncError('sync: entidade desconhecida "workspace_member"')!;
    expect(internal.kind).toBe("internal");
    expect(internal.message).toMatch(/problema da aplicação/i);
    expect(internal.message).not.toMatch(/workspace_member/);
  });

  it("um erro desconhecido cai numa mensagem neutra, nunca no texto cru", () => {
    const raw = "PGRST301: JWSError JWSInvalidSignature";
    const out = friendlySyncError(raw)!;
    expect(out.message).not.toContain("JWSError");
    expect(out.detail).toBe(raw);
  });

  it("sem erro devolve null (não inventa um problema)", () => {
    expect(friendlySyncError(undefined)).toBeNull();
    expect(friendlySyncError("")).toBeNull();
    expect(friendlySyncError("   ")).toBeNull();
  });
});
