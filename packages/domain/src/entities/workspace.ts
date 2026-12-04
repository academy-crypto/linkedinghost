import { z } from "zod";
import { EvidenceRefSchema } from "./evidence.js";

/**
 * Personas do produto (PRD secção 4).
 * P1..P5 — cada uma tem presets de voz, keywords, volume e sensibilidade.
 */
export const PersonaTypeSchema = z.enum(["P1", "P2", "P3", "P4", "P5"]);
export type PersonaType = z.infer<typeof PersonaTypeSchema>;

/**
 * Rótulos legíveis do nível de carreira (P1–P5).
 *
 * A PERSONA (P1–P5) é o esqueleto que o produto já tinha e que continua a
 * governar presets de keywords, volume e sensibilidade. O que a Fase 2
 * acrescenta é cruzá-la com o NICHO, que passa a ser campo livre do
 * utilizador — o mesmo P3 é "diretor de segurança" ou "diretor clínico", e era
 * isso que o motor universal não conseguia distinguir. Daí os rótulos viverem
 * aqui, como dados, e não no texto dos prompts.
 */
export const CAREER_LEVEL_LABELS: Record<PersonaType, string> = {
  P1: "Início de carreira",
  P2: "Gestor de nível médio",
  P3: "Diretor / especialista sénior",
  P4: "C-level / fundador / marca",
  P5: "Porta-voz institucional",
};

/**
 * Volume de publicação esperado para a conta (afeta o calendário editorial).
 */
export const ContentVolumeSchema = z.enum(["low", "medium", "high"]);
export type ContentVolume = z.infer<typeof ContentVolumeSchema>;

/**
 * Sensibilidade de exposição: controla quanto do contexto real (empregador,
 * dados sensíveis) pode aparecer no conteúdo. P1 exige sensibilidade máxima
 * (não expor empregador atual); P4/P5 têm risco reputacional alto.
 */
export const SensitivityLevelSchema = z.enum([
  "standard", // P2, P3 — contexto geral sem segredos
  "high", // P1 — não expor empregador atual
  "critical", // P4, P5 — risco reputacional, revisão extra
]);
export type SensitivityLevel = z.infer<typeof SensitivityLevelSchema>;

/**
 * Dias da semana para janelas editoriais de publicação.
 */
export const EditorialDaySchema = z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export type EditorialDay = z.infer<typeof EditorialDaySchema>;

/**
 * Janela editorial preferencial (dia + hora HH:MM no fuso horário do workspace).
 */
export const PublishingWindowSchema = z.object({
  day: EditorialDaySchema,
  time: z.string().regex(/^\d{2}:\d{2}$/),
});
export type PublishingWindow = z.infer<typeof PublishingWindowSchema>;

export const DEFAULT_WORKSPACE_TIMEZONE = "Europe/Lisbon";

export const COMMON_WORKSPACE_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "Europe/Lisbon", label: "Lisboa / Madeira (Europe/Lisbon)" },
  { value: "Africa/Luanda", label: "Luanda (Africa/Luanda)" },
  { value: "Africa/Maputo", label: "Maputo (Africa/Maputo)" },
  { value: "America/Sao_Paulo", label: "São Paulo (America/Sao_Paulo)" },
  { value: "Europe/London", label: "Londres (Europe/London)" },
  { value: "Europe/Madrid", label: "Madrid (Europe/Madrid)" },
  { value: "Europe/Paris", label: "Paris (Europe/Paris)" },
  { value: "America/New_York", label: "Nova Iorque (America/New_York)" },
  { value: "UTC", label: "Tempo Universal Coordenado (UTC)" },
];

/**
 * Configuração de voz da conta (RF-07: trocar voz/público/volume não exige
 * alteração de código — é configuração por conta, nunca hardcoded).
 */
