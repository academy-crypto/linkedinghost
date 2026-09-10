import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AiRunSchema,
  AuditEventSchema,
  BillingRequestSchema,
  CalendarEntrySchema,
  ContactSchema,
  ContentGateResultSchema,
  ContentItemSchema,
  ContentVersionSchema,
  CreditTransactionSchema,
  IntegrationConnectionSchema,
  KeywordProfileSchema,
  LeadSchema,
  MaturitySnapshotSchema,
  MediaItemSchema,
  PostEngagementSchema,
  ReferenceDocumentSchema,
  RedactionRuleSchema,
  StoryBankItemSchema,
  StorySuggestionSchema,
  SubscriptionSchema,
  WorkspaceMemberSchema,
  WorkspaceSchema,
} from "@ghost/domain";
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
 * Gate de contrato domínio ↔ migrações (ciclo `SYNC-03`, decisão D-01).
 *
 * ⚠ **Porque é que este ficheiro foi reescrito.** A primeira versão tinha um
 * `CONTRACT` com campos digitados de memória por mim. O mecanismo (ler as
 * migrações) era correcto; a lista de campos não: três campos inventados
 * (`story`, `outcome`, `score`), dois atribuídos à entidade errada
 * (`keywordsUsed`, `offLimitsTopics`) e lacunas verdaderias que a lista nem
 * previa. O teste ficou verde com a lista errada — porque lista e asserção
 * vinham da mesma fonte (a minha cabeça). Anti-padrão tautológico, registado em
 * `docs/issue-tracker.md` (`SYNC-06`).
 *
 * Aqui não há um único nome de campo escrito à mão: os campos vêm de
 * `Schema.shape` dos schemas Zod reais e as colunas vêm de
 * `supabase/migrations/*.sql`. As duas listas "pinadas" abaixo são dívida
 * *derivada* — o teste falha se ela crescer **ou** encolher.
 */

// ---------------------------------------------------------------- schema da BD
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
      const name = m[1];
      const body = m[2];
      if (!name || body === undefined) continue;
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
      const name = m[1];
      const rest = m[2];
      if (!name || rest === undefined) continue;
      for (const c of rest.matchAll(/add column (?:if not exists )?([a-z_][a-z0-9_]*)/g)) {
        if (c[1]) table(name).add(c[1]);
      }
    }
  }
  return cols;
}

const SCHEMA = readSchema();

// ------------------------------------------------------- desembrulhar os Zod
interface ZodNode {
  constructor: { name: string };
  shape?: Record<string, ZodNode>;
  unwrap?: () => ZodNode;
  removeDefault?: () => ZodNode;
  innerType?: () => ZodNode;
}
const node = (s: unknown) => s as ZodNode;

/** `ZodOptional`/`ZodNullable`/`ZodDefault` para fora; `ZodEffects` só ao nível do objecto. */
function unwrap(s: ZodNode, effects: boolean): ZodNode {
  let cur = s;
  for (let i = 0; i < 8; i++) {
    const n = cur?.constructor?.name ?? "";
    if (n === "ZodOptional" || n === "ZodNullable") {
      const u = cur.unwrap?.();
      if (!u) break;
      cur = u;
    } else if (n === "ZodDefault") {
      const u = cur.removeDefault?.();
      if (!u) break;
      cur = u;
    } else if (n === "ZodEffects" && effects) {
      const u = cur.innerType?.();
      if (!u) break;
      cur = u;
    } else break;
  }
  return cur;
}

/**
 * `ContentItemSchema` é um `ZodEffects` (tem refinamento) — `.shape` é `undefined`
 * até chamar `innerType()`. Uma versão anterior deste gate "via" 0 campos dessa
 * entidade e ficava verde. O teste `cada schema produz shape não-vazio` abaixo
 * existe porque foi exactamente assim que esta entidade se escondeu.
 */
function fieldsOf(schema: unknown): [string, string][] {
  const shape = unwrap(node(schema), true).shape;
  if (!shape) return [];
  return Object.entries(shape).map(
    ([field, zod]) => [field, unwrap(zod, false).constructor?.name ?? "?"] as [string, string],
  );
}

