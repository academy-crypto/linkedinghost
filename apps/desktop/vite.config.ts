import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Vite para o frontend web da app desktop (o Tauri carrega esta build).
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  envDir: "../../", // .env na raiz do monorepo
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      // Ignora ficheiros temporários (ex.: .maturityCoach.ts.<pid>.tmpdir/*.tmp)
      // que outros processos (editor/ferramentas) criam em src — vigiá-los
      // causa EBUSY no Windows e derruba o dev server.
      ignored: ["**/*.tmp", "**/*.tmpdir/**", "**/.*.tmpdir*/**", "**/~*"],
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});