/**
 * Construção e merge do `Profile` do domínio.
 *
 * Este módulo existe porque três sítios diferentes precisam de chegar a um
 * `Profile` gravável — onboarding, edição manual em Definições e os botões
 * "Guardar no perfil" dos geradores de IA do Architect — e cada um deles só
 * conhece uma fatia do perfil. Se cada um montasse o objecto à sua maneira, em
 * duas semanas os três guardavam versões diferentes do mesmo utilizador.
 *
 * A regra de ouro, partilhada por todos: **uma gravação nunca leva consigo os
 * campos que não tocou**. Faz-se merge sobre o perfil existente, não
 * substituição total.
 *
 * @module lib/profileMerge
 */

import { ExperienceItemSchema, ProfileSchema } from "@ghost/domain";
import type { ExperienceItem, Profile, ProfileStudioData, Workspace } from "@ghost/domain";

/**
 * Limites máximos dos campos de perfil, derivados do próprio `ProfileSchema`.
 *
 * O schema é a fonte de verdade dos limites (300 no headline, 5000 no about,
 * etc.). A UI não repete estes números à mão — este objecto é a única ponte
 * entre o schema e o `maxLength` de um input, de forma que um dia alterar o
 * schema altera o limite do formulário no mesmo commit.
 */
/**
 * Extrai o limite máximo de um `ZodString`. O Zod expõe-o como getter público
 * (`maxLength`) desde a 3.22 — usar `.max` não serve, é o método construtor.
 * `null` (campo sem limite) vira `undefined` para o `maxLength` do React.
 */
function maxOf(schema: { maxLength: number | null }): number | undefined {
  return schema.maxLength ?? undefined;
}

export const PROFILE_LIMITS = {
  fullName: maxOf(ProfileSchema.shape.fullName),
  headline: maxOf(ProfileSchema.shape.headline.unwrap()),
  summary: maxOf(ProfileSchema.shape.summary.unwrap()),
  industry: maxOf(ProfileSchema.shape.industry.unwrap()),
  location: maxOf(ProfileSchema.shape.location.unwrap()),
  // `skills`/`languages` são `ZodDefault<ZodArray<...>>`: é preciso
  // desembrulhar o default (`.removeDefault()`, no Zod v3) antes de chegar
  // ao elemento da lista.
  skill: maxOf(ProfileSchema.shape.skills.removeDefault().element),
  language: maxOf(ProfileSchema.shape.languages.removeDefault().element),
  experienceTitle: maxOf(ExperienceItemSchema.shape.title),
  experienceCompany: maxOf(ExperienceItemSchema.shape.company),
  experienceLocation: maxOf(ExperienceItemSchema.shape.location.unwrap()),
  /** `startDate` e `endDate` partilham o limite (30). */
  experienceDates: maxOf(ExperienceItemSchema.shape.startDate),
  experienceDescription: maxOf(ExperienceItemSchema.shape.description.unwrap()),
} as const;

/** Apenas os campos de proveniência — o que importa para a regra de merge. */
export type ProfileProvenance = Pick<
  Profile,
  "profileDataSource" | "profileImportedAt" | "rawImportedAt"
>;

/**
 * Monta o perfil base de um workspace: identidade preenchida, campos
 * editoriais vazios, sem experiência/skills/idiomas.
 *
 * É o ponto de partida quando ainda NÃO existe nenhum `Profile` gravado —
 * tanto no onboarding (`stubProfile`) como num "Guardar no perfil" disparado
 * antes de qualquer edição ter sido guardada. Os dois sítios usam esta
 * função: duas cópias destes valores-base divergem ao fim de um mês.
 */
