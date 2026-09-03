// Validação do fix: login demo → onboarding completo → gerar → deve chegar ao DASHBOARD (não tela preta).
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
  await page.goto(BASE, { waitUntil: "networkidle" });

  // 1) Login demo (qualquer email/password em modo demo)
  const footer = await page.locator("main p").last().innerText();
  console.log(`MODO: ${footer.includes("Modo demo") ? "DEMO ✓" : "CLOUD (provável erro)"}`);
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForTimeout(1500);

  const afterLogin = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 100) ?? "");
  console.log(`Pós-login: ${JSON.stringify(afterLogin.slice(0, 80))}`);
  if (!afterLogin.includes("Bem-vindo")) {
    console.log("ERRO: onboarding não apareceu após login.");
  } else {
    console.log("Onboarding renderizado ✓");
  }

  // 2) Passo 1 — Conta
  await page.getByPlaceholder("Ex: A minha marca").fill("Marca de Teste");
  await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores de equipa");
  await page.getByRole("button", { name: "Continuar" }).first().click();
  await page.waitForTimeout(600);

  // 3) Passo 2 — Redação
  await page.getByPlaceholder("Ex: nome do cliente X").fill("ClienteConfidencial");
  await page.getByRole("button", { name: "Continuar" }).first().click();
  await page.waitForTimeout(600);

  // 4) Passo 3 — História + Gerar
  await page.getByPlaceholder("Ex: Como reduzimos o onboarding").fill("Como duplicámos a equipa");
  await page.getByPlaceholder("O que estava a acontecer antes?").fill("A equipa crescia");
  await page.getByPlaceholder("Qual foi o resultado ou ação?").fill("reduzi o onboarding");
  await page.getByPlaceholder("Ex: +40% de retenção").fill("+40%");
  await page.getByRole("button", { name: /Gerar primeiro rascunho/i }).click();
  await page.waitForTimeout(2500);

  // 5) Verificar: ecrã "Primeiro rascunho gerado" OU já no dashboard?
  const mid = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 300) ?? "");
  console.log(`\nApós gerar (root): ${JSON.stringify(mid.slice(0, 180))}`);

  if (mid.includes("Primeiro rascunho gerado")) {
    console.log("\n→ Ecrã de sucesso visível ✓ — clicando 'Ir para o dashboard'");
    await page.getByRole("button", { name: "Ir para o dashboard" }).click();
    await page.waitForTimeout(1200);
  }

  // 6) Estado final — deve ser o Dashboard
  const final = await page.evaluate(() => {
    const root = document.getElementById("root");
    return { children: root?.childElementCount ?? -1, text: root?.innerText?.slice(0, 400) ?? "" };
  });
  console.log(`\n=== ESTADO FINAL ===`);
  console.log(`children: ${final.children}`);
  console.log(`text: ${JSON.stringify(final.text.slice(0, 250))}`);

  const dashboardOk = final.text.includes("Dashboard") && final.text.includes("Auditoria do perfil");
  const sidebarOnly = final.text.includes("VISÃO GERAL") && !final.text.includes("Auditoria");
  console.log(`\nRESULTADO: ${dashboardOk ? "✅ DASHBOARD — fix funcionou!" : sidebarOnly ? "❌ APENAS SIDEBAR — tela preta (fix NÃO funcionou)" : "⚠️ Estado inesperado"}`);

  if (final.children === 0) {
    await page.screenshot({ path: "diag-fix-falhou.png" });
    console.log("SCREENSHOT: diag-fix-falhou.png");
  }

  console.log(`\nErros capturados: ${logs.length === 0 ? "(nenhum)" : ""}`);
  logs.forEach((l) => console.log(l));
} catch (err) {
  console.log(`[HARNESS] ${err.message}`);
  logs.forEach((l) => console.log(l));
}

await browser.close();
