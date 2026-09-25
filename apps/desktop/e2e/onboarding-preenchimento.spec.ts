import { test, expect } from "@playwright/test";

/**
 * Cenário-protetor das correções de 2026-09-24 ao Passo 1 do onboarding
 * (plano `docs/ghost-profile-linkedin-plano-onboarding-preenchimento-2026-09-24.md`).
 *
 *  - **achado 3.1** — a grelha tem 6 cartões sobre 3 personas; um clique acendia
 *    dois cartões, e a persona de omissão já os acendia antes de qualquer escolha.
 *  - **Fase A** — escolher um perfil preenche Tom e Público-Alvo a partir de
 *    `PERSONA_PRESETS`, sem nunca sobrescrever texto da pessoa.
 *  - **achado 5.1** — o erro do SSI aparece no próprio campo, no Passo 1, em vez
 *    de rebentar dois passos depois na geração.
 *
 * A spec `onboarding.spec.ts` já cobre o fluxo completo sem tocar em cartões;
 * esta cobre o caminho em que a pessoa TOCA — que é justamente o que os achados
 * descreviam — e a ativação por teclado, que jsdom não simula.
 *
 * Nota de execução: com `workers` por omissão nesta máquina (9 browsers
 * simultâneos) a suite E2E completa fica instável, e falha em cenários
 * *pré-existentes* — é capacidade da máquina, não comportamento da app. Correr
 * com `--workers=4`, onde os 9 cenários passam de forma repetível.
 */

async function loginDemo(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByTestId("landing-start").first().click();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Define a tua Voz Executiva/i })).toBeVisible();
}

function grelha(page: import("@playwright/test").Page) {
  return page.getByRole("group", { name: "Perfis editoriais" });
}

function cartao(page: import("@playwright/test").Page, titulo: string) {
  return grelha(page).getByRole("button", { name: new RegExp(titulo, "i") });
}

test("3.1 + Fase A: um cartão aceso, e o perfil escolhido preenche Tom e Público-Alvo", async ({ page }) => {
  await loginDemo(page);

  // Headline editável AQUI: o Passo 1 tinha um link "Editar Perfil LinkedIn"
  // que tirava a pessoa da app para editar um campo que a app já guardava.
  await expect(page.getByRole("link", { name: /Editar Perfil LinkedIn/i })).toHaveCount(0);
  const headline = page.getByLabel("Headline");
  await expect(headline).toBeEditable();
  await headline.fill("Diretora de Engenharia · a escalar equipas de plataforma");
  await expect(headline).toHaveValue("Diretora de Engenharia · a escalar equipas de plataforma");
  // O limite mostrado vem do ProfileSchema (300), não de um número escrito à
  // mão na UI — por isto se afirma o denominador, não a contagem.
  await expect(page.getByText(/^\d+\/300$/)).toBeVisible();

  // ── 3.1: estado inicial honesto ──────────────────────────────────────────
  // A persona de omissão (P2) existia, mas ninguém escolheu nada: antes, dois
  // cartões apareciam acesos logo aqui.
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(page.getByText(/Nenhum perfil escolhido/i)).toBeVisible();
  // O código interno do domínio (P2/P4) deixou de ser linguagem de utilizador.
  await expect(page.getByText(/Persona: P2/i)).toHaveCount(0);

  // ── 3.1: um clique acende exatamente um dos dois cartões P4 ──────────────
  await cartao(page, "Tech Founder").click();
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
  await expect(cartao(page, "Tech Founder")).toHaveAttribute("aria-pressed", "true");
  await expect(cartao(page, "Venture Capital")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(/Perfil: Tech Founder \/ C-Level/i)).toBeVisible();

  // ── Fase A: os campos aparecem preenchidos com o preset de P4 ────────────
  await expect(page.getByPlaceholder(/Gestores de equipa técnica/i)).toHaveValue(
    "investidores, parceiros e liderança de mercado",
  );
  await expect(page.getByLabel("Tom de voz")).toHaveValue("visão, concisão e liderança");
  await expect(page.getByText(/Público sugerido pelo perfil que escolheste/i)).toBeVisible();

  // O público-alvo é o campo obrigatório do Passo 1: a sugestão desbloqueia-o.
  await page.getByPlaceholder(/A minha marca/i).fill("Marca de Teste");
  await expect(page.getByRole("button", { name: /Continuar para Proteção/i })).toBeEnabled();

  // ── 3.1: trocar para o cartão par continua a ser um só ───────────────────
  await cartao(page, "Venture Capital").click();
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
});

