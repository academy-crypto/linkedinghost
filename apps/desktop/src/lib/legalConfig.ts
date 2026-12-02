/**
 * Configuração centralizada de identidade legal, conformidade (Angola Lei n.º 22/11 + RGPD)
 * e inventário real de subprocessadores do Ghost Profile.
 */

export interface LegalSubprocessor {
  name: string;
  role: string;
  dataCategories: string;
  region: string;
  notes: string;
}

export const LEGAL_CONFIG = {
  productName: "Ghost Profile",
  version: "2.0",
  effectiveDate: "2 de dezembro de 2026",
  incorporationStatus: "pre_registration" as const,
  incorporationNotice:
    "Plataforma em fase de pré-registo comercial no Cartório e Conservatória competente em Luanda; os dados societários definitivos (denominação social e NIF) serão publicados neste cabeçalho imediatamente após conclusão do registo.",
  operatorName: "[Entidade operadora em processo de registo comercial]",
  nif: "[NIF — a publicar após constituição no Cartório]",
  address: "Luanda, República de Angola",
  jurisdictionSummary:
    "República de Angola — Lei n.º 22/11 (Lei da Proteção de Dados Pessoais / APD)",
  alignedFramework:
    "Regulamento Geral sobre a Proteção de Dados (RGPD — Regulamento UE 2016/679)",
  competentForum: "Tribunal da Comarca de Luanda, República de Angola",
  breachSlaHours: 72,
  supportSlaBusinessHours: 24,
  fiscalRetentionYears: 5,
  emails: {
    privacy: "privacidade@ghostprofile.app",
    commercial: "comercial@ghostprofile.app",
    support: "suporte@ghostprofile.app",
    noreply: "noreply@ghostprofile.app",
  },
} as const;

export const LEGAL_SUBPROCESSORS: LegalSubprocessor[] = [
  {
    name: "Supabase (Auth, Postgres, Storage, Vault, Edge)",
    role: "Base de dados isolada, autenticação, armazenamento de média/comprovativos e cofre de credenciais",
    dataCategories:
      "Conta, conteúdo editorial, CRM (contactos/leads), comprovativos fiscais, registos de auditoria (incluindo IP e user-agent), segredos cifrados",
    region: "Cloud gerida (UE/EUA conforme região do projeto)",
    notes: "Isolamento por workspace, encriptação em repouso/trânsito e autenticação MFA para administração.",
  },
  {
    name: "Vercel",
    role: "Alojamento da aplicação web e distribuição CDN da interface",
    dataCategories: "Pedidos HTTP, cabeçalhos de rede e ativos estáticos",
    region: "Rede edge global",
    notes: "Sem acesso ao conteúdo privado da base de dados; fontes servidas localmente sem Google Fonts.",
  },
  {
    name: "Cloudflare (Workers & R2)",
    role: "Agendamento e entrega multicanal, servidor MCP (via API keys pessoais) e armazenamento de média R2",
    dataCategories:
      "Imagens/vídeos editoriais no bucket R2, URLs temporários assinados (TTL 2h) ou CDN, variantes de conteúdo e tokens OAuth em memória transitória",
    region: "Rede edge Cloudflare / R2",
    notes: "Objetos R2 purgados na eliminação do workspace; entrega bloqueia termos sob NDA ativo.",
  },
  {
    name: "Provedores de IA/LLM (OpenRouter, Groq, OpenAI)",
    role: "Geração, adaptação editorial, auditoria de perfil e Modo Concierge via AI Gateway",
    dataCategories:
      "Voz editorial, histórias, rascunhos e instruções já filtradas pelo motor de redação NDA",
    region: "EUA / Infraestrutura do provedor ativo",
    notes:
      "Uso estritamente limitado à execução editorial do workspace; sem comercialização. Recomendamos planos pagos com política zero-retention em produção.",
  },
  {
    name: "Brevo & Resend",
    role: "Envio de e-mail transacional (faturação, suporte, convites de equipa e alertas)",
    dataCategories: "Endereços de e-mail, nome de apresentação e conteúdo da notificação/ticket",
    region: "UE (Brevo) / EUA-UE (Resend)",
    notes: "Sem partilha de rascunhos ou tokens OAuth.",
  },
  {
    name: "Redes Sociais Ligadas (LinkedIn, X, Meta Threads, Bluesky, Mastodon) e Zernio",
    role: "Publicação explícita nas contas autorizadas pelo utilizador",
    dataCategories:
      "Conteúdo aprovado para publicação, anexos de média e identificadores/tokens da conta ligada",
    region: "Infraestrutura oficial de cada rede",
    notes:
      "OAuth oficial na maioria dos canais; no Bluesky (AT Protocol) é cifrada uma App Password dedicada no Cofre. Zernio atua apenas se configurado pelo titular.",
  },
];
