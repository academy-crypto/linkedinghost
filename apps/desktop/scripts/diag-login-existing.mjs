// Diagnóstico: login com conta EXISTENTE num browser novo (cenário real do utilizador).
// A conta diag.<ts>@exemplo.com foi criada no passo anterior e existe no Supabase.
import { chromium } from "@playwright/test";

const BASE = "http://localhost:1420/";
const EMAIL = process.argv[2] ?? "diag.1788325337580@exemplo.com";
const PASS = "123456";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

const logs = [];
page.on("console", (msg) => {
  if (["error", "warning"].includes(msg.type())) logs.push(`[console.${msg.type()}] ${msg.text()}`);
});
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}\n${err.stack ?? ""}`));
page.on("requestfailed", (req) => logs.push(`[requestfailed] ${req.method()} ${req.url().slice(0,160)} :: ${req.failure()?.errorText}`));

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  console.log("Login page carregada.");

  // Login com conta existente
  await page.getByTestId("login-email").fill(EMAIL);
  await page.getByTestId("login-password").fill(PASS);
  await page.getByRole("button", { name: "Entrar" }).click();

  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(2000);
    const state = await page.evaluate(() => {
      const root = document.getElementById("root");
      return { children: root?.childElementCount ?? -1, text: root?.innerText?.slice(0, 250) ?? "" };
    });
    const loading = await page.getByRole("button", { name: /A entrar/i }).count();
    const alert = await page.getByRole("alert").count();
    console.log(`\n[${(i + 1) * 2}s] loading=${loading} alert=${alert} children=${state.children}`);
    console.log(`  root: ${JSON.stringify(state.text.slice(0, 150))}`);
    if (loading === 0 && (alert > 0 || !state.text.includes("A entrar"))) break;
  }

  // Estado final
  const final = await page.evaluate(() => {
    const root = document.getElementById("root");
    return { children: root?.childElementCount ?? -1, text: root?.innerText?.slice(0, 300) ?? "" };
  });
  console.log(`\nFINAL: children=${final.children}`);
  console.log(`text: ${JSON.stringify(final.text.slice(0, 200))}`);

  // Se root vazio → screenshot da tela branca/preta
  if (final.children === 0) {
    await page.screenshot({ path: "diag-tela-branca.png" });
    console.log("SCREENSHOT: diag-tela-branca.png");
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
