import { describe, expect, it } from "vitest";
import {
  deriveDataKey,
  encryptString,
  decryptString,
  randomBytes,
  isEncrypted,
} from "../src/crypto.js";

describe("crypto", () => {
  it("faz round-trip de cifra/descifra", async () => {
    const salt = await randomBytes(16);
    const key = await deriveDataKey(await randomBytes(32), salt);
    const secret = "história confidencial com nome de cliente";
    const payload = await encryptString(key, secret);
    expect(payload.startsWith("v1:")).toBe(true);
    expect(payload).not.toContain(secret);
    await expect(decryptString(key, payload)).resolves.toBe(secret);
  });

  it("gera payloads únicos para o mesmo texto (IV aleatório)", async () => {
    const salt = await randomBytes(16);
    const key = await deriveDataKey(await randomBytes(32), salt);
    const a = await encryptString(key, "mesmo texto");
    const b = await encryptString(key, "mesmo texto");
    expect(a).not.toBe(b);
  });

  it("rejeita payload adulterado (tag AES-GCM)", async () => {
    const salt = await randomBytes(16);
    const key = await deriveDataKey(await randomBytes(32), salt);
    const payload = await encryptString(key, "conteúdo original");
    const parts = payload.split(":");
    parts[3] = parts[3]!.replace(/.$/, parts[3]!.endsWith("A") ? "B" : "A");
    await expect(decryptString(key, parts.join(":"))).rejects.toThrow();
  });

  it("falha a descifrar com chave errada", async () => {
    const key = await deriveDataKey(await randomBytes(32), await randomBytes(16));
    const other = await deriveDataKey(await randomBytes(32), await randomBytes(16));
    const payload = await encryptString(key, "segredo");
    await expect(decryptString(other, payload)).rejects.toThrow();
  });

  it("isEncrypted identifica payloads no formato v1", () => {
    expect(isEncrypted("v1:abc:def:ghi")).toBe(true);
    expect(isEncrypted("texto simples")).toBe(false);
    expect(isEncrypted("")).toBe(false);
  });
});
