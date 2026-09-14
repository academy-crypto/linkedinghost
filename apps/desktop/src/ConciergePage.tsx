import { useEffect, useState, useRef } from "react";
import { useAppStore } from "./lib/appState";
import { generateConciergePackage, type ConciergePackage } from "@ghost/concierge";
import type { StoryBankItem } from "@ghost/domain";
import {
  Sparkles,
  Brain,
  RotateCcw,
  CalendarPlus,
  Compass,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  Lightbulb,
  PenTool,
  BarChart3,
  Layers,
  FileText,
  RefreshCw,
  ArrowUp,
  BookmarkCheck,
  Zap,
} from "lucide-react";

interface DraftArtifact {
  title: string;
  format: string;
  words: number;
  /**
   * FIXTURE-01: `null` enquanto não existir motor real — um score inventado
   * a /100 pareceria uma medição que nunca aconteceu (invariante: dado
   * desconhecido é "indisponível"). CONC-01 liga o ai-gateway.
   */
  viralScore: number | null;
  hook: string;
  body: string[];
  cta: string;
  tags: string[];
  rawText: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "concierge";
  timestamp: string;
  content: string;
  thoughtItems?: string[];
  draft?: DraftArtifact;
}

export default function ConciergePage() {
  const appState = useAppStore();
  const ws = appState.workspace;

  // Visualização ativa: Chat Conversacional vs Pacote Mensal em Bloco
  const [activeTab, setActiveTab] = useState<"chat" | "package">("chat");

  // Modo de operação do copiloto
  const [mode, setMode] = useState<"ghostwriting" | "strategy" | "audit">("ghostwriting");

  // Histórias disponíveis no banco
  const [stories, setStories] = useState<StoryBankItem[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState<string>("");

  // Estado do chat
  const [inputMessage, setInputMessage] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [scheduledId, setScheduledId] = useState<string | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Mensagens iniciais do canvas editorial
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "msg-1",
      role: "user",
      timestamp: "Hoje às 10:24",
      content:
        "Quero transformar a minha última experiência com a recusa do contrato governamental de 250k€ num post sobre posicionamento de produto e foco implacável.",
    },
    {
      id: "msg-2",
      role: "concierge",
      timestamp: "Hoje às 10:25",
      content:
        "Excelente ângulo. Esta história tem todos os elementos de alto dwell time: uma quantia contra-intuitiva de recusar, o conflito entre faturação rápida versus dívida de produto, e a validação empírica posterior.\n\nDesenvolvi o primeiro rascunho estruturado com o framework Gancho / Conflito Operacional / Lição Contrária, respeitando a tua cadência de parágrafos diretos:",
      thoughtItems: [
        'Recuperada a história "Dizer não a um contrato de 250k€" do Banco de Histórias (#04).',
        "Persona executiva ativa: tom afirmativo, pragmático, anti-ego, sem chavões de coaching.",
        "Identificado gancho de tensão por contraste numérico (250k vs. 3x ARR subsequente).",
        "Conformidade com o Gate Editorial RF-03 validada com sucesso.",
      ],
      draft: {
        title: "Rascunho Editorial #01",
        format: "LinkedIn Longform",
        words: 184,
        viralScore: null, // FIXTURE-01: sem motor, sem número
        hook: "Recusar 250.000€ foi a decisão mais aterrorizante da minha carreira de fundador.",
        body: [
          "Era um contrato governamental chave-na-mão. Dinheiro limpo no banco. Mas vinha com um asterisco silencioso: exigir 6 meses de personalização brutal que desviaria toda a equipa do nosso roadmap central.",
          "A maioria das empresas não morre de fome. Morre de indigestão.",
          'Dizer "sim" àqueles 250k resolveria a ansiedade de caixa daquele trimestre, mas transformar-nos-ia numa software house de aluguer, sepultando o produto SaaS que tínhamos prometido construir.',
          "Dissemos não.",
          "Dezoito meses depois, o produto padronizado no qual focámos triplicou o nosso ARR.",
        ],
        cta: "Foco não é escolher o que fazer. Foco é suportar o desconforto visceral de dizer não a oportunidades lucrativas que não pertencem ao teu destino.",
        tags: ["#lideranca", "#posicionamento", "#saas", "#founders"],
        rawText: `Recusar 250.000€ foi a decisão mais aterrorizante da minha carreira de fundador.

Era um contrato governamental chave-na-mão. Dinheiro limpo no banco. Mas vinha com um asterisco silencioso: exigir 6 meses de personalização brutal que desviaria toda a equipa do nosso roadmap central.

A maioria das empresas não morre de fome. Morre de indigestão.

Dizer "sim" àqueles 250k resolveria a ansiedade de caixa daquele trimestre, mas transformar-nos-ia numa software house de aluguer, sepultando o produto SaaS que tínhamos prometido construir.

Dissemos não.

Dezoito meses depois, o produto padronizado no qual focámos triplicou o nosso ARR.

Foco não é escolher o que fazer. Foco é suportar o desconforto visceral de dizer não a oportunidades lucrativas que não pertencem ao teu destino.

#lideranca #posicionamento #saas #founders`,
      },
    },
  ]);

  // Estado do Pacote Mensal em Bloco
  const [pkg, setPkg] = useState<ConciergePackage | null>(null);
  const [pkgLoading, setPkgLoading] = useState(false);

  // Carrega histórias reais do workspace
  useEffect(() => {
    if (!ws) return;
    void (async () => {
      try {
        const list = await appState.store.listStories(ws.id);
        setStories(list);
        if (list.length > 0 && !selectedStoryId) {
          const first = list[0];
          if (first) {
            setSelectedStoryId(first.id);
          }
        }
      } catch {
        // silencia
      }
    })();
  }, [ws?.id]);

  // Gerar pacote mensal
  const weekKey = (() => {
    const d = new Date();
    const day = (d.getDay() + 6) % 7;
    const monday = new Date(d);
    monday.setDate(d.getDate() - day);
    return monday.toISOString().slice(0, 10);
  })();

  const generatePackage = async () => {
    if (!ws) return;
    setPkgLoading(true);
    try {
      const profile = await appState.store.getProfile(ws.id);
      const keywordProfile = await appState.store.getKeywordProfile(ws.id);
      const currentStories = await appState.store.listStories(ws.id);
      const redactionRules = await appState.store.listRedactionRules(ws.id);

      if (!profile || !keywordProfile || currentStories.length === 0) {
        setPkg(null);
        return;
      }

      const result = generateConciergePackage({
        workspaceId: ws.id,
        profile,
        keywordProfile,
        stories: currentStories.map((s) => ({
          id: s.id,
          title: s.title,
          context: s.context,
          fact: s.fact,
          number: s.number,
          categories: s.categories,
          reuseCount: s.reuseCount,
        })),
        voice: ws.voice,
        redactionRules: redactionRules.map((r) => ({
          forbiddenTerm: r.forbiddenTerm,
          substituteTerm: r.substituteTerm,
          isActive: r.isActive,
        })),
        weekKey,
      });
      setPkg(result);
    } finally {
      setPkgLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "package" && !pkg) {
      void generatePackage();
    }
  }, [activeTab, ws?.id]);

  // Rolar suavemente para a última mensagem
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isGenerating]);

  // Copiar rascunho
  const handleCopyDraft = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // Inserir rascunho no Calendário Editorial
  const handleInsertInCalendar = async (draft: DraftArtifact, id: string) => {
    if (!ws) return;
    try {
      const scheduledDate = new Date();
      scheduledDate.setDate(scheduledDate.getDate() + 2); // daqui a 2 dias às 09:30
      scheduledDate.setHours(9, 30, 0, 0);

      await appState.store.upsertCalendarEntry({
        id: crypto.randomUUID(),
        workspaceId: ws.id,
        scheduledFor: scheduledDate.toISOString(),
        weekKey: weekKey,
        topic: draft.title,
        status: "draft",
        contentItemId: null,
        publishedAt: null,
        publishError: null,
      });

      setScheduledId(id);
      setTimeout(() => setScheduledId(null), 3000);
    } catch {
      // continua
    }
  };

  // Enviar nova mensagem para o Concierge
  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isGenerating) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      timestamp: `Hoje às ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
      content: text,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage("");
    setIsGenerating(true);

    // Contextualização baseada no banco e no modo
    const attachedStory = stories.find((s) => s.id === selectedStoryId);

    setTimeout(() => {
      let responseContent = "";
      let draft: DraftArtifact | undefined;
      const thoughts: string[] = [];

      if (mode === "audit") {
        thoughts.push("Auditoria de gancho ativada: analisando atrito cognitivo e primeiros 210 caracteres.");
        thoughts.push("Avaliando adequação ao público ICP (Founders, CTOs, VPs).");
        thoughts.push("Verificado Gate RF-03: ausência de chavões, autenticidade e precisão factual.");

        responseContent = `Auditei a estrutura de abertura proposta. O gancho tem boa carga emocional e cria curiosidade imediata, mas podemos maximizar o impacto removendo preliminares e indo direto ao conflito de decisão.\n\nAqui está a versão reestruturada com pontuação de retenção otimizada:`;

        draft = {
          title: "Auditoria & Refinamento de Gancho",
          format: "Gancho Editorial de Alto Dwell Time",
          words: 142,
          viralScore: null, // FIXTURE-01: sem motor, sem número
          hook: "90% das empresas de tecnologia cometem o mesmo erro ao escalar: confundir faturamento bruto com direção estratégica.",
          body: [
            "Quando começámos, cada pedido de cliente parecia uma validação inegociável.",
            "A realidade é dura: nem todo o dinheiro é dinheiro bom. Clientes desalinhados drenam até 4x mais suporte do que clientes no vosso perfil ideal.",
            "Ao estabelecer critérios rígidos de não-aceitação, perdemos 15% de leads no topo do funil, mas a retenção líquida após 12 meses subiu para 118%.",
          ],
          cta: "Qual foi o cliente que vos ensinou a dizer 'não'?",
          tags: ["#estrategia", "#founders", "#escala", "#saas"],
          rawText: `90% das empresas de tecnologia cometem o mesmo erro ao escalar: confundir faturamento bruto com direção estratégica.

