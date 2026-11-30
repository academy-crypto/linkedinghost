import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, type ReactNode } from "react";
// Fontes self-hosted (mesma convenção de main.tsx): o CSP do Tauri limita
// `font-src 'self' data:` e `style-src 'self'`, pelo que o @import do CSS
// de origem (Google Fonts) não funcionaria no pacote desktop.
import "@fontsource/schibsted-grotesk/latin-400.css";
import "@fontsource/schibsted-grotesk/latin-500.css";
import "@fontsource/schibsted-grotesk/latin-600.css";
import "@fontsource/source-serif-4/latin-400.css";
import "@fontsource/source-serif-4/latin-500.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./landing.css";
import { PLAN_LIST, PLANS, PAYMENT_METHODS, formatKz } from "@ghost/domain";

/** Fonte única: o que a landing promete na oferta gratuita vem do plano Gratuito. */
const FREE_POSTS = PLANS.free.limits.maxPosts;
const PAYMENT_METHODS_TEXT = Object.values(PAYMENT_METHODS).join(", ").replace(/, ([^,]*)$/, " e $1");

/**
 * Landing pública do Ghost Profile — primeiro ecrã da plataforma para
 * quem não tem sessão (pré-login, RF-01: mostra apenas marketing, nunca
 * dados). Portada fiel de `ghost-profile-01-editorial.html`; os CTAs de
 * início ("Testar grátis", "Começar agora") chamam `onStart`, que leva o
 * visitante ao ecrã de login.
 */
export type PublicLandingPage = "privacy" | "terms" | "data-processing" | "support";

