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
 */
export const ProfileSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  linkedinProfileUrl: z.string().url().max(500).optional(),
  fullName: z.string().min(1).max(200),
  headline: z.string().max(300).optional(),
  summary: z.string().max(5000).optional(),
  experience: z.array(ExperienceItemSchema).default([]),
  skills: z.array(z.string().max(100)).default([]),
  languages: z.array(z.string().max(50)).default([]),
  photoUrl: z.string().url().max(2000).optional(),
  rawImportedAt: z.string().datetime().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type ExperienceItem = z.infer<typeof ExperienceItemSchema>;
export type Profile = z.infer<typeof ProfileSchema>;