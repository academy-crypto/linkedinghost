import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, FileText, Mail, Printer, Shield, Database } from "lucide-react";
import { LEGAL_CONFIG, LEGAL_SUBPROCESSORS } from "./lib/legalConfig";
import { safeScrollIntoView } from "./lib/dom";
import Icon from "./components/Icon";

export type LegalTabId = "termos" | "privacidade" | "tratamento";

interface TocItem {
  id: string;
  label: string;
}

const TAB_META: Record<
  LegalTabId,
  {
    label: string;
    heading: string;
    readingTime: string;
    icon: typeof FileText;
    summaryPoints: string[];
    toc: TocItem[];
  }
> = {
  termos: {
    label: "Termos de Utilização",
    heading: "Termos de Utilização",
    readingTime: "Leitura: ~5 min",
    icon: FileText,
    summaryPoints: [
      "Aprovação humana obrigatória: nenhuma publicação sai sem confirmação explícita.",
      "Planos em Kwanzas (Kz) com validação manual de comprovativos até 24h úteis e anual com -20%.",
      "O conteúdo gerado e editado no workspace pertence integralmente ao cliente.",
      "Regido pela legislação da República de Angola, foro competente de Luanda.",
    ],
    toc: [
      { id: "termos-identidade", label: "1. Operador e fase de registo" },
      { id: "termos-aceitacao", label: "2. Aceitação e elegibilidade" },
      { id: "termos-licenca", label: "3. Licença e regras de uso" },
      { id: "termos-aprovacao", label: "4. Aprovação humana e IA" },
      { id: "termos-faturacao", label: "5. Planos em Kwanzas, cancelamento e reembolsos" },
      { id: "termos-propriedade", label: "6. Propriedade intelectual e API/MCP" },
      { id: "termos-responsabilidade", label: "7. Limitação e indicadores SSI" },
      { id: "termos-lei", label: "8. Lei aplicável e contacto" },
    ],
  },
  privacidade: {
    label: "Política de Privacidade",
    heading: "Política de Privacidade",
    readingTime: "Leitura: ~6 min",
    icon: Shield,
    summaryPoints: [
      "Conformidade estruturada com a Lei n.º 22/11 (Angola / APD) e alinhada ao RGPD.",
      "Zero venda de dados e separação estrita por workspace; tokens cifrados no servidor.",
      "Eliminação de workspace apaga dados editoriais, média R2/Storage e segredos do Cofre; registos fiscais ficam 5 anos por lei.",
      "Contacto dedicado de privacidade: privacidade@ghostprofile.app.",
    ],
    toc: [
      { id: "priv-responsavel", label: "1. Responsável e enquadramento legal" },
      { id: "priv-dados", label: "2. Categorias de dados tratados" },
      { id: "priv-ia", label: "3. Processamento por IA e motor NDA" },
      { id: "priv-subprocessadores", label: "4. Subprocessadores e transferências" },
      { id: "priv-seguranca", label: "5. Segurança, acessos internos e browser" },
      { id: "priv-conservacao", label: "6. Prazos reais de conservação" },
      { id: "priv-direitos", label: "7. Direitos do titular e contacto" },
    ],
  },
  tratamento: {
    label: "Tratamento de Dados (DPA)",
    heading: "Tratamento de Dados",
    readingTime: "Leitura: ~5 min",
    icon: Database,
    summaryPoints: [
      "O Cliente é o Responsável pelo Tratamento quanto a equipas e contactos/leads no CRM; o Ghost Profile atua como Subcontratante.",
      "Notificação de incidentes de segurança ou violações de dados no prazo máximo de 72 horas.",
      "Subprocessadores listados com transparência e aviso prévio em alterações materiais.",
      "Exportação JSON do workspace e pedido de apagamento assistidos em Definições.",
    ],
    toc: [
      { id: "dpa-papeis", label: "1. Definições e papéis jurídicos" },
      { id: "dpa-objeto", label: "2. Objeto, finalidade e instruções" },
      { id: "dpa-seguranca", label: "3. Medidas técnicas e organizativas" },
      { id: "dpa-incidentes", label: "4. Notificação de violações (72h)" },
      { id: "dpa-subprocessadores", label: "5. Subprocessadores autorizados" },
      { id: "dpa-direitos", label: "6. Assistência, auditoria e eliminação" },
      { id: "dpa-contacto", label: "7. Contacto do Encarregado (DPO)" },
    ],
  },
};