export const VoiceConfigSchema = z.object({
  /** Tom dominante, ex.: "próximo", "direto", "autoridade calma". */
  tone: z.string().max(80).default("neutro"),
  /** Público-alvo da conta, ex.: "gestores de produto em scale-ups". */
  audience: z.string().max(200).default(""),
  /** Idioma do conteúdo. Português inicial; preparado para inglês. */
  language: z.enum(["pt-PT", "pt-BR", "en-US"]).default("pt-PT"),
  /** Frequência alvo de publicação. */
  volume: ContentVolumeSchema.default("medium"),
  /**
   * Estilo de abertura preferido (uma das quatro estruturas de hook do gate).
   * null = sem preferência, o motor escolhe.
   */
  preferredHook: z.enum(["contradiction", "number_result", "story_open", "question_challenge", "polarizing_statement"]).nullable().default(null),
  /** Tópicos a evitar por política da conta. */
  offLimitsTopics: z.array(z.string()).default([]),
  /** Fuso horário IANA do workspace (Fase 2 — opcional para retrocompatibilidade). */
  timezone: z.string().max(80).optional(),
  /** Janelas preferenciais de publicação editorial (Fase 2). */
  publishingWindows: z.array(PublishingWindowSchema).max(14).optional(),
  /** Data ISO até à qual o Modo Pausa está ativo (opcional, sincronizado via `voice` JSONB). */
  pausedUntil: z.string().datetime().nullable().optional(),
});

/**
 * Quota mensal padrão de tokens de IA para workspaces NOVOS — fonte única de
 * verdade (DATA-01). Unificada em **100.000** para não reduzir a quota de quem
 * já corria com esse valor em MemoryStore/authService/quotaLoader (evitar
 * regressão silenciosa). O enforcement real lê `workspaces.ai_quota_monthly_tokens`
 * da DB (ai-gateway); esta constante é só o valor inicial/fallback.
 * "Quota por plano" (não constante) é trabalho futuro — TASK-06.
 */
export const DEFAULT_AI_QUOTA_MONTHLY_TOKENS = 100_000;

/**
 * Perfil editorial do workspace (Fase 2 — camada de dados do roadmap
 * `novas-features.md` §1). É o que o `ai-gateway` lê server-side e injeta no
 * prompt do motor, em vez de depender só das `variables` livres do cliente.
 *
 * Campos, com a razão de estar de cada um:
 *  - `niche` — o Topic DNA. O que o utilizador quer que o conteúdo cheire.
 *  - `audiencePriority` — público alvo prioritário (distinto de
 *    `voice.audience`, que é a descrição genérica e sem ordem; aqui é a quem
 *    se fala PRIMEIRO).
 *  - `bannedFramings` — frases e ENQUADRAMENTOS banidos: não são só palavras
 *    proibidas (isso já existe em `voice.offLimitsTopics` e nas regras de
 *    redação), são ângulos que o utilizador recusa ("case study disfarçado de
 *    lição", "humble brag"). É o que faltava para o motor universal servir
 *    perfis que não querem o registo habitual de LinkedIn.
 *  - `vocabulary` — vocabulário que o utilizador quer evitar (complementa o
 *    catálogo BANNED_WORDS, que é universal).
 *  - `evidence` — subconjunto do banco de evidências injetado no prompt. Sem
 *    isto o modelo não tem onde se apoiar para cumprir a exigência de "caso
 *    real ou número" e inventa.
 *
 * Todos opcionais por desenho: um workspace que exista antes desta migração
 * continua válido (parse tolerante, sem quebra de dados já gravados).
 */
export const ProfileSnapshotSchema = z.object({
  /** Nicho / Topic DNA, campo livre do utilizador. */
  niche: z.string().max(200).default(""),
  /** Público alvo prioritário. */
  audiencePriority: z.string().max(300).default(""),
  /** Frases e enquadramentos banidos. */
  bannedFramings: z.array(z.string().min(1).max(120)).max(50).default([]),
  /** Vocabulário a evitar, além do catálogo universal. */
  vocabulary: z.array(z.string().min(1).max(120)).max(50).default([]),
  /** Evidências injetáveis no prompt, no seu estado por omissão. */
  evidence: z.array(EvidenceRefSchema).max(50).default([]),
});
export type ProfileSnapshot = z.infer<typeof ProfileSnapshotSchema>;

/** Perfil por omissão: vazio e explícito, para o onboarding preencher. */
export const DEFAULT_PROFILE_SNAPSHOT: ProfileSnapshot = {
  niche: "",
  audiencePriority: "",
  bannedFramings: [],
  vocabulary: [],
  evidence: [],
};