const COMPLEX = new Set(["ZodArray", "ZodObject", "ZodRecord", "ZodUnion", "ZodDiscriminatedUnion"]);

/** Entidades com schema no domínio e tabela na BD. */
const CONTRACT: Record<string, { table: string; schema: unknown }> = {
  workspace: { table: "workspaces", schema: WorkspaceSchema },
  story_bank_item: { table: "story_bank_items", schema: StoryBankItemSchema },
  story_suggestion: { table: "story_suggestions", schema: StorySuggestionSchema },
  redaction_rule: { table: "redaction_rules", schema: RedactionRuleSchema },
  keyword_profile: { table: "keyword_profiles", schema: KeywordProfileSchema },
  content_item: { table: "content_items", schema: ContentItemSchema },
  content_version: { table: "content_versions", schema: ContentVersionSchema },
  content_gate_result: { table: "content_gate_results", schema: ContentGateResultSchema },
  calendar_entry: { table: "calendar_entries", schema: CalendarEntrySchema },
  maturity_snapshot: { table: "maturity_snapshots", schema: MaturitySnapshotSchema },
  contact: { table: "contacts", schema: ContactSchema },
  lead: { table: "leads", schema: LeadSchema },
  ai_run: { table: "ai_runs", schema: AiRunSchema },
  integration_connection: {
    table: "integration_connections",
    schema: IntegrationConnectionSchema,
  },
  subscription: { table: "subscriptions", schema: SubscriptionSchema },
  billing_request: { table: "billing_requests", schema: BillingRequestSchema },
  media_item: { table: "media_items", schema: MediaItemSchema },
  audit_event: { table: "audit_events", schema: AuditEventSchema },
};

/**
 * Dívida de colunas, DERIVADA a 2026-09-10 (não digitada). 177 campos escalares
 * e 15 compostos têm coluna; estes 3 não têm coluna nem `<col>_json`:
 * - `maturity_snapshot.maturityVersion` → geraria `maturity_version`, inexistente
 *   (`maturity_snapshots` tem `checks_json`, `level`, `computed_at`, …);
 * - `workspace.voice` (`ZodObject`, o `VoiceConfig` inteiro) → a tabela
 *   `workspaces` tem 8 colunas e nenhuma de voz. Editar voz no onboarding e fazer
 *   refresh com cloud-first perde a configuração: é a classe do campo fantasma
 *   `DATA-01`, agora ao nível da app toda;
 * - `content_item.structure` (`ZodObject`) → existe em `content_versions.structure`
 *   (a versão tem), não no item. O mapa correcto é *vir da versão corrente* (join),
 *   não criar coluna no item.
 */
const GAP_COLUNA = [
  "content_item.structure",
  "maturity_snapshot.maturityVersion",
  "workspace.voice",
];

/**
 * Entidades com schema **e** tabela mas sem entrada em `ENTITY_TABLES` → o
 * `SyncEngine` não as sabe enfileirar e o pull não as sabe nomear. Não é dívida
 * de schema: é o mapa do `@ghost/sync` estar incompleto.
 */
const FORA_DO_MAPA: Record<string, string> = {
  workspace_members: "WorkspaceMemberSchema",
  reference_documents: "ReferenceDocumentSchema",
  post_engagements: "PostEngagementSchema",
  credit_transactions: "CreditTransactionSchema",
};

function computeGaps(): string[] {
  const gaps: string[] = [];
  for (const [entity, { table, schema }] of Object.entries(CONTRACT)) {
    const real = SCHEMA.get(table);
    if (!real) throw new Error(`tabela ${table} não encontrada nas migrações`);
    for (const [field, kind] of fieldsOf(schema)) {
      const col = columnFor(field);
      const tem = COMPLEX.has(kind) ? real.has(col) || real.has(`${col}_json`) : real.has(col);
      if (!tem) gaps.push(`${entity}.${field}`);
    }
  }
  return gaps.sort();
}

