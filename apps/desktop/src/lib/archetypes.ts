/**
 * Arquétipos editoriais do Passo 1 do onboarding — mapeados 1:1 para P1–P5 —
 * e ideias iniciais para o Passo 2.
 */

import type { ComponentType } from "react";
import { Award, Compass, Shield, Terminal, Users } from "lucide-react";
import { getPersonaPreset, type PersonaType } from "@ghost/domain";

/** Uma opção de arquétipo editorial no Passo 1 do onboarding. */
export interface ArchetypeOption {
  /** Identidade estável da escolha. */
  id: string;
  /** Nível de carreira que o motor consome (P1–P5). */
  persona: PersonaType;
  categoryTag: string;
  title: string;
  description: string;
  cadence: string;
  icon: ComponentType<{ className?: string }>;
  isRecommended?: boolean;
  isSecondary?: boolean;
}

/** Os 4 arquétipos principais (P1–P4) apresentados em grelha no Passo 1. */
export const PRIMARY_ARCHETYPES: readonly ArchetypeOption[] = [
  {
    id: "career_starter",
    persona: "P1",
    categoryTag: "Carreira & Transição",
    title: "Crescer na carreira",
    description: "Partilha aprendizagens e projetos reais, sem expor o teu empregador.",
    cadence: "1–2 posts/sem",
    icon: Compass,
    isSecondary: false,
  },
  {
    id: "team_leader",
    persona: "P2",
    categoryTag: "Liderança & Equipas",
    title: "Liderar equipas e execução",
    description: "Decisões práticas, gestão do dia a dia e cultura sem clichés.",
    cadence: "2 posts/sem",
    icon: Users,
    isSecondary: false,
  },
  {
    id: "domain_authority",
    persona: "P3",
    categoryTag: "Especialidade",
    title: "Autoridade técnica ou comercial",
    description: "Análises concretas, casos reais e método na tua área.",
    cadence: "2–3 posts/sem",
    icon: Award,
    isSecondary: false,
  },
  {
    id: "executive_founder",
    persona: "P4",
    categoryTag: "Direção & Negócio",
    title: "Liderança executiva / Fundador",
    description: "Visão estratégica, decisões de impacto e construção de negócio.",
    cadence: "3 posts/sem",
    icon: Terminal,
    isRecommended: true,
    isSecondary: false,
  },
];

/** Opção secundária institucional (P5). */
export const INSTITUTIONAL_ARCHETYPE: ArchetypeOption = {
  id: "institutional_spokesperson",
  persona: "P5",
  categoryTag: "Institucional",
  title: "Porta-voz institucional",
  description: "Comunicação oficial alinhada com a marca e parceiros.",
  cadence: "Revisão & Alinhamento",
  icon: Shield,
  isSecondary: true,
};

/** Todos os 5 arquétipos (1:1 com P1–P5). */
export const ARCHETYPES: readonly ArchetypeOption[] = [
  ...PRIMARY_ARCHETYPES,
  INSTITUTIONAL_ARCHETYPE,
];

/** 3 ideias iniciais clicáveis por persona para acelerar o Passo 2. */
export const STARTER_POST_IDEAS: Record<
  PersonaType,
  readonly { label: string; prompt: string }[]
