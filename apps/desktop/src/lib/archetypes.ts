/**
 * Arquétipos editoriais do Passo 1 do onboarding — e a sugestão de voz que cada
 * um deixa nos campos de Tom e Público-Alvo.
 *
 * AUDITORIA 2026-09-24 — porque é que isto saiu de dentro de `OnboardingPage`.
 *
 * 1. **Seleção dupla (achado 3.1).** `PersonaType` é uma partição com 5 valores
 *    (P1–P5) mas a grelha mostra 6 arquétipos, e três personas são partilhadas
 *    por dois cartões cada: P4 → `tech_founder` + `vc_investor`; P3 →
 *    `growth_gtm` + `domain_expert`; P2 → `contrarian` + `culture_builder`. Com
 *    a seleção expressa por `onboarding.persona === arch.persona`, clicar num
 *    cartão acendia o vizinho ao mesmo tempo — o utilizador não sabia qual
 *    tinha escolhido. A identidade da escolha passou a ser o `id` do cartão; a
 *    `persona` (P1–P5) continua a ser **o que o motor consome**, porque é ela
 *    que o `PERSONA_PRESETS` e o `content-engine` entendem.
 *
 * 2. **Fase A do plano de preenchimento.** O domínio já traz, por persona, um
 *    `voice.tone` e um `voice.audience` escritos por nós — mas o onboarding
 *    nunca os leu (só semeavam keywords em `lib/store.ts`). Aqui vive a
 *    tradução arquétipo → sugestão: zero IA, zero texto inventado no cliente.
 *
 * O que este módulo **não** decide: se a sugestão se aplica. Essa é a regra de
 * `applySuggestion`, que nunca passa por cima de texto escrito pela pessoa.
 */

import type { ComponentType } from "react";
import {
  Award,
  Brain,
  Compass,
  PieChart,
  Shield,
  Terminal,
  TrendingUp,
  Users,
} from "lucide-react";
import { getPersonaPreset, type PersonaType } from "@ghost/domain";

/** Uma opção da grelha bento do Passo 1. */
export interface ArchetypeOption {
  /** Identidade estável da escolha — distinta da persona (ver nota 1 acima). */
  id: string;
  /** Nível de carreira que o motor consome (P1–P5). */
  persona: PersonaType;
  categoryTag: string;
  title: string;
  description: string;
  cadence: string;
  icon: ComponentType<{ className?: string }>;
  isRecommended?: boolean;
}

/**
 * Os 8 arquétipos (cobrindo todas as personas P1–P5). A ordem é a da grelha;
 * `archetypeIdForPersona` depende dela para escolher um representante quando
 * só se conhece a persona (recalibração).
 */
export const ARCHETYPES: readonly ArchetypeOption[] = [
  {
    id: "career_starter",
    persona: "P1",
    categoryTag: "Início & Transição",
    title: "Início / Transição de Carreira",
    description:
      "Aprendizagens práticas, projetos reais e bastidores da mudança de área sem expor o empregador atual.",
    cadence: "1–2 posts/sem",
    icon: Compass,
  },
  {
    id: "tech_founder",
    persona: "P4",
    categoryTag: "Visionário & Operacional",
    title: "Tech Founder / C-Level",
    description:
      "Foco em lições de escala, cultura de produto, engenharia e decisões executivas de alto risco.",
    cadence: "3 posts/sem",
    icon: Terminal,
    isRecommended: true,
  },
  {
    id: "growth_gtm",
    persona: "P3",
    categoryTag: "Estratégico",
    title: "Growth & Go-To-Market",
    description:
      "Narrativas sobre aquisição, métricas de retenção, playbooks de receita e tração B2B escalável.",
    cadence: "Playbooks & Dados",
    icon: TrendingUp,
  },
  {
    id: "vc_investor",
    persona: "P4",
    categoryTag: "Mercado & Tese",
    title: "Venture Capital & Investor",
    description:
      "Análises macroeconómicas, teses de investimento, memos de due diligence e tendências de ecossistema.",
    cadence: "Teses Long-form",
    icon: PieChart,
  },
  {
    id: "domain_expert",
    persona: "P3",
    categoryTag: "Autoridade Técnica",
    title: "Domain Expert & Specialist",
    description:
      "Desmistificação de problemas complexos, artigos aprofundados e takeaways táticos sem buzzwords.",
    cadence: "Tutoriais & Análise",
    icon: Award,
  },
  {
    id: "contrarian",
    persona: "P2",
    categoryTag: "Desafio ao Status Quo",
    title: "Contrarian Thinker",
    description:
      "Provocação intelectual, desmontagem de dogmas corporativos e debates polarizadores de alto dwell time.",
    cadence: "Opinião & Debate",
    icon: Brain,
  },
  {
    id: "culture_builder",
    persona: "P2",
    categoryTag: "Pessoas & Execução",
    title: "Operator & Culture Builder",
    description:
      "Liderança empática, hiring, frameworks de autonomia de equipas e gestão sem microgestão.",
    cadence: "Frameworks de Gestão",
    icon: Users,
  },
  {
    id: "institutional_spokesperson",
    persona: "P5",
    categoryTag: "Comunicação Oficial",
    title: "Porta-voz Institucional",
    description:
      "Representação de marca, posicionamento público alinhado com compliance e comunicação para imprensa e parceiros.",
    cadence: "Revisão & Alinhamento",
    icon: Shield,
  },
];

export function archetypeById(id: string | null | undefined): ArchetypeOption | null {
  if (!id) return null;
  return ARCHETYPES.find((a) => a.id === id) ?? null;
}

/**
 * Um arquétipo representante de uma persona — usado **só** quando a persona já
 * foi decidida antes (recalibração de um workspace existente) e é preciso saber
 * que cartão mostrar aceso.
 */
export function archetypeIdForPersona(persona: PersonaType): string | null {
  return ARCHETYPES.find((a) => a.persona === persona)?.id ?? null;
}

/** A sugestão de voz que um arquétipo deixa nos campos do Passo 1. */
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
 * "tem texto" e "é do utilizador" **não** são a mesma coisa neste formulário:
 * o Tom nasce preenchido com um default do produto, que não é autoria de
 * ninguém e que por isso não pode bloquear a sugestão do arquétipo.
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
 * Regra do preenchimento assistido (Fase A) — o coração da correção de fricção:
 *
 *  - campo vazio → aceita sempre a proposta (apagar um campo não é uma
 *    afirmação; e uma conta antiga sem público-alvo tem de poder ser sugerida
 *    na recalibração);
 *  - campo ainda não tomado pela pessoa (default de fábrica ou sugestão
 *    anterior) → aceita a proposta, substituindo a sugestão antiga para que
 *    trocar de arquétipo atualize a voz — senão a sugestão de P4 ficava colada
 *    a uma escolha P2 e o utilizador via um texto que já não correspondia ao
 *    que tinha escolhido;
 *  - campo com texto **escrito ou escolhido pela pessoa** → devolvido intacto.
 *
 * Foi o segundo caso que a Fase A veio resolver: o Tom nasce preenchido com um
 * `default` do produto, e tratá-lo como autoria era suficiente para que a
 * sugestão do arquétipo nunca chegasse ao campo (apanhado por
 * `OnboardingPage.test.tsx`, Fase A).
 */
export function applySuggestion(
  current: SuggestionState,
  proposal: string,
): SuggestionState {
  // A única coisa que resiste a uma sugestão é texto da pessoa — texto a sério,
  // porque um campo apagado voltou a estar por preencher.
  if (isAuthored(current.source) && current.value.trim() !== "") return current;
  return { value: proposal, source: "suggested" };
}