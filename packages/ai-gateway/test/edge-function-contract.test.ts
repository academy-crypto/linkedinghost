import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AiOperationSchema, type AiOperation } from "@ghost/domain";
import { buildMessages, listPromptVersions, promptFor } from "../src/prompts.js";
import { normalizeAuthorUrn, createPost } from "@ghost/linkedin";

// Contrato Fase 7 (P2) — Fonte única de verdade servidor/pacotes.
//
// As Edge Functions Supabase (Deno) importam a lógica real via pacotes JSR
// (@ghost/ai-gateway e @ghost/linkedin), eliminando duplicações paralelas,
// códigos mortos (OPERATION_PROMPT_VERSIONS) e divergências de prompts.

const AI_GATEWAY_FUNCTION_PATH = fileURLToPath(
  new URL("../../../supabase/functions/ai-gateway/index.ts", import.meta.url),
);

const LINKEDIN_PUBLISH_FUNCTION_PATH = fileURLToPath(
  new URL("../../../supabase/functions/linkedin-publish/index.ts", import.meta.url),
);

const AI_GATEWAY_JSR_PATH = fileURLToPath(
  new URL("../jsr.json", import.meta.url),
);

const LINKEDIN_JSR_PATH = fileURLToPath(
  new URL("../../linkedin/jsr.json", import.meta.url),
);

const EXPECTED_OPERATIONS: readonly AiOperation[] = AiOperationSchema.options;

function readAiGatewaySource(): string {
  return readFileSync(AI_GATEWAY_FUNCTION_PATH, "utf-8");
}

function readLinkedinPublishSource(): string {
  return readFileSync(LINKEDIN_PUBLISH_FUNCTION_PATH, "utf-8");
}

