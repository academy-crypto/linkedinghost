import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Vite para o frontend web da app desktop (o Tauri carrega esta build).
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  envDir: mode === "test" ? "./src/testing" : "../../", // .env na raiz do monorepo (isolado em vitest)
  define: process.env.VITE_DEMO_MODE === "true" ? {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(""),
    "import.meta.env.VITE_DEMO_MODE": JSON.stringify("true"),
  } : {},
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/*.tmp*", "**/*.tmpdir/**", "**/.tmp/**"],
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    testTimeout: 15000,
  },
}));