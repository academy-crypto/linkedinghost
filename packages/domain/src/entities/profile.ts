import { z } from "zod";

/**
 * Uma entrada de experiência no perfil LinkedIn.
 */
export const ExperienceItemSchema = z.object({
  title: z.string().min(1).max(200),
  company: z.string().min(1).max(200),
  location: z.string().max(200).optional(),
  startDate: z.string().min(1).max(30),
  endDate: z.string().max(30).optional(),
  description: z.string().max(5000).optional(),
  isCurrent: z.boolean().default(false),
});

/**
 * Perfil LinkedIn do utilizador (importado manualmente ou via API).
 * Nenhum scraping ou automação de browser (ADR-004).
 *
 * Campos de proveniência:
 *  - `profileDataSource`: "manual" (preenchido campo a campo) ou "csv_import"
 *    (importado via Profile.csv do export oficial do LinkedIn).
 *  - `profileImportedAt`: ISO timestamp do momento do import.
 *
 * O import do Profile.csv mapeia apenas: Headline → headline, Summary → summary,
 * Industry → industry, Geo Location → location. Os campos Address, Birth Date,
 * Zip Code e Maiden Name são SEMPRE descartados no parse e nunca persistidos aqui.
 */
export const ProfileSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  linkedinProfileUrl: z.string().url().max(500).optional(),
  fullName: z.string().min(1).max(200),
  headline: z.string().max(300).optional(),
  summary: z.string().max(5000).optional(),
  /** Sector de actividade (ex: "Computer Software"). Mapeado de Industry no Profile.csv. */
  industry: z.string().max(200).optional(),
  /** Localização geográfica (ex: "Lisbon, Portugal"). Mapeado de Geo Location no Profile.csv. */
  location: z.string().max(200).optional(),
  experience: z.array(ExperienceItemSchema).default([]),
  skills: z.array(z.string().max(100)).default([]),
  languages: z.array(z.string().max(50)).default([]),
  photoUrl: z.string().url().max(2000).optional(),
  /** Origem dos dados do perfil: preenchimento manual ou import do Profile.csv oficial. */
  profileDataSource: z.enum(["manual", "csv_import"]).optional(),
  /** ISO timestamp do momento de importação via Profile.csv (null = nunca importado). */
  profileImportedAt: z.string().datetime().optional(),
  rawImportedAt: z.string().datetime().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type ExperienceItem = z.infer<typeof ExperienceItemSchema>;
export type Profile = z.infer<typeof ProfileSchema>;