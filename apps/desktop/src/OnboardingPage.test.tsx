// @vitest-environment jsdom
/**
 * OnboardingPage — teste de componente das correções da auditoria 2026-09-24
 * (achados 3.1, 5.1, 3.2) e da Fase A de preenchimento assistido.
 *
 * Porque é que estes testes existem para além dos testes do módulo puro: a
 * lógica de `lib/archetypes.ts` e do store já está provada à parte. O que só se
 * prova aqui é a **costura** — que a página usa mesmo essa lógica e que o
 * resultado chega ao ecrã. Foi exatamente na costura que os três achados
 * viviam: em dois deles a regra estava certa no store e o ecrã não a mostrava.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import OnboardingPage from "./OnboardingPage";
import { setOnboardingStorageAdapter, useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import { archetypeById, archetypeVoiceSuggestion } from "./lib/archetypes";

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

/**
 * A grelha isolada. Contar seleções **dentro dela** é o que impede este teste
 * de contar por engano outros botões da página — na primeira versão, contar
 * `aria-pressed` em toda a página apanhava também os botões do tom e o número
 * saía errado.
 */
function grelha(): HTMLElement {
  return screen.getByRole("group", { name: /Perfis editoriais/i });
}

function cartao(titulo: string): HTMLElement {
  return within(grelha()).getByRole("button", { name: new RegExp(titulo, "i") });
}

function cartoesAceensos(): HTMLElement[] {
  return within(grelha())
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true");
}

const nome = () => screen.getByPlaceholderText(/A minha marca/i) as HTMLInputElement;
const publico = () => screen.getByPlaceholderText(/Gestores de equipa técnica/i) as HTMLTextAreaElement;
const tom = () => screen.getByLabelText("Tom de voz") as HTMLInputElement;
const ssi = () => screen.getByLabelText("SSI do LinkedIn (0 a 100)") as HTMLInputElement;
const continuar = () =>
  screen.getByRole("button", { name: /Continuar para Proteção/i }) as HTMLButtonElement;

/**
 * Achado 3.2 e headline: percorre os três passos até à geração. `csv` importa
 * um Profile.csv no Passo 1.
 *
 * Está a nível de módulo, e não dentro de um `describe`, de propósito: uma
 * declaração de função dentro do callback do `describe` é block-scoped em ESM
 * strict, e o segundo `describe` — o da headline — não a veria.
 */
async function percorreWizard(opcoes: {
  termo: string;
  substituto: string;
  csv?: string;
}): Promise<void> {
  if (opcoes.csv) {
    fireEvent.change(screen.getByLabelText("Importar Profile.csv do LinkedIn"), {
      target: { files: [new File([opcoes.csv], "Profile.csv", { type: "text/csv" })] },
    });
    await screen.findByText(/Perfil importado/i);
  }

  fireEvent.change(nome(), { target: { value: "Marca de Teste" } });
  fireEvent.click(cartao("Tech Founder"));
  fireEvent.click(continuar());

  fireEvent.change(screen.getByPlaceholderText(/Empresa Secreta|Cliente X/i), {
    target: { value: opcoes.termo },
  });
  if (opcoes.substituto) {
    fireEvent.change(screen.getByPlaceholderText(/scale-up europeia/i), {
      target: { value: opcoes.substituto },
    });
  }
  fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));

  fireEvent.change(screen.getByPlaceholderText(/reuniões na equipa/i), {
    target: { value: "Como duplicámos a equipa sem perder velocidade" },
  });
  fireEvent.change(screen.getByPlaceholderText(/O que estava a acontecer antes/i), {
    target: { value: "A equipa crescia e o onboarding atrasava" },
  });
  fireEvent.change(screen.getByPlaceholderText(/Qual foi a decisão/i), {
    target: { value: "refizemos o onboarding com mentoria par a par" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Gerar Primeiro Rascunho/i }));

  await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });
}

