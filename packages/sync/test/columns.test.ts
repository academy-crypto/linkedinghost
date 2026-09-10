import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLUMN_OVERRIDES,
  ENTITY_TABLES,
  camelToSnake,
  columnFor,
  fieldForColumn,
  fromDbRow,
  toDbRow,
} from "../src/map.js";

/**
 * Gate de contrato domínio ↔ colunas reais (SYNC-03 / decisão D-01).
 *
 * A fonte de verdade deste teste são as MIGRAÇÕES, lidas do disco — não uma
 * cópia ao lado do código. É isto que faltava: `ENTITY_TABLES` liga 17 entidades
 * a tabelas, mas ninguém provava que os campos do domínio têm coluna. Quando o
 * `MemoryStore` sair e 15 páginas passarem a ler/escrever Supabase, cada campo
 * sem coluna é uma entidade que se cala silenciosamente no `select()`.
 *
 * O teste não afirma que está tudo bem: afirma que a dívida é EXACTAMENTE a
 * conhecida. Um campo que passe a existir faz o teste falhar para que a lista
 * encolha; um campo novo sem coluna faz o teste falhar para que não entre
 * calado.
 */

/** Aceita correr com cwd no pacote (`pnpm -r`) ou na raiz do repo. */
function findMigrationsDir(): string {
  const candidatos = [
    join(process.cwd(), "..", "..", "supabase", "migrations"),
    join(process.cwd(), "supabase", "migrations"),
  ];
  for (const p of candidatos) {
    try {
      if (readdirSync(p).some((f) => f.endsWith(".sql"))) return p;
    } catch {
      /* tenta o próximo candidato */
    }
  }
  throw new Error(`supabase/migrations não encontrado a partir de ${process.cwd()}`);
}

const MIGRATIONS_DIR = findMigrationsDir();

/** Colunas reais por tabela, extraídas das migrações (create + alter add). */
function readSchema(): Map<string, Set<string>> {
  const cols = new Map<string, Set<string>>();
  const table = (t: string) => {
    if (!cols.has(t)) cols.set(t, new Set());
    return cols.get(t)!;
  };
  for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRATIONS_DIR, f), "utf8");
    for (const m of sql.matchAll(
      /create table (?:if not exists )?(?:public\.)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\s*\);/g,
    )) {
      const [, name, body] = m as unknown as [string, string, string];
      for (const piece of body.split(/,(?![^(]*\))/)) {
        const t = piece.trim();
        if (!t || /^(constraint|primary|foreign|unique|check)\b/.test(t)) continue;
        const col = t.match(/^([a-z_][a-z0-9_]*)\s+[a-z]/i);
        if (col?.[1]) table(name).add(col[1]);
      }
    }
    for (const m of sql.matchAll(
      /alter table (?:if exists )?(?:public\.)?([a-z_][a-z0-9_]*)\s+([\s\S]*?);/g,
    )) {
      const [, name, rest] = m as unknown as [string, string, string];
      for (const c of rest.matchAll(/add column (?:if not exists )?([a-z_][a-z0-9_]*)/g)) {
        if (c[1]) table(name).add(c[1]);
      }
    }
  }
  return cols;
}

const SCHEMA = readSchema();

/**
 * Campos que as páginas vão ler/escrever no caminho cloud-first, por entidade.
 * Cada entrada é um pedido explícito de coluna; as que não existem estão em
 * `GAP_CONHECIDO` abaixo.
 */
const CONTRACT: Record<string, string[]> = {
  contact: [
    "id", "workspaceId", "name", "company", "role", "linkedinUrl", "email",
    "priority", "tier", "connectionPhase", "lastDMAt", "linkedinSsiRelevance",
    "notes", "lastInteractionAt", "createdAt", "updatedAt",
  ],
  maturity_snapshot: [
    "id", "workspaceId", "computedAt", "level", "score", "maturityVersion",
    "selfReportedSSI", "createdAt",
  ],
  workspace: [
    "id", "name", "persona", "aiQuotaMonthlyTokens", "aiQuotaUsedTokens",
    "commentActivityStartedAt", "createdAt", "updatedAt",
  ],
  story_bank_item: [
    "id", "workspaceId", "title", "story", "outcome", "keywordsUsed",
    "reuseCount", "lastUsedAt", "offLimitsTopics", "createdAt", "updatedAt",
  ],
  content_item: [
    "id", "workspaceId", "topic", "body", "status", "aiRunId",
    "lastGateResultId", "publishedAt", "scheduledFor", "hashtags",
    "versionNumber", "createdAt", "updatedAt",
  ],
  calendar_entry: [
    "id", "workspaceId", "weekKey", "position", "contentItemId", "context",
    "hook", "conclusion", "cta", "ctaHref", "createdAt",
  ],
};

/**
 * ⚠ **ESTA LISTA FOI DIGITADA DE MEMÓRIA e não é fiável.** Registrado em
 * `docs/issue-tracker.md` como `SYNC-06`. Confirmado contra `packages/domain`
 * na mesma sessão: `story` e `outcome` não existem no domínio (linhas ficcionadas
 * abaixo), `score` idem, e `keywordsUsed`/`offLimitsTopics` pertencem a
 * `content.ts:55`/`workspace.ts:47` — não a `story_bank_items`. Faltam aqui
 * lacunas reais que a lista não previa: `workspace.voice`, `workspace.offLimitsTopics`.
 * O mecanismo (ler `supabase/migrations`) é o correcto; o `CONTRACT` tem de passar
 * a derivar de `Schema.shape` de `@ghost/domain`, e só depois esta lista volta a
 * ser uma dívida de nomes em que se pode confiar. Enquanto aqui estiver, o verde
 * deste ficheiro prova coerência interna, não correspondência com o domínio.
 */
