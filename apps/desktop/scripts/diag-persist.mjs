// Validação do fix de persistência: login demo → onboarding → dashboard → RELOAD → deve ficar no dashboard.
import { chromium } from "@playwright/test";

const BASE = "http://localhost:1420/";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

const logs = [];
page.on("console", (msg) => {
  if (["error", "warning"].includes(msg.type())) logs.push(`[console.${msg.type()}] ${msg.text()}`);
});
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}`));

try {
  // --- CICLO 1: login → onboarding → dashboard ---
  await page.goto(BASE, { waitUntil: "networkidle" });
  const footer = await page.locator("main p").last().innerText();
  console.log(`MODO: ${footer.includes("Modo demo") ? "DEMO ✓" : "CLOUD"}`);

  await page.getByTestId("login-email").fill("persist@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(1200);

  // Onboarding passo 1
  const hasOnboarding = (await page.getByText(/Bem-vindo ao Ghost Profile/i).count()) > 0;
  console.log(`Ciclo 1: onboarding visível = ${hasOnboarding}`);
  if (!hasOnboarding) {
    console.log("ERRO: esperava onboarding na 1.ª sessão (conta nova).");
    await browser.close();
    process.exit(1);
  }
  await page.getByPlaceholder("Ex: A minha marca").fill("Conta Persistente");
  await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores");
  await page.getByRole("button", { name: "Continuar" }).first().click();
  await page.waitForTimeout(500);
  await page.getByPlaceholder("Ex: nome do cliente X").fill("ClienteX");
  await page.getByRole("button", { name: "Continuar" }).first().click();
  await page.waitForTimeout(500);
  await page.getByPlaceholder("Ex: Como reduzimos o onboarding").fill("História persistente");
  await page.getByPlaceholder("O que estava a acontecer antes?").fill("Contexto");
  await page.getByPlaceholder("Qual foi o resultado ou ação?").fill("Resultado");
  await page.getByRole("button", { name: /Gerar primeiro rascunho/i }).click();
  await page.waitForTimeout(2000);

  // Ecrã de sucesso → dashboard
  const success = (await page.getByText(/Primeiro rascunho gerado/i).count()) > 0;
  console.log(`Ecrã de sucesso = ${success}`);
  if (success) {
    await page.getByRole("button", { name: "Ir para o dashboard" }).click();
    await page.waitForTimeout(1000);
  }
  const dash1 = await page.evaluate(() => document.getElementById("root")?.innerText ?? "");
  console.log(`Ciclo 1 fim: no dashboard = ${dash1.includes("Auditoria do perfil")}`);

  // localStorage tem sessão + workspace?
  const ls = await page.evaluate(() => {
    return {
      session: localStorage.getItem("ghost.session"),
      workspace: localStorage.getItem("ghost.workspace")?.slice(0, 120) ?? null,
    };
  });
  console.log(`localStorage: session=${ls.session ? "OK" : "NULL"} workspace=${ls.workspace ? "OK" : "NULL"}`);

  // --- CICLO 2: RELOAD → deve ir direto ao dashboard, sem onboarding ---
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  const afterReload = await page.evaluate(() => {
    const root = document.getElementById("root");
    return { children: root?.childElementCount ?? -1, text: root?.innerText?.slice(0, 400) ?? "" };
  });
  console.log(`\n=== APÓS RELOAD ===`);
  console.log(`text: ${JSON.stringify(afterReload.text.slice(0, 200))}`);

  const onboardingAfterReload = afterReload.text.includes("Bem-vindo ao Ghost Profile");
  const dashboardAfterReload = afterReload.text.includes("Dashboard") && afterReload.text.includes("Conta Persistente");
  console.log(`\nOnboarding voltou? ${onboardingAfterReload ? "❌ SIM (bug)" : "✅ NÃO"}`);
  console.log(`Dashboard visível? ${dashboardAfterReload ? "✅ SIM" : "❌ NÃO"}`);

  if (!onboardingAfterReload && dashboardAfterReload) {
    console.log("\n🎉 FIX DE PERSISTÊNCIA FUNCIONA: reload mantém sessão + workspace, sem onboarding repetido.");
  } else {
    console.log("\n⚠️ Comportamento inesperado após reload.");
    await page.screenshot({ path: "diag-persist-falhou.png" });
  }

  console.log(`\nErros: ${logs.length === 0 ? "(nenhum)" : ""}`);
  logs.forEach((l) => console.log(l));
} catch (err) {
  console.log(`[HARNESS] ${err.message}`);
  logs.forEach((l) => console.log(l));
}

await browser.close();