describe("OnboardingPage — Passo 1", () => {
  beforeEach(() => {
    cleanup();
    setOnboardingStorageAdapter(createMockStorage());
    localStorage.clear();
    // `useAppStore` é um módulo: sem nisto, o workspace e o rascunho de um
    // teste anterior entram no efeito que vai buscar a headline ao perfil
    // gravado, e o teste seguinte passaria pela razão errada.
    useAppStore.setState({ workspace: null, draft: null });
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    cleanup();
    setOnboardingStorageAdapter(null);
  });

  // ── Achado 3.1: um clique, um cartão aceso ───────────────────────────────

  it("3.1: escolher 'Tech Founder' acende UM cartão, não dois (P4 tem dois cartões)", () => {
    render(<OnboardingPage />);

    // Antes da correção este clique acendia também "Venture Capital &
    // Investor": ambos são P4 e a seleção era `persona === arch.persona`.
    fireEvent.click(cartao("Tech Founder"));

    expect(cartoesAceensos()).toHaveLength(1);
    expect(cartoesAceensos()[0]!.textContent).toMatch(/Tech Founder/i);
    expect(cartao("Venture Capital").getAttribute("aria-pressed")).toBe("false");
  });

  it("3.1: trocar para o cartão par mantém um só aceso", () => {
    render(<OnboardingPage />);
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(cartao("Venture Capital"));

    expect(cartoesAceensos()).toHaveLength(1);
    expect(cartoesAceensos()[0]!.textContent).toMatch(/Venture Capital/i);
    // A persona que o motor consome é P4 nos dois casos: a correção não mexeu
    // no que é persistido, só na identidade da escolha mostrada.
    expect(useOnboardingStore.getState().persona).toBe("P4");
  });

  it("3.1: no arranque nenhum cartão está aceso e o código interno não aparece", () => {
    render(<OnboardingPage />);
    // O default do store (persona P2) acendia dois cartões sem ninguém ter
    // escolhido nada.
    expect(cartoesAceensos()).toHaveLength(0);
    expect(screen.getByText(/Nenhum perfil escolhido/i)).toBeTruthy();
    expect(screen.queryByText(/Persona: P2/i)).toBeNull();
  });

  it("3.1: o cabeçalho nomeia o perfil pelo título legível", () => {
    render(<OnboardingPage />);
    fireEvent.click(cartao("Tech Founder"));
    expect(screen.getByText(/Perfil: Tech Founder \/ C-Level/i)).toBeTruthy();
  });

  it("3.1: os cartões são botões reais (eram divs com onClick, sem foco por teclado)", () => {
    render(<OnboardingPage />);
    const alvo = cartao("Growth");
    expect(alvo.tagName).toBe("BUTTON");
    expect(alvo.getAttribute("aria-pressed")).toBe("false");
  });

  // ── Fase A: preenchimento assistido ─────────────────────────────────────

  it("Fase A: escolher um perfil preenche Tom e Público-Alvo nos campos visíveis", () => {
    render(<OnboardingPage />);
    expect(publico().value).toBe("");

    const esperado = archetypeVoiceSuggestion(archetypeById("tech_founder")!);
    fireEvent.click(cartao("Tech Founder"));

    expect(publico().value).toBe(esperado.goals);
    expect(tom().value).toBe(esperado.tone);
    // Cada campo diz qual deles é que recebeu a sugestão — a primeira versão
    // usava a mesma frase nos dois, e o utilizador não sabia a que campo
    // pertencia o aviso.
    expect(screen.getByText(/Público sugerido pelo perfil que escolheste/i)).toBeTruthy();
    expect(screen.getByText(/Tom sugerido pelo perfil que escolheste/i)).toBeTruthy();
  });

  it("Fase A: o tom de fábrica é substituído — sem isto a Fase A não tinha efeito", () => {
    // Regressão do erro apanhado por este próprio ficheiro: o Tom nasce com
    // "prático e direto" (default do produto). Tratar esse texto como autoria
    // do utilizador fazia a sugestão do arquétipo nunca chegar ao campo.
    render(<OnboardingPage />);
    expect(tom().value).toBe("prático e direto");

    fireEvent.click(cartao("Tech Founder"));
    expect(tom().value).toBe("visão, concisão e liderança");
  });

  it("Fase A: o público sugerido desbloqueia o continuar sem escrever nada", () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca de Teste" } });
    expect(continuar().disabled).toBe(true);

    fireEvent.click(cartao("Domain Expert"));
    expect(continuar().disabled).toBe(false);
  });

  it("Fase A: escrever à mão e depois escolher um perfil NÃO apaga o escrito", () => {
    render(<OnboardingPage />);
    fireEvent.change(publico(), { target: { value: "CTOs de retalho em Portugal" } });

    fireEvent.click(cartao("Tech Founder"));
    expect(publico().value).toBe("CTOs de retalho em Portugal");

    fireEvent.click(cartao("Operator & Culture Builder"));
    expect(publico().value).toBe("CTOs de retalho em Portugal");
  });

  it("Fase A: editar a sugestão recebida congela o campo para os perfis seguintes", () => {
    render(<OnboardingPage />);
    fireEvent.click(cartao("Tech Founder"));
    expect(publico().value).toMatch(/investidores/i);

    fireEvent.change(publico(), { target: { value: "investidores seed em fintech" } });
    fireEvent.click(cartao("Contrarian"));
    expect(publico().value).toBe("investidores seed em fintech");
  });

  it("Fase A: trocar de perfil atualiza a sugestão anterior", () => {
    render(<OnboardingPage />);
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(cartao("Operator & Culture Builder"));
    expect(publico().value).toMatch(/gestores e líderes de equipa/i);
  });

  it("Fase A: o Tom é editável à mão (a sugestão é ponto de partida, não resposta)", () => {
    render(<OnboardingPage />);
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.change(tom(), { target: { value: "visionário mas concreto" } });

    expect(tom().value).toBe("visionário mas concreto");
    fireEvent.click(cartao("Contrarian"));
    expect(tom().value).toBe("visionário mas concreto");
  });

  // ── Achado 5.1: o erro do SSI aparece no próprio campo ──────────────────

  it("5.1: decimal inválido mostra o erro no Passo 1, sem esperar pelo fim", () => {
    render(<OnboardingPage />);
    fireEvent.change(ssi(), { target: { value: "62.5" } });

    expect(screen.getByRole("alert").textContent).toMatch(/número inteiro/i);
    expect(ssi().getAttribute("aria-invalid")).toBe("true");
  });

  it("5.1: valor fora do intervalo também é apanhado no campo", () => {
    render(<OnboardingPage />);
    fireEvent.change(ssi(), { target: { value: "101" } });
    expect(screen.getByRole("alert").textContent).toMatch(/entre 0 e 100/i);
  });

  it("5.1: vazio não é erro (o campo é opcional) e corrigir limpa o aviso", () => {
    render(<OnboardingPage />);
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.change(ssi(), { target: { value: "150" } });
    expect(screen.getByRole("alert")).toBeTruthy();

    fireEvent.change(ssi(), { target: { value: "62" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(ssi().getAttribute("aria-invalid")).toBe("false");
  });

  it("5.1: um SSI inválido bloqueia o avanço, com a razão mesmo ao lado", () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca" } });
    fireEvent.click(cartao("Tech Founder"));
    expect(continuar().disabled).toBe(false);

    fireEvent.change(ssi(), { target: { value: "200" } });
    expect(continuar().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/entre 0 e 100/i);
  });

  it("5.1: o salto de navegação no topo não deixa fugir com um SSI inválido", () => {
    // O botão de continuar era só uma das três saídas do Passo 1: os dois
    // saltos de navegação no cabeçalho também levam ao Passo 2/3. Corrigir
    // apenas o botão deixava a mesma porta aberta por outro lado.
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca" } });
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.change(ssi(), { target: { value: "200" } });

    fireEvent.click(screen.getByRole("button", { name: /2\. Proteção & Redação/ }));
    expect(useOnboardingStore.getState().step).toBe("conta");

    fireEvent.click(screen.getByRole("button", { name: /3\. História & Rascunho/ }));
    expect(useOnboardingStore.getState().step).toBe("conta");

    // E volta a deixar passar assim que o valor é corrigido.
    fireEvent.change(ssi(), { target: { value: "82" } });
    fireEvent.click(screen.getByRole("button", { name: /2\. Proteção & Redação/ }));
    expect(useOnboardingStore.getState().step).toBe("redacao");
  });

  // ── Fase B: a linguagem que o utilizador lê ─────────────────────────────

  it("Fase B: o jargão saiu dos rótulos do Passo 1", () => {
    render(<OnboardingPage />);
    expect(screen.getByRole("heading", { name: /Como preferes ser visto no LinkedIn/i })).toBeTruthy();
    expect(screen.getByText(/Área em que és referência/i)).toBeTruthy();
    expect(screen.getByText(/Para quem escreves\?/i)).toBeTruthy();
    expect(screen.getByText(/Como queres soar nos teus posts/i)).toBeTruthy();
    expect(screen.getByText(/Social Selling Index/i)).toBeTruthy();

    // Termos que a auditoria mandou substituir.
    expect(screen.queryByText(/lente editorial primária/i)).toBeNull();
    expect(screen.queryByText(/Topic DNA/i)).toBeNull();
    expect(screen.queryByText(/calor literário/i)).toBeNull();
    expect(screen.queryByText(/Objetivos Editoriais/i)).toBeNull();
    // O placeholder do público mantém-se: o exemplo sempre funcionou (e a E2E
    // depende dele).
    expect(screen.getByPlaceholderText(/Gestores de equipa técnica/i)).toBeTruthy();
  });

  it("Fase B: os campos que não bloqueiam a geração dizem que são opcionais", () => {
    render(<OnboardingPage />);
    expect(screen.getByText(/Área em que és referência/i).parentElement?.textContent).toMatch(/Opcional/);
    expect(screen.getByText(/Público Prioritário/i).parentElement?.textContent).toMatch(/Opcional/);
  });

  it("P1-10: inclui arquétipos explícitos para P1 e P5 e colapsa opções avançadas no Passo 1", () => {
    render(<OnboardingPage />);
    const optionalDetails = screen.getByTestId("step1-optional-details") as HTMLDetailsElement;
    expect(optionalDetails.open).toBe(false);
    expect(screen.queryByText(/Funciona offline/i)).toBeNull();

    fireEvent.click(cartao("Início / Transição de Carreira"));
    expect(useOnboardingStore.getState().persona).toBe("P1");
    expect(cartoesAceensos()).toHaveLength(1);

    fireEvent.click(cartao("Porta-voz Institucional"));
    expect(useOnboardingStore.getState().persona).toBe("P5");
    expect(cartoesAceensos()).toHaveLength(1);
  });

  it("P1-10: dá feedback claro ao tentar saltar para um passo bloqueado", () => {
    render(<OnboardingPage />);
    fireEvent.click(screen.getByRole("button", { name: /2\. Proteção & Redação/ }));
    expect(screen.getByTestId("step-blocked-notice").textContent).toMatch(/Falta preencher/i);
  });
});

describe("OnboardingPage — Passo 2, Passo 3 e ecrã do rascunho", () => {
  beforeEach(() => {
    cleanup();
    setOnboardingStorageAdapter(createMockStorage());
    localStorage.clear();
    // `useAppStore` é um módulo: sem nisto, o workspace e o rascunho de um
    // teste anterior entram no efeito que vai buscar a headline ao perfil
    // gravado, e o teste seguinte passaria pela razão errada.
    useAppStore.setState({ workspace: null, draft: null });
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    cleanup();
    setOnboardingStorageAdapter(null);
  });

  it("Fase B: os rótulos do Passo 2 deixaram de ser jargão de confidencialidade", () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca" } });
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(continuar());

    expect(screen.getByText(/Proteção contra vazamento de informação confidencial/i)).toBeTruthy();
    expect(screen.getByText(/Frases e ideias que não queres usar/i)).toBeTruthy();
    expect(screen.queryByText(/Blindagem Ativa/i)).toBeNull();
    expect(screen.queryByText(/Enquadramentos Banidos/i)).toBeNull();
  });

  it("Fase B: a ação da história deixou de ser 'Facto ou Ponto de Viragem'", () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca" } });
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(continuar());
    fireEvent.change(screen.getByPlaceholderText(/Empresa Secreta|Cliente X/i), {
      target: { value: "Empresa Confidencial" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));

    expect(screen.getByText(/O que mudou \(a decisão ou o resultado\)/i)).toBeTruthy();
    expect(screen.queryByText(/Facto ou Ponto de Viragem/i)).toBeNull();
    // O placeholder mantém-se: a E2E depende dele e o exemplo é bom.
    expect(screen.getByPlaceholderText(/Qual foi a decisão/i)).toBeTruthy();
  });


it("3.2: a proteção aplicada ao perfil importado é confirmada no ecrã do rascunho", async () => {
    render(<OnboardingPage />);
    const csv = [
      "First Name,Last Name,Headline,Summary,Industry,Geo Location",
      'Ana,Silva,Diretora na Empresa Confidencial,"Lidero equipas na Empresa Confidencial",Tecnologia,Lisboa',
    ].join("\n");

    await percorreWizard({
      csv,
      termo: "Empresa Confidencial",
      substituto: "uma scale-up europeia de fintech",
    });

    const aviso = await screen.findByRole("status", { name: /Proteção de dados/i });
    expect(aviso.textContent).toMatch(/Proteção verificada/i);
    // Os campos são nomeados em português, não com as chaves técnicas que a
    // redação devolve. Aqui ambos foram censurados e gravados: a headline
    // (editada neste ecrã, vinda do import) e o About.
    expect(aviso.textContent).toMatch(/título do perfil/i);
    expect(aviso.textContent).toMatch(/secção About/i);
    expect(aviso.textContent).toMatch(/não contém/i);
  });

  it("3.2: quem escreveu a história à mão (sem CSV) também recebe confirmação", async () => {
    // Este era o caso que ficava completamente mudo: a mensagem antiga só era
    // produzida se houvesse import E se o termo batesse no texto importado. O
    // caminho normal — encher os três campos à mão — não mostrava nada.
    render(<OnboardingPage />);

    await percorreWizard({
      termo: "Empresa Confidencial",
      substituto: "uma scale-up europeia de fintech",
    });

    const aviso = await screen.findByRole("status", { name: /Proteção de dados/i });
    expect(aviso.textContent).toMatch(/Proteção verificada/i);
    expect(aviso.textContent).toMatch(/«Empresa Confidencial»/);
    expect(aviso.textContent).toMatch(/«uma scale-up europeia de fintech»/);
    // E não inventa que mexeu num perfil importado que não existe.
    expect(aviso.textContent).not.toMatch(/perfil importado/i);
  });

  it("3.2: a confirmação é verificada contra o rascunho, não prometida", async () => {
    render(<OnboardingPage />);
    await percorreWizard({ termo: "Empresa Confidencial", substituto: "uma scale-up" });

    const aviso = await screen.findByRole("status", { name: /Proteção de dados/i });
    expect(aviso.textContent).toMatch(/Proteção verificada/i);

    // A asserção é sobre o TEXTO GERADO, não sobre o ecrã: a própria mensagem
    // cita o termo («não contém «Empresa Confidencial»»), por isso procurar no
    // DOM inteiro daria sempre falso-positivo.
    const rascunho = useAppStore.getState().draft?.item;
    expect(rascunho).toBeTruthy();
    expect(`${rascunho!.body}\n${rascunho!.cta ?? ""}`).not.toMatch(/Empresa Confidencial/);
  });

  it("P1-10: permite múltiplos termos NDA em chips e CTA direto para editar e publicar no Compositor", async () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca Multi NDA" } });
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(continuar());

    // Copy cloud-first (sem contradição de execução local)
    expect(screen.queryByText(/localmente no seu computador/i)).toBeNull();

    const forbiddenInput = screen.getByLabelText(/Termo Proibido/i);
    const subInput = screen.getByLabelText(/Termo Substituto/i);
    fireEvent.change(forbiddenInput, { target: { value: "Projeto Orion" } });
    fireEvent.change(subInput, { target: { value: "um projeto interno" } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar termo à lista/i }));

    fireEvent.change(forbiddenInput, { target: { value: "Cliente Beta" } });
    fireEvent.change(subInput, { target: { value: "um cliente bancário" } });
    fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));

    fireEvent.change(screen.getByLabelText(/Título ou Tema Central/i), {
      target: { value: "Redução de latência" },
    });
    fireEvent.change(screen.getByLabelText(/Contexto/i), {
      target: { value: "No Projeto Orion tínhamos picos de latência" },
    });
    fireEvent.change(screen.getByLabelText(/O que mudou/i), {
      target: { value: "para o Cliente Beta migrámos para fila assíncrona" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Primeiro Rascunho/i }));

    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });
    const ws = useAppStore.getState().workspace!;
    const rules = await useAppStore.getState().store.listRedactionRules(ws.id);
    expect(rules.map((r) => r.forbiddenTerm)).toEqual(["Projeto Orion", "Cliente Beta"]);

    fireEvent.click(screen.getByRole("button", { name: /Editar e publicar este rascunho/i }));
    expect(useAppStore.getState().page).toBe("composer");
    expect(useAppStore.getState().draft).not.toBeNull();
  });

  it("P1-10: permite avançar sem termos restritos quando opção explícita é marcada", async () => {
    render(<OnboardingPage />);
    fireEvent.change(nome(), { target: { value: "Marca Sem NDA" } });
    fireEvent.click(cartao("Início / Transição de Carreira"));
    fireEvent.click(continuar());

    fireEvent.click(screen.getByLabelText(/Não tenho termos restritos por agora/i));
    fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));

    fireEvent.change(screen.getByLabelText(/Título ou Tema Central/i), {
      target: { value: "Primeiro projeto open-source" },
    });
    fireEvent.change(screen.getByLabelText(/Contexto/i), {
      target: { value: "Estava em transição de carreira e sem portfólio público" },
    });
    fireEvent.change(screen.getByLabelText(/O que mudou/i), {
      target: { value: "Documentei o processo e publiquei 3 aprendizagens concretas" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Primeiro Rascunho/i }));

    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });
    const ws = useAppStore.getState().workspace!;
    const rules = await useAppStore.getState().store.listRedactionRules(ws.id);
    expect(rules).toHaveLength(0);
  });
});

