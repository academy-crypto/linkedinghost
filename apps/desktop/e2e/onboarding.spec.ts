import { test, expect, type Page } from "@playwright/test";

/**
 * E2E do fluxo crítico (RF-01 + Onboarding em 2 passos) sobre o bundle de
 * produção em modo demo.
 */

async function loginAndCompleteOnboarding(page: Page) {
  await page.goto("/");
  await page.getByTestId("landing-start").first().click();
  await expect(page.getByRole("heading", { name: "Ghost Profile" })).toBeVisible();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  // Passo 1 — Identidade (nome, arquétipo, nicho opcional)
  await expect(
    page.getByRole("heading", { name: /Configura a tua voz em 30 segundos/i }),
  ).toBeVisible();
  await expect(page.getByText("Passo 1 de 2")).toBeVisible();

  await page.getByLabel("Como te chamas?").fill("Marca de Teste");
  await page
    .getByRole("group", { name: /Objetivo no LinkedIn/i })
    .getByRole("button", { name: /Liderança executiva \/ Fundador/i })
    .click();
  await page.getByLabel("Sobre o que escreves? (opcional)").fill("Engenharia de produto");
  await page.getByRole("button", { name: /^Continuar$/i }).click();

  // Passo 2 — Primeiro post + disclosure NDA
  await expect(
    page.getByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i }),
  ).toBeVisible();
  await expect(page.getByText("Passo 2 de 2")).toBeVisible();

  await page
    .getByRole("button", {
      name: /Precisas de esconder o nome de uma empresa ou cliente neste post/i,
    })
    .click();
  await page.getByLabel("Termo a esconder").fill("ClienteConfidencial");
  await page.getByLabel("Substituir por (opcional)").fill("uma scale-up europeia");

  await page
    .getByLabel("Ideia para o primeiro post")
    .fill("Como duplicámos a equipa na ClienteConfidencial sem perder velocidade de entrega.");
  await page.getByRole("button", { name: /Escrever o meu primeiro post/i }).click();

  // Ecrã do rascunho: pré-visualização, critérios colapsáveis e 2 CTAs
  await expect(
    page.getByRole("heading", { name: /O teu primeiro rascunho está pronto/i }),
  ).toBeVisible();
  await expect(page.getByText("1.º post gerado")).toBeVisible();
  await expect(page.getByText("Ver critérios de qualidade")).toBeVisible();
  await page.getByRole("button", { name: /Ir para o Dashboard/i }).click();
}

test("LANDING-01: landing é o primeiro ecrã; 'Começar agora' abre o login e 'Voltar' regressa", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Autoridade no LinkedIn sem soar a IA/ }),
  ).toBeVisible();
  await expect(page.getByTestId("login-email")).toBeHidden();
  await page.getByRole("button", { name: "Começar agora" }).click();
  await expect(page.getByTestId("login-email")).toBeVisible();
  await page.getByTestId("login-back").click();
  await expect(
    page.getByRole("heading", { name: /Autoridade no LinkedIn sem soar a IA/ }),
  ).toBeVisible();
});

test("fluxo completo: login, onboarding em 2 passos, rascunho gerado, checklist e navegação", async ({
  page,
}) => {
  await loginAndCompleteOnboarding(page);

  // Dashboard + OnboardingChecklist
  await expect(page.getByRole("heading", { name: /Centro de Ações Editorial/i })).toBeVisible();
  await expect(page.getByLabel("Primeiros passos no workspace")).toBeVisible();

  // Navegação lateral (labels reais da Sidebar)
  await page.getByRole("button", { name: /Calendário Editorial/i }).click();
  await expect(page.getByRole("heading", { name: /Calendário editorial/i }).last()).toBeVisible();

  await page.getByRole("button", { name: /Banco de Histórias/i }).click();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible();
  await expect(page.getByText(/Como duplicámos a equipa/i)).toBeVisible();

  await page.getByRole("button", { name: /Leads & CRM Social/i }).click();
  await expect(page.getByRole("heading", { name: /Rede Executiva/i })).toBeVisible();
});

test("RELOAD-01: F5 recupera o ecrã onde o utilizador estava (não o dashboard)", async ({
  page,
}) => {
  await loginAndCompleteOnboarding(page);
  await page.getByRole("button", { name: /Banco de Histórias/i }).click();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("heading", { name: /Centro de Ações Editorial/i })).toBeHidden();
});

test("RELOAD-01b: sessão demo sobrevive ao F5 sem repetir login", async ({ page }) => {
  await loginAndCompleteOnboarding(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ghost Profile" })).toBeHidden();
});

test("DRAFT-01: valores em digitação sobrevivem ao F5 no Passo 1 e no Passo 2", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("landing-start").first().click();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  await expect(
    page.getByRole("heading", { name: /Configura a tua voz em 30 segundos/i }),
  ).toBeVisible();

  await page.getByLabel("Como te chamas?").fill("Marca persistida ao F5");
  await page.getByLabel("Sobre o que escreves? (opcional)").fill("FinTech B2B");

  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Configura a tua voz em 30 segundos/i }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel("Como te chamas?")).toHaveValue("Marca persistida ao F5");
  await expect(page.getByLabel("Sobre o que escreves? (opcional)")).toHaveValue("FinTech B2B");

  // Avança para o Passo 2 e testa persistência da ideia + disclosure NDA ao F5
  await page
    .getByRole("group", { name: /Objetivo no LinkedIn/i })
    .getByRole("button", { name: /Autoridade técnica ou comercial/i })
    .click();
  await page.getByRole("button", { name: /^Continuar$/i }).click();
  await expect(
    page.getByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i }),
  ).toBeVisible();

  await page
    .getByLabel("Ideia para o primeiro post")
    .fill("Ideia persistida após recarregar a página no Passo 2.");

  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.getByLabel("Ideia para o primeiro post")).toHaveValue(
    "Ideia persistida após recarregar a página no Passo 2.",
  );
});