test("Fase A: texto escrito pela pessoa nunca é sobrescrito pela sugestão seguinte", async ({ page }) => {
  await loginDemo(page);
  const publico = page.getByPlaceholder(/Gestores de equipa técnica/i);

  // 1. Escreve primeiro, por iniciativa própria.
  await publico.fill("CTOs de retalho em Portugal");
  await cartao(page, "Tech Founder").click();
  await expect(publico).toHaveValue("CTOs de retalho em Portugal");

  // 2. Continua protegido depois de trocar de perfil.
  await cartao(page, "Venture Capital").click();
  await cartao(page, "Operator & Culture Builder").click();
  await expect(publico).toHaveValue("CTOs de retalho em Portugal");

  // 3. O tom funciona igual: os quatro botões são atalhos, o campo é livre.
  const tom = page.getByLabel("Tom de voz");
  await tom.fill("visionário mas concreto");
  await cartao(page, "Contrarian").click();
  await expect(tom).toHaveValue("visionário mas concreto");
});

test("teclado: um perfil pode ser escolhido sem rato", async ({ page }) => {
  await loginDemo(page);

  // Os cartões eram <div onClick>: não recebiam foco, portanto não havia como
  // escolher um perfil sem rato. Passaram a <button> — é isto que se prova no
  // browser real, porque jsdom não simula foco nem ativação por teclado (são
  // comportamento nativo do elemento).
  const growth = cartao(page, "Growth");
  await growth.focus();
  await expect(growth).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(growth).toHaveAttribute("aria-pressed", "true");
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
  // Ativar por teclado produz o mesmo efeito que o clique, Fase A incluída
  // (P3 → público do preset da persona).
  await expect(page.getByPlaceholder(/Gestores de equipa técnica/i)).toHaveValue(
    "decisores e pares da mesma especialidade",
  );

  // Espaço ativa outro cartão e a seleção move-se (continua a ser um só).
  const investidor = cartao(page, "Venture Capital");
  await investidor.focus();
  await page.keyboard.press("Space");
  await expect(investidor).toHaveAttribute("aria-pressed", "true");
  await expect(growth).toHaveAttribute("aria-pressed", "false");
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);

  // Estão de facto na ordem de Tab: do primeiro cartão passa-se para o seguinte.
  await cartao(page, "Tech Founder").focus();
  await page.keyboard.press("Tab");
  await expect(cartao(page, "Growth")).toBeFocused();
});

test("5.1 + F5: o erro do SSI aparece no Passo 1, e a escolha sobrevive a recarregar", async ({ page }) => {
  await loginDemo(page);
  await page.getByPlaceholder(/A minha marca/i).fill("Marca persistida");
  await cartao(page, "Tech Founder").click();

  const ssi = page.getByLabel("SSI do LinkedIn (0 a 100)");
  const continuar = page.getByRole("button", { name: /Continuar para Proteção/i });

  // O campo é opcional: vazio não é erro, e o botão está ativo.
  await expect(continuar).toBeEnabled();

  await ssi.fill("62.5");
  await expect(page.getByRole("alert")).toContainText(/número inteiro/i);
  await expect(continuar).toBeDisabled();
  await expect(page.getByText(/Corrige o SSI para poderes continuar/i)).toBeVisible();

  await ssi.fill("150");
  await expect(page.getByRole("alert")).toContainText(/entre 0 e 100/i);

  await ssi.fill("82");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(continuar).toBeEnabled();

  // ── F5 no meio do Passo 1: nem a escolha nem a sugestão se perdem ────────
  // É o comportamento que DRAFT-01 protege para o texto, agora também para o
  // cartão escolhido e para o campo obrigatório que a sugestão preencheu.
  await page.reload();
  await expect(page.getByRole("heading", { name: /Define a tua Voz Executiva/i })).toBeVisible({
    timeout: 20_000,
  });
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
  await expect(cartao(page, "Tech Founder")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByPlaceholder(/A minha marca/i)).toHaveValue("Marca persistida");
  await expect(page.getByPlaceholder(/Gestores de equipa técnica/i)).toHaveValue(
    "investidores, parceiros e liderança de mercado",
  );
});
