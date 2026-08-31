import type { PostEngagement } from "../entities/engagement.js";

/**
 * Matriz de diagnóstico determinística de um post publicado (RF-3.2) — sem
 * chamada a modelo: a partir dos números de um post devolve badges e
 * recomendações acionáveis. Pode devolver várias diagnoses para o mesmo post.
 *
 * Limiares (documentados; calibráveis com dados reais):
 *   IMPRESSIONS_HIGH = 500  — "alcance/perfil views alto"
 *   COMMENTS_LOW     = 3    — "poucos comentários"
 *   COMMENTS_HIGH    = 5    — "comentários altos"
 *   IMPRESSIONS_LOW  = 200  — "alcance baixo"
 *   SAVES_HIGH       = 5    — "saves altos"
 *   ENGAGEMENT_LOW   = 10   — "sem engagement" (likes+comments+shares)
 *
 * Nota: o PostEngagement não tem campo "profile views"; o padrão 4 usa as
 * impressões (alcance) como proxy do "perfil visto" e a soma likes+comments
 * +shares como engagement.
 */

export const IMPRESSIONS_HIGH = 500;
export const COMMENTS_LOW = 3;
export const COMMENTS_HIGH = 5;
export const IMPRESSIONS_LOW = 200;
export const SAVES_HIGH = 5;
export const ENGAGEMENT_LOW = 10;

export interface PostDiagnosis {
  badge: string;
  recommendation: string;
}

export type DiagnosisInput = Pick<
  PostEngagement,
  "likes" | "comments" | "shares" | "impressions" | "saves"
>;

export function diagnosePost(e: DiagnosisInput): PostDiagnosis[] {
  const out: PostDiagnosis[] = [];
  const engagement = e.likes + e.comments + e.shares;

  // Padrão 1 — alcance alto + poucos comentários: o hook prendeu, o CTA não.
  if (e.impressions >= IMPRESSIONS_HIGH && e.comments < COMMENTS_LOW) {
    out.push({
      badge: "hook funcionou, CTA fraco",
      recommendation: "revê a pergunta final (CTA) — falta uma call to action específica",
    });
  }

  // Padrão 2 — comentários altos + alcance baixo: as primeiras linhas não prenderam.
  if (e.comments >= COMMENTS_HIGH && e.impressions < IMPRESSIONS_LOW) {
    out.push({
      badge: "hook fraco nas 2 primeiras linhas",
      recommendation: "reescreve o hook — as 2 primeiras linhas não levam a abrir",
    });
  }

  // Padrão 3 — saves altos: conteúdo save-worthy, reforça o formato.
  if (e.saves >= SAVES_HIGH) {
    out.push({
      badge: "conteúdo save-worthy",
      recommendation: "reforça este formato — o público quer guardar e reutilizar",
    });
  }

  // Padrão 4 — alcance alto sem engagement: o perfil é legível, a distribuição falha.
  if (e.impressions >= IMPRESSIONS_HIGH && engagement < ENGAGEMENT_LOW) {
    out.push({
      badge: "posicionamento legível, distribuição fraca",
      recommendation: "aumenta a distribuição — partilha em horários e formatos diferentes",
    });
  }

  return out;
}