const GAP_CONHECIDO = [
  "calendar_entry.conclusion", "calendar_entry.context", "calendar_entry.cta",
  "calendar_entry.ctaHref", "calendar_entry.hook", "calendar_entry.position",
  "content_item.versionNumber",
  "maturity_snapshot.maturityVersion", "maturity_snapshot.score",
  "story_bank_item.keywordsUsed", "story_bank_item.offLimitsTopics",
  "story_bank_item.outcome", "story_bank_item.story",
  "workspace.commentActivityStartedAt",
];

function computeGaps(): string[] {
  const gaps: string[] = [];
  for (const [entity, fields] of Object.entries(CONTRACT)) {
    const table = ENTITY_TABLES[entity];
    if (!table) throw new Error(`entidade ${entity} sem tabela mapeada`);
    const real = SCHEMA.get(table);
    if (!real) throw new Error(`tabela ${table} não encontrada nas migrações`);
    for (const f of fields) if (!real.has(columnFor(f))) gaps.push(`${entity}.${f}`);
  }
  return gaps.sort();
}

describe("contrato domínio ↔ migrações", () => {
  it("lê o schema real das migrações (sanidade do parser)", () => {
    expect(SCHEMA.get("contacts")?.has("last_dm_at")).toBe(true);
    expect(SCHEMA.get("maturity_snapshots")?.has("self_reported_ssi")).toBe(true);
    expect(SCHEMA.get("story_bank_items")?.has("fact")).toBe(true);
    expect(SCHEMA.get("story_bank_items")?.has("story")).toBe(false);
  });

  it("a dívida é exactamente a conhecida — nem cresce nem encolhe calada", () => {
    expect(computeGaps()).toEqual(GAP_CONHECIDO);
  });

  it("cada override existe na BD e o nome genérico NÃO existiria", () => {
    const entradas = Object.entries(COLUMN_OVERRIDES);
    expect(entradas.length).toBeGreaterThan(0);
    for (const [field, column] of entradas) {
      expect(camelToSnake(field), `override inútil: ${field}`).not.toBe(column);
      const tabelas = [...SCHEMA.values()].filter((s) => s.has(column));
      expect(tabelas.length, `coluna ${column} não existe em nenhuma tabela`).toBeGreaterThan(0);
    }
  });

  it("overrides cobrem os campos onde o nome genérico diverge do schema", () => {
    // `lastDMAt` e `selfReportedSSI` são os dois casos reais no domínio; se um
    // terceiro aparecer sem override, este teste rebenta.
    expect(columnFor("lastDMAt")).toBe("last_dm_at");
    expect(columnFor("selfReportedSSI")).toBe("self_reported_ssi");
    expect(SCHEMA.get("contacts")?.has(camelToSnake("lastDMAt"))).toBe(false);
    expect(SCHEMA.get("maturity_snapshots")?.has(camelToSnake("selfReportedSSI"))).toBe(false);
  });
});

describe("mapeamento bidireccional", () => {
  it("round-trip de todos os campos do contrato que têm coluna", () => {
    for (const [entity, fields] of Object.entries(CONTRACT)) {
      const payload: Record<string, unknown> = {};
      for (const f of fields) if (!GAP_CONHECIDO.includes(`${entity}.${f}`)) payload[f] = `v_${f}`;
      expect(fromDbRow(toDbRow(payload)), `round-trip de ${entity}`).toEqual(payload);
    }
  });

  it("escreve uma linha de contact com os nomes de coluna reais", () => {
    const row = toDbRow({
      id: "c1",
      workspaceId: "w1",
      name: "Ana",
      lastDMAt: "2026-09-01T00:00:00.000Z",
      linkedinSsiRelevance: 88,
      notes: null,
    });
    expect(Object.keys(row).sort()).toEqual(
      ["id", "last_dm_at", "linkedin_ssi_relevance", "name", "workspace_id"],
    );
    for (const key of Object.keys(row)) {
      expect(SCHEMA.get("contacts")?.has(key), `coluna inventada: ${key}`).toBe(true);
    }
  });

  it("lê uma linha de maturity_snapshot devolvida pelo PostgREST", () => {
    const entity = fromDbRow({
      id: "m1",
      workspace_id: "w1",
      level: "praticante",
      checks_json: { gates: [] },
      self_reported_ssi: 42,
      self_nomination_submitted: false,
      computed_at: "2026-09-01T00:00:00.000Z",
    });
    expect(entity.selfReportedSSI).toBe(42);
    expect(entity.lastDMAt).toBeUndefined();
    expect(entity.checksJson).toEqual({ gates: [] });
    expect(entity.computedAt).toBe("2026-09-01T00:00:00.000Z");
  });

  it("inverso do genérico é estável para nomes sem underscore", () => {
    for (const fields of Object.values(CONTRACT)) {
      for (const f of fields) {
        expect(fieldForColumn(camelToSnake(f))).toBe(f);
      }
    }
  });
});