/**
 * Uma conta (workspace) do Ghost Profile.
 * Todas as entidades de dados do utilizador estão isoladas por workspace_id
 * (RF-02) e protegidas por RLS com teste positivo e negativo.
 */
export const WorkspaceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  persona: PersonaTypeSchema,
  voice: VoiceConfigSchema,
  /**
   * Perfil editorial (Fase 2). Opcional e não com default: um `Workspace`
   * construído por código antigo (ou por um cliente que ainda não conhece o
   * campo) continua a ser um `Workspace` válido. Transformá-lo em obrigatório
   * obrigaria a tocar em todos os construtores do produto para adicionar um
   * campo que a maioria não tem o que lá pôr — e um campo obrigatório que se
   * preenche com vazio é pior do que um campo ausente, porque esconde a
   * diferença entre "não configurado" e "configurado em branco".
   */
  profile: ProfileSnapshotSchema.optional(),
  /** Quota mensal de tokens de IA (usada pelo ai-gateway — PLR secção 4; default unificado — ver DEFAULT_AI_QUOTA_MONTHLY_TOKENS). */
  aiQuotaMonthlyTokens: z.number().int().nonnegative().default(DEFAULT_AI_QUOTA_MONTHLY_TOKENS),
  aiQuotaUsedTokens: z.number().int().nonnegative().default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;
export type Workspace = z.infer<typeof WorkspaceSchema>;

/**
 * Config de voz neutra usada como fallback por MemoryStore e pela reconstrução
 * cloud (CLEAN-02: elimina o literal duplicado entre `store.ts` e `authService.ts`).
 * Não passa pelo parse do schema (o `audience` pode arrancar vazio); é só o ponto
 * de partida editável pelo utilizador no onboarding.
 */
export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  tone: "neutro",
  audience: "",
  language: "pt-PT",
  volume: "medium",
  preferredHook: null,
  offLimitsTopics: [],
};

/**
 * Papéis de utilizadores dentro de um workspace (RBAC).
 * owner: controlo total, faturação, gestão de membros e a secção
 *   Administração.
 * admin: aprova pedidos de upgrade/moderação e edita configuração
 *   partilhada (regras de redação, keyword profiles, documentos de
 *   referência) — NÃO tem acesso à secção Administração.
 * member: criação e agendamento de conteúdos.
 */
export const WorkspaceRoleSchema = z.enum(["owner", "admin", "member"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const WorkspaceMemberSchema = z.object({
  /**
   * Opcional no parse porque `workspace_members` na BD usa PK composta
   * `(workspace_id, user_id)` sem coluna `id`. Gera UUID local por omissão
   * para manter retrocompatibilidade com consumidores React/store.
   */
  id: z.string().uuid().default(() => crypto.randomUUID()),
  workspaceId: z.string().uuid(),
  userId: z.string().uuid(),
  email: z.string().email().optional(),
  name: z.string().optional(),
  role: WorkspaceRoleSchema,
  createdAt: z.string().datetime(),
  /** Opcional porque `workspace_members` na BD só persiste `created_at`. */
  updatedAt: z.string().datetime().optional(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;

/**
 * AUDITORIA 2026-09-20 — OUTBOX-02. Um convite pendente é uma entidade
 * diferente de um membro: não tem `userId` (a conta pode nem existir ainda),
 * porque essa é exactamente a informação que `invite_workspace_member`
 * resolve server-side — nunca inventada no cliente. Ver
 * 20260920300000_workspace_invitations.sql.
 */
export const WorkspaceInvitationStatusSchema = z.enum(["pending", "accepted", "revoked"]);
export type WorkspaceInvitationStatus = z.infer<typeof WorkspaceInvitationStatusSchema>;

export const WorkspaceInvitationSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  email: z.string().email(),
  role: z.enum(["admin", "member"]),
  status: WorkspaceInvitationStatusSchema,
  invitedBy: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WorkspaceInvitation = z.infer<typeof WorkspaceInvitationSchema>;

/** O que `inviteMember` devolve: ou entrou logo (conta já existia), ou ficou a aguardar. */
export type InviteMemberResult =
  | { status: "added"; member: WorkspaceMember }
  | { status: "pending"; invitation: WorkspaceInvitation };
