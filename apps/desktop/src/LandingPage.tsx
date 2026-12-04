import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
// Fontes self-hosted (mesma convenção de main.tsx): o CSP do Tauri limita
// `font-src 'self' data:` e `style-src 'self'`, pelo que o @import remoto
// do Google Fonts não funcionaria no pacote desktop.
import "@fontsource/schibsted-grotesk/latin-400.css";
import "@fontsource/schibsted-grotesk/latin-500.css";
import "@fontsource/schibsted-grotesk/latin-600.css";
import "@fontsource/source-serif-4/latin-400.css";
import "@fontsource/source-serif-4/latin-500.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./landing.css";
import BrandMark from "./components/BrandMark";
import { type BillingCycle, type PlanTier, PLANS, PAYMENT_METHODS, formatKz } from "@ghost/domain";

const FREE_CREDITS = PLANS.free.limits.aiCredits;
const PAYMENT_METHODS_TEXT = Object.values(PAYMENT_METHODS).join(", ").replace(/, ([^,]*)$/, " e $1");
const MAIN_TIERS: readonly PlanTier[] = ["free", "bronze", "silver"];
const NAV_SECTIONS = [
  { id: "solucao", label: "Método" },
  { id: "fluxo", label: "Como funciona" },
  { id: "equipas", label: "Equipas e API" },
  { id: "planos", label: "Preços" },
  { id: "faq", label: "FAQ" },
] as const;

/**
 * Landing pública do Ghost Profile (ecrã pré-login).
 * RF-01: apresenta apenas proposta comercial e planos públicos, sem dados de tenant.
 */
export type PublicLandingPage = "privacy" | "terms" | "data-processing" | "support";