// ─── Headline editável no Passo 1 + regressão da recalibração ────────────────
//
// O pedido do dono: "o utilizador precisa de editar a sua headline logo no
// onboarding e não consegue — apenas o leva para o LinkedIn". Ao procurar onde,
// encontrou-se o segundo problema abaixo: o `handleGenerate` gravava o perfil
// com `current = null`, contra a regra de ouro do próprio `lib/profileMerge.ts`
// ("uma gravação nunca leva consigo os campos que não tocou"). Ou seja, cada
// recalibração apagava a headline, o About e a proveniência do import.

describe("OnboardingPage — headline no Passo 1", () => {
  beforeEach(() => {
    cleanup();
    setOnboardingStorageAdapter(createMockStorage());
    localStorage.clear();
    // `useAppStore` é um módulo: sem nisto, o workspace e o rascunho de um
    // teste anterior entram no efeito que vai buscar a headline ao perfil
    // gravado, e o teste seguinte passaria pela razão errada.
    useAppStore.setState({ workspace: null, draft: null });
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    cleanup();
    setOnboardingStorageAdapter(null);
  });

  it("a headline edita-se AQUI: não há link a atalhar para o LinkedIn", () => {
    render(<OnboardingPage />);
    // Continua a haver ligação ao LinkedIn, mas nomeada pelo que é (ver/copiar),
    // nunca "Editar Perfil" — que era o convite a sair da app para editar aqui.
    expect(screen.queryByRole("link", { name: /Editar Perfil LinkedIn/i })).toBeNull();
    const campo = screen.getByLabelText("Headline") as HTMLInputElement;
    expect(campo.tagName).toBe("INPUT");
    expect(campo.maxLength).toBe(300); // o limite vem do ProfileSchema, não à mão
  });

  it("escrever a headline no Passo 1 grava-a no perfil da conta", async () => {
    render(<OnboardingPage />);
    const campo = screen.getByLabelText("Headline") as HTMLInputElement;
    fireEvent.change(campo, {
      target: { value: "Diretora de Engenharia · a escalar equipas de plataforma" },
    });

    await percorreWizard({ termo: "Empresa Confidencial", substituto: "uma scale-up" });
    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });

    const ws = useAppStore.getState().workspace!;
    const gravado = await useAppStore.getState().store.getProfile(ws.id);
    expect(gravado?.headline).toBe("Diretora de Engenharia · a escalar equipas de plataforma");
  });

  it("a headline do import vai para o campo da headline, não para o nome da conta", async () => {
    render(<OnboardingPage />);
    const csv = [
      "First Name,Last Name,Headline,Summary,Industry,Geo Location",
      'Ana,Silva,Diretora na Empresa Confidencial,"Lidero equipas",Tecnologia,Lisboa',
    ].join("\n");
    fireEvent.change(screen.getByLabelText("Importar Profile.csv do LinkedIn"), {
      target: { files: [new File([csv], "Profile.csv", { type: "text/csv" })] },
    });
    await screen.findByText(/Perfil importado/i);

    // O campo da headline recebe o Headline do export…
    expect((screen.getByLabelText("Headline") as HTMLInputElement).value).toBe(
      "Diretora na Empresa Confidencial",
    );
    // …e o "Nome da conta / marca pessoal" deixa de ser preenchido com ele:
    // uma headline não é o nome da marca, e antes era.
    expect((nome() as HTMLInputElement).value).toBe("");
  });

  it("o termo proibido é censurado na headline escrita à mão, como em qualquer outra origem", async () => {
    render(<OnboardingPage />);
    fireEvent.change(screen.getByLabelText("Headline"), {
      target: { value: "Diretor de Tecnologia na Empresa Confidencial" },
    });
    await percorreWizard({ termo: "Empresa Confidencial", substituto: "uma scale-up europeia" });
    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });

    const ws = useAppStore.getState().workspace!;
    const gravado = await useAppStore.getState().store.getProfile(ws.id);
    expect(gravado?.headline).toBe("Diretor de Tecnologia na uma scale-up europeia");
  });

  it("a faixa não nomeia um campo que a pessoa apagou antes de gravar", async () => {
    // A censura atuou no texto importado; mas se a pessoa limpou a headline
    // nesse entretanto, esse campo não chega ao perfil — e dizer
    // «protegemos o teu título do perfil» seria afirmar proteção sobre algo
    // que a app nem guardou.
    render(<OnboardingPage />);
    const csv = [
      "First Name,Last Name,Headline,Summary,Industry,Geo Location",
      'Ana,Silva,Diretora na Empresa Confidencial,"Lidero equipas na Empresa Confidencial",Tecnologia,Lisboa',
    ].join("\n");
    fireEvent.change(screen.getByLabelText("Importar Profile.csv do LinkedIn"), {
      target: { files: [new File([csv], "Profile.csv", { type: "text/csv" })] },
    });
    await screen.findByText(/Perfil importado/i);

    // A pessoa apaga a headline que o import trouxe.
    fireEvent.change(screen.getByLabelText("Headline"), { target: { value: "" } });

    fireEvent.change(nome(), { target: { value: "Marca de Teste" } });
    fireEvent.click(cartao("Tech Founder"));
    fireEvent.click(continuar());
    fireEvent.change(screen.getByPlaceholderText(/Empresa Secreta|Cliente X/i), {
      target: { value: "Empresa Confidencial" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));
    fireEvent.change(screen.getByPlaceholderText(/reuniões na equipa/i), {
      target: { value: "Como duplicámos a equipa sem perder velocidade" },
    });
    fireEvent.change(screen.getByPlaceholderText(/O que estava a acontecer antes/i), {
      target: { value: "A equipa crescia e o onboarding atrasava" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Qual foi a decisão/i), {
      target: { value: "refizemos o onboarding com mentoria par a par" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Primeiro Rascunho/i }));
    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });

    const aviso = await screen.findByRole("status", { name: /Proteção de dados/i });
    // O About importado foi censurado e gravado: esse pode nomear.
    expect(aviso.textContent).toMatch(/secção About/i);
    // A headline não chegou ao perfil: não pode ser nomeada.
    expect(aviso.textContent).not.toMatch(/título do perfil/i);
    const ws = useAppStore.getState().workspace!;
    const gravado = await useAppStore.getState().store.getProfile(ws.id);
    expect(gravado?.headline).toBeFalsy();
  });

  it("RECALIBRAÇÃO: gravar sem importar não apaga a headline nem a proveniência", async () => {
    render(<OnboardingPage />);
    const store = useAppStore.getState().store;
    // Conta como as que já existem: com voz preenchida (o `audience` é o que o
    // wizard mostra em "Para quem escreves?" e sem ele o Passo 1 não avança).
    const ws = await store.createWorkspace({
      name: "Marca Real",
      persona: "P3",
      voice: { audience: "CTOs de retalho em expansão" },
    });
    await store.saveProfile({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      fullName: "Ana Silva",
      headline: "Diretora de Engenharia · equipas de plataforma",
      summary: "Lidero equipas de engenharia há 12 anos.",
      skills: ["Liderança", "TypeScript"],
      experience: [],
      languages: [],
      profileDataSource: "csv_import",
      profileImportedAt: "2026-09-19T10:00:00.000Z",
      createdAt: "2026-09-19T10:00:00.000Z",
      updatedAt: "2026-09-19T10:00:00.000Z",
    });

    // Dentro de `act`: são atualizações de store vindas FORA do React, e sem
    // istso o DOM ainda não refletia o preload quando a asserção corria
    // (o `fireEvent` faz flush por si; `setState` cru não).
    await act(async () => {
      useAppStore.setState({ workspace: ws });
      // Igual ao que a Definições faz: a headline vive no `Profile`, não no
      // `Workspace`, por isso quem abre o wizard vai buscá-la lá e passa-a.
      const perfil = await store.getProfile(ws.id);
      useOnboardingStore.getState().preloadFromWorkspace(ws, {
        redactionForbidden: "Empresa Confidencial",
        redactionSubstitute: "uma scale-up europeia",
        headline: perfil?.headline ?? "",
      });
    });
    // O que a pessoa vê ao abrir o wizard tem de ser o que está gravado.
    expect((nome() as HTMLInputElement).value).toBe("Marca Real");
    expect((screen.getByLabelText("Headline") as HTMLInputElement).value).toBe(
      "Diretora de Engenharia · equipas de plataforma",
    );

    // Passo a passo SEM o `percorreWizard`: esse clica num cartão de arquétipo
    // e preenche o nome da conta a partir do `appState.user`, o que aqui criaria
    // um workspace NOVO em vez de recalibrar este — e a asserção passaria a
    // provar outra coisa.
    fireEvent.click(continuar());
    fireEvent.click(screen.getByRole("button", { name: /Continuar para História/i }));
    fireEvent.change(screen.getByPlaceholderText(/reuniões na equipa/i), {
      target: { value: "Como duplicámos a equipa sem perder velocidade" },
    });
    fireEvent.change(screen.getByPlaceholderText(/O que estava a acontecer antes/i), {
      target: { value: "A equipa crescia e o onboarding atrasava" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Qual foi a decisão/i), {
      target: { value: "refizemos o onboarding com mentoria par a par" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Primeiro Rascunho/i }));
    await screen.findByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i });

    // Nada foi importado nesta sessão: o perfil da conta tem de sobreviver.
    const depois = await store.getProfile(ws.id);
    expect(depois?.headline).toBe("Diretora de Engenharia · equipas de plataforma");
    expect(depois?.summary).toBe("Lidero equipas de engenharia há 12 anos.");
    expect(depois?.skills).toEqual(["Liderança", "TypeScript"]);
    expect(depois?.profileDataSource).toBe("csv_import");
  });
});

