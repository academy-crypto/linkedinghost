import { z } from "zod";

/**
 * Limites reais do LinkedIn usados pelo Estúdio de Ensaio & Auditoria de Perfil.
 * Mantidos à parte de `ProfileSchema` para preservar retrocompatibilidade de
 * registos antigos e testes existentes.
 */
export const LINKEDIN_PROFILE_LIMITS = {
  headline: 220,
  headlineFeedCutoff: 80,
  summary: 2600,
  summaryFoldDesktop: 265,
  summaryFoldMobile: 210,
  experienceDescription: 2000,
  topSkills: 5,
  servicesMax: 10,
  featuredMax: 3,
  experienceMax: 15,
  educationMax: 10,
  certificationsMax: 20,
  projectsMax: 15,
  skillsMax: 50,
  recommendationsMax: 10,
  languagesMax: 10,
} as const;

export const ProfileSectionKeySchema = z.enum([
  "hero",
  "about",
  "services",
  "featured",
  "activity",
  "experience",
  "education",
  "certifications",
  "projects",
  "skills",
  "recommendations",
  "languages",
]);
export type ProfileSectionKey = z.infer<typeof ProfileSectionKeySchema>;

export const ProfileSectionStatusSchema = z.enum([
  "empty",
  "draft",
  "needs_changes",
  "ai_approved",
  "applied_linkedin",
  "locally_modified",
]);
export type ProfileSectionStatus = z.infer<typeof ProfileSectionStatusSchema>;

export const SectionAuditRubricItemSchema = z.object({
  criterion: z.string().min(1).max(200),
  score: z.number().min(0).max(100),
  feedback: z.string().max(600),
});
export type SectionAuditRubricItem = z.infer<typeof SectionAuditRubricItemSchema>;

export const SectionAuditIssueSchema = z.object({
  problem: z.string().min(1).max(400),
  why: z.string().max(500),
  fix: z.string().max(500),
});
export type SectionAuditIssue = z.infer<typeof SectionAuditIssueSchema>;

export const SectionAuditResultSchema = z.object({
  score: z.number().min(0).max(100),
  verdict: z.enum(["approved", "needs_changes"]),
  summary: z.string().max(800),
  criteria: z.array(SectionAuditRubricItemSchema).default([]),
  issues: z.array(SectionAuditIssueSchema).default([]),
  strengths: z.array(z.string().max(400)).default([]),
  aiRunId: z.string().nullable().optional(),
  auditedAt: z.string(),
});
export type SectionAuditResult = z.infer<typeof SectionAuditResultSchema>;

export const SectionStateSchema = z.object({
  status: ProfileSectionStatusSchema.default("empty"),
  score: z.number().min(0).max(100).optional(),
  lastAudit: SectionAuditResultSchema.optional(),
  approvedAt: z.string().optional(),
  appliedAt: z.string().optional(),
  contentHash: z.string().max(128).optional(),
});
export type SectionState = z.infer<typeof SectionStateSchema>;

export const ProfileServiceItemSchema = z.object({
  title: z.string().min(1).max(140),
  description: z.string().max(500).optional(),
});
export type ProfileServiceItem = z.infer<typeof ProfileServiceItemSchema>;

export const ProfileFeaturedItemSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(["post", "document", "link"]).default("link"),
  title: z.string().min(1).max(180),
  description: z.string().max(500).optional(),
  url: z.string().max(1000).optional(),
});
export type ProfileFeaturedItem = z.infer<typeof ProfileFeaturedItemSchema>;

export const ProfileEducationItemSchema = z.object({
  school: z.string().min(1).max(200),
  degree: z.string().max(200).optional(),
  fieldOfStudy: z.string().max(200).optional(),
  startDate: z.string().max(30).optional(),
  endDate: z.string().max(30).optional(),
  description: z.string().max(1500).optional(),
});
export type ProfileEducationItem = z.infer<typeof ProfileEducationItemSchema>;

export const ProfileCertificationItemSchema = z.object({
  name: z.string().min(1).max(200),
  issuer: z.string().min(1).max(200),
  issueDate: z.string().max(30).optional(),
  credentialUrl: z.string().max(1000).optional(),
});
export type ProfileCertificationItem = z.infer<typeof ProfileCertificationItemSchema>;

export const ProfileProjectItemSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  url: z.string().max(1000).optional(),
  startDate: z.string().max(30).optional(),
  endDate: z.string().max(30).optional(),
});
export type ProfileProjectItem = z.infer<typeof ProfileProjectItemSchema>;

export const ProfileRecommendationItemSchema = z.object({
  authorName: z.string().min(1).max(200),
  authorHeadline: z.string().max(240).optional(),
  relationship: z.string().max(200).optional(),
  direction: z.enum(["received", "given"]).default("received"),
  text: z.string().min(1).max(3000),
});
export type ProfileRecommendationItem = z.infer<typeof ProfileRecommendationItemSchema>;

export const ProfileLanguageDetailSchema = z.object({
  name: z.string().min(1).max(80),
  proficiency: z.string().max(100).default("Profissional"),
});
export type ProfileLanguageDetail = z.infer<typeof ProfileLanguageDetailSchema>;

export const ProfileStudioDataSchema = z.object({
  bannerUrl: z.string().max(200000).optional(),
  bannerHeadline: z.string().max(220).optional(),
  ctaLabel: z.string().max(80).optional(),
  ctaUrl: z.string().max(1000).optional(),
  profileLanguage: z.string().max(60).optional(),
  customPublicUrl: z.string().max(300).optional(),
  topSkills: z.array(z.string().max(100)).max(5).optional(),
  services: z.array(ProfileServiceItemSchema).max(10).optional(),
  featured: z.array(ProfileFeaturedItemSchema).max(6).optional(),
  education: z.array(ProfileEducationItemSchema).max(15).optional(),
  certifications: z.array(ProfileCertificationItemSchema).max(30).optional(),
  projects: z.array(ProfileProjectItemSchema).max(20).optional(),
  recommendations: z.array(ProfileRecommendationItemSchema).max(20).optional(),
  languagesDetailed: z.array(ProfileLanguageDetailSchema).max(15).optional(),
  sectionStates: z.record(ProfileSectionKeySchema, SectionStateSchema).optional(),
});
export type ProfileStudioData = z.infer<typeof ProfileStudioDataSchema>;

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
  /** Dados estruturados do Estúdio de Ensaio & Auditoria por secção. */
  studioData: ProfileStudioDataSchema.optional(),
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