export function emptyProfileFor(
  ws: Pick<Workspace, "id" | "name">,
  identity: { fullName?: string; photoUrl?: string },
  now = new Date().toISOString(),
): Profile {
  return {
    id: crypto.randomUUID(),
    workspaceId: ws.id,
    // A identidade vem da sessão (LinkedIn OAuth ou nome escrito no signup);
    // se não houver, o nome do workspace é a melhor aproximação que temos.
    fullName: identity.fullName?.trim() || ws.name,
    photoUrl: identity.photoUrl,
    headline: "",
    summary: "",
    industry: undefined,
    location: undefined,
    experience: [],
    skills: [],
    languages: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * REGRA DE PROVENIÊNCIA — o ponto mais frágil deste módulo.
 *
 * O badge "✓ Importado do LinkedIn em [data]" é a forma que o utilizador tem
 * de saber que aquele texto veio do export oficial do LinkedIn. Uma edição
 * manual pontual — corrigir uma headline, guardar uma sugestão da IA — NÃO
 * pode apagar esse rasto: o texto base continua a ter vindo do import, e o
 * utilizador ficaria com um perfil que ele importou a parecer preenchido à
 * mão sem razão.
 *
 * Por isso o `incoming` manual só ganha quando não há origem anterior. Um
 * import, esse sim, repinta sempre a proveniência (é uma fonte nova e
 * intencional de dados).
 *
 * `now` é parâmetro em vez de `new Date()` inline para a função ser pura e
 * determinística no teste.
 */
export function mergeProfileProvenance(
  current: ProfileProvenance | null | undefined,
  incoming: NonNullable<Profile["profileDataSource"]>,
  now: string,
): ProfileProvenance {
  if (incoming === "csv_import") {
    return {
      profileDataSource: "csv_import",
      profileImportedAt: now,
      // O CSV do export não traz "raw" à parte; preserva-se se já existia.
      rawImportedAt: current?.rawImportedAt,
    };
  }

  // incoming === "manual": nunca silenciosamente o rasto de um import.
  if (current?.profileDataSource === "csv_import") {
    return {
      profileDataSource: "csv_import",
      profileImportedAt: current.profileImportedAt,
      rawImportedAt: current.rawImportedAt,
    };
  }

  return { profileDataSource: "manual" };
}

/** Campos do perfil que uma edição pode trazer. Ausente = não tocado. */
export interface ProfilePatch {
  fullName?: string;
  photoUrl?: string;
  linkedinProfileUrl?: string;
  headline?: string;
  summary?: string;
  industry?: string;
  location?: string;
  experience?: ExperienceItem[];
  skills?: string[];
  languages?: string[];
  studioData?: ProfileStudioData;
}

/**
 * Faz merge profundo de `studioData` e `sectionStates` para que editar uma
 * secção do Estúdio nunca apague as outras secções ou estados de auditoria.
 */
export function mergeStudioData(
  current: ProfileStudioData | undefined,
  incoming: ProfileStudioData | undefined,
): ProfileStudioData | undefined {
  if (!current && !incoming) return undefined;
  if (!incoming) return current;
  if (!current) return incoming;
  return {
    ...current,
    ...incoming,
    sectionStates:
      current.sectionStates || incoming.sectionStates
        ? {
            ...(current.sectionStates ?? {}),
            ...(incoming.sectionStates ?? {}),
          }
        : undefined,
  };
}

/**
 * Aplica um patch ao perfil existente sem apagar o que o patch não toca.
 *
 * `current` é o perfil gravado (pode não existir); `base` é o perfil base do
 * workspace, usado só quando não há `current` — passa-se `emptyProfileFor(...)`.
 * A proveniência é sempre decidida por `mergeProfileProvenance`, nunca pelo
 * caller, para a regra viver num sítio só.
 */
export function applyProfilePatch(
  current: Profile | null,
  base: Profile,
  patch: ProfilePatch,
  incoming: NonNullable<Profile["profileDataSource"]>,
  now = new Date().toISOString(),
): Profile {
  const mergedBase = current ?? base;
  const { studioData: incomingStudioData, ...restPatch } = patch;
  const mergedStudioData = mergeStudioData(mergedBase.studioData, incomingStudioData);
  return {
    ...mergedBase,
    ...restPatch,
    ...(mergedStudioData ? { studioData: mergedStudioData } : {}),
    ...mergeProfileProvenance(current, incoming, now),
    updatedAt: now,
  };
}