describe("contrato derivado dos schemas Zod", () => {
  it("nenhum schema se esconde como shape vazio (o caso do ZodEffects)", () => {
    for (const [entity, { schema }] of Object.entries(CONTRACT)) {
      const campos = fieldsOf(schema);
      expect(campos.length, `${entity} sem campos derivados — schema desembrulhado a meio`).toBeGreaterThan(
        3,
      );
    }
  });

  it("a dívida de colunas é exactamente a derivada — nem cresce nem encolhe calada", () => {
    expect(computeGaps()).toEqual(GAP_COLUNA);
  });

  it("as 4 entidades com tabela e schema continuam fora do mapa do sync", () => {
    const tabelasMapeadas = new Set(Object.values(ENTITY_TABLES));
    for (const table of Object.keys(FORA_DO_MAPA)) {
      expect(tabelasMapeadas.has(table), `${table} entrou no mapa: actualiza o registo`).toBe(false);
    }
  });

  it("lê o schema real das migrações (sanidade do parser)", () => {
    expect(SCHEMA.get("contacts")?.has("last_dm_at")).toBe(true);
    expect(SCHEMA.get("maturity_snapshots")?.has("self_reported_ssi")).toBe(true);
    expect(SCHEMA.get("story_bank_items")?.has("fact")).toBe(true);
    expect(SCHEMA.get("content_versions")?.has("version_number")).toBe(true);
    expect(SCHEMA.get("workspaces")?.has("voice")).toBe(false);
  });
});

describe("mapeamento bidireccional", () => {
  it("cada override existe na BD e o nome genérico NÃO existiria", () => {
    const entradas = Object.entries(COLUMN_OVERRIDES);
    expect(entradas.length).toBeGreaterThan(0);
    for (const [field, column] of entradas) {
      expect(camelToSnake(field), `override inútil: ${field}`).not.toBe(column);
      const emAlgumaTabela = [...SCHEMA.values()].some((s) => s.has(column));
      expect(emAlgumaTabela, `coluna ${column} não existe em nenhuma tabela`).toBe(true);
    }
  });

  it("overrides cobrem os campos onde o nome genérico diverge do schema", () => {
    expect(columnFor("lastDMAt")).toBe("last_dm_at");
    expect(columnFor("selfReportedSSI")).toBe("self_reported_ssi");
    expect(SCHEMA.get("contacts")?.has(camelToSnake("lastDMAt"))).toBe(false);
    expect(SCHEMA.get("maturity_snapshots")?.has(camelToSnake("selfReportedSSI"))).toBe(false);
  });

  it("round-trip de todos os campos do contrato que têm coluna", () => {
    for (const [entity, { table, schema }] of Object.entries(CONTRACT)) {
      const real = SCHEMA.get(table)!;
      const payload: Record<string, unknown> = {};
      for (const [field, kind] of fieldsOf(schema)) {
        const col = columnFor(field);
        const tem = COMPLEX.has(kind) ? real.has(col) || real.has(`${col}_json`) : real.has(col);
        if (tem) payload[field] = `v_${field}`;
      }
      expect(fromDbRow(toDbRow(payload)), `round-trip de ${entity}`).toEqual(payload);
    }
  });

  it("inverso do genérico é estável para todos os campos dos schemas", () => {
    for (const { schema } of Object.values(CONTRACT)) {
      for (const [field] of fieldsOf(schema)) {
        expect(fieldForColumn(camelToSnake(field))).toBe(field);
      }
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
    expect(Object.keys(row).sort()).toEqual([
      "id",
      "last_dm_at",
      "linkedin_ssi_relevance",
      "name",
      "workspace_id",
    ]);
    for (const key of Object.keys(row)) {
      expect(SCHEMA.get("contacts")?.has(key), `coluna inventada: ${key}`).toBe(true);
    }
  });

  it("lê uma linha de maturity_snapshot devolvida pelo PostgREST", () => {
    const entity = fromDbRow({
      id: "m1",
      workspace_id: "w1",
      level: "praticante",
      checks_json: [],
      self_reported_ssi: 42,
      self_nomination_submitted: false,
      computed_at: "2026-09-01T00:00:00.000Z",
    });
    expect(entity.selfReportedSSI).toBe(42);
    expect(entity.checksJson).toEqual([]);
    expect(entity.computedAt).toBe("2026-09-01T00:00:00.000Z");
    expect(entity.lastDMAt).toBeUndefined();
  });
});
