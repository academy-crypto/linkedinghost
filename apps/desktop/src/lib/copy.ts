/**
 * Glossário único de linguagem visível ao utilizador.
 *
 * Auditoria de integração ponta-a-ponta (2026-09-18): a app mostrava chaves de
 * enum (`three_acts`), nomes de infraestrutura (`Supabase`, `Edge Function`,
 * `Vault`) e códigos internos de requisito (`RF-01`, `RF-03`) em ecrãs de
 * utilizador final. Este ficheiro é o sítio único onde essa tradução vive — não
 * criar um segundo sistema paralelo de strings noutro módulo.
 *
 * Regra: o mesmo termo técnico tem uma e uma só tradução amigável em toda a app.
 */

import type { GateCheckKey } from "@ghost/domain";

/**
 * Rótulos dos critérios do gate editorial. A chave técnica nunca aparece na UI;
 * aparece este rótulo, seguido da `message` que o próprio gate produz.
 */
export const ROTULOS_GATE: Record<GateCheckKey, string> = {
  hook_present: "Gancho nas primeiras linhas",
  three_acts: "Estrutura em três atos",
  min_keywords: "Palavras-chave do teu perfil",
  cta_specific: "Pergunta final específica",
  max_hashtags: "Limite de hashtags",
  no_redaction_terms: "Sem termos confidenciais",
  no_forbidden_cliches: "Sem clichés de LinkedIn",
  no_employer_reference: "Sem referência ao empregador",
  no_forbidden_transitions: "Sem transições batidas",
  no_dashes: "Sem travessões",
  no_title_case: "Títulos em frase normal",
  evidence_sourced: "Números com origem no teu banco de evidências",
};

/** Rótulo do critério, com recurso seguro para chaves futuras ainda sem tradução. */
export function rotuloGate(key: string): string {
  return ROTULOS_GATE[key as GateCheckKey] ?? key.replace(/_/g, " ");
}

/** Estado do gate, em palavras. */
export function estadoGate(status: string): string {
  return status === "approved" ? "Aprovado" : "Por rever";
}

/**
 * Traduz um erro técnico (rede, sessão, permissões, servidor) para uma frase que
 * o utilizador entende e que diz o que fazer a seguir.
 *
 * Não engole o erro: o original continua a ir para a consola nos sítios onde já
 * era registado. Isto trata só do que aparece no ecrã.
 */
export function mensagemDeErro(e: unknown, fallback: string): string {
  const bruto = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const t = bruto.toLowerCase();

  if (!bruto) return fallback;

  if (/failed to fetch|networkerror|network request failed|err_internet|offline/.test(t)) {
    return "Sem ligação ao servidor. Verifica a internet — o teu trabalho fica guardado e é enviado assim que voltares a ficar online.";
  }
  if (/\b401\b|jwt|invalid token|token expired|not authenticated|sessão expirou/.test(t)) {
    return "A tua sessão expirou. Entra outra vez para continuares.";
  }
  if (/\b403\b|row-level security|rls|42501|permission denied|not authorized/.test(t)) {
    return "Não tens permissão para esta ação nesta conta. Fala com o proprietário da conta.";
  }
  if (/\b409\b|duplicate key|already exists|23505/.test(t)) {
    return "Este registo já existe. Atualiza a página para veres a versão mais recente.";
  }
  if (/\b429\b|rate limit|too many requests/.test(t)) {
    return "Demasiados pedidos seguidos. Espera um minuto e tenta de novo.";
  }
  if (/quota|créditos|credits|insufficient/.test(t)) {
    return "Não há créditos suficientes para esta ação. Vê o saldo em Planos & Subscrição.";
  }
  if (/\b5\d\d\b|internal server error|timeout|timed out/.test(t)) {
    return "O serviço não respondeu a tempo. Tenta outra vez dentro de instantes.";
  }

  // Erro de domínio escrito por nós (frase em português, sem ruído técnico):
  // esse pode passar tal e qual.
  if (/^[A-Za-zÀ-ÿ0-9 ,.:;()'"%€+-]+$/.test(bruto) && !/[{}[\]<>_]|https?:\/\//.test(bruto)) {
    return bruto;
  }

  return fallback;
}

/** Estados de uma publicação, como o utilizador os lê no calendário e nas métricas. */
export const ROTULOS_ESTADO_POST: Record<string, string> = {
  draft: "Rascunho",
  approved: "Aprovado",
  scheduled: "Agendado",
  published: "Publicado",
  overdue: "Atrasado",
  failed: "Não saiu",
};

/** Rótulo do estado de uma publicação, com recurso seguro para estados futuros. */
export function rotuloEstadoPost(status: string): string {
  return ROTULOS_ESTADO_POST[status] ?? status;
}

/**
 * Nomes amigáveis dos campos de perfil sujeitos a redação.
 *
 * `redactImportedProfile` (domínio) devolve as **chaves técnicas** dos campos
 * que alterou — `headline`, `summary`, `industry`, `location` — porque é assim
 * que a entidade está modelada. Isso não pode ir para o ecrã: é a mesma classe
 * de fuga que este ficheiro existe para evitar (`three_acts` no Gate). O onboarding
 * usa isto para dizer «protegi o teu título do perfil e a tua secção About»;
 * qualquer outro sítio que mostre campos redigidos tem de usar esta tradução.
 */
export const ROTULOS_CAMPO_PERFIL: Record<string, string> = {
  headline: "título do perfil",
  summary: "secção About",
  industry: "setor",
  location: "localização",
};

/** Rótulos canónicos em PT-PT para rotas e ecrãs da aplicação. */
export const ROTULOS_ROTAS: Record<string, string> = {
  onboarding: "Início",
  dashboard: "Mesa Editorial",
  architect: "Arquiteto Editorial",
  concierge: "Modo Concierge",
  composer: "Compositor",
  calendar: "Calendário",
  queue: "Fila de Publicação",
  vault: "Acervo Editorial",
  progress: "Progresso & SSI",
  performance: "Analítica & Progresso",
  network: "Rede & Pipeline",
  settings: "Definições",
  stories: "Banco de Histórias",
  contacts: "Contactos",
  leads: "Leads",
  analytics: "Análise",
  media: "Media",
  billing: "Planos & Subscrição",
  admin: "Administração",
  termos: "Termos de Serviço",
  privacidade: "Privacidade",
  tratamento: "Tratamento de Dados",
  suporte: "Ajuda & Suporte",
};

/** Rótulo canónico para progresso de envio de media em segundo plano. */
export const ROTULO_UPLOAD_MEDIA = "A enviar media";
