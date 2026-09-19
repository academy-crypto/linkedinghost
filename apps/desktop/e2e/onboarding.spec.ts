import { test, expect } from "@playwright/test";

/**
 * E2E do fluxo crítico (RF-01 + Jornada 1) sobre o bundle de produção em
 * modo demo. Atualizado em 2026-09-14 (E2E-02):
 *  - locators reais da UI reconstruída em `acadf27` (a spec anterior estava
 *    partida contra o próprio UI — pre-existing red, nunca verde no baseline);
 *  - botão "Entrar" precisa de `exact` (colide com o toggle "ENTRAR");
 *  - NOVO cenário-protetor: a app tem de recuperar o ecrã onde o utilizador
 *    estava após F5 (regressão RELOAD-01 — o utilizador perdia o formulário
 *    porque o boot forçava o dashboard).
 */

async function loginAndCompleteOnboarding(page: import("@playwright/test").Page) {
  await page.goto("/");
  // A landing pública é o primeiro ecrã sem sessão: o CTA abre o login.
  await page.getByTestId("landing-start").first().click();
  await expect(page.getByRole("heading", { name: "Ghost Profile" })).toBeVisible();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  // Passo 1 — Voz executiva
  await expect(
    page.getByRole("heading", { name: /Define a tua Voz Executiva/i }),
  ).toBeVisible();
  await page.getByPlaceholder(/A minha marca/i).fill("Marca de Teste");
  await page.getByPlaceholder(/Gestores de equipa técnica/i).fill("Gestores de equipa técnica");
  await page.getByRole("button", { name: /Continuar para Proteção/i }).click();

  // Passo 2 — Proteção de dados
  await expect(
    page.getByRole("heading", { name: /Regras de Proteção/i }),
  ).toBeVisible();
  await page.getByPlaceholder(/Empresa Secreta|Cliente X/i).fill("ClienteConfidencial");
  await page.getByPlaceholder(/scale-up europeia/i).fill("uma scale-up europeia de fintech");
  await page.getByRole("button", { name: /Continuar para História/i }).click();

  // Passo 3 — História + geração
  await expect(
    page.getByRole("heading", { name: /Conta uma História de Impacto/i }),
  ).toBeVisible();
  await page.getByPlaceholder(/reuniões na equipa/i).fill("Como duplicámos a equipa");
  await page.getByPlaceholder(/O que estava a acontecer antes/i).fill("A equipa crescia e o onboarding atrasava");
  await page.getByPlaceholder(/Qual foi a decisão/i).fill("reduzi o onboarding de 3 para 1 semana");
  await page.getByPlaceholder(/tempo até autonomia/i).fill("+40% de retenção");
  await page.getByRole("button", { name: /Gerar Primeiro Rascunho/i }).click();

  // Resultado: gate aprovado + entrada no dashboard
  await expect(
    page.getByRole("heading", { name: /Primeiro Rascunho Editorial Gerado/i }),
  ).toBeVisible();
  // Auditoria 2026-09-18: o estado do gate deixou de ser mostrado como enum em
  // maiúsculas inglesas ("APPROVED") e passou a "Aprovado".
  await expect(page.getByRole("status").filter({ hasText: /Aprovado/ }).first()).toBeVisible();
  await page.getByRole("button", { name: /Aceder ao Dashboard Editorial/i }).click();
}

test("LANDING-01: landing é o primeiro ecrã; 'Começar agora' abre o login e 'Voltar' regressa", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Escreva no LinkedIn como o profissional que já é/ }),
  ).toBeVisible();
  // Sem sessão não pode haver ecrã de login nem dados da app:
  await expect(page.getByTestId("login-email")).toBeHidden();
  await page.getByRole("button", { name: "Começar agora" }).click();
  await expect(page.getByTestId("login-email")).toBeVisible();
  await page.getByTestId("login-back").click();
  await expect(
    page.getByRole("heading", { name: /Escreva no LinkedIn como o profissional que já é/ }),
  ).toBeVisible();
});

test("fluxo completo: login, onboarding, gate aprovado, navegação", async ({ page }) => {
  await loginAndCompleteOnboarding(page);

  // Dashboard
  await expect(page.getByRole("heading", { name: /Dashboard Editorial/i })).toBeVisible();
  await expect(page.getByText("Auditoria do perfil")).toBeVisible();

  // Navegação lateral (labels reais da Sidebar)
  await page.getByRole("button", { name: /Calendário editorial/i }).click();
  await expect(page.getByRole("heading", { name: /Calendário editorial/i }).last()).toBeVisible();

  await page.getByRole("button", { name: /Banco de Histórias/i }).click();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible();
  await expect(page.getByText("Como duplicámos a equipa")).toBeVisible();

  await page.getByRole("button", { name: /Leads & CRM Social/i }).click();
  await expect(page.getByRole("heading", { name: /Rede Executiva/i })).toBeVisible();
});

test("RELOAD-01: F5 recupera o ecrã onde o utilizador estava (não o dashboard)", async ({ page }) => {
  await loginAndCompleteOnboarding(page);
  await page.getByRole("button", { name: /Banco de Histórias/i }).click();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible();

  // O sintoma reportado: recarregar atirava tudo para o dashboard.
  await page.reload();
  await expect(page.getByRole("heading", { name: /Banco de Histórias/i }).first()).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByRole("heading", { name: /Dashboard Editorial/i })).toBeHidden();
});

test("RELOAD-01b: sessão demo sobrevive ao F5 sem repetir login", async ({ page }) => {
  await loginAndCompleteOnboarding(page);
  await page.reload();
  // Sem sessão restaurada veríamos o ecrã de login:
  await expect(page.getByRole("heading", { name: "Ghost Profile" })).toBeHidden();
});

test("DRAFT-01: valores em digitação sobrevivem ao F5 a meio do wizard", async ({ page }) => {
  // O pedido original da Fase 3: perder trabalho = perder o que já foi
  // escrito, não só o ecrã. O store de onboarding persiste por uid
  // (b205a05) — este cenário prova o comportamento do ponto de vista do
  // utilizador, sem tocar em internals.
  await page.goto("/");
  await page.getByTestId("landing-start").first().click();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Define a tua Voz Executiva/i })).toBeVisible();

  await page.getByPlaceholder(/A minha marca/i).fill("Marca persistida ao F5");
  await page.getByPlaceholder(/Gestores de equipa técnica/i).fill("CTOs industriais");

  await page.reload();
  await expect(page.getByRole("heading", { name: /Define a tua Voz Executiva/i })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByPlaceholder(/A minha marca/i)).toHaveValue("Marca persistida ao F5");
  await expect(page.getByPlaceholder(/Gestores de equipa técnica/i)).toHaveValue("CTOs industriais");
});