export default function LandingPage({
  onStart,
  onSignIn,
  onNavigatePublic,
}: {
  onStart: (selectedTier?: PlanTier) => void;
  onSignIn?: () => void;
  onNavigatePublic?: (page: PublicLandingPage, supportType?: "demo" | "suporte") => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const gateRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<string>("solucao");
  const [activeTab, setActiveTab] = useState<number>(0);
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({});

  // Revelações progressivas (.reveal) e entrada do painel do Content Gate,
  // respeitando `prefers-reduced-motion: reduce`.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reveals = Array.from(root.querySelectorAll<HTMLElement>(".reveal"));
    const gate = gateRef.current;

    const finalizarJa = () => {
      reveals.forEach((el) => el.classList.add("visivel"));
      gate?.classList.add("visivel");
    };

    const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    if (calmo || typeof IntersectionObserver === "undefined") {
      finalizarJa();
      return;
    }

    const io = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          obs.unobserve(en.target);
          (en.target as HTMLElement).classList.add("visivel");
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -24px 0px" },
    );

    reveals.forEach((el) => io.observe(el));
    if (gate) io.observe(gate);

    return () => {
      io.disconnect();
    };
  }, []);

  // Filete no header sticky após o scroll inicial e destaque da secção ativa.
  useEffect(() => {
    const cab = headerRef.current;
    if (!cab) return;
    const ao = () => cab.classList.toggle("desceu", window.scrollY > 12);
    ao();
    window.addEventListener("scroll", ao, { passive: true });
    return () => window.removeEventListener("scroll", ao);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const targets = NAV_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (targets.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((en) => en.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveNav(visible[0].target.id);
        }
      },
      { rootMargin: "-25% 0px -55% 0px", threshold: [0.1, 0.4] },
    );

    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Fecha o menu mobile com Escape ou clique fora do header.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onPointerDown = (e: globalThis.MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    const prev = document.title;
    document.title = "Ghost Profile | Autoridade executiva no LinkedIn com aprovação humana";
    return () => {
      document.title = prev;
    };
  }, []);

  const startCta = (tier?: PlanTier): Pick<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> => ({
    type: "button",
    onClick: () => onStart(tier),
  });

  const signInCta = (): Pick<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> => ({
    type: "button",
    onClick: onSignIn ?? (() => onStart()),
  });

  const publicLinkProps = (
    target: PublicLandingPage,
    hash: string,
    supportType?: "demo" | "suporte",
  ) => ({
    href: hash,
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (onNavigatePublic) {
        e.preventDefault();
        onNavigatePublic(target, supportType);
      }
    },
  });

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % FLUXO_TABS.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + FLUXO_TABS.length) % FLUXO_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = FLUXO_TABS.length - 1;
    else return;

    e.preventDefault();
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  };

  const goldPlan = PLANS.gold;
  const platinumPlan = PLANS.platinum;
  const activeFlowTab = FLUXO_TABS[activeTab] ?? FLUXO_TABS[0];

  return (
    <div className="landing" ref={rootRef}>
      <a className="skip-link" href="#conteudo-principal">
        Saltar para o conteúdo principal
      </a>

      {/* grão de papel sobre toda a página */}
      <svg className="grao" aria-hidden="true" style={{ opacity: 0.03 }}>
        <filter id="f-grao">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={3} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#f-grao)" />
      </svg>

      <header ref={headerRef}>
        <div className="wrap nav">
          <a className="marca" href="#topo">
            <BrandMark variant="persuade" />
          </a>
          <nav aria-label="Principal">
            {NAV_SECTIONS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className={activeNav === item.id ? "ativo" : undefined}
                aria-current={activeNav === item.id ? "location" : undefined}
              >
                {item.label}
              </a>
            ))}
            <div className="nav-acoes">
              <button className="btn btn-sm btn2" data-testid="landing-login-nav" {...signInCta()}>
                Entrar
              </button>
              <button className="btn btn-sm" data-testid="landing-start-nav" {...startCta()}>
                Testar grátis
              </button>
            </div>
          </nav>
          <div className="nav-mobile-acoes">
            <button className="btn btn-sm btn2" data-testid="landing-login-bar" {...signInCta()}>
              Entrar
            </button>
            <button
              type="button"
              className="hamb"
              aria-expanded={menuOpen}
              aria-controls="menu"
              aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? (
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                  <path d="M4 4l10 10M14 4L4 14" />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M2 5h14M2 9h14M2 13h14" />
                </svg>
              )}
            </button>
          </div>
        </div>
        <nav
          id="menu"
          aria-label="Menu principal"
          className={menuOpen ? "aberto" : undefined}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a, button")) setMenuOpen(false);
          }}
        >
          <div className="wrap">
            {NAV_SECTIONS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={activeNav === item.id ? "location" : undefined}
              >
                {item.label}
              </a>
            ))}
            <div className="menu-cta">
              <button className="btn" data-testid="landing-start-mobile" {...startCta()}>
                Testar grátis
              </button>
              <button className="btn btn2" data-testid="landing-login-mobile" {...signInCta()}>
                Entrar
              </button>
            </div>
          </div>
        </nav>
      </header>

      <main id="conteudo-principal" tabIndex={-1}>
        {/* ---------------------------------------------------------- hero */}
        <section className="sec sec-hero" id="topo">
          <div className="wrap hero">
            <div className="hero-txt">
              <h1 className="reveal">
                Autoridade no LinkedIn sem soar a IA, sem inventar números e sem expor clientes.
              </h1>
              <p className="lede reveal" style={cssVars({ "--d": ".08s" })}>
                Transforma as tuas histórias reais em posts prontos a publicar na tua voz. Antes de chegar à tua
                revisão, cada rascunho passa por 12 verificações determinísticas: bloqueia clichés de gerador, trava
                termos sob NDA e recusa qualquer métrica fora do teu Banco de Evidências. Nada sai sem o teu clique
                final.
              </p>
              <div className="acoes reveal" style={cssVars({ "--d": ".14s" })}>
                <button className="btn" data-testid="landing-start" {...startCta()}>
                  Começar gratuitamente
                </button>
                <a className="btn btn2" href="#planos">
                  Ver planos em Kwanzas
                </a>
              </div>
              <p className="nota reveal" style={cssVars({ "--d": ".18s" })}>
                {`Conta gratuita com ${FREE_CREDITS} créditos de IA no browser. Sem cartão internacional. Publicação na API oficial do LinkedIn apenas após a tua aprovação.`}
              </p>
              <p className="nota nota-entrar reveal" style={cssVars({ "--d": ".2s" })}>
                Já tens conta?{" "}
                <button className="link-entrar" data-testid="landing-login-hero" {...signInCta()}>
                  Entrar agora
                </button>
              </p>
            </div>

            <div className="hero-art reveal" style={cssVars({ "--d": ".12s" })}>
              <div
                className="painel"
                role="region"
                aria-label="Exemplo real de rascunho validado pelo Content Gate e pelo Evidence Gate, aguardando aprovação humana."
              >
                <div className="painel-topo">
                  <span className="et-mono">rascunho_07 · LinkedIn</span>
                  <span className="et-mono estado">aguarda aprovação humana</span>
                </div>
                <div className="painel-corpo">
                  <p className="rot">Ato 1 · Hook</p>
                  <p className="forte">
                    Achava que contratar mais rápido resolvia o atraso da operação. Três meses depois, o custo dobrou.
                  </p>
                  <p className="rot">Ato 2 · Desenvolvimento</p>
                  <p className="painel-texto">
                    Revimos o processo de integração num projeto para{" "}
                    <span className="tag-nda">[cliente sob NDA]</span> e trocámos a pressa por um guião de 14 dias. O
                    retrabalho caiu <span className="tag-evidencia">38% (fonte #12)</span> no trimestre seguinte.
                  </p>
                  <p className="rot">Ato 3 · CTA</p>
                  <p className="forte">Qual foi a decisão de contratação que mais custou à tua equipa reverter?</p>
                </div>
                <div className="gate" ref={gateRef}>
                  <p className="rot">verificações determinísticas</p>
                  {GATE_ROWS.map(([label, valor], i) => (
                    <div className="gl" key={label} style={cssVars({ "--i": i })}>
                      <span>{label}</span>
                      <span className="gate-ok">{valor}</span>
                    </div>
                  ))}
                  <p>
                    <span className="selo">Publicação bloqueada até aprovação explícita</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ problema */}
        <section className="sec sec-b" id="problema">
          <div className="wrap dois">
            <div>
              <h2 className="reveal">Por que a IA genérica queima credibilidade sénior no LinkedIn.</h2>
              <p className="lede reveal">
                Quem decide contratar-te ou fechar negócio contigo lê três posts antes de responder. Um texto genérico
                ou um número sem fonte custa mais do que ficar em silêncio.
              </p>
            </div>
            <ul className="lista">
              {PROBLEMAS.map((p, i) => (
                <li className="reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={p.chave}>
                  <span className="chave" aria-hidden="true">
                    {p.chave}
                  </span>
                  <div>
                    <h3>{p.titulo}</h3>
                    <p>{p.texto}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------------- solucao */}
        <section className="sec" id="solucao">
          <div className="wrap">
            <h2 className="reveal">Três camadas que blindam cada publicação antes da tua revisão.</h2>
            <p className="lede reveal">
              Em vez de gerar texto solto, o Ghost Profile cruza a tua voz configurada, os factos verificados da conta e
              as regras de confidencialidade antes de libertar qualquer rascunho.
            </p>
            <div className="pilares">
              {PILARES.map((p, i) => (
                <article className="pilar reveal" style={cssVars({ "--d": `${i * 0.06}s` })} key={p.titulo}>
                  <h3>{p.titulo}</h3>
                  <p>{p.texto}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------- fluxo */}
        <section className="sec sec-b" id="fluxo">
          <div className="wrap">
            <h2 className="reveal">Do diagnóstico inicial à rotina semanal, sem saltar entre cinco ferramentas.</h2>
            <p className="lede reveal">
              Organizado em três frentes práticas para líderes sem tempo, profissionais sob NDA e especialistas que
              querem consistência real.
            </p>

            <div className="tabs-shell reveal">
              <div className="tabs-nav" role="tablist" aria-label="Etapas do fluxo semanal">
                {FLUXO_TABS.map((tab, idx) => (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={activeTab === idx}
                    aria-controls={`panel-${tab.id}`}
                    tabIndex={activeTab === idx ? 0 : -1}
                    className="tab-btn"
                    onClick={() => setActiveTab(idx)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div
                role="tabpanel"
                id={`panel-${activeFlowTab.id}`}
                aria-labelledby={`tab-${activeFlowTab.id}`}
                className="tab-panel"
              >
                <div className="tab-grid">
                  {activeFlowTab.items.map((item) => (
                    <div className="tab-item" key={item.titulo}>
                      <h3>{item.titulo}</h3>
                      <p>{item.texto}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------- equipas e API */}
        <section className="sec sec-dark" id="equipas">
          <div className="wrap">
            <div className="equipas-cab">
              <h2 className="reveal">Preparado para ghostwriters, equipas de comunicação e integrações técnicas.</h2>
              <p className="lede reveal">
                Opera múltiplos perfis executivos sem cruzar dados confidenciais e liga o fluxo editorial às ferramentas
                da tua equipa mantendo a aprovação humana obrigatória.
              </p>
            </div>

            <div className="cards dois-cards">
              {EQUIPAS_CARDS.map((c, i) => (
                <article className="card reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={c.titulo}>
                  <h3>{c.titulo}</h3>
                  <p>{c.texto}</p>
                </article>
              ))}
            </div>

            <dl className="factos">
              {FACTOS_REAIS.map((f, i) => (
                <div className="reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={f.rotulo}>
                  <dt>{f.rotulo}</dt>
                  <dd>{f.valor}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* --------------------------------------------------------- planos */}
        <section className="sec" id="planos">
          <div className="wrap">
            <div className="planos-topo">
              <div>
                <h2 className="reveal">Planos em Kwanzas, pagos localmente sem cartão internacional.</h2>
                <p className="lede reveal">
                  {`Começa na conta gratuita diretamente no browser. Quando precisares de mais créditos de IA, Modo Concierge ou múltiplos workspaces, paga em Kwanzas por ${PAYMENT_METHODS_TEXT}.`}
                </p>
              </div>
              <div className="ciclo-toggle reveal" role="group" aria-label="Ciclo de faturação">
                <button
                  type="button"
                  className={cycle === "monthly" ? "ativo" : undefined}
                  aria-pressed={cycle === "monthly"}
                  onClick={() => setCycle("monthly")}
                >
                  Mensal
                </button>
                <button
                  type="button"
                  className={cycle === "annual" ? "ativo" : undefined}
                  aria-pressed={cycle === "annual"}
                  onClick={() => setCycle("annual")}
                >
                  Anual (-20%)
                </button>
              </div>
            </div>

            <div className="planos">
              {MAIN_TIERS.map((tier, i) => {
                const plano = PLANS[tier];
                const gratis = plano.priceKz.monthly === 0;
                const priceDisplay = formatKz(plano.priceKz[cycle]);
                return (
                  <article
                    className={`plano${plano.popular ? " plano-dest" : ""} reveal`}
                    style={cssVars({ "--d": `${i * 0.05}s` })}
                    key={plano.tier}
                    data-testid={`landing-plan-${plano.tier}`}
                  >
                    {plano.popular && <p className="plano-sel">recomendado</p>}
                    <h3>{plano.label}</h3>
                    <p className="plano-desc">{plano.description}</p>
                    <p className="preco">
                      {priceDisplay}
                      {!gratis && <small> /mês</small>}
                    </p>
                    <p className="preco-anual">
                      {gratis
                        ? "Sem cartão. Ativo imediatamente."
                        : cycle === "annual"
                          ? `Faturado anualmente: ${formatKz(plano.totalAnnualKz)}`
                          : `No ciclo anual: ${formatKz(plano.priceKz.annual)}/mês (-20%)`}
                    </p>
                    <ul>
                      {plano.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                    <button
                      className={`btn${plano.popular ? "" : " btn2"}`}
                      data-testid={`landing-plan-cta-${plano.tier}`}
                      {...startCta(plano.tier)}
                    >
                      {plano.cta}
                    </button>
                  </article>
                );
              })}
            </div>

            <div className="enterprise-faixa reveal">
              <div className="enterprise-intro">
                <h3>Agências, ghostwriters e equipas corporativas</h3>
                <p>
                  Gere várias vozes executivas, regras de confidencialidade independentes e entregas em bloco num
                  único painel sem misturar contextos entre clientes.
                </p>
              </div>
              <div className="enterprise-opcoes">
                <div className="enterprise-item" data-testid="landing-plan-gold">
                  <div>
                    <p className="enterprise-nome">{goldPlan.label}</p>
                    <p className="enterprise-preco">
                      {formatKz(goldPlan.priceKz[cycle])}
                      <small> /mês</small>
                    </p>
                    <p className="enterprise-detalhe">
                      500 créditos de IA por mês, múltiplos workspaces isolados e suporte prioritário por e-mail.
                    </p>
                  </div>
                  <button
                    className="btn btn2"
                    data-testid="landing-plan-cta-gold"
                    {...startCta("gold")}
                  >
                    {goldPlan.cta}
                  </button>
                </div>
                <div className="enterprise-item" data-testid="landing-plan-platinum">
                  <div>
                    <p className="enterprise-nome">{platinumPlan.label}</p>
                    <p className="enterprise-preco">
                      {formatKz(platinumPlan.priceKz[cycle])}
                      <small> /mês</small>
                    </p>
                    <p className="enterprise-detalhe">
                      Créditos de IA ilimitados, onboarding assistido da equipa e atendimento comercial dedicado.
                    </p>
                  </div>
                  <a
                    className="btn"
                    {...publicLinkProps("support", "#suporte", "demo")}
                    data-testid="landing-plan-cta-platinum"
                  >
                    {platinumPlan.cta}
                  </a>
                </div>
              </div>
            </div>

            <p className="nota reveal">
              {`Cada geração de post, auditoria assistida ou pacote Concierge consome créditos de IA de forma visível na conta, com opção de recarga quando precisares. Pagamento local em Kwanzas via ${PAYMENT_METHODS_TEXT}.`}
            </p>
          </div>
        </section>

        {/* ----------------------------------------------------------- faq */}
        <section className="sec sec-b" id="faq">
          <div className="wrap dois">
            <div>
              <h2 className="reveal">Perguntas frequentes antes de começar</h2>
              <p className="lede reveal">
                Se a tua dúvida não estiver aqui,{" "}
                <a className="link-entrar" href="mailto:comercial@ghostprofile.app">
                  escreve para comercial@ghostprofile.app
                </a>
                . Respondemos diretamente, sem funil de vendas.
              </p>
            </div>
            <div className="faq reveal">
              {FAQ.map((item, i) => {
                const id = `q${i + 1}`;
                const aberto = Boolean(openFaq[i]);
                return (
                  <div className="item" key={id}>
                    <h3>
                      <button
                        type="button"
                        aria-expanded={aberto}
                        aria-controls={id}
                        onClick={() => setOpenFaq((m) => ({ ...m, [i]: !m[i] }))}
                      >
                        <span>{item.q}</span>
                        <span className="sinal" aria-hidden="true">
                          {aberto ? "−" : "+"}
                        </span>
                      </button>
                    </h3>
                    <div className={`painel-faq${aberto ? " aberto" : ""}`} id={id}>
                      <p>{item.a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------- cta/teste */}
        <section className="sec sec-cta" id="teste">
          <div className="wrap cta-fecho">
            <div>
              <h2 className="reveal">{`Começa com ${FREE_CREDITS} créditos de IA no browser, sem cartão internacional.`}</h2>
              <p className="lede reveal">
                Configura a tua voz, as tuas regras de confidencialidade e testa as 12 verificações num rascunho real
                antes de decidires qualquer upgrade.
              </p>
            </div>
            <div className="acoes reveal">
              <button className="btn btn-cta" data-testid="landing-start-offer" {...startCta()}>
                Começar agora
              </button>
              <a className="btn btn-cta2" {...publicLinkProps("support", "#suporte", "demo")}>
                Falar com a equipa comercial
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* -------------------------------------------------------- rodapé */}
      <footer id="contacto">
        <div className="wrap">
          <div className="rodape">
            <div>
              <p className="marca">
                <i aria-hidden="true">G</i>Ghost Profile
              </p>
              <p className="mini">
                Sistema editorial e de publicação para LinkedIn com verificação factual, proteção de confidencialidade e
                aprovação humana obrigatória.
              </p>
            </div>
            <nav aria-label="Produto">
              <h2>Produto</h2>
              <ul>
                <li>
                  <a href="#solucao">Método</a>
                </li>
                <li>
                  <a href="#fluxo">Como funciona</a>
                </li>
                <li>
                  <a href="#equipas">Equipas e API</a>
                </li>
                <li>
                  <a href="#planos">Preços</a>
                </li>
                <li>
                  <a href="#faq">FAQ</a>
                </li>
              </ul>
            </nav>
            <nav aria-label="Contacto">
              <h2>Contacto</h2>
              <ul>
                <li>
                  <a href="mailto:comercial@ghostprofile.app">comercial@ghostprofile.app</a>
                </li>
                <li>
                  <a {...publicLinkProps("support", "#suporte", "demo")}>Marcar demonstração</a>
                </li>
                <li>
                  <a href="#planos">Planos em Kwanzas</a>
                </li>
                <li>
                  <a {...publicLinkProps("support", "#suporte", "suporte")}>Suporte</a>
                </li>
              </ul>
            </nav>
            <div>
              <h2>Começa pelo teste</h2>
              <p className="mini">{`Conta gratuita com ${FREE_CREDITS} créditos de IA, sem cartão internacional.`}</p>
              <button className="btn" data-testid="landing-start-footer" {...startCta()}>
                Testar gratuitamente
              </button>
              <p className="mini mini-entrar">
                Já tens conta?{" "}
                <button className="link-entrar" data-testid="landing-login-footer" {...signInCta()}>
                  Entrar agora
                </button>
              </p>
            </div>
          </div>
          <div className="fim">
            <p>© 2026 Ghost Profile. Luanda, Angola.</p>
            <p className="links-legais">
              <a {...publicLinkProps("terms", "#termos")}>Termos</a>
              <span aria-hidden="true">·</span>
              <a {...publicLinkProps("privacy", "#privacidade")}>Privacidade</a>
              <span aria-hidden="true">·</span>
              <a {...publicLinkProps("data-processing", "#tratamento")}>Tratamento de dados</a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

function cssVars(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

/* --------------------------------------------------------------------------- */
/* Conteúdo editorial                                                          */
/* --------------------------------------------------------------------------- */

const GATE_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["Evidence Gate", "38% ancorado na fonte #12"],
  ["Regras NDA e empregador", "1 termo mascarado · 0 fugas"],
  ["Content Gate (anti-IA)", "0 clichés · 0 travessões"],
  ["Estrutura 3 atos e CTA", "aprovado"],
];

const PROBLEMAS = [
  {
    chave: "a",
    titulo: "Texto com cheiro a gerador automático",
    texto:
      "Chavões corporativos, transições artificiais e frases vazias denunciam falta de autoria em segundos e desgastam a confiança de pares séniores.",
  },
  {
    chave: "b",
    titulo: "Métricas inventadas ou fora de contexto",
    texto:
      "Assistentes genéricos fabricam percentagens plausíveis. Para diretores e executivos, assinar um dado que não existe é risco reputacional direto.",
  },
  {
    chave: "c",
    titulo: "Exposição acidental de clientes ou empregador",
    texto:
      "Sem regras automáticas de sanitização, um nome de cliente sob NDA, um valor de contrato ou o empregador atual escapam numa revisão apressada.",
  },
] as const;

const PILARES = [
  {
    titulo: "Voice DNA e Banco de Histórias",
    texto:
      "Regista o teu tom, vocabulário, temas interditos e casos reais. O sistema reaproveita as tuas histórias com rotação inteligente para nunca repetir o mesmo ângulo na semana seguinte.",
  },
  {
    titulo: "12 verificações do Content Gate e Evidence Gate",
    texto:
      "Valida o rascunho em tempo real contra clichés de IA, travessões, aberturas fracas e qualquer número que não tenha fonte registada no teu Banco de Evidências.",
  },
  {
    titulo: "Regras NDA, proteção de empregador e aprovação humana",
    texto:
      "Define uma vez o que nunca pode aparecer: empregador atual, clientes, contratos ou incidentes. Nada é publicado na API oficial do LinkedIn sem a tua confirmação explícita.",
  },
] as const;

const FLUXO_TABS = [
  {
    id: "voz",
    label: "Diagnóstico e Voz",
    items: [
      {
        titulo: "Auditoria de perfil (texto ou Profile.csv)",
        texto:
          "Analisa Headline, Sobre, Experiência e palavras-chave a partir dos dados que introduz ou importa via Profile.csv do LinkedIn, descartando automaticamente campos sensíveis.",
      },
      {
        titulo: "Onboarding de Voice DNA",
        texto:
          "Configura objetivos de posicionamento, tom editorial, temas interditos e regras de confidencialidade logo na primeira sessão.",
      },
      {
        titulo: "Banco de Histórias e Evidências",
        texto:
          "Guarda projetos, aprendizagens e métricas verificáveis com controlo de rotação para sustentar os teus argumentos com factos.",
      },
    ],
  },
  {
    id: "entrega",
    label: "Redação, Concierge e Entrega",
    items: [
      {
        titulo: "Editor em 3 atos com validação ao vivo",
        texto:
          "Escreve Hook, Desenvolvimento e CTA com pré-visualização fiel ao feed e bloqueio imediato de clichés ou números sem fonte.",
      },
      {
        titulo: "Modo Concierge para C-level e fundadores",
        texto:
          "Gera um pacote consolidado com calendário e rascunhos validados para rever e aprovar a semana inteira num único bloco.",
      },
      {
        titulo: "Calendário e fila resiliente no servidor",
        texto:
          "Agenda publicações que correm mesmo com o computador desligado, com retentativas controladas e pausa automática em falhas incertas para evitar duplicados.",
      },
    ],
  },
  {
    id: "crescimento",
    label: "Relacionamento e Evolução",
    items: [
      {
        titulo: "CRM com protocolo ético de 14 dias",
        texto:
          "Acompanha contactos prioritários com ciclo de comentários prévios antes de pedir conexão, em vez de convites frios em massa.",
      },
      {
        titulo: "Gestão de Leads e alertas de cadência",
        texto:
          "Regista oportunidades nascidas de comentários e sinaliza contactos prioritários que estão sem interação há mais de 7 dias.",
      },
      {
        titulo: "Progresso editorial e evolução do SSI",
        texto:
          "Acompanha consistência semanal, diversidade de formatos por níveis de maturidade e o histórico de SSI que atualiza ou importa na aplicação.",
      },
    ],
  },
] as const;

const EQUIPAS_CARDS = [
  {
    titulo: "Workspaces isolados por executivo",
    texto:
      "Cada cliente ou líder opera num espaço próprio com Voice DNA, Banco de Evidências, regras NDA e ligação OAuth separados.",
  },
  {
    titulo: "API oficial do LinkedIn e multi-canal opcional",
    texto:
      "Ligação oficial sem guardar a tua palavra-passe e revogável a qualquer momento. Quando a estratégia pedir, o compositor também suporta adaptação para canais adicionais.",
  },
  {
    titulo: "API keys pessoais e servidor MCP",
    texto:
      "Cria chaves com permissões de leitura ou escrita controladas pelo administrador do workspace e integra fluxos externos via MCP sob as mesmas regras de aprovação.",
  },
  {
    titulo: "Entrega auditável e anti-duplicação",
    texto:
      "Registo de tentativas de publicação no servidor e confirmação humana obrigatória em caso de falha de rede incerta.",
  },
] as const;

const FACTOS_REAIS = [
  { rotulo: "Verificações determinísticas por rascunho", valor: "12" },
  { rotulo: "Publicações sem aprovação explícita", valor: "0" },
  { rotulo: "Protocolo ético de aquecimento no CRM", valor: "14 dias" },
  { rotulo: "Níveis de proteção ao empregador atual", valor: "3 níveis" },
] as const;

const FAQ = [
  {
    q: "Alguma coisa é publicada no meu LinkedIn sem a minha aprovação?",
    a: "Nunca. A publicação e o agendamento ficam bloqueados até à tua confirmação explícita em cada peça ou pacote Concierge. A ligação OAuth oficial não guarda a tua palavra-passe e pode ser revogada a qualquer momento.",
  },
  {
    q: "Como funciona a proteção de empregador atual e clientes sob NDA?",
    a: "Define nas regras do workspace o nome do empregador atual, clientes, projetos ou termos sensíveis. O sistema aplica substituição na origem e o Content Gate bloqueia o rascunho se detetar qualquer fuga antes de chegar à aprovação.",
  },
  {
    q: "O que consome créditos de IA e como funcionam os pagamentos em Kwanzas?",
    a: "Operações de geração assistida, auditoria de perfil por IA e pacotes Concierge consomem créditos visíveis no saldo do workspace. Podes começar grátis com 10 créditos e fazer upgrade ou recarga em Kwanzas por Multicaixa Express, UNITEL Money, Referência ou Transferência bancária, sem cartão internacional.",
  },
  {
    q: "A auditoria de perfil, as métricas e o SSI são lidos automaticamente do LinkedIn?",
    a: "Não fazemos scraping do LinkedIn. A auditoria analisa os textos que introduzes ou importas pelo ficheiro Profile.csv oficial, e os indicadores de envolvimento ou SSI são atualizados por ti ou importados dos teus relatórios da rede.",
  },
  {
    q: "Preciso de instalar alguma aplicação ou posso gerir vários clientes no browser?",
    a: "Funciona diretamente no browser, sem instalação obrigatória. Equipas de comunicação e ghostwriters podem operar múltiplos workspaces isolados na mesma conta, cada um com a sua voz, banco de evidências e agenda.",
  },
] as const;
