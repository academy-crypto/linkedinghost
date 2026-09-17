import { chromium } from "../apps/desktop/node_modules/@playwright/test/index.mjs";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:1420");
await page.getByTestId("landing-start").first().click();
await page.waitForSelector("[data-testid='login-email']");
await page.getByTestId("login-email").fill("teste@exemplo.com");
await page.getByTestId("login-password").fill("123456");
await page.getByRole("button", { name: "Entrar", exact: true }).click();
await page.waitForTimeout(2500);

const text = await page.evaluate(() => document.body.innerText);
console.log("=== BODY TEXT ===");
console.log(text);

await browser.close();
