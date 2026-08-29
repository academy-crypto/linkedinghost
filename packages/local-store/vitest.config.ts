import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["test/**/*.test.ts"],
    // O SQLite local escreve ficheiros temporários; usar diretórios únicos por teste.
    fileParallelism: false,
  },
});
