// Diagnóstico one-off: cria conta válida (signUp) e testa login válido → pós-login.
import { chromium } from "@playwright/test";

const BASE = "http://localhost:1420/";
const EMAIL = `diag.${Date.now()}@exemplo.com`;
const PASS = "123456";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

const logs = [];
page.on("console", (msg) => {
  if (["error", "warning"].includes(msg.type())) logs.push(`[console.${msg.type()}] ${msg.text()}`);
});
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}\n${err.stack ?? ""}`));
page.on("requestfailed", (req) => logs.push(`[requestfailed] ${req.method()} ${req.url().slice(0,200)} :: ${req.failure()?.errorText}`));

try {
  await page.goto(BASE, { waitUntil: "networkidle" });

  // 1) Preencher email/pass e clicar "Solicitar convite" (signUp)
  await page.getByTestId("login-email").fill(EMAIL);
  await page.getByTestId("login-password").fill(PASS);
  await page.getByTestId("login-signup").click();
  await page.waitForTimeout(4000);

  const rootAfterSignup = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 300) ?? "");
  console.log(`\n--- APÓS SIGNUP (${EMAIL}) ---`);
  console.log(`root: ${JSON.stringify(rootAfterSignup.slice(0, 200))}`);

  // Se signUp criou sessão, já temos user. Se não (confirmação pendente), tentamos login.
  const loginPage = await page.getByTestId("login-email").count();
  if (loginPage > 0) {
    // Pode ter devolvido "Confirmação pendente" ou "already_registered" → tenta login
    console.log("Ainda na login page — tentando login com as mesmas credenciais...");
    await page.getByTestId("login-email").fill(EMAIL);
    await page.getByTestId("login-password").fill(PASS);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForTimeout(4000);
    const root2 = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 300) ?? "");
    console.log(`\n--- APÓS LOGIN VÁLIDO ---`);
    console.log(`root: ${JSON.stringify(root2.slice(0, 200))}`);
  }

  // Estado pós-login
  const rootInfo = await page.evaluate(() => {
    const root = document.getElementById("root");
    return { children: root?.childElementCount ?? -1, text: root?.innerText?.slice(0, 200) ?? "" };
  });
  console.log(`\nFINAL: children=${rootInfo.children} text=${JSON.stringify(rootInfo.text.slice(0,120))}`);

  // Se chegou ao onboarding, avança todos os passos para ver se crasha
  if (rootInfo.text.includes("Bem-vindo")) {
    console.log("\nOnboarding visível — avançando passos...");
    await page.getByPlaceholder("Ex: A minha marca").fill("Marca de Teste");
    await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores de equipa");
    await page.getByRole("button", { name: "Continuar" }).first().click();
    await page.waitForTimeout(800);
    await page.getByPlaceholder("Ex: nome do cliente X").fill("ClienteConfidencial");
    await page.getByRole("button", { name: "Continuar" }).first().click();
    await page.waitForTimeout(800);
    await page.getByPlaceholder("Ex: Como reduzimos o onboarding").fill("Como duplicámos a equipa");
    await page.getByPlaceholder("O que estava a acontecer antes?").fill("A equipa crescia");
    await page.getByPlaceholder("Qual foi o resultado ou ação?").fill("reduzi o onboarding");
    await page.getByPlaceholder("Ex: +40% de retenção").fill("+40%");
    const gen = page.getByRole("button", { name: /Gerar primeiro rascunho/i });
    await gen.click();
    await page.waitForTimeout(2000);
    const afterGen = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 300) ?? "");
    console.log(`\n--- APÓS GERAR ---`);
    console.log(`root: ${JSON.stringify(afterGen.slice(0, 200))}`);
  }

  console.log("\n\n========== ERROS CAPTURADOS ==========");
  if (logs.length === 0) console.log("(nenhum)");
  else logs.forEach((l) => console.log(l));
} catch (err) {
  console.log(`[harness-error] ${err.message}`);
  console.log("\n\n========== ERROS CAPTURADOS ==========");
  if (logs.length === 0) console.log("(nenhum)");
  else logs.forEach((l) => console.log(l));
}

await browser.close();
