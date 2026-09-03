// Diagnóstico one-off: reproduz login real (Supabase) e captura erros + rede.
// Correr: pnpm --filter @ghost/desktop exec node scripts/diag-postlogin.mjs
import { chromium } from "@playwright/test";

const BASE = "http://localhost:1420/";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

const logs = [];
page.on("console", (msg) => {
  if (["error", "warning"].includes(msg.type())) logs.push(`[console.${msg.type()}] ${msg.text()}`);
});
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}\n${err.stack ?? ""}`));
page.on("requestfailed", (req) => logs.push(`[requestfailed] ${req.method()} ${req.url().slice(0,200)} :: ${req.failure()?.errorText}`));
page.on("request", (req) => {
  const u = req.url();
  if (u.includes("supabase") || u.includes("auth")) logs.push(`[request] ${req.method()} ${u.slice(0,200)}`);
});
page.on("response", (res) => {
  const u = res.url();
  if (u.includes("supabase") || u.includes("auth")) logs.push(`[response] ${res.status()} ${u.slice(0,200)}`);
});

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  const footer = await page.locator("main p").last().innerText();
  console.log(`FOOTER: ${footer}`);
  console.log(`SIGNUP visível: ${await page.getByTestId("login-signup").isVisible().catch(() => "?")}`);

  // Login real (Supabase cloud)
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar" }).click();

  // Espera longa (30s) para capturar resultado
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(2500);
    const loadingBtn = await page.getByRole("button", { name: /A entrar/i }).count();
    const errorVisible = await page.getByRole("alert").count();
    const rootChildren = await page.evaluate(() => document.getElementById("root")?.childElementCount ?? -1);
    const rootText = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 200) ?? "");
    console.log(`\n[${(i + 1) * 2.5}s] loading-btn=${loadingBtn} error-alert=${errorVisible} rootChildren=${rootChildren}`);
    console.log(`  root: ${JSON.stringify(rootText.slice(0, 160))}`);
    if (loadingBtn === 0 || errorVisible > 0) break;
  }

  // Verificar se chegou ao onboarding (pós-login OK)
  const onboarding = await page.getByText(/Bem-vindo ao Ghost Profile/i).count();
  if (onboarding > 0) {
    console.log("\nLOGIN OK → Onboarding renderizado. Vou verificar se crasha ao avançar...");
    const continueBtn = page.getByRole("button", { name: "Continuar" });
    if (await continueBtn.count()) {
      try {
        await page.getByPlaceholder("Ex: A minha marca").fill("Marca de Teste");
        await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores de equipa");
        await continueBtn.first().click();
        await page.waitForTimeout(800);
        const rootAfter = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 200) ?? "");
        console.log(`  Após avançar: ${JSON.stringify(rootAfter.slice(0, 120))}`);
      } catch (e) {
        logs.push(`[onboarding-crash] ${e.message}`);
      }
    }
  }

  // Erros acumulados
  console.log("\n\n========== ERROS/REQUESTS CAPTURADOS ==========");
  if (logs.length === 0) console.log("(nenhum)");
  else logs.forEach((l) => console.log(l));
} catch (err) {
  console.log(`[harness-error] ${err.message}`);
  console.log("\n\n========== ERROS/REQUESTS CAPTURADOS ==========");
  if (logs.length === 0) console.log("(nenhum)");
  else logs.forEach((l) => console.log(l));
}

await browser.close();
