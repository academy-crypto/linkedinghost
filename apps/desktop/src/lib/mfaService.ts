import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient } from "./authService";

export type MfaMode = "demo" | "cloud";

export interface TotpFactorSummary {
  id: string;
  friendlyName?: string;
  status: "verified" | "unverified";
  createdAt?: string;
}

export interface MfaStatus {
  mode: MfaMode;
  verified: boolean;
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  factors: TotpFactorSummary[];
  needsEnrollment: boolean;
}

export interface TotpEnrollmentData {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
  friendlyName?: string;
}

function requireMfaApi(client: SupabaseClient | null | undefined) {
  if (!client) {
    return null;
  }
  if (!client.auth?.mfa) {
    throw new Error("Serviço MFA (TOTP) indisponível nesta sessão cloud.");
  }
  return client.auth.mfa;
}

function normalizeTotpCode(code: string): string {
  const normalized = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) {
    throw new Error("Introduz um código TOTP válido de 6 dígitos.");
  }
  return normalized;
}

/**
 * Lista os fatores TOTP registados para o utilizador autenticado.
 * Em modo demo (sem cliente Supabase), devolve lista vazia.
 * Em sessão cloud sem API MFA disponível, falha fechado (lança erro).
 */
export async function listTotpFactors(
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<TotpFactorSummary[]> {
  const mfa = requireMfaApi(client);
  if (!mfa) return [];

  const { data, error } = await mfa.listFactors();
  if (error) {
    throw new Error(error.message || "Falha ao listar fatores MFA.");
  }

  const allFactors = data?.all ?? [];
  return allFactors
    .filter((factor) => factor.factor_type === "totp")
    .map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name,
      status: factor.status === "verified" ? "verified" : "unverified",
      createdAt: factor.created_at,
    }));
}

/**
 * Consulta o estado MFA (`aal1`/`aal2`) e os fatores TOTP disponíveis.
 * Apenas quando `client === null` (sem Supabase / modo demo offline) retorna
 * `{ mode: "demo", verified: true, ... }`.
 * Se houver cliente Supabase mas `auth.mfa` estiver ausente, falha fechado.
 */
export async function getMfaStatus(
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<MfaStatus> {
  const mfa = requireMfaApi(client);
  if (!mfa) {
    return {
      mode: "demo",
      verified: true,
      currentLevel: null,
      nextLevel: null,
      factors: [],
      needsEnrollment: false,
    };
  }

  const [aalRes, factorsRes] = await Promise.all([
    mfa.getAuthenticatorAssuranceLevel(),
    mfa.listFactors(),
  ]);

  if (aalRes.error) {
    throw new Error(aalRes.error.message || "Falha ao verificar nível de autenticação MFA.");
  }
  if (factorsRes.error) {
    throw new Error(factorsRes.error.message || "Falha ao carregar fatores TOTP.");
  }

  const currentLevel =
    aalRes.data?.currentLevel === "aal2"
      ? "aal2"
      : aalRes.data?.currentLevel === "aal1"
        ? "aal1"
        : null;
  const nextLevel =
    aalRes.data?.nextLevel === "aal2"
      ? "aal2"
      : aalRes.data?.nextLevel === "aal1"
        ? "aal1"
        : null;

  const allFactors = factorsRes.data?.all ?? [];
  const factors: TotpFactorSummary[] = allFactors
    .filter((factor) => factor.factor_type === "totp")
    .map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name,
      status: factor.status === "verified" ? "verified" : "unverified",
      createdAt: factor.created_at,
    }));

  const verifiedFactors = factors.filter((f) => f.status === "verified");

  return {
    mode: "cloud",
    verified: currentLevel === "aal2",
    currentLevel,
    nextLevel,
    factors,
    needsEnrollment: verifiedFactors.length === 0,
  };
}

/**
 * Inicia o registo (enrollment) de um novo fator TOTP no Supabase Auth.
 * Remove fatores TOTP não verificados prévios com o mesmo nome para evitar conflito.
 */
export async function enrollTotp(
  friendlyName = "Ghost Profile Admin",
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<TotpEnrollmentData> {
  const mfa = requireMfaApi(client);
  if (!mfa) {
    throw new Error("O registo MFA TOTP requer sessão cloud ativa.");
  }

  const existing = await listTotpFactors(client);
  for (const factor of existing) {
    if (factor.status === "unverified" && (!factor.friendlyName || factor.friendlyName === friendlyName)) {
      await mfa.unenroll({ factorId: factor.id });
    }
  }

  const hasVerifiedWithSameName = existing.some(
    (factor) => factor.status === "verified" && factor.friendlyName === friendlyName,
  );
  const resolvedFriendlyName = hasVerifiedWithSameName
    ? `${friendlyName} (${Math.random().toString(36).slice(2, 6).toUpperCase()})`
    : friendlyName;

  const { data, error } = await mfa.enroll({
    factorType: "totp",
    friendlyName: resolvedFriendlyName,
  });

  if (error || !data) {
    throw new Error(error?.message || "Não foi possível iniciar a configuração TOTP.");
  }

  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri,
    friendlyName: data.friendly_name,
  };
}

/**
 * Cria um desafio MFA para um fator TOTP registado.
 */
export async function challengeTotp(
  factorId: string,
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<{ challengeId: string }> {
  const mfa = requireMfaApi(client);
  if (!mfa) {
    throw new Error("A verificação MFA TOTP requer sessão cloud ativa.");
  }

  const { data, error } = await mfa.challenge({ factorId });
  if (error || !data) {
    throw new Error(error?.message || "Não foi possível criar o desafio TOTP.");
  }

  return { challengeId: data.id };
}

/**
 * Valida um código TOTP de 6 dígitos contra um desafio aberto.
 */
export async function verifyTotpChallenge(
  factorId: string,
  challengeId: string,
  code: string,
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<void> {
  const mfa = requireMfaApi(client);
  if (!mfa) {
    throw new Error("A verificação MFA TOTP requer sessão cloud ativa.");
  }

  const normalized = normalizeTotpCode(code);
  const { error } = await mfa.verify({
    factorId,
    challengeId,
    code: normalized,
  });

  if (error) {
    throw new Error(error.message || "Código TOTP inválido ou expirado.");
  }
}

/**
 * Executa `challenge` + `verify` para elevar a sessão de `aal1` para `aal2`
 * (ou confirmar o enrollment inicial de um fator TOTP).
 */
export async function verifyTotpCode(
  factorId: string,
  code: string,
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<void> {
  const normalized = normalizeTotpCode(code);
  const { challengeId } = await challengeTotp(factorId, client);
  await verifyTotpChallenge(factorId, challengeId, normalized, client);
}

/**
 * Remove um fator TOTP pelo respetivo `factorId`.
 */
export async function unenrollTotp(
  factorId: string,
  client: SupabaseClient | null = getSupabaseClient(),
): Promise<void> {
  const mfa = requireMfaApi(client);
  if (!mfa) {
    throw new Error("A remoção de fator MFA requer sessão cloud ativa.");
  }

  const { error } = await mfa.unenroll({ factorId });
  if (error) {
    throw new Error(error.message || "Não foi possível remover o fator TOTP.");
  }
}
