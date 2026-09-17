import { chromium } from "../apps/desktop/node_modules/@playwright/test/index.mjs";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const SCREENSHOTS_DIR = join(process.cwd(), "screenshots");
if (!existsSync(SCREENSHOTS_DIR)) {
  mkdirSync(SCREENSHOTS_DIR, { recursive: true });
}

const VIEWPORTS = [
  // Mobile
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  // Tablet
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  // Desktop
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

const BASE_URL = "http://localhost:1420";

async function completeOnboarding(page) {
  await page.goto(BASE_URL);
  await page.waitForLoadState("networkidle");

  const startBtn = page.locator('[data-testid="landing-start"]:visible').first();
  await startBtn.click();
  await page.waitForSelector("[data-testid='login-email']");

  await page.getByTestId("login-email").fill("executivo@ghostprofile.ai");
  await page.getByTestId("login-password").fill("senha123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  // Wizard Step 1
  await page.waitForSelector("text=Define a tua Voz Executiva");
  await page.getByPlaceholder(/A minha marca/i).fill("Tech Leadership & AI");
  await page.getByPlaceholder(/Gestores de equipa técnica/i).fill("CTOs & VPs de Engenharia");
  await page.getByRole("button", { name: /Continuar para Proteção/i }).click();

  // Wizard Step 2
  await page.waitForSelector("text=Regras de Proteção");
  await page.getByPlaceholder(/Empresa Secreta|Cliente X/i).fill("ScaleUp Fintech");
  await page.getByPlaceholder(/scale-up europeia/i).fill("uma scale-up europeia de pagamentos");
  await page.getByRole("button", { name: /Continuar para História/i }).click();

  // Wizard Step 3
  await page.waitForSelector("text=Conta uma História de Impacto");
  await page.getByPlaceholder(/reuniões na equipa/i).fill("Como reduzimos a latência em 70%");
  await page.getByPlaceholder(/O que estava a acontecer antes/i).fill("O sistema antigo sofria picos de tráfego de 50k req/s");
  await page.getByPlaceholder(/Qual foi a decisão/i).fill("Migrámos a arquitetura para Rust + Edge Functions");
  await page.getByPlaceholder(/tempo até autonomia/i).fill("-70% de latência média e zero downtime");
  await page.getByRole("button", { name: /Gerar Primeiro Rascunho/i }).click();

  // Wizard Approved
  await page.waitForSelector("text=Primeiro Rascunho Editorial Gerado", { timeout: 15000 });
  await page.getByRole("button", { name: /Aceder ao Dashboard Editorial/i }).click();
  await page.locator("h1:has-text('Dashboard Editorial')").waitFor({ timeout: 15000 });
}

async function run() {
  console.log("Iniciando auditoria responsiva com Playwright...");
  const browser = await chromium.launch({ headless: true });

  // 1. Obter estado autenticado de referência
  console.log("Criando sessão autenticada de referência...");
  const setupContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const setupPage = await setupContext.newPage();
  await completeOnboarding(setupPage);
  const storageState = await setupContext.storageState();
  await setupContext.close();
  console.log("Sessão configurada com sucesso.");

  for (const vp of VIEWPORTS) {
    console.log(`\n--- Capturando Viewport: ${vp.width}x${vp.height} ---`);

    // Contexto desautenticado (Landing e Login)
    const publicContext = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
    });
    const pubPage = await publicContext.newPage();

    // 1. Landing
    await pubPage.goto(BASE_URL);
    await pubPage.waitForSelector("h1");
    // Pequeno delay para animações/fontes estabilizarem
    await pubPage.waitForTimeout(500);
    await pubPage.screenshot({
      path: join(SCREENSHOTS_DIR, `landing-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ landing-${vp.width}x${vp.height}.png`);

    // 2. Login
    await pubPage.locator('[data-testid="landing-start"]:visible').first().click();
    await pubPage.waitForSelector("[data-testid='login-email']");
    await pubPage.waitForTimeout(300);
    await pubPage.screenshot({
      path: join(SCREENSHOTS_DIR, `login-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ login-${vp.width}x${vp.height}.png`);

    await publicContext.close();

    // Contexto Onboarding
    const onbContext = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
    });
    const onbPage = await onbContext.newPage();
    await onbPage.goto(BASE_URL);
    await onbPage.evaluate(() => {
      localStorage.setItem(
        "ghost.session",
        JSON.stringify({
          id: "onb-user-temp",
          email: "novo@ghostprofile.ai",
          demo: true,
          name: "Novo Utilizador",
          provider: "email",
        })
      );
      localStorage.removeItem("ghost.workspace");
      localStorage.setItem("ghost.page", "onboarding");
    });
    await onbPage.goto(BASE_URL);
    await onbPage.waitForSelector("text=Define a tua Voz Executiva");
    await onbPage.waitForTimeout(300);
    await onbPage.screenshot({
      path: join(SCREENSHOTS_DIR, `onboarding-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ onboarding-${vp.width}x${vp.height}.png`);
    await onbContext.close();

    // Contexto Autenticado
    const authContext = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      storageState,
    });
    const authPage = await authContext.newPage();

    // 4. Dashboard
    await authPage.goto(BASE_URL);
    await authPage.evaluate(() => localStorage.setItem("ghost.page", "dashboard"));
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Dashboard Editorial')").waitFor({ timeout: 10000 });
    await authPage.waitForTimeout(400);
    await authPage.screenshot({
      path: join(SCREENSHOTS_DIR, `dashboard-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ dashboard-${vp.width}x${vp.height}.png`);

    // 5. Calendar
    await authPage.evaluate(() => {
      localStorage.setItem("ghost.page", "calendar");
    });
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Calendário editorial')").waitFor({ timeout: 10000 });
    await authPage.waitForTimeout(400);
    await authPage.screenshot({
      path: join(SCREENSHOTS_DIR, `calendar-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ calendar-${vp.width}x${vp.height}.png`);

    // 6. Stories
    await authPage.evaluate(() => {
      localStorage.setItem("ghost.page", "stories");
    });
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Banco de Histórias')").waitFor({ timeout: 10000 });
    await authPage.waitForTimeout(400);
    await authPage.screenshot({
      path: join(SCREENSHOTS_DIR, `stories-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ stories-${vp.width}x${vp.height}.png`);

    // 7. Leads
    await authPage.evaluate(() => {
      localStorage.setItem("ghost.page", "leads");
    });
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Rede Executiva')").waitFor({ timeout: 10000 });
    await authPage.waitForTimeout(400);
    await authPage.screenshot({
      path: join(SCREENSHOTS_DIR, `leads-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ leads-${vp.width}x${vp.height}.png`);

    // 8. Settings
    await authPage.evaluate(() => {
      localStorage.setItem("ghost.page", "settings");
    });
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Definições')").waitFor({ timeout: 10000 });
    await authPage.waitForTimeout(400);
    await authPage.screenshot({
      path: join(SCREENSHOTS_DIR, `settings-${vp.width}x${vp.height}.png`),
      fullPage: true,
    });
    console.log(`  ✓ settings-${vp.width}x${vp.height}.png`);

    // 9. Modal Aberto (Drawer / Dialog de Nova História em Stories)
    await authPage.evaluate(() => {
      localStorage.setItem("ghost.page", "stories");
    });
    await authPage.goto(BASE_URL);
    await authPage.locator("h1:has-text('Banco de Histórias')").waitFor({ timeout: 10000 });
    const newStoryBtn = authPage.locator('button:has-text("Nova História")').first();
    if (await newStoryBtn.isVisible()) {
      await newStoryBtn.click();
      await authPage.locator("h2:has-text('Nova História Âncora')").waitFor({ timeout: 5000 });
      await authPage.waitForTimeout(400);
      await authPage.screenshot({
        path: join(SCREENSHOTS_DIR, `modal-open-${vp.width}x${vp.height}.png`),
        fullPage: true,
      });
      console.log(`  ✓ modal-open-${vp.width}x${vp.height}.png`);
    }

    await authContext.close();
  }

  await browser.close();
  console.log("\nAuditoria visual concluída! Todos os screenshots gerados em /screenshots/");
}

run().catch((err) => {
  console.error("Erro durante captura:", err);
  process.exit(1);
});