> = {
  P1: [
    {
      label: "Erro que me ensinou mais",
      prompt:
        "Conta um erro técnico ou de projeto que cometeste recentemente e o que mudou na forma como trabalhas hoje.",
    },
    {
      label: "Projeto fora da zona de conforto",
      prompt:
        "Partilha uma tarefa ou projeto novo que assumiste, o maior obstáculo que encontraste e como o desbloqueaste.",
    },
    {
      label: "Conselho que gostaria de ter tido",
      prompt:
        "Escreve sobre uma aprendizagem prática dos últimos meses que teria poupado tempo a alguém a entrar na tua área.",
    },
  ],
  P2: [
    {
      label: "Decisão difícil com a equipa",
      prompt:
        "Descreve uma decisão recente de prioridade ou reorganização que tomaste com a equipa e o critério que usaste.",
    },
    {
      label: "Hábito que melhorou a entrega",
      prompt:
        "Partilha uma mudança simples de processo ou reunião que reduziu ruído e deu mais autonomia à tua equipa.",
    },
    {
      label: "Feedback que mudou uma conversa",
      prompt:
        "Conta como geriste uma conversa difícil ou alinhamento de expectativas mantendo clareza e confiança.",
    },
  ],
  P3: [
    {
      label: "Mito comum na tua área",
      prompt:
        "Identifica uma prática muito repetida no teu setor que não funciona na realidade e explica o que fazes em alternativa.",
    },
    {
      label: "Caso real e método aplicado",
      prompt:
        "Resume um problema concreto de um cliente ou operação, o diagnóstico inicial e o método que resolveu o bloqueio.",
    },
    {
      label: "Checklist antes de decidir",
      prompt:
        "Partilha os 3 critérios objetivos que avalias antes de recomendar ou aprovar uma solução técnica ou comercial.",
    },
  ],
  P4: [
    {
      label: "Trade-off estratégico recente",
      prompt:
        "Explica uma oportunidade que decidiste recusar recentemente para proteger o foco do negócio e o que aprendeste com isso.",
    },
    {
      label: "O que mudou na forma de liderar",
      prompt:
        "Partilha uma lição de escala sobre delegação, cultura ou alinhamento executivo que só percebeste depois de crescer.",
    },
    {
      label: "Sinal de mercado que poucos veem",
      prompt:
        "Comenta uma mudança real no comportamento dos teus clientes ou parceiros e como estão a adaptar a estratégia.",
    },
  ],
  P5: [
    {
      label: "Marco ou parceria institucional",
      prompt:
        "Apresenta uma iniciativa, parceria ou marco recente da organização, destacando o impacto concreto para clientes e comunidade.",
    },
    {
      label: "Compromisso e transparência",
      prompt:
        "Partilha a posição oficial da organização sobre uma tendência ou desafio do setor, com foco em responsabilidade e factos.",
    },
    {
      label: "Reconhecimento da equipa",
      prompt:
        "Destaca um resultado coletivo ou projeto de referência da instituição, valorizando as pessoas e os parceiros envolvidos.",
    },
  ],
};

export function archetypeById(id: string | null | undefined): ArchetypeOption | null {
  if (!id) return null;
  return ARCHETYPES.find((a) => a.id === id) ?? null;
}

/**
 * Um arquétipo representante de uma persona — útil quando só se conhece
 * a persona (P1–P5) e é preciso saber que cartão mostrar selecionado.
 */
export function archetypeIdForPersona(persona: PersonaType): string | null {
  return ARCHETYPES.find((a) => a.persona === persona)?.id ?? null;
}

/** A sugestão de voz que um arquétipo deixa para o workspace. */
export interface ArchetypeVoiceSuggestion {
  tone: string;
  goals: string;
}

/**
 * Lê o preset da persona do arquétipo. É a única fonte de texto: nada aqui é
 * escrito no cliente, portanto a sugestão nunca contradiz o que o motor recebe.
 */
export function archetypeVoiceSuggestion(arch: ArchetypeOption): ArchetypeVoiceSuggestion {
  const preset = getPersonaPreset(arch.persona);
  return { tone: preset.voice.tone, goals: preset.voice.audience };
}

/**
 * De onde veio o valor de um campo. Três estados, e não dois booleanos, porque
 * "tem texto" e "é do utilizador" não são a mesma coisa num formulário assistido.
 */
export type FieldSource =
  /** Por preencher — ou com o valor de fábrica, que não é escolha de ninguém. */
  | "default"
  /** Veio da sugestão do arquétipo; pode ser substituído por outra sugestão. */
  | "suggested"
  /** Escrito ou escolhido pela pessoa. Nenhuma sugestão lhe toca. */
  | "authored";

/** Estado de um campo sujeito a sugestão. */
export interface SuggestionState {
  value: string;
  source: FieldSource;
}

/** true só quando a pessoa já tomou o campo para si. */
export function isAuthored(source: FieldSource): boolean {
  return source === "authored";
}

/**
 * Regra do preenchimento assistido:
 *  - campo vazio ou ainda não tomado pela pessoa (`default`/`suggested`) → aceita a proposta;
 *  - campo com texto escrito ou escolhido pela pessoa (`authored` não vazio) → devolvido intacto.
 */
export function applySuggestion(
  current: SuggestionState,
  proposal: string,
): SuggestionState {
  if (isAuthored(current.source) && current.value.trim() !== "") return current;
  return { value: proposal, source: "suggested" };
}
