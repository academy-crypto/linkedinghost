import { defineConfig, devices } from "@playwright/test";

/**
 * E2E do fluxo crítico (Jornada 1–4) sobre o bundle de produção.
 * O webServer arranca `vite preview` depois de `vite build`.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node node_modules/vite/bin/vite.js dev --port 4173 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    cwd: process.cwd(),
    // Força modo demo no E2E: env do processo tem prioridade sobre o .env da
    // raiz no Vite, logo a app não vê cloud configurada (login demo determinístico).
    // AA-02: o modo demo exige flag explícito — definido aqui para o E2E.
    env: {
      VITE_SUPABASE_URL: "",
      VITE_SUPABASE_ANON_KEY: "",
      VITE_DEMO_MODE: "true",
    },
  },
});
