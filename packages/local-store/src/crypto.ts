/**
 * Cifra em repouso para o SQLite local (PLR secção 4 / PRD RF não-funcional).
 * AES-256-GCM com chave derivada por PBKDF2 (310 000 iterações — OWASP).
 * Usa Web Crypto (`crypto.subtle`) — disponível em Node 20+ e nos webviews.
 *
 * Formato do payload: `v1:<iv_b64>:<tag_b64>:<ciphertext_b64>`
 */

export const CRYPTO_VERSION = "v1";
export const PBKDF2_ITERATIONS = 310_000;
export const KEY_BYTES = 32;
const IV_BYTES = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Converte um Uint8Array (possivelmente sobre ArrayBufferLike) em ArrayBuffer puro. */
function asArrayBuffer(u8: Uint8Array): ArrayBuffer {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
}

/** Gera bytes aleatórios criptograficamente seguros. */
export async function randomBytes(size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** Deriva a chave de dados (AES-256-GCM) a partir de uma chave de instalação. */
export async function deriveDataKey(
  installationKey: Uint8Array,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(installationKey),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: asArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Cifra uma string com AES-256-GCM (AAD = versão do formato). */
export async function encryptString(
  key: CryptoKey,
  plaintext: string,
): Promise<string> {
  const iv = await randomBytes(IV_BYTES);
  const aad = encoder.encode(CRYPTO_VERSION);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: asArrayBuffer(iv), additionalData: aad },
    key,
    encoder.encode(plaintext),
  );
  // AES-GCM concatena ciphertext || tag (16 bytes finais).
  const ct = new Uint8Array(ciphertext);
  const tag = ct.slice(ct.length - 16);
  const body = ct.slice(0, ct.length - 16);
  return [
    CRYPTO_VERSION,
    bytesToB64(iv),
    bytesToB64(tag),
    bytesToB64(body),
  ].join(":");
}

/** Descifra uma string no formato `v1:...`. Lança em payload inválido/tag falhada. */
export async function decryptString(
  key: CryptoKey,
  payload: string,
): Promise<string> {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== CRYPTO_VERSION) {
    throw new Error(`crypto: formato de payload desconhecido (${parts[0]})`);
  }
  const [, ivB64, tagB64, bodyB64] = parts as [string, string, string, string];
  const iv = b64ToBytes(ivB64);
  const tag = b64ToBytes(tagB64);
  const body = b64ToBytes(bodyB64);
  const combined = new Uint8Array(body.length + tag.length);
  combined.set(body, 0);
  combined.set(tag, body.length);

  const aad = encoder.encode(CRYPTO_VERSION);
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: asArrayBuffer(iv),
      additionalData: aad,
    },
    key,
    asArrayBuffer(combined),
  );
  return decoder.decode(plain);
}

/** Cifra uma string em base64url (para campos de indexação como chaves). */
export function toB64Url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Verifica se uma string parece já estar cifrada neste formato. */
export function isEncrypted(value: string): boolean {
  return value.startsWith(`${CRYPTO_VERSION}:`);
}
