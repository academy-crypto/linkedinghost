// Diagnóstico: captura TODOS os erros possíveis (window.onerror, unhandledrejection, console, pageerror)
import { chromium } from "@playwright/test";

const BASE = "http://localhost:1420/";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

const logs = [];

// Captura global de erros via inject
await page.addInitScript(() => {
  window.addEventListener("error", (e) => {
    console.error("[WINDOW_ERROR]", e.message, e.error?.stack ?? "");
  });
  window.addEventListener("unhandledrejection", (e) => {
    console.error("[UNHANDLED_REJECTION]", e.reason?.message ?? e.reason, e.reason?.stack ?? "");
  });
});

page.on("console", (msg) => {
  const t = msg.type();
  const text = msg.text();
  logs.push(`[${t}] ${text}`);
  // Prints in real time for long-running tests
  if (["error", "warning"].includes(t)) console.log(`  CAPTURED: [${t}] ${text.slice(0, 200)}`);
});
page.on("pageerror", (err) => logs.push(`[pageerror] ${err.message}\n${err.stack?.slice(0, 300)}`));
page.on("requestfailed", (req) => logs.push(`[reqfailed] ${req.url().slice(0, 120)} :: ${req.failure()?.errorText}`));

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  console.log("Página carregada.");

  // Login
  await page.getByTestId("login-email").fill("teste@exemplo.com");
  await page.getByTestId("login-password").fill("123456");
  await page.getByRole("button", { name: "Entrar" }).click();

  // Espera resultado
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(2000);
    const rootText = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 300) ?? "");
    const rootChildren = await page.evaluate(() => document.getElementById("root")?.childElementCount ?? 0);
    const loading = await page.getByRole("button", { name: /A entrar/i }).count();
    console.log(`\n[${(i + 1) * 2}s] children=${rootChildren} loading=${loading}`);
    console.log(`  root: ${JSON.stringify(rootText.slice(0, 160))}`);

    // Se não há loading e não há erro, é onboarding ou outro estado
    if (loading === 0) {
      if (rootText.includes("Bem-vindo")) {
        console.log("→ ONBOARDING renderizado. Testando se crasha ao avançar...");
        try {
          await page.getByPlaceholder("Ex: A minha marca").fill("Marca Diag");
          await page.getByPlaceholder("Ex: Gestores de equipa em scale-ups").fill("Gestores");
          await page.getByRole("button", { name: "Continuar" }).first().click();
          await page.waitForTimeout(1000);
          const root2 = await page.evaluate(() => document.getElementById("root")?.innerText?.slice(0, 200) ?? "");
          console.log(`  Após avançar: ${JSON.stringify(root2.slice(0, 120))}`);
        } catch (e) {
          console.log(`  CRASH ao avançar: ${e.message}`);
        }
      }
      break;
    }
  }

  // Estado final exacto
  const final = await page.evaluate(() => {
    const root = document.getElementById("root");
    return {
      children: root?.childElementCount ?? -1,
      html: root?.innerHTML?.slice(0, 500) ?? "(no root)",
      text: root?.innerText?.slice(0, 300) ?? "(no root)",
    };
  });
  console.log(`\n=== ESTADO FINAL ===`);
  console.log(`children: ${final.children}`);
  if (final.children === 0) {
    await page.screenshot({ path: "diag-final.png" });
    console.log("SCREENSHOT: diag-final.png (root vazio = tela branca/preta)");
  }
  console.log(`text: ${JSON.stringify(final.text.slice(0, 180))}`);
  console.log(`html (primeiros 500): ${final.html.slice(0, 300)}`);

  console.log(`\n\n========== TODOS OS LOGS (${logs.length}) ==========`);
  logs.forEach((l) => {
    // Mostra só erros e warnings, e um resumo dos outros
    if (l.startsWith("[error]") || l.startsWith("[warning]") || l.startsWith("[pageerror]") || l.startsWith("[reqfailed]") || l.startsWith("[WINDOW_ERROR]") || l.startsWith("[UNHANDLED]")) {
      console.log(l);
    }
  });
  console.log(`\nTotal entradas: ${logs.length} (${logs.filter(l => l.startsWith("[error]") || l.startsWith("[pageerror]") || l.startsWith("[WINDOW_ERROR]") || l.startsWith("[UNHANDLED]")).length} erros)`);
} catch (err) {
  console.log(`[HARNESS] ${err.message}`);
  console.log(`\n\nLOGS PARCIAIS:`);
  logs.forEach(l => console.log(l));
}

await browser.close();