export interface LegalCenterPageProps {
  initialTab?: LegalTabId;
  onTabChange?: (tab: LegalTabId) => void;
  onOpenSupport?: (type: "privacidade" | "suporte") => void;
}

export default function LegalCenterPage({
  initialTab = "privacidade",
  onTabChange,
  onOpenSupport,
}: LegalCenterPageProps) {
  const [activeTab, setActiveTab] = useState<LegalTabId>(initialTab);
  const tabRefs = useRef<Partial<Record<LegalTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const selectTab = (tab: LegalTabId) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const tabOrder: LegalTabId[] = ["termos", "privacidade", "tratamento"];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const next = tabOrder[(idx + delta + tabOrder.length) % tabOrder.length]!;
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  const meta = TAB_META[activeTab];

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) safeScrollIntoView(el, { block: "start" });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Cabeçalho Editorial Instrument */}
      <header className="border-b border-outline-variant pb-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="font-mono text-xs uppercase tracking-widest text-primary">
              Centro Legal &amp; Privacidade
            </p>
            <h1 className="font-serif text-3xl font-medium text-on-surface tracking-tight">
              {meta.heading}
            </h1>
            <p className="font-mono text-xs text-on-surface-variant tabular-nums">
              Versão {LEGAL_CONFIG.version} · Atualizado em {LEGAL_CONFIG.effectiveDate} ·{" "}
              {meta.readingTime}
            </p>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="print:hidden inline-flex min-h-[44px] items-center gap-2 rounded-md border border-outline-variant bg-surface-container px-4 py-2 text-xs font-medium text-on-surface hover:border-primary/40 hover:bg-surface-container-low transition-colors"
          >
            <Icon icon={Printer} size={15} />
            <span>Imprimir / Guardar PDF</span>
          </button>
        </div>

        <div className="rounded-md border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs text-on-surface-variant leading-relaxed">
          <strong className="font-semibold text-on-surface">Nota de transparência jurídica:</strong>{" "}
          {LEGAL_CONFIG.incorporationNotice}
        </div>
      </header>

      {/* Navegação por separadores WAI-ARIA */}
      <div
        role="tablist"
        aria-label="Documentos legais do Ghost Profile"
        className="print:hidden flex flex-wrap gap-1 border-b border-outline-variant"
      >
        {tabOrder.map((tabId, idx) => {
          const item = TAB_META[tabId];
          const isSelected = activeTab === tabId;
          return (
            <button
              key={tabId}
              ref={(el) => {
                tabRefs.current[tabId] = el;
              }}
              id={`legal-tab-${tabId}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`legal-panel-${tabId}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectTab(tabId)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`inline-flex min-h-[44px] items-center gap-2 px-4 py-2.5 text-[13px] font-medium border-b-2 transition-colors ${
                isSelected
                  ? "border-primary text-primary"
                  : "border-transparent text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Icon icon={item.icon} size={15} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Grelha 2 colunas em desktop (prose ~68ch + índice fixo à direita) */}
      <div
        id={`legal-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`legal-tab-${activeTab}`}
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,68ch)_240px] lg:gap-10 items-start"
      >
        <article className="space-y-8 font-sans text-[0.9375rem] leading-[1.6] text-on-surface">
          {/* Caixa "Em resumo" */}
          <aside
            aria-label="Resumo executivo do documento"
            className="rounded-md border border-outline-variant bg-surface-container p-4 sm:p-5 space-y-2.5"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-primary">
              Em resumo
            </p>
            <ul className="space-y-2 text-sm text-on-surface leading-relaxed">
              {meta.summaryPoints.map((point) => (
                <li key={point} className="flex items-start gap-2">
                  <Icon
                    icon={CheckCircle2}
                    size={15}
                    className="text-success shrink-0 mt-1"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </aside>

          {activeTab === "termos" && <TermsContent onOpenSupport={onOpenSupport} />}
          {activeTab === "privacidade" && <PrivacyContent onOpenSupport={onOpenSupport} />}
          {activeTab === "tratamento" && <DpaContent onOpenSupport={onOpenSupport} />}
        </article>

        {/* Índice lateral fixo + acesso rápido DPO */}
        <aside className="hidden lg:block sticky top-6 space-y-5 print:hidden">
          <nav
            aria-label="Índice deste documento"
            className="rounded-md border border-outline-variant bg-surface-container p-4 space-y-2.5"
          >
            <p className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
              Neste documento
            </p>
            <ul className="space-y-1.5 text-xs">
              {meta.toc.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => scrollToSection(entry.id)}
                    className="text-left text-on-surface-variant hover:text-primary transition-colors py-1"
                  >
                    {entry.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="rounded-md border border-outline-variant bg-surface-container-low p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-on-surface">Dúvidas jurídicas ou pedido LPDP/RGPD?</p>
            <p className="text-on-surface-variant leading-relaxed">
              Contacto direto de privacidade:{" "}
              <a
                href={`mailto:${LEGAL_CONFIG.emails.privacy}`}
                className="font-mono text-primary underline underline-offset-2 break-all"
              >
                {LEGAL_CONFIG.emails.privacy}
              </a>
            </p>
            {onOpenSupport && (
              <button
                type="button"
                onClick={() => onOpenSupport("privacidade")}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-sm bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors"
              >
                <span>Abrir pedido de privacidade</span>
                <Icon icon={ArrowRight} size={14} />
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function SubprocessorsTable() {
  return (
    <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-outline-variant bg-surface-container-low text-on-surface-variant uppercase font-mono">
            <th className="py-2.5 px-3 font-medium">Subprocessador</th>
            <th className="py-2.5 px-3 font-medium">Função</th>
            <th className="py-2.5 px-3 font-medium">Dados tratados &amp; salvaguardas</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant">
          {LEGAL_SUBPROCESSORS.map((sp) => (
            <tr key={sp.name} className="align-top">
              <td className="py-2.5 px-3 font-medium text-on-surface min-w-[150px]">
                {sp.name}
                <div className="mt-0.5 font-mono text-xs text-on-surface-variant">
                  {sp.region}
                </div>
              </td>
              <td className="py-2.5 px-3 text-on-surface-variant">{sp.role}</td>
              <td className="py-2.5 px-3 text-on-surface-variant">
                <p>{sp.dataCategories}</p>
                <p className="mt-1 text-on-surface">{sp.notes}</p>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TermsContent({ onOpenSupport }: { onOpenSupport?: (type: "privacidade" | "suporte") => void }) {
  return (
    <>
      <section id="termos-identidade" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          1. Identificação do Operador e Enquadramento
        </h2>
        <p>
          A plataforma <strong className="font-semibold">{LEGAL_CONFIG.productName}</strong> é operada a partir de{" "}
          {LEGAL_CONFIG.address} por{" "}
          <span className="font-mono text-xs bg-surface-container-low px-1.5 py-0.5 rounded">
            {LEGAL_CONFIG.operatorName}
          </span>{" "}
          (NIF:{" "}
          <span className="font-mono text-xs bg-surface-container-low px-1.5 py-0.5 rounded">
            {LEGAL_CONFIG.nif}
          </span>
          ). Enquanto decorre o registo comercial formal, estes Termos regulam integralmente o acesso e a utilização do serviço pelos clientes e respetivas equipas.
        </p>
      </section>

      <section id="termos-aceitacao" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          2. Aceitação e Elegibilidade
        </h2>
        <p>
          Ao criar conta, aceitar os presentes Termos de Utilização no formulário de registo ou utilizar o Ghost Profile em nome de uma organização, o utilizador declara ter capacidade legal para vincular-se a este contrato e agir apenas sobre perfis e contas autorizados.
        </p>
      </section>

      <section id="termos-licenca" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          3. Licença de Utilização e Conduta Permitida
        </h2>
        <p>
          É concedida uma licença limitada, não exclusiva e intransmissível para gerir posicionamento editorial, agenda de publicações, contactos e ativos no limite do plano ativo. Não é permitido:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Copiar, revender ou sublicenciar o software ou interface como serviço autónomo;</li>
          <li>Contornar controlos de acesso, separação entre contas ou mecanismos técnicos de segurança;</li>
          <li>Recorrer a scraping não autorizado, envio de spam ou automação abusiva fora das APIs oficiais ligadas;</li>
          <li>Partilhar credenciais ou chaves de acesso pessoais com terceiros alheios ao workspace.</li>
        </ul>
      </section>

      <section id="termos-aprovacao" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          4. Aprovação Humana Obrigatória e Assistência por IA
        </h2>
        <p>
          O Ghost Profile integra modelos de Inteligência Artificial exclusivamente como ferramenta de rascunho, adaptação multicanal e verificação editorial. O utilizador mantém controlo e responsabilidade integral pela revisão final e aprovação explícita antes de qualquer publicação automática ou manual nas redes sociais ligadas.
        </p>
      </section>

      <section id="termos-faturacao" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          5. Planos em Kwanzas, Pagamento, Cancelamento e Reembolsos
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="font-semibold">Moeda e meios de pagamento:</strong> Os planos pagos (Bronze, Silver, Gold e Platinum Corporativo) e recargas avulsas de Créditos de IA (Boosters) são expressos em Kwanzas (AOA) e liquidados por Transferência Bancária (IBAN), Multicaixa Express, UNITEL Money ou Referência.
          </li>
          <li>
            <strong className="font-semibold">Validação de comprovativos:</strong> O envio de comprovativo é validado manualmente pela administração no prazo de até {LEGAL_CONFIG.supportSlaBusinessHours} horas úteis, após o qual os créditos e limites são ativados. O ciclo anual inclui desconto de 20% com pagamento antecipado de 12 meses.
          </li>
          <li>
            <strong className="font-semibold">Cancelamento e alterações:</strong> Pedidos de pagamento ainda em estado pendente podem ser cancelados diretamente em Planos &amp; Subscrição. Para encerrar ou alterar uma subscrição já ativa (sem fidelização no ciclo mensal), o titular deve abrir um pedido em Suporte na categoria <em>Faturação &amp; Kwanzas</em> antes da renovação seguinte.
          </li>
          <li>
            <strong className="font-semibold">Reembolsos:</strong> Em caso de erro de transferência duplicada ou rejeição administrativa antes da ativação do ciclo, o valor é regularizado após verificação bancária. Créditos avulsos (Boosters) consumidos não são reembolsáveis.
          </li>
          <li>
            <strong className="font-semibold">Uso justo no Platinum Corporativo:</strong> A menção a «Créditos de IA ilimitados» destina-se a operação editorial humana legítima de equipas e executivos, aplicando-se salvaguardas técnicas anti-abuso contra tráfego automatizado massivo alheio ao uso editorial normal.
          </li>
        </ul>
      </section>

      <section id="termos-propriedade" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          6. Propriedade Intelectual, Conteúdo do Cliente e API/MCP
        </h2>
        <p>
          Todo o material introduzido (histórias, documentos de referência, ficheiros de média) bem como os rascunhos gerados e aprovados no workspace pertencem exclusivamente ao utilizador ou à sua organização. A utilização de chaves de API pessoais e do servidor MCP está sujeita aos scopes configurados e pode ser revogada a qualquer momento nas Definições.
        </p>
      </section>

      <section id="termos-responsabilidade" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          7. Limitação de Responsabilidade e Estimativas Operacionais
        </h2>
        <p>
          Indicadores internos como estimativas de tendência SSI baseiam-se apenas nos registos introduzidos pelo utilizador e na atividade dentro da plataforma, não constituindo métricas oficiais de terceiros. Na extensão permitida por lei, o Ghost Profile não responde por falhas de disponibilidade das APIs externas do LinkedIn, X, Threads, Bluesky ou Mastodon.
        </p>
      </section>

      <section id="termos-lei" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          8. Lei Aplicável, Foro e Contacto
        </h2>
        <p>
          Estes Termos são regidos pelas leis da República de Angola, designando-se como competente o {LEGAL_CONFIG.competentForum}, sem prejuízo das normas imperativas de proteção aplicáveis. Para questões comerciais ou de faturação escreva para{" "}
          <a href={`mailto:${LEGAL_CONFIG.emails.commercial}`} className="text-primary underline underline-offset-2">
            {LEGAL_CONFIG.emails.commercial}
          </a>{" "}
          ou abra um pedido direto na página de Suporte.
        </p>
        {onOpenSupport && (
          <div className="print:hidden pt-1">
            <button
              type="button"
              onClick={() => onOpenSupport("suporte")}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-sm border border-outline-variant bg-surface-container px-4 py-2 text-xs font-medium text-primary hover:bg-surface-container-low transition-colors"
            >
              <Icon icon={Mail} size={14} />
              <span>Contactar equipa de suporte</span>
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function PrivacyContent({ onOpenSupport }: { onOpenSupport?: (type: "privacidade" | "suporte") => void }) {
  return (
    <>
      <section id="priv-responsavel" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          1. Responsável pelo Tratamento e Base Jurídica
        </h2>
        <p>
          O tratamento de dados pessoais no Ghost Profile é enquadrado pela{" "}
          <strong className="font-semibold">{LEGAL_CONFIG.jurisdictionSummary}</strong> (Arts. 6.º, 10.º, 33.º e 34.º) e alinhado com os princípios do{" "}
          <strong className="font-semibold">{LEGAL_CONFIG.alignedFramework}</strong>. O responsável pelo tratamento atua a partir de {LEGAL_CONFIG.address} ({LEGAL_CONFIG.operatorName}, NIF {LEGAL_CONFIG.nif}).
        </p>
        <p>
          Tratamos dados apenas mediante execução contratual do plano subscrito, consentimento explícito para ligações OAuth/canais ou cumprimento de obrigações legais (nomeadamente retenção fiscal de comprovativos).
        </p>
      </section>

      <section id="priv-dados" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          2. Categorias de Dados Tratados
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="font-semibold">Conta e autenticação:</strong> e-mail, nome, avatar opcional e identificadores da sessão de acesso.
          </li>
          <li>
            <strong className="font-semibold">Conteúdo e acervo editorial:</strong> voz editorial, regras de confidencialidade (NDA), Banco de Histórias, evidências, guias de referência, rascunhos, calendário e tentativas de entrega.
          </li>
          <li>
            <strong className="font-semibold">Ficheiros de média e links temporários:</strong> imagens, vídeos (até 300 MB) e PDFs carregados no workspace. Para entrega a APIs externas, o serviço gera URLs públicos assinados com validade temporária (2 horas) ou URLs de CDN configurados.
          </li>
          <li>
            <strong className="font-semibold">CRM de terceiros (Contactos e Leads):</strong> nomes, cargos, empresas, URLs públicos de LinkedIn, notas e e-mails introduzidos pelo cliente para gestão da sua rede.
          </li>
          <li>
            <strong className="font-semibold">Faturação e dados fiscais:</strong> referências de pagamento, valores em Kwanzas, comprovativos carregados (PDF/imagem) ou links externos e NIF de faturação.
          </li>
          <li>
            <strong className="font-semibold">Canais ligados e API/MCP:</strong> identificadores de perfil, tokens OAuth cifrados e, no caso específico do protocolo Bluesky (AT Protocol), App Password cifrada no Cofre do servidor. O ficheiro <code className="font-mono text-xs">Profile.csv</code> importado é processado localmente no dispositivo, descartando morada, data de nascimento e código postal antes de qualquer envio.
          </li>
          <li>
            <strong className="font-semibold">Equipa, suporte e auditoria:</strong> convites por e-mail, pedidos de suporte/privacidade e registos de auditoria (incluindo endereço IP e agente do navegador em ações críticas).
          </li>
        </ul>
      </section>

      <section id="priv-ia" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          3. Processamento por IA e Âmbito Real da Proteção NDA
        </h2>
        <p>
          O texto enviado aos provedores de IA passa previamente pelo filtro de confidencialidade (regras NDA) no gateway do servidor, mascarando termos proibidos configurados antes do envio. O Ghost Profile não comercializa dados pessoais nem cede conteúdos editoriais para treino próprio. A entrega automática multicanal também valida variantes finais contra as regras NDA ativas antes de publicar.
        </p>
        <p className="text-sm text-on-surface-variant">
          Nota de transparência: as regras automáticas de redação NDA aplicam-se a geração de texto com IA e entrega editorial — não inspecionam conteúdo binário dentro de imagens/vídeos, notas internas de CRM ou mensagens enviadas diretamente no formulário de Suporte.
        </p>
      </section>

      <section id="priv-subprocessadores" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          4. Subprocessadores e Transferência Internacional
        </h2>
        <p>
          Para operar a plataforma e transferir dados para infraestruturas cloud internacionais com salvaguardas técnicas e contratuais adequadas (Lei n.º 22/11, Arts. 33.º–34.º), recorremos aos seguintes subprocessadores:
        </p>
        <SubprocessorsTable />
      </section>

      <section id="priv-seguranca" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          5. Segurança, Acessos Administrativos e Armazenamento no Navegador
        </h2>
        <p>
          Cada workspace opera de forma isolada na base de dados e credenciais de publicação permanecem cifradas no Cofre do servidor. Apenas rotinas automáticas autorizadas (entrega agendada, notificações e faturação) e administradores da plataforma devidamente autenticados com segundo fator (MFA / AAL2) podem aceder a metadados de suporte, comprovativos de pagamento e registos de auditoria estritamente necessários à operação, validação comercial e segurança.
        </p>
        <p>
          No navegador do utilizador (<code className="font-mono text-xs">localStorage</code> e <code className="font-mono text-xs">sessionStorage</code>), guardamos apenas tokens de sessão autenticada, identificador do workspace ativo, estado de rascunhos locais em sincronização (com expiração de 30 minutos após sessão), histórico local de SSI e preferências visuais — tudo purgado ao terminar sessão.
        </p>
      </section>

      <section id="priv-conservacao" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          6. Prazos Reais de Conservação e Eliminação
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="font-semibold">Eliminação imediata do workspace:</strong> ao confirmar a eliminação definitiva em Definições, os conteúdos editoriais, contactos, leads, médias em Storage/R2 e credenciais no Cofre desse workspace são removidos de imediato.
          </li>
          <li>
            <strong className="font-semibold">Retenção fiscal obrigatória ({LEGAL_CONFIG.fiscalRetentionYears} anos):</strong> registos de pagamento em Kwanzas e respetivos comprovativos são preservados de forma segregada pelo prazo legal fiscal aplicável em Angola, mesmo após encerramento do workspace.
          </li>
          <li>
            <strong className="font-semibold">Eliminação completa da conta pessoal:</strong> pedidos submetidos em Definições ou por e-mail são executados e confirmados pela equipa de privacidade no prazo máximo de 30 dias.
          </li>
        </ul>
      </section>

      <section id="priv-direitos" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          7. Direitos do Titular e Contacto de Privacidade
        </h2>
        <p>
          Nos termos da Lei n.º 22/11 (Angola) e do RGPD, o titular tem direito de acesso, retificação, portabilidade (exportação JSON disponível em Definições), oposição, limitação e apagamento, bem como de revogar ligações OAuth a qualquer momento. Contacte o Encarregado de Privacidade através de{" "}
          <a href={`mailto:${LEGAL_CONFIG.emails.privacy}`} className="text-primary underline underline-offset-2">
            {LEGAL_CONFIG.emails.privacy}
          </a>{" "}
          ou abra um ticket dedicado:
        </p>
        {onOpenSupport && (
          <div className="print:hidden pt-1">
            <button
              type="button"
              onClick={() => onOpenSupport("privacidade")}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-sm bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-active transition-colors"
            >
              <span>Submeter pedido de privacidade / apagamento</span>
              <Icon icon={ArrowRight} size={14} />
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function DpaContent({ onOpenSupport }: { onOpenSupport?: (type: "privacidade" | "suporte") => void }) {
  return (
    <>
      <section id="dpa-papeis" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          1. Definições e Papéis no Tratamento (Responsável vs. Subcontratante)
        </h2>
        <p>
          Este Acordo de Tratamento de Dados (<em>Data Processing Agreement</em>) regula o tratamento efetuado pelo Ghost Profile ({LEGAL_CONFIG.operatorName}, {LEGAL_CONFIG.address}) por conta do <strong className="font-semibold">Cliente (Responsável pelo Tratamento)</strong> relativamente a dados pessoais de terceiros introduzidos no workspace (contactos, leads, membros convidados e documentos de referência).
        </p>
        <p>
          Quanto aos dados de conta e faturação do próprio subscritor, o operador atua como Responsável pelo Tratamento nos termos da Política de Privacidade e da {LEGAL_CONFIG.jurisdictionSummary}.
        </p>
      </section>

      <section id="dpa-objeto" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          2. Objeto, Finalidades e Instruções Documentadas
        </h2>
        <p>
          O Subcontratante trata os dados exclusivamente segundo as instruções documentadas do Cliente — expressas pela utilização normal da plataforma (edição, aplicação de regras NDA, agendamento, publicação multicanal nos canais ligados e gestão de equipa/CRM) — e compromete-se a não tratar tais dados para finalidades próprias ou publicidade.
        </p>
      </section>

      <section id="dpa-seguranca" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          3. Medidas Técnicas e Organizativas (Confidencialidade e NDA)
        </h2>
        <ul className="list-disc pl-5 space-y-2">
          <li>Separação lógica estrita de dados por workspace com controlo de permissões (Owner, Admin, Member);</li>
          <li>Encriptação em trânsito (TLS) e cifragem de tokens OAuth e credenciais sensíveis em Cofre server-side;</li>
          <li>Autenticação multi-fator obrigatória (MFA / AAL2) para acesso administrativo de suporte e governação, com registo em eventos de auditoria;</li>
          <li>Mascaramento de termos confidenciais (NDA) antes da chamada a modelos de IA e validação pré-entrega no worker de publicação;</li>
          <li>Dever de confidencialidade aplicável a colaboradores e administradores autorizados.</li>
        </ul>
      </section>

      <section id="dpa-incidentes" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          4. Notificação de Violações de Dados (SLA de {LEGAL_CONFIG.breachSlaHours} horas)
        </h2>
        <p>
          Em caso de violação de segurança confirmada que afete dados pessoais do Cliente, o Subcontratante notificará o titular do workspace sem demora injustificada e no prazo máximo de{" "}
          <strong className="font-semibold">{LEGAL_CONFIG.breachSlaHours} horas</strong> após tomar conhecimento, fornecendo a natureza do incidente, categorias afetadas e medidas de mitigação em curso, para apoio a eventual comunicação à Agência de Proteção de Dados (APD) ou autoridade equivalente.
        </p>
      </section>

      <section id="dpa-subprocessadores" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          5. Subprocessadores Autorizados e Transferências
        </h2>
        <p>
          O Cliente autoriza a subcontratação dos provedores infraestruturais e de IA listados abaixo. Qualquer adição ou substituição material será comunicada com antecedência através da aplicação ou por e-mail:
        </p>
        <SubprocessorsTable />
      </section>

      <section id="dpa-direitos" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          6. Assistência aos Titulares, Auditoria e Destino Após Término
        </h2>
        <p>
          O Subcontratante disponibiliza mecanismos self-service de exportação em JSON e eliminação definitiva de workspace (purgando registos editoriais, média em Storage/R2 e credenciais em Cofre, exceto registos fiscais conservados por {LEGAL_CONFIG.fiscalRetentionYears} anos nos termos legais). Pedidos formais de avaliação de impacto (AIPD), esclarecimentos de auditoria ou apagamento total de conta são atendidos via canal dedicado.
        </p>
      </section>

      <section id="dpa-contacto" className="space-y-3 scroll-mt-6">
        <h2 className="font-serif text-xl font-medium text-on-surface">
          7. Contacto do Encarregado de Privacidade
        </h2>
        <p>
          Para formalizar anexos de confidencialidade corporativos (Plano Platinum) ou exercer direitos previstos na Lei n.º 22/11 e no RGPD, contacte{" "}
          <a href={`mailto:${LEGAL_CONFIG.emails.privacy}`} className="text-primary underline underline-offset-2">
            {LEGAL_CONFIG.emails.privacy}
          </a>
          .
        </p>
        {onOpenSupport && (
          <div className="print:hidden pt-1">
            <button
              type="button"
              onClick={() => onOpenSupport("privacidade")}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-sm border border-outline-variant bg-surface-container px-4 py-2 text-xs font-medium text-primary hover:bg-surface-container-low transition-colors"
            >
              <span>Enviar pedido ao Encarregado de Privacidade</span>
              <Icon icon={ArrowRight} size={14} />
            </button>
          </div>
        )}
      </section>
    </>
  );
}
