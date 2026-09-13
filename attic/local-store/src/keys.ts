import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "./crypto.js";

/**
 * Chave de instalação (keyfile): 32 bytes aleatórios gerados na primeira
 * execução e guardados fora do SQLite (diretório de dados da app, permissões
 * restritas). Protege a cifra em repouso contra leitura casual do ficheiro de
 * base de dados ou backup. Na Fase 2/3 a chave pode ser derivada do login.
 */

const KEY_FILENAME = "installation.key";
const KEY_BYTES = 32;

export interface InstallationKey {
  /** Salt usado no PBKDF2 (16 bytes). */
  saltHex: string;
  /** Chave de instalação (32 bytes). */
  keyHex: string;
}

function hexEncode(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexDecode(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Cria o diretório de dados se necessário. */
export async function ensureDataDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

/** Carrega a chave de instalação ou cria-a na primeira execução. */
export async function loadOrCreateInstallationKey(
  dataDir: string,
): Promise<InstallationKey> {
  await ensureDataDir(dataDir);
  const path = join(dataDir, KEY_FILENAME);

  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as InstallationKey;
    if (
      typeof parsed.saltHex !== "string" ||
      typeof parsed.keyHex !== "string"
    ) {
      throw new Error("installation.key inválido");
    }
    return parsed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    // Primeira execução — gera nova chave.
    const salt = await randomBytes(16);
    const key = await randomBytes(KEY_BYTES);
    const record: InstallationKey = {
      saltHex: hexEncode(salt),
      keyHex: hexEncode(key),
    };
    await writeFile(path, JSON.stringify(record, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    // Garantir permissões restritas (no Windows o modo é um best-effort).
    try {
      await stat(path);
    } catch {
      /* ignore */
    }
    return record;
  }
}

export function installationKeyBytes(key: InstallationKey): Uint8Array {
  return hexDecode(key.keyHex);
}

export function installationSaltBytes(key: InstallationKey): Uint8Array {
  return hexDecode(key.saltHex);
}