export default function LandingPage({
  onStart,
  onSignIn,
  onNavigatePublic,
}: {
  onStart: () => void;
  onSignIn?: () => void;
  onNavigatePublic?: (page: PublicLandingPage) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const gateRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({});

  // Revelações (.reveal), painel do Content Gate e contadores (.conta),
  // com o mesmo fallback de movimento reduzido do HTML original.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reveals = Array.from(root.querySelectorAll<HTMLElement>(".reveal"));
    const contas = Array.from(root.querySelectorAll<HTMLElement>(".conta"));
    const gate = gateRef.current;

    const finalizarJa = () => {
      reveals.forEach((el) => el.classList.add("visivel"));
      gate?.classList.add("visivel");
      contas.forEach((el) => {
        el.textContent = `${el.dataset.pre ?? ""}${el.dataset.to ?? ""}${el.dataset.suf ?? ""}`;
      });
    };

    const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    if (calmo || typeof IntersectionObserver === "undefined") {
      finalizarJa();
      return;
    }

    // Cada elemento entra UMA vez no viewport e é logo desobservado.
    let montado = true;
    const observar = (
      els: HTMLElement[],
      opts: { threshold: number; rootMargin?: string },
      onEnter: (el: HTMLElement) => void,
    ): IntersectionObserver => {
      const io = new IntersectionObserver(
        (entries, obs) => {
          entries.forEach((en) => {
            if (!en.isIntersecting) return;
            obs.unobserve(en.target);
            onEnter(en.target as HTMLElement);
          });
        },
        opts,
      );
      els.forEach((el) => io.observe(el));
      return io;
    };

    const animarConta = (el: HTMLElement) => {
      const fim = parseFloat(el.dataset.to ?? "0");
      const pre = el.dataset.pre ?? "";
      const suf = el.dataset.suf ?? "";
      let t0: number | null = null;
      const dur = 900;
      const passo = (t: number) => {
        if (!montado) return; // nunca escrever em nós desmontados
        if (t0 === null) t0 = t;
        const p = Math.min((t - t0) / dur, 1);
        const v = Math.round(fim * (1 - Math.pow(1 - p, 3)));
        el.textContent = `${pre}${v}${suf}`;
        if (p < 1) requestAnimationFrame(passo);
      };
      requestAnimationFrame(passo);
    };

    const observadores = [
      observar(reveals, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }, (el) => el.classList.add("visivel")),
      observar(contas, { threshold: 0.6 }, animarConta),
    ];
    if (gate) {
      observadores.push(observar([gate], { threshold: 0.4 }, (el) => el.classList.add("visivel")));
    }
    return () => {
      montado = false;
      observadores.forEach((io) => io.disconnect());
    };
  }, []);

  // Linha no header quando a página já rodou (equivalente ao `.desceu`).
  useEffect(() => {
    const cab = headerRef.current;
    if (!cab) return;
    const ao = () => cab.classList.toggle("desceu", window.scrollY > 12);
    ao();
    window.addEventListener("scroll", ao, { passive: true });
    return () => window.removeEventListener("scroll", ao);
  }, []);

  // Título público da landing (o do documento estático original), restaurado
  // ao desmontar. description/OG só interessam a crawlers com SSR — num SPA
  // mudam de conteúdo a cada ecrã, pelo que ficam no index.html do shell.
  useEffect(() => {
    const prev = document.title;
    document.title = "Ghost Profile — autoridade executiva no LinkedIn, com aprovação humana";
    return () => {
      document.title = prev;
    };
  }, []);

  // Os CTAs de início são AÇÕES (trocam o ecrã pré-login por estado, não há
  // navegação nem URL), logo <button> — coerente com o resto da app.
  const startCta = (): Pick<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> => ({
    type: "button",
    onClick: onStart,
  });

  const signInCta = (): Pick<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> => ({
    type: "button",
    onClick: onSignIn ?? onStart,
  });

  const publicLinkProps = (target: PublicLandingPage, hash: string) => ({
    href: hash,
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (onNavigatePublic) {
        e.preventDefault();
        onNavigatePublic(target);
      }
    },
  });

  return (
    <div className="landing" ref={rootRef}>
      {/* grão de papel sobre toda a página */}
      <svg className="grao" aria-hidden="true" style={{ opacity: 0.035 }}>
        <filter id="f-grao">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={3} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#f-grao)" />
      </svg>

      <header ref={headerRef}>
        <div className="wrap nav">
          <a className="marca" href="#topo"><i aria-hidden="true">G</i>Ghost Profile</a>
          <nav aria-label="Principal">
            <a href="#solucao">Solução</a>
            <a href="#fluxo">Como funciona</a>
            <a href="#modulos">Módulos</a>
            <a href="#confianca">Tecnologia</a>
            <a href="#faq">FAQ</a>
            <div className="nav-acoes">
              <button className="btn btn-sm btn2" data-testid="landing-login-nav" {...signInCta()}>Entrar</button>
              <button className="btn btn-sm" data-testid="landing-start-nav" {...startCta()}>Testar grátis</button>
            </div>
          </nav>
          <div className="nav-mobile-acoes">
            <button className="btn btn-sm btn2" data-testid="landing-login-bar" {...signInCta()}>Entrar</button>
            <button
              className="hamb"
              aria-expanded={menuOpen}
              aria-controls="menu"
              aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M2 5h14M2 9h14M2 13h14" />
              </svg>
            </button>
          </div>
        </div>
        <div
          id="menu"
          className={menuOpen ? "aberto" : undefined}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a, button")) setMenuOpen(false);
          }}
        >
          <div className="wrap">
            <a href="#solucao">Solução</a>
            <a href="#fluxo">Como funciona</a>
            <a href="#modulos">Módulos</a>
            <a href="#confianca">Tecnologia</a>
            <a href="#faq">FAQ</a>
            <div className="menu-cta">
              <button className="btn" data-testid="landing-start-mobile" {...startCta()}>Testar grátis</button>
              <button className="btn btn2" data-testid="landing-login-mobile" {...signInCta()}>Entrar</button>
            </div>
          </div>
        </div>
      </header>

      <main>
        {/* ---------------------------------------------------------- hero */}
        <section className="sec sec-hero" id="topo">
          <div className="wrap hero">
            <div className="hero-txt">
              <p className="et reveal">Ghostwriting executivo · Luanda</p>
              <h1 className="reveal" style={cssVars({ "--d": ".05s" })}>Escreva no LinkedIn como o profissional que já é.</h1>
              <p className="lede reveal" style={cssVars({ "--d": ".1s" })}>
                O Ghost Profile audita o seu perfil de LinkedIn, monta o calendário editorial e produz posts na sua voz.
                Cada rascunho passa pelo Content Gate antes de chegar a si, e nenhum sai da aplicação sem a sua aprovação.
              </p>
              <div className="acoes reveal" style={cssVars({ "--d": ".15s" })}>
                <button className="btn" data-testid="landing-start" {...startCta()}>{`Testar gratuitamente — até ${FREE_POSTS} posts`}</button>
                <a className="btn btn2" href="#planos">Ver planos e preços</a>
              </div>
              <p className="nota reveal" style={cssVars({ "--d": ".2s" })}>
                Sem cartão. Sem publicação automática. Ligação oficial ao LinkedIn.
              </p>
              <p className="nota nota-entrar reveal" style={cssVars({ "--d": ".22s" })}>
                Já tem conta?{" "}
                <button className="link-entrar" data-testid="landing-login-hero" {...signInCta()}>
                  Entrar agora
                </button>
              </p>
            </div>
            <div className="hero-art reveal" style={cssVars({ "--d": ".15s" })}>
              <svg className="arte-hero" viewBox="0 0 420 420" fill="none" aria-hidden="true">
                <circle cx="250" cy="170" r="150" stroke="var(--fio)" />
                <circle cx="250" cy="170" r="108" stroke="var(--fio)" />
                <circle cx="250" cy="170" r="66" stroke="var(--fio)" />
                <path d="M100 170h300M250 20v300" stroke="var(--fio)" strokeDasharray="2 8" />
                <circle cx="250" cy="170" r="14" fill="var(--acento)" opacity=".18" />
              </svg>
              <div
                className="painel"
                role="img"
                aria-label="Mockup do editor do Ghost Profile: rascunho em três atos com o painel do Content Gate a validar o texto e a aguardar aprovação humana."
              >
                <div className="painel-topo">
                  <span className="et-mono">rascunho_07</span>
                  <span className="et-mono estado">por aprovar</span>
                </div>
                <div className="painel-corpo">
                  <p className="rot">Ato 1 · Hook</p>
                  <p className="forte">Recusei o primeiro orçamento de CCTV do hotel. O problema não era o preço.</p>
                  <p className="rot">Ato 2 · Desenvolvimento</p>
                  <div className="barra" aria-hidden="true" />
                  <div className="barra b2" aria-hidden="true" />
                  <div className="barra b3" aria-hidden="true" />
                  <p className="rot">Ato 3 · CTA</p>
                  <p className="forte">Já assinou um contrato que sabia estar mal desenhado?</p>
                </div>
                <div className="gate" ref={gateRef}>
                  <p className="rot">content gate</p>
                  {GATE_ROWS.map(([label, valor], i) => (
                    <div className="gl" key={label} style={cssVars({ "--i": i })}>
                      <span>{label}</span>
                      <span className="fraco">{valor}</span>
                    </div>
                  ))}
                  <p><span className="selo">aguarda aprovação</span></p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ problema */}
        <section className="sec sec-b" id="problema">
          <div className="wrap dois">
            <div>
              <p className="et reveal">01 · diagnóstico</p>
              <h2 className="reveal">O seu perfil está a contar uma versão antiga de si.</h2>
              <p className="lede reveal">
                Quem o procura no LinkedIn decide em segundos. Na maioria dos casos, decide com informação de há três anos.
              </p>
              <div className="arte-wrap reveal">
                <svg className="arte-bloco" viewBox="0 0 320 200" fill="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="fade-v1" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0" stopColor="var(--fio-forte)" stopOpacity="1" />
                      <stop offset="1" stopColor="var(--fio-forte)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <rect x="1" y="1" width="318" height="198" stroke="var(--fio)" />
                  <circle cx="52" cy="56" r="22" stroke="var(--fio-forte)" />
                  <path d="M12 96c0-16 14-28 32-28s32 12 32 28" transform="translate(20 8)" stroke="var(--fio-forte)" />
                  <rect x="96" y="40" width="150" height="9" fill="url(#fade-v1)" />
                  <rect x="96" y="60" width="190" height="9" fill="url(#fade-v1)" opacity=".7" />
                  <rect x="24" y="112" width="272" height="8" fill="url(#fade-v1)" opacity=".55" />
                  <rect x="24" y="132" width="230" height="8" fill="url(#fade-v1)" opacity=".4" />
                  <rect x="24" y="152" width="190" height="8" fill="url(#fade-v1)" opacity=".25" />
                  <rect x="24" y="172" width="120" height="8" fill="url(#fade-v1)" opacity=".12" />
                </svg>
              </div>
            </div>
            <ul className="lista">
              {PROBLEMAS.map((p, i) => (
                <li className="reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={p.chave}>
                  <span className="chave">{p.chave}</span>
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
            <p className="et reveal">02 · método</p>
            <h2 className="reveal">Quatro travões entre a sua ideia e o botão publicar.</h2>
            <div className="cards tres">
              {METODO.map((c, i) => (
                <article className="card reveal" style={cssVars({ "--d": `${i * 0.06}s` })} key={c.titulo}>
                  {c.ico}
                  <h3>{c.titulo}</h3>
                  <p>{c.texto}</p>
                </article>
              ))}
            </div>
            <div className="cards um">
              <article className="card card-larga reveal">
                <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M6 3h8l4 4v14H6z" />
                  <path d="M14 3v4h4" />
                  <rect x="9" y="12.5" width="6" height="5" />
                  <path d="M10.5 12.5V11a1.5 1.5 0 013 0v1.5" />
                </svg>
                <div>
                  <h3>Privacidade corporativa nas regras de redação</h3>
                  <p>
                    Define uma vez o que nunca pode aparecer: empregador atual, clientes, valores de contrato,
                    localizações, incidentes internos. As regras correm sobre cada rascunho e sinalizam o que
                    precisa de ser sanitizado antes de chegar a si.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------- para-quem */}
        <section className="sec sec-b" id="para-quem">
          <div className="wrap">
            <p className="et reveal">03 · destinatários</p>
            <h2 className="reveal">Cinco perfis de exposição, e quem escreve por eles</h2>
            <ul className="lista">
              {PERFIS.map((p, i) => (
                <li className="reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={p.chave}>
                  <span className="chave">{p.chave}</span>
                  <div>
                    <h3>{p.titulo}</h3>
                    <p>{p.texto}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* --------------------------------------------------------- fluxo */}
        <section className="sec" id="fluxo">
          <div className="wrap">
            <p className="et reveal">04 · fluxo</p>
            <h2 className="reveal">Do onboarding ao post publicado</h2>
            <ul className="lista par">
              {FLUXO.map((f, i) => (
                <li className="reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={f.chave}>
                  <span className="chave">{f.chave}</span>
                  <div>
                    <h3>{f.titulo}</h3>
                    <p>{f.texto}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ------------------------------------------------------- modulos */}
        <section className="sec sec-b" id="modulos">
          <div className="wrap">
            <p className="et reveal">05 · inventário</p>
            <h2 className="reveal">Catorze módulos, um fluxo só</h2>
            <div className="cards tres">
              {MODULOS.map((m, i) => (
                <article className="card card-mod reveal" style={cssVars({ "--d": `${i * 0.03}s` })} key={m.titulo}>
                  {m.ico}
                  <h3>{m.titulo}</h3>
                  <p>{m.texto}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ confianca */}
        <section className="sec sec-dark" id="confianca">
          <div className="wrap">
            <div className="dois">
              <div>
                <p className="et reveal">06 · garantias</p>
                <h2 className="reveal">Do que nunca abrirá mão — e nós também não.</h2>
                <p className="lede reveal">
                  Nenhuma publicação surpresa. Nenhum dado seu partilhado. Nenhum texto que não soe a si.
                  Estas não são promessas de marketing — são as regras que o sistema impõe a si próprio.
                </p>
                <div className="arte-wrap reveal">
                  <svg className="arte-rede" viewBox="0 0 320 200" fill="none" aria-hidden="true">
                    {REDE_X.map((x) => (
                      <path key={`v${x}`} d={`M${x} 10V190`} stroke="var(--fio)" opacity=".5" />
                    ))}
                    {REDE_Y.map((y) => (
                      <path key={`h${y}`} d={`M20 ${y} H300`} stroke="var(--fio)" opacity=".5" />
                    ))}
                    {REDE_X.map((x, xi) =>
                      REDE_Y.map((y, yi) => (
                        <circle
                          key={`c${x}-${y}`}
                          cx={x}
                          cy={y}
                          r="3"
                          fill="var(--acento)"
                          opacity={REDE_FORTES.has(`${xi}-${yi}`) ? ".9" : ".25"}
                        />
                      )),
                    )}
                  </svg>
                </div>
              </div>
              <div
                className="consola reveal"
                role="img"
                aria-label="Consola a mostrar verificação de segurança: dados isolados por conta, segredos encriptados, ligação oficial ao LinkedIn, regras de confidencialidade aplicadas, publicação bloqueada até aprovação humana e zero registos fictícios."
              >
                {CONSOLE_TEXT}
              </div>
            </div>
            <dl className="metricas">
              {METRICAS.map((m, i) => (
                <div className="reveal" style={cssVars({ "--d": `${i * 0.06}s` })} key={m.rotulo}>
                  <dt>{m.rotulo}</dt>
                  <dd>
                    {/* aria-hidden: o valor lido por leitores de ecrã vem do span
                        estático ao lado, para nunca apanhar o "0" inicial nem um
                        valor a meio da contagem (a captura de 22/09 apanhou 34/89%
                        em vez de 38/100% — a mesma janela de tempo em que um leitor
                        de ecrã ou um crawler de pré-visualização também apanhariam). */}
                    <span className="conta" aria-hidden="true" data-to={m.to} data-pre="" data-suf={m.suf}>0</span>
                    <span className="sr-only">{m.to}{m.suf}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="cards dois-cards">
              {ARQUITETURA.map((c, i) => (
                <article className="card reveal" style={cssVars({ "--d": `${i * 0.05}s` })} key={c.titulo}>
                  <h3>{c.titulo}</h3>
                  <p>{c.texto}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------- planos */}
        <section className="sec" id="planos">
          <div className="wrap">
            <p className="et reveal">07 · planos</p>
            <h2 className="reveal">Preços em Kwanzas, sem letra pequena.</h2>
            <p className="lede reveal">
              Comece grátis e passe a um plano pago quando precisar de agendamento, analytics ou mais volume.
              Pagamento por {PAYMENT_METHODS_TEXT.toLowerCase()}.
            </p>
            <div className="planos">
              {PLAN_LIST.map((plano, i) => {
                const gratis = plano.priceKz.monthly === 0;
                const enterprise = plano.tier === "platinum";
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
                      {formatKz(plano.priceKz.monthly)}
                      {!gratis && <small> /mês</small>}
                    </p>
                    {!gratis && (
                      <p className="preco-anual">No plano anual: {formatKz(plano.priceKz.annual)}/mês</p>
                    )}
                    <ul>
                      {plano.features.slice(0, 4).map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                    {enterprise ? (
                      <a className="btn btn2" {...publicLinkProps("support", "#suporte")} data-testid="landing-plan-cta-platinum">
                        Falar com vendas
                      </a>
                    ) : (
                      <button
                        className={`btn${gratis ? "" : " btn2"}`}
                        data-testid={`landing-plan-cta-${plano.tier}`}
                        {...startCta()}
                      >
                        {gratis ? "Testar gratuitamente" : `Começar com ${plano.label}`}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
            <p className="nota reveal">
              O agendamento de posts começa no plano Bronze e o acesso por API no Silver. Equipas, agências e
              ghostwriters com vários perfis:{" "}
              <a className="link-entrar" {...publicLinkProps("support", "#suporte")}>
                marque uma demonstração
              </a>
              .
            </p>
          </div>
        </section>

        {/* ----------------------------------------------------- cta/teste */}
        <section className="sec sec-cta" id="teste">
          <div className="wrap dois alinha">
            <div>
              <p className="et reveal">08 · oferta</p>
              <h2 className="reveal">{`Experimente até ${FREE_POSTS} posts, sem compromisso.`}</h2>
              <p className="lede reveal">
                {`A conta gratuita inclui análise básica do perfil, o onboarding de voz e até ${FREE_POSTS} posts por mês. `}
                O agendamento começa no plano Bronze. Se não vir diferença no que escreve, não paga nada.
              </p>
            </div>
            <div className="cta-lado reveal">
              <svg className="arte-selo" viewBox="0 0 160 160" fill="none" aria-hidden="true">
                <circle cx="80" cy="80" r="62" stroke="currentColor" opacity=".45" />
                <circle cx="80" cy="80" r="52" stroke="currentColor" opacity=".25" strokeDasharray="3 7" />
                <path d="M58 80l16 16 30-32" stroke="currentColor" strokeWidth="3" />
                <path d="M80 18v10M80 132v10M18 80h10M132 80h10" stroke="currentColor" opacity=".45" />
              </svg>
              <div className="acoes">
                <button className="btn btn-cta" data-testid="landing-start-offer" {...startCta()}>Começar agora</button>
                <a className="btn btn-cta2" href="#planos">Ver planos e preços</a>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------- faq */}
        <section className="sec" id="faq">
          <div className="wrap dois">
            <div>
              <p className="et reveal">09 · esclarecimentos</p>
              <h2 className="reveal">Perguntas que aparecem sempre</h2>
              <p className="lede reveal">Se a sua não está aqui, escreva. Respondemos sem funil de vendas pelo meio.</p>
            </div>
            <div className="faq reveal">
              {FAQ.map((item, i) => {
                const id = `q${i + 1}`;
                const aberto = Boolean(openFaq[i]);
                return (
                  <div className="item" key={id}>
                    <button
                      aria-expanded={aberto}
                      aria-controls={id}
                      onClick={() => setOpenFaq((m) => ({ ...m, [i]: !m[i] }))}
                    >
                      <h3>{item.q}</h3>
                      <span className="sinal" aria-hidden="true">{aberto ? "−" : "+"}</span>
                    </button>
                    <div className={`painel-faq${aberto ? " aberto" : ""}`} id={id}>
                      <p>{item.a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* -------------------------------------------------------- rodapé */}
      <footer id="contacto">
        <div className="wrap">
          <div className="rodape">
            <div>
              <p className="marca"><i aria-hidden="true">G</i>Ghost Profile</p>
              <p className="mini">
                Ghostwriting estratégico e autoridade executiva no LinkedIn, com aprovação humana em cada publicação.
              </p>
            </div>
            <nav aria-label="Produto">
              <h2>Produto</h2>
              <ul>
                <li><a href="#solucao">Solução</a></li>
                <li><a href="#modulos">Módulos</a></li>
                <li><a href="#fluxo">Como funciona</a></li>
                <li><a href="#confianca">Tecnologia</a></li>
              </ul>
            </nav>
            <nav aria-label="Contacto">
              <h2>Contacto</h2>
              <ul>
                <li><a href="mailto:comercial@ghostprofile.app">comercial@ghostprofile.app</a></li>
                <li><a {...publicLinkProps("support", "#suporte")}>Marcar demonstração</a></li>
                <li><a href="#planos">Planos e preços</a></li>
                <li><a {...publicLinkProps("support", "#suporte")}>Suporte</a></li>
              </ul>
            </nav>
            <div>
              <h2>Comece pelo teste</h2>
              <p className="mini">{`Análise básica de perfil e até ${FREE_POSTS} posts por mês, sem cartão.`}</p>
              <button className="btn" data-testid="landing-start-footer" {...startCta()}>Testar gratuitamente</button>
              <p className="mini mini-entrar">
                Já tem conta?{" "}
                <button className="link-entrar" data-testid="landing-login-footer" {...signInCta()}>
                  Entrar agora
                </button>
              </p>
            </div>
          </div>
          <div className="fim">
            <p>© 2026 Ghost Profile. Luanda, Angola.</p>
            <p>
              <a {...publicLinkProps("terms", "#termos")}>Termos</a> ·{" "}
              <a {...publicLinkProps("privacy", "#privacidade")}>Privacidade</a> ·{" "}
              <a {...publicLinkProps("data-processing", "#tratamento")}>Tratamento de dados</a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

/**
 * Propriedades CSS customizadas em estilo inline: `--d` atrasa a revelação
 * IntersectionObserver; `--i` desfasa as linhas do Content Gate.
 */
function cssVars(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

/* --------------------------------------------------------------------------- */
/* Conteúdo editorial (idêntico ao HTML original)                               */
/* --------------------------------------------------------------------------- */

const GATE_ROWS: ReadonlyArray<readonly [string, string]> = [
  ["tom de voz", "consistente"],
  ["leitura fácil", "sim"],
  ["chamada à ação", "presente"],
  ["voz autêntica", "validada"],
];

const PROBLEMAS = [
  {
    chave: "a",
    titulo: "Headline e About desatualizados",
    texto: "Lidera uma direção inteira e o perfil ainda descreve a função que tinha quando criou a conta. As keywords que o tornariam encontrável não estão lá.",
  },
  {
    chave: "b",
    titulo: "Publica em rajadas, depois desaparece",
    texto: "Três semanas seguidas, dois meses de silêncio. A rede esquece, e recomeçar custa sempre mais do que manter.",
  },
  {
    chave: "c",
    titulo: "Risco de conteúdo genérico ou indiscreto",
    texto: "Texto que cheira a gerador automático destrói credibilidade sénior. E um valor de contrato publicado por distração custa muito mais do que qualquer engajamento perdido.",
  },
  {
    chave: "d",
    titulo: "Histórias boas que ficam por contar",
    texto: "A matéria-prima existe: decisões difíceis, projetos que correram mal, equipas formadas. Falta o sistema que a transforma em publicação.",
  },
] as const;

const METODO: ReadonlyArray<{ titulo: string; texto: string; ico: ReactNode }> = [
  {
    titulo: "Content Gate",
    texto: "Validador em tempo real. Trava clichés de IA, parágrafos pesados, posts sem CTA e texto que ignora as keywords do workspace. Se não passa, não sai de rascunho.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3l7 3v6c0 4-3 7.2-7 9-4-1.8-7-5-7-9V6z" />
        <path d="M9 12l2.2 2.2L15.5 10" />
      </svg>
    ),
  },
  {
    titulo: "Voz configurável por conta",
    texto: "Tom, arquétipo e vocabulário definidos no onboarding e aplicados a tudo. A voz do diretor de segurança não é a do consultor fiscal, e o texto mostra isso.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 12v0M8 8.5v7M12 5v14M16 9v6M20 11.2v1.6" />
      </svg>
    ),
  },
  {
    titulo: "Aprovação humana obrigatória",
    texto: "O sistema escreve, agenda e publica, mas só depois de carregar em aprovar. Nunca há publicação surpresa.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3 16.5c4 0 5-8 8-8s3 6 6 6h4" />
        <path d="M4 21h16" />
      </svg>
    ),
  },
];

const PERFIS = [
  {
    chave: "P1",
    titulo: "Início de carreira ou transição",
    texto: "Visibilidade orgânica a partir de aprendizagens reais, com proteção estrita do empregador atual enquanto ainda lá está.",
  },
  {
    chave: "P2",
    titulo: "Gestor de nível médio",
    texto: "Narrativas de liderança prática e um ritmo de publicação que se aguenta em semanas cheias de operação.",
  },
  {
    chave: "P3",
    titulo: "Diretor ou especialista sénior",
    texto: "Autoridade técnica sustentada em dados e casos de estudo, com CTAs que puxam debate qualificado em vez de emojis.",
  },
  {
    chave: "P4",
    titulo: "C-level, fundador, porta-voz",
    texto: "Tempo escasso e risco reputacional alto. O Modo Concierge entrega a semana pronta para rever e aprovar em bloco, num clique.",
  },
  {
    chave: "P5",
    titulo: "Porta-voz institucional",
    texto: "Publica em nome próprio com responsabilidade corporativa atrás: sanitização de dados e vários níveis de validação antes do agendamento.",
  },
  {
    chave: "GW",
    titulo: "Ghostwriter ou equipa de comunicação",
    texto: "Vários perfis executivos em workspaces isolados, cada um com voz, evidências e agenda próprias, sem mistura de contexto entre clientes.",
  },
] as const;

const FLUXO = [
  {
    chave: "01",
    titulo: "Onboarding estratégico",
    texto: "Objetivos de posicionamento, arquétipo de voz e regras de dados confidenciais. No fim, conta a primeira história real.",
  },
  {
    chave: "02",
    titulo: "Auditoria de perfil",
    texto: "O Profile Architect diagnostica Headline, About, Experiência e keywords, e devolve um score com o que reescrever primeiro.",
  },
  {
    chave: "03",
    titulo: "Story Bank",
    texto: "As suas histórias ficam guardadas e entram em rotação inteligente. Um bom caso volta meses depois com outro ângulo, não na semana seguinte.",
  },
  {
    chave: "04",
    titulo: "Calendário editorial",
    texto: "Planeamento semanal ou mensal com estados de rascunho, agendado, publicado e arquivado.",
  },
  {
    chave: "05",
    titulo: "Escrita em três atos",
    texto: "O Content Engine gera Hook, Desenvolvimento e CTA no editor, e o Gate valida enquanto escreve, não no fim.",
  },
  {
    chave: "06",
    titulo: "Revisão, aprovação e publicação",
    texto: "Aprova post a post ou a semana em bloco. A publicação sai pela API oficial do LinkedIn, com registo de quem aprovou.",
  },
] as const;

const MODULOS: ReadonlyArray<{ titulo: string; texto: string; ico: ReactNode }> = [
  {
    titulo: "Onboarding estratégico",
    texto: "Objetivos, voz e regras de confidencialidade numa sessão guiada.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M5 3v18" />
        <path d="M5 4h12l-2.5 4L17 12H5z" />
      </svg>
    ),
  },
  {
    titulo: "Profile Architect",
    texto: "Auditoria de Headline, About, Experiência e keywords, com score estratégico.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="8" height="8" />
        <rect x="13" y="3" width="8" height="8" />
        <rect x="3" y="13" width="8" height="8" />
        <path d="M13 17.5l2.4 2.5L21 14.5" />
      </svg>
    ),
  },
  {
    titulo: "Editor de posts",
    texto: "Escreve num editor que guia o post — da abertura que prende ao CTA que gera resposta. Nunca um rascunho em branco.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 19.5l3.5-.8 9.5-9.5-2.7-2.7-9.5 9.5z" />
        <path d="M14 6.2l2.7 2.7" />
        <path d="M4.5 19.5l.8-3.5" />
      </svg>
    ),
  },
  {
    titulo: "Content Gate e Evidence Gate",
    texto: "Validação em tempo real de clichés, CTA, keywords e redação. Um número só passa se estiver ancorado nas evidências do seu workspace.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3l7 3v6c0 4-3 7.2-7 9-4-1.8-7-5-7-9V6z" />
        <path d="M9 12l2.2 2.2L15.5 10" />
      </svg>
    ),
  },
  {
    titulo: "Calendário editorial",
    texto: "Vista semanal e mensal com quatro estados de publicação.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    ),
  },
  {
    titulo: "Modo Concierge",
    texto: "Semanas inteiras de temas e rascunhos prontos para aprovação em lote.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 16.5V10a6 6 0 1112 0v6.5l1.8 2.5H4.2z" />
        <path d="M10 22h4" />
      </svg>
    ),
  },
  {
    titulo: "Story Bank",
    texto: "Histórias de carreira com rotação inteligente e controlo de repetição.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 4.5h11.5a3 3 0 013 3V20H7a3 3 0 01-3-3z" />
        <path d="M4 17h14.5" />
      </svg>
    ),
  },
  {
    titulo: "CRM de Relacionamento",
    texto: "Acompanha a sua rede estratégica: pode registar que comentou em alguém, sabe quando conectar e recebe alertas de quem está a sete dias sem interação. Pipeline de autoridade, não agenda de cartões.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="9" cy="8" r="3.2" />
        <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
        <path d="M16.2 5.4a3.2 3.2 0 010 5.9M17.8 20c0-2-.6-3.9-1.7-5.3" />
      </svg>
    ),
  },
  {
    titulo: "Painel de Progresso",
    texto: "Acompanha a sua evolução semana a semana: atividade, consistência e impacto estimado. Sabe sempre se está a avançar ou a estagnar.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M3.5 18a8.5 8.5 0 1117 0" />
        <path d="M12 18l5-5" />
        <circle cx="12" cy="18" r="1.3" />
      </svg>
    ),
  },
  {
    titulo: "Analytics",
    texto: "Engajamento e crescimento de rede ao longo do tempo, por tema e formato.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 20V11M10 20V4M16 20V14M2 20h20" />
      </svg>
    ),
  },
  {
    titulo: "Planos e créditos",
    texto: "Planos mensais ou anuais em Kwanzas e créditos de IA por operação, com consumo transparente e sem surpresas na fatura.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="6" width="18" height="12" />
        <path d="M3 10.5h18M6.5 14.5h4" />
      </svg>
    ),
  },
  {
    titulo: "Contas e equipas separadas",
    texto: "Espaços isolados por conta ou equipa, ligados pela integração oficial do LinkedIn.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="10" width="16" height="10" />
        <path d="M8 10V7.2a4 4 0 118 0V10" />
      </svg>
    ),
  },
  {
    titulo: "Publicação resiliente e media",
    texto: "Agendamento no servidor com retentativas automáticas e registo de cada tentativa. Imagens com texto alternativo e vídeo. LinkedIn hoje; X, Threads, Bluesky e Mastodon em preparação.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 12a8 8 0 0113.7-5.6L20 8.7" />
        <path d="M20 4v4.7h-4.7" />
        <path d="M20 12a8 8 0 01-13.7 5.6L4 15.3" />
        <path d="M4 20v-4.7h4.7" />
      </svg>
    ),
  },
  {
    titulo: "API e servidor MCP",
    texto: "Chaves de API pessoais e servidor MCP para agentes como Claude Code e Codex, com as mesmas regras de validação e a mesma aprovação humana antes de publicar. A partir do plano Silver.",
    ico: (
      <svg className="ico" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M8 7l-5 5 5 5" />
        <path d="M16 7l5 5-5 5" />
        <path d="M13.5 5l-3 14" />
      </svg>
    ),
  },
];

const REDE_X = [20, 76, 132, 188, 244, 300] as const;
const REDE_Y = [25, 75, 125, 175] as const;
/** Interseções com acento forte no original (grade de nós da rede). */
const REDE_FORTES = new Set(["0-0", "0-3", "1-2", "2-1", "3-0", "3-3", "4-2", "5-1"]);

const CONSOLE_TEXT = `Verificação determinística · antes de aprovar

isolamento por conta    RLS ativo por workspace
segredos OAuth          cifrados server-side
ligação LinkedIn        API oficial autorizada
regras de redação       0 termos confidenciais detetados
evidence gate           dados ancorados no workspace
content gate            3 atos validados · 0 clichés
publicação (RF-05)      bloqueada até aprovação humana

estado: pronto para revisão (zero registos fictícios)`;

const METRICAS = [
  { rotulo: "Gates determinísticos por rascunho", to: "3", suf: "" },
  { rotulo: "Posts sem a sua aprovação", to: "0", suf: "" },
  { rotulo: "Dados da sua voz aplicados", to: "100", suf: "%" },
  { rotulo: "Publicação via API oficial", to: "1", suf: "/1" },
] as const;

const ARQUITETURA = [
  {
    titulo: "Os seus dados são seus",
    texto: "O que escreve, os seus dados e a sua rede — ficam na sua conta, nunca partilhados. A conta do colega não vê o que é seu, nem por engano.",
  },
  {
    titulo: "Publicação via LinkedIn oficial",
    texto: "A publicação usa a integração oficial do LinkedIn. Sem bots, sem ferramentas de terceiros, sem partilhar a sua password. A ligação expira aos 60 dias e pode revogar o acesso a qualquer momento.",
  },
  {
    titulo: "A voz é sua, não da IA",
    texto: "O conteúdo parte das suas histórias reais e do seu contexto. Nenhum número inventado, nenhum cliché de gerador. O resultado soa ao que diria numa reunião.",
  },
  {
    titulo: "Tem sempre a palavra final",
    texto: "Nenhum post sai sem a sua aprovação. Pode rever um a um ou aprovar a semana em bloco — o sistema aguarda, nunca publica por conta própria.",
  },
] as const;

const FAQ = [
  {
    q: "Quanto tempo preciso de dar a isto por semana?",
    a: "O tempo de rever os rascunhos, ajustar uma frase e aprovar. No Modo Concierge a revisão faz-se em bloco, numa só passagem. O onboarding inicial é uma sessão guiada, feita uma vez.",
  },
  {
    q: "Quem publica de facto, eu ou o sistema?",
    a: "O sistema publica, mas só depois da sua aprovação explícita para aquele post. Sem aprovação, o rascunho fica parado indefinidamente. A ligação usa a integração oficial do LinkedIn (expira aos 60 dias) e pode ser revogada a qualquer momento.",
  },
  {
    q: "Como protegem o meu empregador e os meus clientes?",
    a: "No onboarding define as regras de redação do workspace: nomes, marcas, clientes, valores, locais, temas proibidos. Cada rascunho é verificado contra essas regras e o Gate sinaliza o que precisa de ser sanitizado. Os seus dados ficam isolados na sua conta e os segredos guardados encriptados.",
  },
  {
    q: "O texto vai parecer escrito por IA?",
    a: "O Content Gate existe para isso. Corre uma lista de clichés e padrões típicos de gerador, verifica ritmo e densidade, e exige CTA concreto. Somando a voz configurada e o Story Bank com histórias suas, o resultado soa ao que diria numa reunião.",
  },
  {
    q: "Serve para que tipo de profissional?",
    a: "Advogados, consultores, gestores, diretores técnicos, fundadores e porta-vozes institucionais. Quem está em transição usa as regras mais estritas de proteção do empregador atual. Quem não publica há dois anos começa pela auditoria de perfil.",
  },
  {
    q: "O SSI mostrado é o oficial do LinkedIn?",
    a: "Não. É uma estimativa calculada a partir da atividade registada na aplicação e serve para acompanhar tendência. Onde há estimativa, dizemos que é estimativa.",
  },
] as const;
