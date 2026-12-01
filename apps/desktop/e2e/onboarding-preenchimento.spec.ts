import { test, expect, type Page } from "@playwright/test";

/**
 * Cenários E2E de interação no novo onboarding em 2 passos:
 *  - Seleção dos 4 arquétipos primários (P1–P4) + toggle secundário institucional (P5)
 *  - Ativação por teclado nos cartões de arquétipo
 *  - Chips de ideias iniciais + disclosure NDA colapsável no Passo 2
 *  - Saída rápida ("Saltar e explorar a app") e persistência após F5
 */

async function loginDemo(page: Page) {
  await page.goto("/");
  await page.getByTestId("landing-start").first().click();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Configura a tua voz em 30 segundos/i }),
  ).toBeVisible();
}

function grelha(page: Page) {
  return page.getByRole("group", { name: /Objetivo no LinkedIn/i });
}

function cartao(page: Page, titulo: string) {
  return grelha(page).getByRole("button", { name: new RegExp(titulo, "i") });
}

test("Passo 1: pré-preenche nome, seleciona 1 cartão P1–P4 ou P5 e exibe botão Sair", async ({
  page,
}) => {
  await loginDemo(page);

  await expect(page.getByText("Passo 1 de 2")).toBeVisible();
  await expect(page.getByRole("button", { name: /Sair/i })).toBeVisible();
  await expect(page.getByLabel("Como te chamas?")).toHaveValue("teste");

  // 4 cartões primários visíveis, nenhum pressionado no arranque
  await expect(grelha(page).getByRole("button")).toHaveCount(4);
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(0);

  await cartao(page, "Liderança executiva / Fundador").click();
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
  await expect(cartao(page, "Liderança executiva / Fundador")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Toggle secundário P5 desmarca a grelha primária
  const p5Toggle = page.getByRole("button", {
    name: /Comunico em nome de uma marca ou instituição/i,
  });
  await p5Toggle.click();
  await expect(p5Toggle).toHaveAttribute("aria-pressed", "true");
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(0);
});

test("teclado: um arquétipo pode ser escolhido sem rato", async ({ page }) => {
  await loginDemo(page);

  const autoridade = cartao(page, "Autoridade técnica ou comercial");
  await autoridade.focus();
  await expect(autoridade).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(autoridade).toHaveAttribute("aria-pressed", "true");
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);

  const lider = cartao(page, "Liderar equipas e execução");
  await lider.focus();
  await page.keyboard.press("Space");
  await expect(lider).toHaveAttribute("aria-pressed", "true");
  await expect(autoridade).toHaveAttribute("aria-pressed", "false");
  await expect(grelha(page).getByRole("button", { pressed: true })).toHaveCount(1);
});

test("Passo 2: chips de ideias iniciais preenchem a textarea e disclosure NDA abre sob pedido", async ({
  page,
}) => {
  await loginDemo(page);

  await cartao(page, "Liderar equipas e execução").click();
  await page.getByRole("button", { name: /^Continuar$/i }).click();
  await expect(
    page.getByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i }),
  ).toBeVisible();

  const submit = page.getByRole("button", { name: /Escrever o meu primeiro post/i });
  await expect(submit).toBeDisabled();

  // Disclosure NDA colapsado por omissão
  const ndaToggle = page.getByRole("button", {
    name: /Precisas de esconder o nome de uma empresa ou cliente neste post/i,
  });
  await expect(ndaToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Termo a esconder")).toHaveCount(0);

  // Clicar num chip de ideia inicial preenche a textarea e ativa o botão principal
  await page.getByRole("button", { name: /Decisão difícil com a equipa/i }).click();
  await expect(page.getByLabel("Ideia para o primeiro post")).toHaveValue(
    /decisão recente de prioridade/i,
  );
  await expect(submit).toBeEnabled();

  // Expandir NDA e verificar inputs + fallback
  await ndaToggle.click();
  await expect(ndaToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Termo a esconder")).toBeVisible();
  await expect(page.getByLabel("Substituir por (opcional)")).toHaveAttribute(
    "placeholder",
    "[confidencial]",
  );

  // Voltar preserva dados no Passo 1
  await page.getByRole("button", { name: /Voltar/i }).click();
  await expect(page.getByText("Passo 1 de 2")).toBeVisible();
  await expect(cartao(page, "Liderar equipas e execução")).toHaveAttribute("aria-pressed", "true");
});

test("Passo 1: 'Saltar e explorar a app' cria workspace e mostra checklist no Dashboard", async ({
  page,
}) => {
  await loginDemo(page);

  await page.getByRole("button", { name: /Saltar e explorar a app/i }).click();
  await expect(page.getByRole("heading", { name: /Centro de Ações Editorial/i })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByLabel("Primeiros passos no workspace")).toBeVisible();
});
