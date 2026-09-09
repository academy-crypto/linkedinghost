import { test, expect } from "@playwright/test";

/**
 * E2E do fluxo crítico (RF-01 + Jornada 1): login → onboarding → primeiro
 * rascunho aprovado pelo gate → sync → navegação para Calendário e Histórias.
 */
test("fluxo completo: login, onboarding, gate aprovado, sync, navegação", async ({ page }) => {
  await page.goto("/");

  // RF-01: ecrã de login antes de ver dados (a app não mostra conteúdo sem sessão).
  // Locator real: o <h1> "Ghost Profile" do LoginPage (não existia o texto
  // fantasma "Inicia sessão para ver os teus dados" — E2E-01).
  await expect(page.getByRole("heading", { name: "Ghost Profile" })).toBeVisible();
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar" }).click();

  // Passo 1 — Conta (agora visível após login)
  await expect(page.getByRole("heading", { name: /Bem-vindo ao Ghost Profile/i })).toBeVisible();
  await page.getByPlaceholder("Ex: A minha marca").fill("Marca de Teste");
  await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores de equipa");
  await page.getByPlaceholder("Ex: prático e direto").fill("prático e direto");
  await page.getByRole("button", { name: "Continuar" }).click();

  // Passo 2 — Redação
  await expect(page.getByText("Regra de redação")).toBeVisible();
  await page.getByPlaceholder("Ex: nome do cliente X").fill("ClienteConfidencial");
  await page.getByPlaceholder("Ex: um cliente do setor").fill("um cliente do setor");
  await page.getByRole("button", { name: "Continuar" }).click();

  // Passo 3 — História
  await expect(page.getByText("Conta uma história")).toBeVisible();
  await page.getByPlaceholder("Ex: Como reduzimos o onboarding").fill("Como duplicámos a equipa");
  await page.getByPlaceholder("O que estava a acontecer antes?").fill("A equipa crescia e o onboarding atrasava");
  await page.getByPlaceholder("Qual foi o resultado ou ação?").fill("reduzi o onboarding de 3 para 1 semana");
  await page.getByPlaceholder("Ex: +40% de retenção").fill("+40% de retenção");

  // Botão de gerar aparece quando tudo está preenchido
  const generate = page.getByRole("button", { name: /Gerar primeiro rascunho/i });
  await expect(generate).toBeVisible();
  await generate.click();

  // Resultado: rascunho gerado com gate aprovado
  await expect(page.getByText(/Primeiro rascunho gerado/i)).toBeVisible();
  await expect(page.getByText(/Gate: APPROVED/i).first()).toBeVisible();
  await expect(page.getByText("Ir para o dashboard")).toBeVisible();

  // Dashboard
  await page.getByRole("button", { name: "Ir para o dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Auditoria do perfil")).toBeVisible();

  // Botão de sincronizar (Fase 2)
  await expect(page.getByRole("button", { name: "Sincronizar" })).toBeVisible();
  await page.getByRole("button", { name: "Sincronizar" }).click();
  await expect(page.getByText(/Último sync/)).toBeVisible();

  // Navegação para Calendário
  await page.getByRole("button", { name: "Calendário" }).click();
  await expect(page.getByRole("heading", { name: "Calendário editorial" })).toBeVisible();

  // Navegação para Histórias
  await page.getByRole("button", { name: "Histórias" }).click();
  await expect(page.getByRole("heading", { name: "Banco de histórias" })).toBeVisible();
  await expect(page.getByText("Como duplicámos a equipa")).toBeVisible();

  // CRM de contactos (Fase 4)
  await page.getByRole("button", { name: "Contactos" }).click();
  await expect(page.getByRole("heading", { name: "Contactos (CRM)" })).toBeVisible();
  await page.getByTestId("contact-name").fill("Ana Silva");
  await page.getByTestId("contact-company").fill("Exemplo SA");
  await page.getByRole("button", { name: "Adicionar contacto" }).click();
  await expect(page.getByText("Ana Silva")).toBeVisible();
  await expect(page.getByText("Exemplo SA")).toBeVisible();

  // Concierge — pacote mensal (Fase 5)
  await page.getByRole("button", { name: "Concierge" }).click();
  await expect(page.getByRole("heading", { name: "Concierge" })).toBeVisible();
  await expect(page.getByText("Score de auditoria")).toBeVisible();
  await expect(page.getByText("Rascunhos aprovados")).toBeVisible();
});