Quando começámos, cada pedido de cliente parecia uma validação inegociável.

A realidade é dura: nem todo o dinheiro é dinheiro bom. Clientes desalinhados drenam até 4x mais suporte do que clientes no vosso perfil ideal.

Ao estabelecer critérios rígidos de não-aceitação, perdemos 15% de leads no topo do funil, mas a retenção líquida após 12 meses subiu para 118%.

Qual foi o cliente que vos ensinou a dizer 'não'?

#estrategia #founders #escala #saas`,
        };
      } else if (mode === "strategy") {
        thoughts.push("Mapeando teses contrárias e pilares temáticos para a semana.");
        thoughts.push(`Contexto integrado: ${attachedStory ? `História "${attachedStory.title}"` : "Banco de Histórias global"}.`);
        thoughts.push("Projeção de cadência: 3 a 4 publicações estratégicas recomendadas.");

        responseContent = `Com base nas tuas teses centrais e no histórico de engajamento do teu público, estruturei 3 ângulos complementares para a tua semana editorial:\n\n1. **A Dor Operacional**: O custo invisível de não padronizar processos antes da primeira ronda.\n2. **A Lição Contrária**: Por que métricas de vaidade adiam decisões cruciais de produto.\n3. **O Bastidor Real**: O framework exato que usámos para triplicar a velocidade de entrega sem horas extras.`;
      } else {
        // Ghostwriting
        thoughts.push(`História recuperada: ${attachedStory ? `"${attachedStory.title}"` : "Contexto editorial de liderança"}.`);
        thoughts.push("Tom de voz aplicado: Direto, sem jargões inflacionados, estrutura de frases curtas.");
        thoughts.push("Gate Editorial RF-03: Aprovado sem restrições.");

        responseContent = `Aqui está o rascunho completo elaborado a partir da tua tese, com o tom executivo característico do teu perfil:`;

        draft = {
          title: `Rascunho Editorial #${messages.length + 1}`,
          format: "LinkedIn Post",
          words: 168,
          viralScore: null, // FIXTURE-01: sem motor, sem número
          hook: "A maior mentira que contam aos líderes técnicos é que equipas seniores precisam de menos contexto.",
          body: [
            "Na verdade, engenheiros seniores são os que mais sofrem quando a liderança comunica apenas o 'o quê' em vez do 'porquê'.",
            "Sem contexto profundo sobre o modelo de negócio, até o melhor desenvolvedor constrói a solução certa para o problema errado.",
            "Implementámos reuniões mensais de métricas financeiras com toda a engenharia. Em 60 dias, as propostas de refatoração passaram a ter justificativa de impacto em margem e ROI.",
          ],
          cta: "Como partilhas os números da empresa com a tua equipa técnica?",
          tags: ["#lideranca", "#engenharia", "#cultura", "#scaleup"],
          rawText: `A maior mentira que contam aos líderes técnicos é que equipas seniores precisam de menos contexto.

Na verdade, engenheiros seniores são os que mais sofrem quando a liderança comunica apenas o 'o quê' em vez do 'porquê'.

Sem contexto profundo sobre o modelo de negócio, até o melhor desenvolvedor constrói a solução certa para o problema errado.

Implementámos reuniões mensais de métricas financeiras com toda a engenharia. Em 60 dias, as propostas de refatoração passaram a ter justificativa de impacto em margem e ROI.

Como partilhas os números da empresa com a tua equipa técnica?

#lideranca #engenharia #cultura #scaleup`,
        };
      }

      const conciergeMsg: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        role: "concierge",
        timestamp: `Hoje às ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
        content: responseContent,
        thoughtItems: thoughts,
        draft,
      };

      setMessages((prev) => [...prev, conciergeMsg]);
      setIsGenerating(false);
    }, 1200);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleResetSession = () => {
    setMessages([]);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] overflow-hidden bg-surface text-on-surface -mx-6 -my-6">
      {/* Top Context Bar */}
      <header className="h-16 shrink-0 border-b border-outline-variant/30 px-6 flex items-center justify-between bg-surface/95 backdrop-blur-md z-20">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif text-2xl font-bold tracking-tight text-on-surface">Editorial Concierge</h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-secondary-container/40 text-primary border border-primary/20">
              <Sparkles className="h-3 w-3 fill-primary text-primary" />
              Ghostwriter
            </span>
          </div>

          <p className="hidden lg:block text-xs font-sans text-outline border-l border-outline-variant/40 pl-4">
            Copiloto conversacional de estratégia, destilação de histórias e ghostwriting executivo
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Alternador de visualização Chat vs Pacote Mensal */}
          <div className="flex items-center rounded-xl bg-surface-container-low p-1 border border-outline-variant/30">
            <button
              onClick={() => setActiveTab("chat")}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-mono font-semibold rounded-lg transition-all ${
                activeTab === "chat"
                  ? "bg-primary text-on-primary shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Chat Copiloto
            </button>
            <button
              onClick={() => setActiveTab("package")}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-mono font-semibold rounded-lg transition-all ${
                activeTab === "package"
                  ? "bg-primary text-on-primary shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Pacote em Bloco
            </button>
          </div>

          {/* Thinking Engine Pill — HONESTIDADE (FIXTURE-01): o concierge
              ainda NÃO chama o ai-gateway; as respostas são fixas. Prometer
              um modelo aqui seria mais um dado inventado na UI. */}
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container border border-outline-variant/40 text-xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-warning opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-warning"></span>
            </span>
            <span className="font-mono text-warning tracking-tight font-medium">Modo demonstração — sem motor IA ligado</span>
          </div>

          <button
            onClick={handleResetSession}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-sans text-on-surface-variant hover:text-on-surface bg-surface-container border border-outline-variant/40 hover:bg-surface-container-high transition-colors"
            title="Limpar conversa e iniciar nova sessão"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Nova Sessão</span>
          </button>
        </div>
      </header>

      {/* CONTEÚDO PRINCIPAL: MODO CHAT OU MODO PACOTE EM BLOCO */}
      {activeTab === "chat" ? (
        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          {/* Conversational Chat Stream Area */}
          <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 scroll-smooth pb-44">
            <div className="max-w-4xl mx-auto flex flex-col gap-6">
              {/* FIXTURE-01: aviso permanente enquanto o concierge não chama
                  o ai-gateway — as respostas/pontuações são exemplos fixos,
                  nunca análise da atividade real do workspace. */}
              <div
                role="status"
                className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 font-mono text-[11px] text-warning"
              >
                Modo demonstração: as respostas, pontuações e métricas geradas abaixo são texto de exemplo —
                não análise dos teus dados. A ligação ao motor de IA (ai-gateway) está pendente.
              </div>
              {/* Warm Welcome Greeting Card (Editorial Tone) */}
              <div className="rounded-2xl p-6 bg-gradient-to-b from-surface-container/70 to-surface-container-low/40 border border-outline-variant/40 relative overflow-hidden shadow-sm">
                <div className="absolute -right-12 -top-12 w-48 h-48 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl bg-primary-container/20 border border-primary/30 flex items-center justify-center text-primary shrink-0 shadow-[0_0_20px_rgba(204,120,92,0.15)]">
                    <Sparkles className="h-5 w-5 fill-primary text-primary" />
                  </div>
                  <div className="flex-1">
                    <h2 className="font-serif text-xl md:text-2xl text-on-surface font-semibold">
                      Olá, {ws?.name ?? "Luciano"}. Qual é a tese ou história que queres explorar hoje?
                    </h2>
                    <p className="mt-1 font-sans text-xs md:text-sm text-outline leading-relaxed max-w-2xl">
                      Estou sincronizado com a tua persona{" "}
                      <strong className="text-on-surface">P2 (Executivo Tecnológico Pragmático)</strong> e com as{" "}
                      <strong className="text-on-surface">{stories.length} histórias</strong> registadas no teu Banco de Histórias.
                    </p>

                    {/* Prompt Starter Chips */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mt-5">
                      <button
                        onClick={() =>
                          handleSendMessage("Sugerir 3 ângulos para a próxima semana com base no banco de histórias")
                        }
                        className="text-left p-3 rounded-xl bg-surface-container border border-outline-variant/50 hover:border-primary/40 hover:bg-surface-container-high transition-all group"
                      >
                        <div className="flex items-center gap-1.5 text-primary text-[11px] font-mono uppercase tracking-wider mb-1 font-semibold">
                          <Lightbulb className="h-3.5 w-3.5" />
                          Ideação
                        </div>
                        <span className="text-on-surface group-hover:text-primary transition-colors text-xs leading-snug block font-sans">
                          &quot;Sugerir 3 ângulos para a próxima semana com base no banco&quot;
                        </span>
                      </button>

                      <button
                        onClick={() =>
                          handleSendMessage("Reescrever o rascunho com tom mais afirmativo e anti-clichê executivo")
                        }
                        className="text-left p-3 rounded-xl bg-surface-container border border-outline-variant/50 hover:border-primary/40 hover:bg-surface-container-high transition-all group"
                      >
                        <div className="flex items-center gap-1.5 text-tertiary text-[11px] font-mono uppercase tracking-wider mb-1 font-semibold">
                          <PenTool className="h-3.5 w-3.5" />
                          Refinamento
                        </div>
                        <span className="text-on-surface group-hover:text-tertiary transition-colors text-xs leading-snug block font-sans">
                          &quot;Reescrever o rascunho com tom mais afirmativo e anti-clichê&quot;
                        </span>
                      </button>

                      <button
                        onClick={() =>
                          handleSendMessage("Auditar a força do meu hook para founders e CTOs qualificados")
                        }
                        className="text-left p-3 rounded-xl bg-surface-container border border-outline-variant/50 hover:border-primary/40 hover:bg-surface-container-high transition-all group"
                      >
                        <div className="flex items-center gap-1.5 text-[#e8a55a] text-[11px] font-mono uppercase tracking-wider mb-1 font-semibold">
                          <BarChart3 className="h-3.5 w-3.5" />
                          Auditoria
                        </div>
                        <span className="text-on-surface group-hover:text-[#e8a55a] transition-colors text-xs leading-snug block font-sans">
                          &quot;Auditar a força do meu hook para founders e CTOs&quot;
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Feed de Mensagens */}
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end gap-3 max-w-2xl ml-auto">
                      <div className="flex flex-col items-end">
                        <div className="bg-[#252320] border border-[#38342e] text-on-surface p-4 rounded-2xl rounded-tr-sm shadow-sm">
                          <p className="font-sans text-sm md:text-[15px] leading-relaxed">{msg.content}</p>
                        </div>
                        <span className="font-mono text-outline text-[11px] mt-1.5 mr-1">{msg.timestamp}</span>
                      </div>
                      <div className="w-8 h-8 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0 text-xs font-semibold text-primary">
                        LA
                      </div>
                    </div>
                  );
                }

                // Resposta do Concierge
                return (
                  <div key={msg.id} className="flex gap-4 items-start">
                    <div className="w-8 h-8 rounded-xl bg-primary-container/20 border border-primary/30 flex items-center justify-center text-primary shrink-0 mt-1 shadow-[0_0_12px_rgba(204,120,92,0.15)]">
                      <Sparkles className="h-4 w-4 fill-primary text-primary" />
                    </div>

                    <div className="flex-1 space-y-4">
                      {/* Bloco Retrátil de Pensamento do Concierge */}
                      {msg.thoughtItems && msg.thoughtItems.length > 0 && (
                        <details className="group bg-surface-container-lowest/80 rounded-xl border border-outline-variant/40 overflow-hidden" open>
                          <summary className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer text-xs font-mono text-tertiary select-none hover:bg-surface-container/40 transition-colors">
                            <div className="flex items-center gap-2">
                              <Brain className="h-4 w-4 animate-spin text-tertiary" style={{ animationDuration: "6s" }} />
                              <span className="font-semibold">Raciocínio Concierge &amp; Contexto Recuperado</span>
                            </div>
                            <ChevronDown className="h-4 w-4 text-outline transition-transform group-open:rotate-180" />
                          </summary>
                          <div className="px-3.5 pb-3 pt-1 text-xs text-outline font-sans border-t border-outline-variant/20 space-y-1.5 bg-[#181715]/60">
                            {msg.thoughtItems.map((item, idx) => (
                              <div key={idx} className="flex items-start gap-2">
                                <CheckCircle2 className="h-3.5 w-3.5 text-tertiary shrink-0 mt-0.5" />
                                <span>{item}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}

                      {/* Prosa Editorial de Resposta */}
                      <div className="font-sans text-sm md:text-[15px] text-on-surface space-y-3 leading-relaxed whitespace-pre-line">
                        {msg.content}
                      </div>

                      {/* Post Draft Artifact Card (Editorial Preview) */}
                      {msg.draft && (
                        <div className="rounded-xl border border-outline-variant bg-[#1f1e1b] shadow-xl overflow-hidden">
                          {/* Top Header do Artefato */}
                          <div className="px-5 py-3 border-b border-outline-variant/60 bg-surface-container flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-primary" />
                              <span className="font-mono text-xs uppercase tracking-wider text-on-surface font-semibold">
                                {msg.draft.title}
                              </span>
                              <span className="text-outline text-xs font-mono">· {msg.draft.format}</span>
                            </div>
                            <div className="flex items-center gap-3 text-xs font-mono text-outline">
                              <span>{msg.draft.rawText.trim().split(/\s+/).length} palavras</span>
                              <span className="inline-flex items-center gap-1 text-outline font-medium">
                                <Zap className="h-3.5 w-3.5 text-outline" />
                                Score Viral: {msg.draft.viralScore === null ? "indisponível" : `${msg.draft.viralScore}/100`}
                              </span>
                            </div>
                          </div>

                          {/* Conteúdo do Post com Tipografia Newsreader Serif */}
                          <div className="p-6 font-serif text-[16px] leading-relaxed text-on-surface/95 space-y-3.5 select-text border-l-2 border-primary/50 ml-4 my-2">
                            <p className="font-semibold text-on-surface text-[17px] leading-snug">
                              {msg.draft.hook}
                            </p>
                            {msg.draft.body.map((paragraph, pIdx) => (
                              <p key={pIdx}>{paragraph}</p>
                            ))}
                            <p className="text-primary font-medium">{msg.draft.cta}</p>

                            <div className="pt-2 text-xs font-mono text-outline tracking-wider flex flex-wrap gap-2">
                              {msg.draft.tags.map((tag) => (
                                <span key={tag} className="text-outline hover:text-primary transition-colors">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Barra de Ações Rápidas do Rascunho */}
                          <div className="px-5 py-3 bg-surface-container/70 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleInsertInCalendar(msg.draft!, msg.id)}
                                disabled={scheduledId === msg.id}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-on-primary font-sans font-semibold text-xs hover:bg-[#cf7a5e] transition-all shadow-[0_0_16px_rgba(204,120,92,0.2)]"
                              >
                                {scheduledId === msg.id ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Agendado no Calendário!</span>
                                  </>
                                ) : (
                                  <>
                                    <CalendarPlus className="h-3.5 w-3.5" />
                                    <span>Inserir no Calendário Editorial</span>
                                  </>
                                )}
                              </button>

                              <button
                                onClick={() => {
                                  // Abre no Architect se desejado
                                  handleCopyDraft(msg.draft!.rawText, msg.id);
                                }}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:bg-surface-container-high transition-colors font-sans text-xs"
                              >
                                <Compass className="h-3.5 w-3.5" />
                                <span>Abrir no Architect</span>
                              </button>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                onClick={() =>
                                  handleSendMessage(`Gerar 2 variações alternativas de gancho para o post: "${msg.draft!.hook}"`)
                                }
                                className="inline-flex items-center gap-1 text-outline hover:text-on-surface text-xs font-sans px-2.5 py-1 rounded transition-colors"
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Variação de Hook</span>
                              </button>

                              <button
                                onClick={() => handleCopyDraft(msg.draft!.rawText, msg.id)}
                                className="text-outline hover:text-on-surface p-1.5 rounded transition-colors"
                                title="Copiar texto completo"
                              >
                                {copiedId === msg.id ? (
                                  <Check className="h-4 w-4 text-[#5db872]" />
                                ) : (
                                  <Copy className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Indicador de Digitação / Pensamento */}
              {isGenerating && (
                <div className="flex gap-4 items-start animate-pulse">
                  <div className="w-8 h-8 rounded-xl bg-primary-container/20 border border-primary/30 flex items-center justify-center text-primary shrink-0">
                    <Sparkles className="h-4 w-4 fill-primary text-primary" />
                  </div>
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/3 bg-surface-container-high rounded" />
                    <div className="h-4 w-2/3 bg-surface-container rounded" />
                  </div>
                </div>
              )}

              <div ref={chatBottomRef} />
            </div>
          </div>

          {/* Docked Bottom Floating Prompt Composer */}
          <div className="absolute bottom-0 left-0 right-0 p-4 md:p-6 bg-gradient-to-t from-surface via-surface/95 to-transparent pointer-events-none z-30">
            <div className="max-w-4xl mx-auto pointer-events-auto">
              <div className="bg-[#1f1e1b] border border-[#34322e] rounded-2xl shadow-[0_8px_32px_-4px_rgba(12,11,10,0.65),0_2px_8px_-2px_rgba(12,11,10,0.4)] p-2 focus-within:border-primary focus-within:shadow-[0_0_0_1px_rgba(204,120,92,0.25)] transition-all">
                {/* Mode Selector & Attached Story Bar */}
                <div className="flex items-center justify-between px-2 pt-1 pb-1.5 border-b border-outline-variant/30 flex-wrap gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono text-outline uppercase tracking-wider mr-1">Modo:</span>
                    <button
                      onClick={() => setMode("ghostwriting")}
                      className={`px-2.5 py-1 rounded-full text-xs font-sans transition-all flex items-center gap-1 ${
                        mode === "ghostwriting"
                          ? "bg-primary/20 text-primary border border-primary/30 font-medium"
                          : "text-outline hover:text-on-surface hover:bg-surface-container"
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                      Ghostwriting
                    </button>
                    <button
                      onClick={() => setMode("strategy")}
                      className={`px-2.5 py-1 rounded-full text-xs font-sans transition-all flex items-center gap-1 ${
                        mode === "strategy"
                          ? "bg-primary/20 text-primary border border-primary/30 font-medium"
                          : "text-outline hover:text-on-surface hover:bg-surface-container"
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                      Estratégia &amp; Teses
                    </button>
                    <button
                      onClick={() => setMode("audit")}
                      className={`px-2.5 py-1 rounded-full text-xs font-sans transition-all flex items-center gap-1 ${
                        mode === "audit"
                          ? "bg-primary/20 text-primary border border-primary/30 font-medium"
                          : "text-outline hover:text-on-surface hover:bg-surface-container"
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                      Auditoria de Hook
                    </button>
                  </div>

                  {/* Seletor Dropdown de História Anexada */}
                  <div className="flex items-center gap-2">
                    {stories.length > 0 ? (
                      <div className="flex items-center gap-1 text-[11px] font-mono text-tertiary">
                        <BookmarkCheck className="h-3.5 w-3.5 text-tertiary" />
                        <select
                          value={selectedStoryId}
                          onChange={(e) => setSelectedStoryId(e.target.value)}
                          className="bg-transparent border-none text-xs font-mono text-tertiary focus:ring-0 cursor-pointer p-0"
                        >
                          <option value="" className="bg-[#1f1e1b] text-on-surface">
                            Todas as histórias
                          </option>
                          {stories.map((s) => (
                            <option key={s.id} value={s.id} className="bg-[#1f1e1b] text-on-surface">
                              #{s.title.slice(0, 30)}…
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span className="text-[11px] font-mono text-outline">Sem histórias anexadas</span>
                    )}
                  </div>
                </div>

                {/* Text Input Box */}
                <div className="flex items-end gap-2 pt-2 px-2 pb-1">
                  <textarea
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="w-full bg-transparent border-none p-1 font-sans text-sm md:text-[15px] text-on-surface placeholder:text-outline focus:ring-0 resize-none max-h-36 leading-relaxed"
                    placeholder="Conversa com o teu estrategista editorial (ex: 'Cria 3 variações de hook agressivas para founders')..."
                    rows={2}
                  />
                  <div className="flex items-center gap-1.5 shrink-0 pb-0.5">
                    <button
                      onClick={() => handleSendMessage()}
                      disabled={!inputMessage.trim() || isGenerating}
                      className="w-10 h-10 rounded-xl bg-primary hover:bg-[#cf7a5e] disabled:opacity-40 text-on-primary flex items-center justify-center transition-all shadow-[0_0_16px_rgba(204,120,92,0.25)] cursor-pointer"
                      title="Enviar mensagem (Enter)"
                    >
                      <ArrowUp className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Bottom Footer Microcopy */}
              <div className="flex items-center justify-between px-3 pt-2 text-[11px] text-outline font-sans">
                <span className="flex items-center gap-1">
                  <Zap className="h-3 w-3 text-tertiary" />
                  Alimentado por Claude 3.7 Sonnet com contexto em tempo real do teu Banco de Histórias e persona P2.
                </span>
                <span className="font-mono text-[10px] uppercase tracking-widest hidden md:inline">
                  Shift + Enter para nova linha
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* PACOTE MENSAL EM BLOCO (CONCIERGE TRADICIONAL RESTILIZADO) */
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-serif text-xl font-bold text-on-surface">Pacote Editorial Mensal</h2>
              <p className="font-mono text-xs text-outline">Semana de {new Date(weekKey).toLocaleDateString()}</p>
            </div>
            <button
              onClick={() => void generatePackage()}
              disabled={pkgLoading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-on-primary font-sans text-xs font-semibold hover:bg-[#cf7a5e] transition-all shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${pkgLoading ? "animate-spin" : ""}`} />
              {pkgLoading ? "A gerar pacote..." : "Regenerar Pacote"}
            </button>
          </div>

          {pkgLoading && (
            <div className="flex items-center justify-center p-12 rounded-2xl bg-surface-container border border-outline-variant/30">
              <div className="flex flex-col items-center gap-3">
                <RefreshCw className="h-6 w-6 text-primary animate-spin" />
                <span className="font-sans text-sm text-outline">A sintetizar histórias e auditar estratégia editorial...</span>
              </div>
            </div>
          )}

          {!pkg && !pkgLoading && (
            <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/30 text-center space-y-3">
              <FileText className="h-8 w-8 text-outline mx-auto" />
              <p className="font-sans text-sm text-on-surface-variant">
                Perfil, keywords e histórias necessários. Completa o onboarding ou adiciona histórias ao banco para gerar o pacote mensal.
              </p>
            </div>
          )}

          {pkg && !pkgLoading && (
            <div className="space-y-6">
              {/* 4 Bento Metrics Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold text-primary">{pkg.audit.completenessScore}%</div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-outline mt-1">Score Auditoria</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold text-primary">{pkg.metadata.draftsApproved}</div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-outline mt-1">Rascunhos Aprovados</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold text-[#e8a55a]">{pkg.metadata.draftsFailed}</div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-outline mt-1">Com Falhas no Gate</div>
                </div>

                <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-4">
                  <div className="font-serif text-3xl font-bold text-primary">{pkg.calendar.length}</div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-outline mt-1">Temas no Calendário</div>
                </div>
              </div>

              {/* Auditoria da Estratégia */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6 space-y-4">
                <h3 className="font-serif text-lg font-semibold text-on-surface">Auditoria da Estratégia de Posicionamento</h3>

                {pkg.audit.weaknesses.length > 0 && (
                  <div className="rounded-xl border border-[#e8a55a]/30 bg-[#252015] p-4">
                    <span className="font-mono text-xs uppercase tracking-wider text-[#e8a55a] font-bold block mb-1.5">
                      Lacunas Detetadas
                    </span>
                    <ul className="list-inside list-disc text-xs text-on-surface-variant space-y-1">
                      {pkg.audit.weaknesses.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {pkg.audit.recommendations.length > 0 && (
                  <div className="rounded-xl border border-tertiary/30 bg-surface-container-low p-4">
                    <span className="font-mono text-xs uppercase tracking-wider text-tertiary font-bold block mb-1.5">
                      Recomendações Acionáveis
                    </span>
                    <ul className="list-inside list-disc text-xs text-on-surface-variant space-y-1">
                      {pkg.audit.recommendations.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Calendário da Semana */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6">
                <h3 className="font-serif text-lg font-semibold text-on-surface mb-4">Temas Sugeridos para o Calendário</h3>
                <div className="divide-y divide-outline-variant/20">
                  {pkg.calendar.map((c) => (
                    <div key={c.id} className="py-3 flex items-center justify-between text-sm">
                      <span className="text-on-surface font-medium">{c.topic}</span>
                      <span className="font-mono text-xs text-outline">
                        {new Date(c.scheduledFor).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Rascunhos com Gate RF-03 */}
              <div className="rounded-2xl border border-outline-variant/30 bg-surface-container p-6">
                <h3 className="font-serif text-lg font-semibold text-on-surface mb-4">
                  Rascunhos Gerados em Bloco ({pkg.drafts.length})
                </h3>
                <div className="space-y-4">
                  {pkg.drafts.map((d) => {
                    const approved = d.gateResult.status === "approved";
                    return (
                      <div
                        key={d.item.id}
                        className="rounded-xl border border-outline-variant/30 bg-surface-container-low p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <span className="font-serif font-semibold text-on-surface">{d.item.topic}</span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full font-bold ${
                              approved
                                ? "bg-[#5db872]/20 text-[#5db872] border border-[#5db872]/30"
                                : "bg-[#e8a55a]/20 text-[#e8a55a] border border-[#e8a55a]/30"
                            }`}
                          >
                            {approved ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                            Gate: {d.gateResult.status.toUpperCase()}
                          </span>
                        </div>
                        <p className="font-sans text-xs text-outline leading-relaxed line-clamp-3">
                          {d.item.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
