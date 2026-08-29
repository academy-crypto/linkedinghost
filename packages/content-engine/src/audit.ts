import type { Profile, ProfileAudit } from "@ghost/domain";

/**
 * Auditoria do perfil (Jornada 1, passo 2; PRD funcionalidade P0).
 * Função pura: avalia a completude do perfil (0–100), identifica forças,
 * lacunas, oportunidades e recomendações. Sem chamadas de IA no MVP.
 */

interface AuditComponent {
  score: number;
  max: number;
  name: string;
  ok: boolean;
  feedback?: string;
}

function headlineScore(profile: Profile): AuditComponent {
  const h = profile.headline ?? "";
  if (h.length >= 40) return { score: 20, max: 20, name: "headline", ok: true };
  if (h.length >= 15) return { score: 10, max: 20, name: "headline", ok: false, feedback: "A headline é curta — inclui a tua função e o valor que entregas." };
  return { score: 0, max: 20, name: "headline", ok: false, feedback: "Sem headline: define a tua função e proposta de valor em menos de 220 caracteres." };
}

function summaryScore(profile: Profile): AuditComponent {
  const s = profile.summary ?? "";
  if (s.length >= 300) return { score: 25, max: 25, name: "summary", ok: true };
  if (s.length >= 100) return { score: 15, max: 25, name: "summary", ok: false, feedback: "O resumo está curto — desenvolve em 3–5 parágrafos com contexto, resultados e objetivos." };
  return { score: 0, max: 25, name: "summary", ok: false, feedback: "Sem resumo: escreve a tua história em primeira pessoa com números." };
}

function experienceScore(profile: Profile): AuditComponent {
  const withDesc = profile.experience.filter((e) => (e.description ?? "").length >= 50);
  if (withDesc.length >= 2) return { score: 25, max: 25, name: "experiência", ok: true };
  if (withDesc.length >= 1) return { score: 15, max: 25, name: "experiência", ok: false, feedback: "Adiciona descrições de resultados (números) às experiências." };
  return { score: 0, max: 25, name: "experiência", ok: false, feedback: "Sem experiência com descrição: documenta funções e resultados com métricas." };
}

function skillsScore(profile: Profile): AuditComponent {
  const n = profile.skills.length;
  if (n >= 10) return { score: 15, max: 15, name: "skills", ok: true };
  if (n >= 5) return { score: 10, max: 15, name: "skills", ok: false, feedback: "Adiciona mais skills (10+ melhora a descoberta por keywords)." };
  return { score: 0, max: 15, name: "skills", ok: false, feedback: "Poucas skills: lista 10+ competências relevantes à tua área." };
}

function photoScore(profile: Profile): AuditComponent {
  if (profile.photoUrl) return { score: 10, max: 10, name: "foto", ok: true };
  return { score: 0, max: 10, name: "foto", ok: false, feedback: "Sem foto de perfil profissional: perfis com foto têm muito mais visualizações." };
}

function languagesScore(profile: Profile): AuditComponent {
  if (profile.languages.length > 0) return { score: 5, max: 5, name: "idiomas", ok: true };
  return { score: 0, max: 5, name: "idiomas", ok: false, feedback: "Indica os idiomas que falas." };
}

/**
 * Audita o perfil e devolve um ProfileAudit com score e recomendações.
 * O aiRunId fica null no MVP offline (sem AI run).
 */
export function auditProfile(profile: Profile): ProfileAudit {
  const components = [
    headlineScore(profile),
    summaryScore(profile),
    experienceScore(profile),
    skillsScore(profile),
    photoScore(profile),
    languagesScore(profile),
  ];

  const completenessScore = components.reduce((acc, c) => acc + c.score, 0);
  const strengths = components.filter((c) => c.ok).map((c) => c.name);
  const weaknesses = components.filter((c) => !c.ok).map((c) => c.name);
  const opportunities = components
    .filter((c) => !c.ok && c.feedback)
    .map((c) => c.feedback!)
    .slice(0, 5);

  const recommendations =
    completenessScore >= 80
      ? ["Perfil forte. Foca agora em conteúdo regular e networking."]
      : opportunities;

  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    workspaceId: profile.workspaceId,
    profileId: profile.id,
    status: "completed",
    completenessScore,
    strengths,
    weaknesses,
    opportunities,
    recommendations,
    aiRunId: null,
    createdAt: now,
    updatedAt: now,
  };
}