describe("contrato Edge Function ↔ pacotes do monorepo (Fase 7 / P2)", () => {
  describe("ai-gateway Edge Function", () => {
    it("importa buildMessages de @ghost/ai-gateway (via JSR ou path Deno)", () => {
      const source = readAiGatewaySource();
      expect(source).toMatch(/import\s*\{[^}]*buildMessages[^}]*\}\s*from\s*["'](?:(?:jsr:)?@ghost\/ai-gateway|.*packages\/ai-gateway\/src\/index\.deno\.ts)["']/);
    });

    it("eliminou OPERATION_PROMPT_VERSIONS (código morto removido)", () => {
      const source = readAiGatewaySource();
      expect(source).not.toMatch(/const OPERATION_PROMPT_VERSIONS/);
    });

    it("eliminou a divergência intencional e o SYSTEM_PROMPT genérico", () => {
      const source = readAiGatewaySource();
      expect(source).not.toMatch(/Divergência intencional/);
      expect(source).not.toMatch(/const SYSTEM_PROMPT =/);
    });

    it("usa buildMessages do pacote para montar as mensagens de cada operação", () => {
      const source = readAiGatewaySource();
      expect(source).toMatch(/buildMessages\(body\.operation/);
    });

    it("o código real do pacote cobre 100% das operações de AiOperationSchema com system e user versionados", () => {
      const versions = listPromptVersions();
      const coveredOps = Object.keys(versions).sort();
      expect(coveredOps).toEqual([...EXPECTED_OPERATIONS].sort());

      for (const op of EXPECTED_OPERATIONS) {
        const template = promptFor(op);
        expect(template.system.trim().length, `prompt de sistema para ${op}`).toBeGreaterThan(10);
        const msg = buildMessages(op, { topic: "test", story: "test", contact: "test" });
        expect(msg.system).toBe(template.system);
        expect(msg.user.length, `prompt de user para ${op}`).toBeGreaterThan(0);
        expect(msg.version).toBe(template.version);
      }
    });

    it("maturity_coaching tem versão 1.1.0 no código real", () => {
      expect(listPromptVersions().maturity_coaching).toBe("1.1.0");
      const msg = buildMessages("maturity_coaching", { level: "1" });
      expect(msg.version).toBe("1.1.0");
    });
  });

  describe("linkedin-publish Edge Function", () => {
    it("importa createPost e normalizeAuthorUrn de @ghost/linkedin (via JSR ou path Deno)", () => {
      const source = readLinkedinPublishSource();
      const linkedinImport = /import\s*\{[^}]*createPost[^}]*\}\s*from\s*["'](?:jsr:)?@ghost\/linkedin|packages\/linkedin\/src\/index\.deno\.ts["']/;
      const normalizeImport = /import\s*\{[^}]*normalizeAuthorUrn[^}]*\}\s*from\s*["'](?:jsr:)?@ghost\/linkedin|packages\/linkedin\/src\/index\.deno\.ts["']/;
      expect(source).toMatch(linkedinImport);
      expect(source).toMatch(normalizeImport);
    });

    it("não reimplementa normalizeAuthorUrn localmente", () => {
      const source = readLinkedinPublishSource();
      expect(source).not.toMatch(/function normalizeAuthorUrn\s*\(/);
    });

    it("não reimplementa fetch manual de POSTS_URL / ME_URL nem payload clonado", () => {
      const source = readLinkedinPublishSource();
      expect(source).not.toMatch(/const POSTS_URL =/);
      expect(source).not.toMatch(/const ME_URL =/);
      expect(source).toMatch(/await createPost\(/);
    });

    it("o código real de @ghost/linkedin normaliza authorUrn com e sem prefixo", () => {
      expect(normalizeAuthorUrn("12345")).toBe("urn:li:person:12345");
      expect(normalizeAuthorUrn("urn:li:person:12345")).toBe("urn:li:person:12345");
      expect(normalizeAuthorUrn("urn:li:person:urn:li:person:12345")).toBe("urn:li:person:12345");
    });

    it("o código real de @ghost/linkedin exige confirmação explícita no createPost", async () => {
      await expect(
        createPost({ accessToken: "fake" }, { text: "ola", authorUrn: "123", confirmed: false }),
      ).rejects.toThrow(/confirmação explícita/);
    });
  });

  describe("manifestos JSR dos pacotes", () => {
    it("packages/ai-gateway tem jsr.json válido", () => {
      expect(existsSync(AI_GATEWAY_JSR_PATH)).toBe(true);
      const manifest = JSON.parse(readFileSync(AI_GATEWAY_JSR_PATH, "utf-8"));
      expect(manifest.name).toBe("@ghost/ai-gateway");
      expect(manifest.exports).toBe("./src/index.ts");
    });

    it("packages/linkedin tem jsr.json válido", () => {
      expect(existsSync(LINKEDIN_JSR_PATH)).toBe(true);
      const manifest = JSON.parse(readFileSync(LINKEDIN_JSR_PATH, "utf-8"));
      expect(manifest.name).toBe("@ghost/linkedin");
      expect(manifest.exports).toBe("./src/index.ts");
    });
  });

  describe("Fase 1 (v2) — CHECK constraint de ai_runs e ordem de persistência", () => {
    it("todas as 14 operações do domínio estão cobertas no CHECK constraint mais recente", async () => {
      const { readdirSync } = await import("node:fs");
      const migrationsDir = fileURLToPath(new URL("../../../supabase/migrations", import.meta.url));
      const files = readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort();

      // Encontrar a última migração que define ai_runs_operation_check
      let latestConstraintSql = "";
      for (const file of files) {
        const sql = readFileSync(fileURLToPath(new URL(`../../../supabase/migrations/${file}`, import.meta.url)), "utf-8");
        if (sql.includes("ai_runs_operation_check")) {
          latestConstraintSql = sql;
        }
      }

      expect(latestConstraintSql, "Deve existir migração definindo ai_runs_operation_check").toBeTruthy();

      // Extrai operações da constraint mais recente
      const match = latestConstraintSql.match(/check\s*\(\s*operation\s+in\s*\(([\s\S]*?)\)\s*\)/i);
      expect(match, "Constraint check(operation in (...)) deve existir").not.toBeNull();
      const operationsInCheck = (match![1] ?? "")
        .split(",")
        .map((op) => op.replace(/['"\s]/g, ""))
        .filter(Boolean);

      for (const op of EXPECTED_OPERATIONS) {
        expect(
          operationsInCheck,
          `Operação "${op}" de AiOperationSchema deve estar no CHECK constraint de ai_runs`,
        ).toContain(op);
      }
    });

    it("ai-gateway inicia o AiRun com status 'running' antes de contactar o provedor LLM", () => {
      const source = readAiGatewaySource();
      const insertIndex = source.indexOf('.from("ai_runs").insert(');
      const providerIndex = source.indexOf("callProvider(");

      expect(insertIndex, "ai-gateway deve fazer insert em ai_runs").toBeGreaterThan(-1);
      expect(providerIndex, "ai-gateway deve chamar callProvider").toBeGreaterThan(-1);
      expect(insertIndex, "insert inicial de ai_runs deve ocorrer ANTES de callProvider").toBeLessThan(providerIndex);
      expect(source).toMatch(/status:\s*["']running["']/);
      expect(source).toMatch(/\.from\(["']ai_runs["']\)\s*\.update\(\s*\{\s*status:\s*["']succeeded["']/);
      expect(source).toMatch(/\.from\(["']ai_runs["']\)\s*\.update\(\s*\{\s*status:\s*["']failed["']/);
    });
  });
});

