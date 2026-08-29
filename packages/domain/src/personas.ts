import type {
  ContentVolume,
  PersonaType,
  SensitivityLevel,
  VoiceConfig,
} from "./entities/workspace.js";
import type { StoryCategory } from "./entities/story.js";

/**
 * Preset de persona: configuração inicial de voz, keywords, volume de
 * publicação e sensibilidade de dados. Mantém-se configuração por conta
 * (RF-07) — o preset apenas semeia a conta; nunca é hardcoded no motor.
 */
export interface PersonaPreset {
  persona: PersonaType;
  label: string;
  /** Voz inicial sugerida para a conta. */
  voice: VoiceConfig;
  /** Keywords prioritárias iniciais sugeridas por persona. */
  priorityKeywords: string[];
  /** Keywords de diferenciação iniciais. */
  differentiationKeywords: string[];
  volume: ContentVolume;
  sensitivity: SensitivityLevel;
  /** Categorias de história mais relevantes para a persona. */
  preferredStoryCategories: StoryCategory[];
  /** Modo de entrega preferido. */
  deliveryMode: "per_post" | "bulk";
}

export const PERSONA_PRESETS: Record<PersonaType, PersonaPreset> = {
  P1: {
    persona: "P1",
    label: "Início de carreira",
    voice: {
      tone: "próximo, curioso e em aprendizagem",
      audience: "profissionais a começar a carreira ou a mudar de área",
      language: "pt-PT",
      volume: "low",
      preferredHook: "story_open",
      offLimitsTopics: [],
    },
    priorityKeywords: ["crescimento", "aprendizagem", "primeiros passos"],
    differentiationKeywords: ["início de carreira", "mudança de área"],
    volume: "low",
    // P1: maior sensibilidade em não expor o empregador atual.
    sensitivity: "high",
    preferredStoryCategories: ["learning", "failure"],
    deliveryMode: "per_post",
  },
  P2: {
    persona: "P2",
    label: "Gestor de nível médio",
    voice: {
      tone: "prático, direto e orientado a equipas",
      audience: "gestores e líderes de equipa em empresas em crescimento",
      language: "pt-PT",
      volume: "high",
      preferredHook: "question_challenge",
      offLimitsTopics: [],
    },
    priorityKeywords: ["liderança", "gestão de equipa", "decisão"],
    differentiationKeywords: ["liderança prática", "escala de equipas"],
    volume: "high",
    sensitivity: "standard",
    preferredStoryCategories: ["decision", "team", "win"],
    deliveryMode: "per_post",
  },
  P3: {
    persona: "P3",
    label: "Diretor / especialista sénior",
    voice: {
      tone: "autoridade, com opinião forte e dados",
      audience: "decisores e pares da mesma especialidade",
      language: "pt-PT",
      volume: "medium",
      preferredHook: "number_result",
      offLimitsTopics: [],
    },
    priorityKeywords: ["estratégia", "resultados", "especialização"],
    differentiationKeywords: ["referência técnica", "casos reais"],
    volume: "medium",
    sensitivity: "standard",
    preferredStoryCategories: ["win", "decision", "vision"],
    deliveryMode: "per_post",
  },
  P4: {
    persona: "P4",
    label: "C-level / fundador / marca",
    voice: {
      tone: "visão, concisão e liderança",
      audience: "investidores, parceiros e liderança de mercado",
      language: "pt-PT",
      volume: "low",
      preferredHook: "contradiction",
      offLimitsTopics: ["resultados não auditados", "informação insider"],
    },
    priorityKeywords: ["visão", "crescimento", "mercado"],
    differentiationKeywords: ["fundador", "liderança executiva"],
    volume: "low",
    // P4: risco reputacional alto — entrega em bloco, aprovação rápida.
    sensitivity: "critical",
    preferredStoryCategories: ["vision", "brand", "win"],
    deliveryMode: "bulk",
  },
  P5: {
    persona: "P5",
    label: "Porta-voz institucional",
    voice: {
      tone: "institucional, cuidada e alinhada com a marca",
      audience: "imprensa, parceiros e comunidade da organização",
      language: "pt-PT",
      volume: "low",
      preferredHook: "story_open",
      offLimitsTopics: ["dados não públicos", "informação regulada"],
    },
    priorityKeywords: ["marca", "organização", "responsabilidade"],
    differentiationKeywords: ["porta-voz", "representação de marca"],
    volume: "low",
    // P5: camada extra de redação de dados sensíveis + aprovação por terceiro.
    sensitivity: "critical",
    preferredStoryCategories: ["brand", "vision"],
    deliveryMode: "bulk",
  },
};

export function getPersonaPreset(persona: PersonaType): PersonaPreset {
  return PERSONA_PRESETS[persona];
}
