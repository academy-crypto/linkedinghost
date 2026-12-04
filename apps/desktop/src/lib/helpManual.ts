import type { Page } from "./appState";

export interface HelpModuleGuide {
  id: string;
  title: string;
  groupLabel: string;
  summary: string;
  purpose: string;
  steps: string[];
  tips: string[];
  keywords: string[];
  targetPage?: Page;
  targetPageLabel?: string;
  supportType?: "suporte" | "faturacao" | "privacidade" | "demo";
}

export const HELP_MODULES: HelpModuleGuide[] = [
  {
    id: "dashboard",
    title: "Mesa Editorial & Primeiros Passos",
    groupLabel: "Visão Geral",
    summary:
      "O ponto de partida diário para acompanhar a tua cadência, rascunhos ativos e próximas ações.",
    purpose:
      "Reúne num só ecrã o estado da tua semana editorial, as peças que precisam de revisão e os atalhos para retomar o trabalho sem perder contexto.",
    steps: [
      "Verifica os cartões de resumo no topo para perceber quantas peças estão em rascunho, aprovadas ou agendadas.",
      "Usa o atalho de próximo passo recomendado para abrir diretamente o módulo que precisa da tua atenção.",
      "Confirma que o workspace ativo no topo corresponde ao cliente ou perfil em que queres trabalhar.",
    ],
    tips: [
      "Se geres vários clientes como ghostwriter, troca de workspace antes de iniciar uma nova peça para manter voz e acervo isolados.",
      "Mantém uma ação rápida por dia — rever um rascunho ou registar uma prova no Acervo — para preservar ritmo editorial.",
    ],
    keywords: [
      "mesa editorial",
      "dashboard",
      "início",
      "primeiros passos",
      "cadência",
      "resumo",
      "onboarding",
    ],
    targetPage: "dashboard",
    targetPageLabel: "Abrir Mesa Editorial",
    supportType: "suporte",
  },
  {
    id: "architect",
    title: "Arquiteto Editorial",
    groupLabel: "Estratégia & Voz",
    summary:
      "Define a tua persona (P1–P5), regras de voz, anti-clichés, pilares de conteúdo e cadência semanal.",
    purpose:
      "Garante que tudo o que produzes mantém coerência estratégica e soa fiel à tua voz real, evitando chavões genéricos.",
    steps: [
      "Seleciona a persona que melhor descreve o teu objetivo (P1 a P5) ou ajusta o perfil do workspace.",
      "Revê as regras de Voz & Anti-Cliché: define expressões proibidas, tom preferido e exemplos de escrita.",
      "Estrutura os teus pilares de conteúdo e distribui os temas pelos dias da semana no plano editorial.",
    ],
    tips: [
      "Quanto mais concretos forem os teus exemplos de voz e termos banidos, mais consistentes ficam os rascunhos gerados no Compositor e no Concierge.",
      "Sempre que mudares de posicionamento, atualiza primeiro os pilares no Arquiteto antes de gerar novas séries de publicações.",
    ],
    keywords: [
      "arquiteto",
      "persona",
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
      "voz",
      "anti-cliché",
      "pilares",
      "estratégia",
    ],
    targetPage: "architect",
    targetPageLabel: "Abrir Arquiteto Editorial",
    supportType: "suporte",
  },
  {
    id: "composer",
    title: "Compositor Multi-Canal",
    groupLabel: "Criação",
    summary:
      "Escreve e adapta a mesma ideia para LinkedIn, X (Thread), Substack, Medium, Blog/RSS e Newsletter.",
    purpose:
      "Permite trabalhar um rascunho base e gerar variantes respeitando os limites, o formato e o Gate de Evidências de cada canal.",
    steps: [
      "Escolhe o tema ou cola a tua nota inicial no editor principal do Compositor.",
      "Seleciona os canais de destino e revê os avisos de integridade de voz, anti-cliché e suporte factual.",
      "Ajusta cada variante manualmente se necessário e envia a peça para a Fila de Publicação ou para revisão.",
    ],
    tips: [
      "Liga provas concretas do Acervo Editorial antes de publicar afirmações fortes ou números para evitar bloqueios no Gate de Evidências.",
      "Usa as variantes por canal para adaptar o gancho e o fecho sem reescrever a ideia do zero.",
    ],
    keywords: [
      "compositor",
      "publicação",
      "post",
      "linkedin",
      "thread",
      "x",
      "substack",
      "medium",
      "newsletter",
      "multi-canal",
      "gate",
    ],
    targetPage: "composer",
    targetPageLabel: "Abrir Compositor",
    supportType: "suporte",
  },
  {
    id: "concierge",
    title: "Modo Concierge",
    groupLabel: "Assistência Editorial",
    summary:
      "Briefing assistido por conversa e pacotes editoriais prontos para rever, aprovar e agendar.",
    purpose:
      "Ajuda-te a transformar notas soltas, entrevistas ou ideias rápidas num pacote estruturado de publicações sem perder o controlo final.",
    steps: [
      "No separador de conversa, partilha o contexto, o público ou a história que queres transformar em conteúdo.",
      "Alterna para o separador de pacote para inspecionar os rascunhos propostos e verificar o que está pronto para aprovação.",
      "Aprova, edita ou devolve cada peça antes de a enviar para a Fila de Publicação.",
    ],
    tips: [
      "Inclui no briefing factos reais, objeções frequentes do teu mercado ou decisões recentes — isso reduz revisões.",
      "Nenhuma peça sai automaticamente sem o teu aval; usa o pacote como linha de montagem assistida.",
    ],
    keywords: [
      "concierge",
      "chat",
      "briefing",
      "pacote",
      "assistente",
      "geração",
      "rascunhos",
    ],
    targetPage: "concierge",
    targetPageLabel: "Abrir Modo Concierge",
    supportType: "suporte",
  },
  {
    id: "queue_calendar",
    title: "Calendário & Fila de Publicação",
    groupLabel: "Agenda & Fluxo",
    summary:
      "Controla estados (Rascunho, Em Revisão, Aprovado, Agendado, Publicado) e distribui datas no calendário.",
    purpose:
      "Dá visibilidade completa sobre o que está em produção, o que aguarda aprovação e em que dias cada peça vai sair.",
    steps: [
      "Na Fila de Publicação, filtra por estado para despachar rapidamente peças em revisão ou corrigir itens com falha.",
      "Abre o Calendário para visualizar a distribuição semanal ou mensal e evitar acumular publicações no mesmo dia.",
      "Atualiza data, hora ou estado da peça antes de confirmar o agendamento.",
    ],
    tips: [
      "Mantém sempre uma reserva mínima de peças com estado Aprovado para não quebrares a cadência em semanas ocupadas.",
      "Se uma publicação falhar no envio, consulta o detalhe do estado na Fila para corrigir e reagendar.",
    ],
    keywords: [
      "calendário",
      "fila",
      "agendamento",
      "estado",
      "rascunho",
      "aprovado",
      "publicado",
      "revisão",
    ],
    targetPage: "queue",
    targetPageLabel: "Abrir Fila de Publicação",
    supportType: "suporte",
  },
  {
    id: "vault",
    title: "Acervo Editorial",
    groupLabel: "Provas & Referências",
    summary:
      "Guarda casos reais, citações, dados verificados e aprendizagens que sustentam a tua autoridade.",
    purpose:
      "Centraliza evidências reais para que nunca dependas de generalidades e passes sempre nos Gates de Conteúdo e Evidências.",
    steps: [
      "Adiciona uma nova entrada no Acervo sempre que tiveres um caso de cliente, aprendizagem de projeto ou referência verificada.",
      "Classifica por pilar ou contexto para encontrares a prova certa quando estiveres a escrever.",
      "Reutiliza as entradas do Acervo diretamente como base no Compositor ou no Modo Concierge.",
    ],
    tips: [
      "Mesmo notas curtas de 2 ou 3 linhas sobre um problema resolvido esta semana já dão excelente matéria-prima.",
      "Se trabalhas com informação sensível de clientes, combina o Acervo com o modo Redaction / NDA nas Definições.",
    ],
    keywords: [
      "acervo",
      "vault",
      "provas",
      "evidências",
      "casos",
      "referências",
      "citações",
    ],
    targetPage: "vault",
    targetPageLabel: "Abrir Acervo Editorial",
    supportType: "suporte",
  },
  {
    id: "performance",
    title: "Analítica & Progresso",
    groupLabel: "Resultados",
    summary:
      "Acompanha consistência de publicação, desempenho registado e evolução editorial do workspace.",
    purpose:
      "Permite avaliar que pilares e formatos geram mais resposta real, sem inflacionar nem fabricar métricas.",
    steps: [
      "Consulta os indicadores de cadência e volume publicado no período selecionado.",
      "Compara o desempenho entre pilares ou canais para identificar os temas com maior tração.",
      "Usa as conclusões para ajustar o peso dos pilares no Arquiteto Editorial.",
    ],
    tips: [
      "Olha para consistência semanal em conjunto com interações qualificadas antes de mudar de tema.",
      "Regista observações qualitativas (mensagens diretas ou reuniões geradas) junto à tua equipa.",
    ],
    keywords: [
      "analítica",
      "progresso",
      "métricas",
      "desempenho",
      "performance",
      "ssi",
      "resultados",
    ],
    targetPage: "performance",
    targetPageLabel: "Abrir Analítica",
    supportType: "suporte",
  },
  {
    id: "network",
    title: "Rede & Pipeline",
    groupLabel: "Relacionamento",
    summary:
      "Gere contactos estratégicos, contexto de relacionamento e próximos pontos de contacto.",
    purpose:
      "Liga a tua presença editorial a conversas concretas com decisores, parceiros e potenciais clientes.",
    steps: [
      "Adiciona ou atualiza contactos relevantes com cargo, contexto e nota do último contacto.",
      "Define o próximo toque para não deixares conversas estratégicas arrefecer.",
      "Alinha os temas das tuas publicações às dúvidas reais que surgem nas conversas da tua rede.",
    ],
    tips: [
      "Regista em poucas palavras o motivo pelo qual aquele contacto importa para o objetivo do workspace.",
      "Revê o pipeline uma vez por semana após publicares os teus conteúdos principais.",
    ],
    keywords: [
      "rede",
      "pipeline",
      "contactos",
      "crm",
      "networking",
      "relacionamento",
    ],
    targetPage: "network",
    targetPageLabel: "Abrir Rede & Pipeline",
    supportType: "suporte",
  },
  {
    id: "settings_billing",
    title: "Definições, NDA, Workspaces, Faturação & RGPD",
    groupLabel: "Conta & Segurança",
    summary:
      "Configura canais, proteção Redaction / NDA, equipas multi-workspace, planos em Kwanzas e privacidade.",
    purpose:
      "Centraliza o controlo técnico, contratual e legal da tua conta e de cada workspace.",
    steps: [
      "Em Definições, gere a ligação de canais, preferências de workspace e ativação do modo Redaction / NDA.",
      "No menu de perfil, acede a Planos & Subscrição para gerir o teu plano ou submeter referências de pagamento.",
      "Para pedidos ao abrigo da Lei n.º 22/11 ou RGPD (exportação/eliminação), usa a secção de Privacidade ou o formulário de Suporte.",
    ],
    tips: [
      "Ativa o modo Redaction / NDA sempre que trabalhares com dados confidenciais de clientes antes de enviar texto para processamento externo.",
      "Em questões de faturação em Kwanzas, inclui sempre a referência GP-... ao contactar a equipa.",
    ],
    keywords: [
      "definições",
      "nda",
      "redaction",
      "workspace",
      "equipa",
      "faturação",
      "kwanzas",
      "plano",
      "privacidade",
      "rgpd",
      "lei 22/11",
    ],
    targetPage: "settings",
    targetPageLabel: "Abrir Definições",
    supportType: "faturacao",
  },
  {
    id: "glossary",
    title: "Glossário Rápido",
    groupLabel: "Conceitos-Chave",
    summary:
      "Significado prático dos termos usados no Ghost Profile: Gates, Redaction / NDA, Persona e Workspace.",
    purpose:
      "Ajuda-te a interpretar rapidamente os avisos e conceitos da plataforma sem ambiguidade.",
    steps: [
      "Gate de Conteúdo & Anti-Cliché: verificação automática que sinaliza chavões, promessas vagas ou desvios face à tua voz.",
      "Gate de Evidências: validação que pede provas ou casos reais quando um texto apresenta factos ou resultados específicos.",
      "Redaction / NDA: camada de proteção que mascara nomes, empresas ou termos sensíveis antes de chamadas externas.",
      "Persona (P1–P5): perfil estratégico que orienta o tom, a estrutura e o objetivo editorial do workspace.",
      "Workspace: espaço isolado com a sua própria voz, acervo, fila, calendário e rede.",
    ],
    tips: [
      "Usa a pesquisa acima para saltar diretamente para o módulo onde cada conceito é aplicado.",
    ],
    keywords: [
      "glossário",
      "conceitos",
      "gate",
      "evidências",
      "redaction",
      "nda",
      "persona",
      "workspace",
      "anti-cliché",
    ],
    supportType: "suporte",
  },
];

export function findHelpModuleById(id?: string | null): HelpModuleGuide {
  const first = HELP_MODULES[0]!;
  if (!id) return first;
  return HELP_MODULES.find((mod) => mod.id === id) ?? first;
}
