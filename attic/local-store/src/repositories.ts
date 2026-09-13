import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  BillingRequest,
  CalendarEntry,
  Contact,
  ContentItem,
  ContentStatus,
  KeywordProfile,
  Lead,
  MediaItem,
  PersonaType,
  PostEngagement,
  RedactionRule,
  StoryBankItem,
  StoryCategory,
  VoiceConfig,
  Workspace,
  ContentGateResult,
} from "@ghost/domain";
import {
  BillingRequestSchema,
  ContentItemSchema,
  ContentGateResultSchema,
  DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
  KeywordProfileSchema,
  LeadSchema,
  MediaItemSchema,
  PERSONA_PRESETS,
  PostEngagementSchema,
  RedactionRuleSchema,
  StoryBankItemSchema,
  WorkspaceSchema,
} from "@ghost/domain";
import { decryptString, encryptString, isEncrypted } from "./crypto.js";
import type { Outbox } from "./outbox.js";

/** Cifra uma string (campos vazios ficam vazios). */
function enc(key: CryptoKey, value: string): Promise<string> {
  return value === "" ? Promise.resolve("") : encryptString(key, value);
}

/** Descifra uma string (suporta plaintext legado apenas para leitura). */
function dec(key: CryptoKey, value: string): Promise<string> {
  if (value === "") return Promise.resolve("");
  return isEncrypted(value) ? decryptString(key, value) : Promise.resolve(value);
}

interface DbRow {
  [column: string]: unknown;
}

function rowGet(row: DbRow, col: string): string {
  const v = row[col];
  return v === null || v === undefined ? "" : String(v);
}

function rowBool(row: DbRow, col: string): boolean {
  const v = row[col];
  return v === 1 || v === true || v === "1";
}

// ------------------------------------------------------------
// Workspace
// ------------------------------------------------------------
export class WorkspaceRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
  ) {}

  async create(input: {
    name: string;
    persona: PersonaType;
    voice?: Partial<VoiceConfig>;
  }): Promise<Workspace> {
    const preset = PERSONA_PRESETS[input.persona];
    const now = new Date().toISOString();
    const workspace: Workspace = {
      id: randomUUID(),
      name: input.name,
      persona: input.persona,
      voice: { ...preset.voice, ...input.voice },
      aiQuotaMonthlyTokens: DEFAULT_AI_QUOTA_MONTHLY_TOKENS,
      aiQuotaUsedTokens: 0,
      createdAt: now,
      updatedAt: now,
    };
    WorkspaceSchema.parse(workspace);
    this.db
      .prepare(
        `INSERT INTO workspaces (id, name, persona, voice_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        workspace.id,
        await enc(this.key, workspace.name),
        workspace.persona,
        JSON.stringify(workspace.voice),
        workspace.createdAt,
        workspace.updatedAt,
      );
    return workspace;
  }

  async get(id: string): Promise<Workspace | null> {
    const row = this.db.prepare(`SELECT * FROM workspaces WHERE id = ?`).get(id) as
      | DbRow
      | undefined;
    if (!row) return null;
    return {
      id: rowGet(row, "id"),
      name: await dec(this.key, rowGet(row, "name")),
      persona: rowGet(row, "persona") as PersonaType,
      voice: JSON.parse(rowGet(row, "voice_json")) as VoiceConfig,
      aiQuotaMonthlyTokens: Number(row["ai_quota_monthly_tokens"] ?? 0),
      aiQuotaUsedTokens: Number(row["ai_quota_used_tokens"] ?? 0),
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }

  async list(): Promise<Workspace[]> {
    const rows = this.db.prepare(`SELECT * FROM workspaces ORDER BY created_at`).all() as DbRow[];
    const out: Workspace[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        name: await dec(this.key, rowGet(r, "name")),
        persona: rowGet(r, "persona") as PersonaType,
        voice: JSON.parse(rowGet(r, "voice_json")) as VoiceConfig,
        aiQuotaMonthlyTokens: Number(r["ai_quota_monthly_tokens"] ?? 0),
        aiQuotaUsedTokens: Number(r["ai_quota_used_tokens"] ?? 0),
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }
}

// ------------------------------------------------------------
// Story bank
// ------------------------------------------------------------
export class StoryRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
    private outbox: Outbox,
  ) {}

  async create(
    input: Omit<
      StoryBankItem,
      "id" | "reuseCount" | "lastUsedAt" | "createdAt" | "updatedAt" | "sensitive"
    > & {
      id?: string;
      sensitive?: boolean;
    },
  ): Promise<StoryBankItem> {
    const now = new Date().toISOString();
    const item: StoryBankItem = {
      id: input.id ?? randomUUID(),
      workspaceId: input.workspaceId,
      title: input.title,
      context: input.context,
      fact: input.fact,
      number: input.number,
      categories: input.categories,
      reuseCount: 0,
      lastUsedAt: null,
      sensitive: input.sensitive ?? false,
      createdAt: now,
      updatedAt: now,
    };
    StoryBankItemSchema.parse(item);
    this.db
      .prepare(
        `INSERT INTO story_bank_items
         (id, workspace_id, title, context, fact, number, categories_json, reuse_count, last_used_at, sensitive, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.workspaceId,
        await enc(this.key, item.title),
        await enc(this.key, item.context),
        await enc(this.key, item.fact),
        item.number ? await enc(this.key, item.number) : null,
        JSON.stringify(item.categories),
        item.sensitive ? 1 : 0,
        item.createdAt,
        item.updatedAt,
      );
    await this.outbox.enqueue("insert", "story_bank_item", item.id, { id: item.id });
    return item;
  }

  async get(id: string): Promise<StoryBankItem | null> {
    const row = this.db.prepare(`SELECT * FROM story_bank_items WHERE id = ?`).get(id) as
      | DbRow
      | undefined;
    if (!row) return null;
    return this.rowToItem(row);
  }

  async listByWorkspace(workspaceId: string): Promise<StoryBankItem[]> {
    const rows = this.db
      .prepare(`SELECT * FROM story_bank_items WHERE workspace_id = ? ORDER BY created_at DESC`)
      .all(workspaceId) as DbRow[];
    const out: StoryBankItem[] = [];
    for (const r of rows) out.push(await this.rowToItem(r));
    return out;
  }

  /** RF-06: regista o uso de uma história (contador + data) e envia para a fila. */
  async registerUse(id: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE story_bank_items SET reuse_count = reuse_count + 1, last_used_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(now, now, id);
    await this.outbox.enqueue("update", "story_bank_item", id, { id, action: "register_use" });
  }

  /**
   * Jornada 4: sugere a história menos usada primeiro, com guarda de
   * idempotência persistida — "história já sugerida hoje" (PLR secção 4).
   * Devolve null se já foi sugerida para o idempotencyKey (ex.: dia).
   */
  async suggestLeastUsed(workspaceId: string, idempotencyKey: string): Promise<StoryBankItem | null> {
    const already = this.db
      .prepare(`SELECT id FROM story_suggestions WHERE workspace_id = ? AND idempotency_key = ?`)
      .get(workspaceId, idempotencyKey);
    if (already) return null;

    const row = this.db
      .prepare(
        `SELECT * FROM story_bank_items
         WHERE workspace_id = ?
         ORDER BY reuse_count ASC, last_used_at ASC NULLS FIRST, created_at ASC
         LIMIT 1`,
      )
      .get(workspaceId) as DbRow | undefined;
    if (!row) return null;

    const item = await this.rowToItem(row);
    this.db
      .prepare(
        `INSERT INTO story_suggestions (id, workspace_id, story_bank_item_id, idempotency_key, suggested_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), workspaceId, item.id, idempotencyKey, new Date().toISOString());
    return item;
  }

  private async rowToItem(row: DbRow): Promise<StoryBankItem> {
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      title: await dec(this.key, rowGet(row, "title")),
      context: await dec(this.key, rowGet(row, "context")),
      fact: await dec(this.key, rowGet(row, "fact")),
      number: row["number"] ? await dec(this.key, rowGet(row, "number")) : undefined,
      categories: JSON.parse(rowGet(row, "categories_json")) as StoryCategory[],
      reuseCount: Number(row["reuse_count"] ?? 0),
      lastUsedAt: row["last_used_at"] ? String(row["last_used_at"]) : null,
      sensitive: rowBool(row, "sensitive"),
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }
}

// ------------------------------------------------------------
// Redaction rules
// ------------------------------------------------------------
export class RedactionRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
  ) {}

  async create(input: { workspaceId: string; forbiddenTerm: string; substituteTerm: string }): Promise<RedactionRule> {
    const now = new Date().toISOString();
    const rule: RedactionRule = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      forbiddenTerm: input.forbiddenTerm,
      substituteTerm: input.substituteTerm,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    RedactionRuleSchema.parse(rule);
    this.db
      .prepare(
        `INSERT INTO redaction_rules (id, workspace_id, forbidden_term, substitute_term, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        rule.id,
        rule.workspaceId,
        await enc(this.key, rule.forbiddenTerm),
        await enc(this.key, rule.substituteTerm),
        rule.createdAt,
        rule.updatedAt,
      );
    return rule;
  }

  async listActive(workspaceId: string): Promise<RedactionRule[]> {
    const rows = this.db
      .prepare(`SELECT * FROM redaction_rules WHERE workspace_id = ? AND is_active = 1`)
      .all(workspaceId) as DbRow[];
    const out: RedactionRule[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        workspaceId: rowGet(r, "workspace_id"),
        forbiddenTerm: await dec(this.key, rowGet(r, "forbidden_term")),
        substituteTerm: await dec(this.key, rowGet(r, "substitute_term")),
        isActive: rowBool(r, "is_active"),
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }
}

// ------------------------------------------------------------
// Keyword profiles
// ------------------------------------------------------------
export class KeywordRepository {
  constructor(private db: DatabaseSync) {}

  create(input: { workspaceId: string; priorityKeywords: string[]; differentiationKeywords: string[]; preset?: string | null }): KeywordProfile {
    const now = new Date().toISOString();
    const profile: KeywordProfile = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      priorityKeywords: input.priorityKeywords,
      differentiationKeywords: input.differentiationKeywords,
      preset: input.preset ?? null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    KeywordProfileSchema.parse(profile);
    this.db
      .prepare(
        `INSERT INTO keyword_profiles (id, workspace_id, priority_json, differentiation_json, preset, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        profile.id,
        profile.workspaceId,
        JSON.stringify(profile.priorityKeywords),
        JSON.stringify(profile.differentiationKeywords),
        profile.preset,
        profile.createdAt,
        profile.updatedAt,
      );
    return profile;
  }

  getActive(workspaceId: string): KeywordProfile | null {
    const row = this.db
      .prepare(`SELECT * FROM keyword_profiles WHERE workspace_id = ? AND is_active = 1 LIMIT 1`)
      .get(workspaceId) as DbRow | undefined;
    if (!row) return null;
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      priorityKeywords: JSON.parse(rowGet(row, "priority_json")) as string[],
      differentiationKeywords: JSON.parse(rowGet(row, "differentiation_json")) as string[],
      preset: row["preset"] ? String(row["preset"]) : null,
      isActive: rowBool(row, "is_active"),
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }
}

// ------------------------------------------------------------
// Calendar
// ------------------------------------------------------------
export class CalendarRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
  ) {}

  async upsert(entry: Omit<CalendarEntry, "createdAt" | "updatedAt">): Promise<CalendarEntry> {
    const now = new Date().toISOString();
    const full: CalendarEntry = { ...entry, createdAt: now, updatedAt: now };
    this.db
      .prepare(
        `INSERT INTO calendar_entries (id, workspace_id, scheduled_for, week_key, topic, status, content_item_id, published_at, publish_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           scheduled_for = excluded.scheduled_for,
           week_key = excluded.week_key,
           topic = excluded.topic,
           status = excluded.status,
           content_item_id = excluded.content_item_id,
           published_at = excluded.published_at,
           publish_error = excluded.publish_error,
           updated_at = excluded.updated_at`,
      )
      .run(
        full.id,
        full.workspaceId,
        full.scheduledFor,
        full.weekKey,
        full.topic ? await enc(this.key, full.topic) : null,
        full.status,
        full.contentItemId,
        full.publishedAt,
        full.publishError,
        full.createdAt,
        full.updatedAt,
      );
    return full;
  }

  async entriesForWeek(workspaceId: string, weekKey: string): Promise<CalendarEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM calendar_entries WHERE workspace_id = ? AND week_key = ? ORDER BY scheduled_for ASC`,
      )
      .all(workspaceId, weekKey) as DbRow[];
    const out: CalendarEntry[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        workspaceId: rowGet(r, "workspace_id"),
        scheduledFor: rowGet(r, "scheduled_for"),
        weekKey: rowGet(r, "week_key"),
        topic: r["topic"] ? await dec(this.key, rowGet(r, "topic")) : null,
        status: rowGet(r, "status") as CalendarEntry["status"],
        contentItemId: r["content_item_id"] ? String(r["content_item_id"]) : null,
        publishedAt: r["published_at"] ? rowGet(r, "published_at") : null,
        publishError: r["publish_error"] ? rowGet(r, "publish_error") : null,
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }

  /**
   * Entradas agendadas cuja data alvo já passou (status = scheduled).
   * Usado pelo ciclo automático de publicação (scheduled publishing).
   */
  async entriesDue(workspaceId: string, now: string): Promise<CalendarEntry[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM calendar_entries WHERE workspace_id = ? AND status = 'scheduled' AND scheduled_for <= ? ORDER BY scheduled_for ASC`,
      )
      .all(workspaceId, now) as DbRow[];
    const out: CalendarEntry[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        workspaceId: rowGet(r, "workspace_id"),
        scheduledFor: rowGet(r, "scheduled_for"),
        weekKey: rowGet(r, "week_key"),
        topic: r["topic"] ? await dec(this.key, rowGet(r, "topic")) : null,
        status: rowGet(r, "status") as CalendarEntry["status"],
        contentItemId: r["content_item_id"] ? String(r["content_item_id"]) : null,
        publishedAt: r["published_at"] ? rowGet(r, "published_at") : null,
        publishError: r["publish_error"] ? rowGet(r, "publish_error") : null,
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }

  /**
   * Regista o resultado de uma tentativa de publicação:
   * - sucesso → status published + publishedAt
   * - falha → mantém scheduled e guarda publishError (retry no próximo ciclo)
   */
  async markPublished(id: string, publishedAt: string | null, publishError?: string | null): Promise<CalendarEntry | null> {
    const existing = this.db.prepare(`SELECT * FROM calendar_entries WHERE id = ?`).get(id) as DbRow | undefined;
    if (!existing) return null;
    const now = new Date().toISOString();
    const status: CalendarEntry["status"] = publishError ? "scheduled" : "published";
    this.db
      .prepare(
        `UPDATE calendar_entries SET status = ?, published_at = ?, publish_error = ?, updated_at = ? WHERE id = ?`,
      )
      .run(status, publishedAt, publishError ?? null, now, id);
    const row = this.db.prepare(`SELECT * FROM calendar_entries WHERE id = ?`).get(id) as DbRow;
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      scheduledFor: rowGet(row, "scheduled_for"),
      weekKey: rowGet(row, "week_key"),
      topic: row["topic"] ? await dec(this.key, rowGet(row, "topic")) : null,
      status: rowGet(row, "status") as CalendarEntry["status"],
      contentItemId: row["content_item_id"] ? String(row["content_item_id"]) : null,
      publishedAt: row["published_at"] ? rowGet(row, "published_at") : null,
      publishError: row["publish_error"] ? rowGet(row, "publish_error") : null,
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }
}

// ------------------------------------------------------------
// Contacts — CRM de contactos (PRD P1)
// ------------------------------------------------------------
export class ContactRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
  ) {}

  async upsert(
    contact: Omit<
      Contact,
      | "createdAt"
      | "updatedAt"
      | "priority"
      | "tier"
      | "connectionPhase"
      | "lastDMAt"
      | "commentActivityStartedAt"
      | "linkedinSsiRelevance"
    > & {
      priority?: Contact["priority"];
      tier?: Contact["tier"];
      connectionPhase?: Contact["connectionPhase"];
      lastDMAt?: Contact["lastDMAt"];
      commentActivityStartedAt?: Contact["commentActivityStartedAt"];
      linkedinSsiRelevance?: Contact["linkedinSsiRelevance"];
    },
  ): Promise<Contact> {
    const now = new Date().toISOString();
    const full: Contact = {
      priority: "medium",
      tier: 2,
      connectionPhase: "observing",
      lastDMAt: null,
      commentActivityStartedAt: null,
      ...contact,
      createdAt: now,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO contacts (id, workspace_id, name, company, role, linkedin_url, email, tags_json, priority, tier, connection_phase, last_dm_at, comment_activity_started_at, linkedin_ssi_relevance, notes, last_interaction_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           company = excluded.company,
           role = excluded.role,
           linkedin_url = excluded.linkedin_url,
           email = excluded.email,
           tags_json = excluded.tags_json,
           priority = excluded.priority,
           tier = excluded.tier,
           connection_phase = excluded.connection_phase,
           last_dm_at = excluded.last_dm_at,
           comment_activity_started_at = excluded.comment_activity_started_at,
           linkedin_ssi_relevance = excluded.linkedin_ssi_relevance,
           notes = excluded.notes,
           last_interaction_at = excluded.last_interaction_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        full.id,
        full.workspaceId,
        await enc(this.key, full.name),
        full.company ? await enc(this.key, full.company) : null,
        full.role ? await enc(this.key, full.role) : null,
        full.linkedinUrl ? await enc(this.key, full.linkedinUrl) : null,
        full.email ? await enc(this.key, full.email) : null,
        JSON.stringify(full.tags),
        full.priority,
        full.tier,
        full.connectionPhase,
        full.lastDMAt,
        full.commentActivityStartedAt,
        full.linkedinSsiRelevance ?? null,
        full.notes ? await enc(this.key, full.notes) : null,
        full.lastInteractionAt,
        full.createdAt,
        full.updatedAt,
      );
    return full;
  }

  async list(workspaceId: string): Promise<Contact[]> {
    const rows = this.db
      .prepare(`SELECT * FROM contacts WHERE workspace_id = ? ORDER BY name ASC`)
      .all(workspaceId) as DbRow[];
    const out: Contact[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        workspaceId: rowGet(r, "workspace_id"),
        name: r["name"] ? await dec(this.key, rowGet(r, "name")) : "",
        company: r["company"] ? await dec(this.key, rowGet(r, "company")) : undefined,
        role: r["role"] ? await dec(this.key, rowGet(r, "role")) : undefined,
        linkedinUrl: r["linkedin_url"] ? await dec(this.key, rowGet(r, "linkedin_url")) : undefined,
        email: r["email"] ? await dec(this.key, rowGet(r, "email")) : undefined,
        tags: JSON.parse(rowGet(r, "tags_json") ?? "[]") as string[],
        priority: rowGet(r, "priority") as Contact["priority"],
        tier: Number(r["tier"] ?? 2) as Contact["tier"],
        connectionPhase: rowGet(r, "connection_phase") as Contact["connectionPhase"],
        lastDMAt: r["last_dm_at"] ? rowGet(r, "last_dm_at") : null,
        commentActivityStartedAt: r["comment_activity_started_at"]
          ? rowGet(r, "comment_activity_started_at")
          : null,
        linkedinSsiRelevance:
          r["linkedin_ssi_relevance"] !== null && r["linkedin_ssi_relevance"] !== undefined
            ? Number(r["linkedin_ssi_relevance"])
            : undefined,
        notes: r["notes"] ? await dec(this.key, rowGet(r, "notes")) : undefined,
        lastInteractionAt: r["last_interaction_at"] ? rowGet(r, "last_interaction_at") : null,
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }

  async remove(id: string): Promise<void> {
    this.db.prepare(`DELETE FROM contacts WHERE id = ?`).run(id);
  }
}

// ------------------------------------------------------------
// Leads — funil de captação (Lead Magnet)
// ------------------------------------------------------------
export class LeadRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
    private outbox: Outbox,
  ) {}

  async create(
    input: Omit<
      Lead,
      "id" | "status" | "tier" | "source" | "lastContactAt" | "createdAt" | "updatedAt"
    > & {
      status?: Lead["status"];
      tier?: Lead["tier"];
      source?: Lead["source"];
      lastContactAt?: Lead["lastContactAt"];
    },
  ): Promise<Lead> {
    const now = new Date().toISOString();
    const lead: Lead = {
      id: randomUUID(),
      status: "new",
      tier: 2,
      source: "manual",
      lastContactAt: null,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    LeadSchema.parse(lead);
    this.db
      .prepare(
        `INSERT INTO leads (id, workspace_id, name, email, linkedin_url, company, position, status, tier, source, notes, last_contact_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        lead.id,
        lead.workspaceId,
        await enc(this.key, lead.name),
        lead.email ? await enc(this.key, lead.email) : null,
        lead.linkedinUrl ? await enc(this.key, lead.linkedinUrl) : null,
        lead.company ? await enc(this.key, lead.company) : null,
        lead.position ? await enc(this.key, lead.position) : null,
        lead.status,
        lead.tier,
        lead.source,
        lead.notes ? await enc(this.key, lead.notes) : null,
        lead.lastContactAt,
        lead.createdAt,
        lead.updatedAt,
      );
    await this.outbox.enqueue("insert", "lead", lead.id, { id: lead.id });
    return lead;
  }

  async list(workspaceId: string, status?: Lead["status"]): Promise<Lead[]> {
    const rows = status
      ? (this.db
          .prepare(`SELECT * FROM leads WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC`)
          .all(workspaceId, status) as DbRow[])
      : (this.db
          .prepare(`SELECT * FROM leads WHERE workspace_id = ? ORDER BY created_at DESC`)
          .all(workspaceId) as DbRow[]);
    const out: Lead[] = [];
    for (const r of rows) {
      out.push({
        id: rowGet(r, "id"),
        workspaceId: rowGet(r, "workspace_id"),
        name: r["name"] ? await dec(this.key, rowGet(r, "name")) : "",
        email: r["email"] ? await dec(this.key, rowGet(r, "email")) : undefined,
        linkedinUrl: r["linkedin_url"] ? await dec(this.key, rowGet(r, "linkedin_url")) : undefined,
        company: r["company"] ? await dec(this.key, rowGet(r, "company")) : undefined,
        position: r["position"] ? await dec(this.key, rowGet(r, "position")) : undefined,
        status: rowGet(r, "status") as Lead["status"],
        tier: Number(r["tier"] ?? 2) as Lead["tier"],
        source: rowGet(r, "source") as Lead["source"],
        notes: r["notes"] ? await dec(this.key, rowGet(r, "notes")) : undefined,
        lastContactAt: r["last_contact_at"] ? rowGet(r, "last_contact_at") : null,
        createdAt: rowGet(r, "created_at"),
        updatedAt: rowGet(r, "updated_at"),
      });
    }
    return out;
  }

  async update(id: string, patch: Partial<Pick<Lead, "status" | "tier" | "notes" | "lastContactAt">>): Promise<Lead | null> {
    const existing = this.db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as DbRow | undefined;
    if (!existing) return null;
    const now = new Date().toISOString();
    const status = patch.status ?? (rowGet(existing, "status") as Lead["status"]);
    const tier = patch.tier ?? Number(existing["tier"] ?? 2);
    const lastContactAt = patch.lastContactAt !== undefined ? patch.lastContactAt : (existing["last_contact_at"] ? rowGet(existing, "last_contact_at") : null);
    const notes = patch.notes !== undefined ? patch.notes : (existing["notes"] ? await dec(this.key, rowGet(existing, "notes")) : undefined);
    this.db
      .prepare(
        `UPDATE leads SET status = ?, tier = ?, notes = ?, last_contact_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        status,
        tier,
        notes ? await enc(this.key, notes) : null,
        lastContactAt,
        now,
        id,
      );
    await this.outbox.enqueue("update", "lead", id, { id, action: "update" });
    return this.get(id);
  }

  async get(id: string): Promise<Lead | null> {
    const row = this.db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as DbRow | undefined;
    if (!row) return null;
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      name: row["name"] ? await dec(this.key, rowGet(row, "name")) : "",
      email: row["email"] ? await dec(this.key, rowGet(row, "email")) : undefined,
      linkedinUrl: row["linkedin_url"] ? await dec(this.key, rowGet(row, "linkedin_url")) : undefined,
      company: row["company"] ? await dec(this.key, rowGet(row, "company")) : undefined,
      position: row["position"] ? await dec(this.key, rowGet(row, "position")) : undefined,
      status: rowGet(row, "status") as Lead["status"],
      tier: Number(row["tier"] ?? 2) as Lead["tier"],
      source: rowGet(row, "source") as Lead["source"],
      notes: row["notes"] ? await dec(this.key, rowGet(row, "notes")) : undefined,
      lastContactAt: row["last_contact_at"] ? rowGet(row, "last_contact_at") : null,
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }

  async remove(id: string): Promise<void> {
    this.db.prepare(`DELETE FROM leads WHERE id = ?`).run(id);
    await this.outbox.enqueue("delete", "lead", id, { id });
  }

  /** Estatísticas do funil (Lead Magnet): contagens por status + taxa de conversão. */
  stats(workspaceId: string): {
    total: number;
    byStatus: Record<Lead["status"], number>;
    conversionRate: number;
  } {
    const rows = this.db
      .prepare(`SELECT status, COUNT(*) AS count FROM leads WHERE workspace_id = ? GROUP BY status`)
      .all(workspaceId) as DbRow[];
    const byStatus: Record<Lead["status"], number> = {
      new: 0,
      contacted: 0,
      qualified: 0,
      nurturing: 0,
      converted: 0,
      lost: 0,
    };
    for (const r of rows) {
      const s = rowGet(r, "status") as Lead["status"];
      if (s in byStatus) byStatus[s] = Number(r["count"] ?? 0);
    }
    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const conversionRate = total > 0 ? Math.round(((byStatus.converted ?? 0) / total) * 100) : 0;
    return { total, byStatus, conversionRate };
  }
}

// ------------------------------------------------------------
// Content + gate (RF-03 garantido localmente)
// ------------------------------------------------------------
export class ContentRepository {
  constructor(
    private db: DatabaseSync,
    private key: CryptoKey,
    private outbox: Outbox,
  ) {}

  /**
   * Guarda um ContentItem. RF-03: só é aceite fora de draft/rejected com um
   * ContentGateResult aprovado associado (espelho local do trigger Supabase).
   */
  async save(item: ContentItem): Promise<ContentItem> {
    const validated = ContentItemSchema.parse(item);
    if (
      validated.status !== "draft" &&
      validated.status !== "rejected" &&
      validated.lastGateResultId === null
    ) {
      throw new Error("RF-03: ContentItem não pode sair de draft sem gate aprovado");
    }
    if (validated.lastGateResultId !== null) {
      const gate = this.db
        .prepare(`SELECT status FROM content_gate_results WHERE id = ?`)
        .get(validated.lastGateResultId) as DbRow | undefined;
      if (!gate || gate["status"] !== "approved") {
        throw new Error("RF-03: last_gate_result_id não aponta para um gate aprovado");
      }
    }
    this.db
      .prepare(
        `INSERT INTO content_items
         (id, workspace_id, type, status, topic, structure_json, body, hashtags_json, cta, keywords_json, story_bank_item_id, source, ai_run_id, last_gate_result_id, scheduled_for, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           type = excluded.type, status = excluded.status, topic = excluded.topic,
           structure_json = excluded.structure_json, body = excluded.body,
           hashtags_json = excluded.hashtags_json, cta = excluded.cta,
           keywords_json = excluded.keywords_json, story_bank_item_id = excluded.story_bank_item_id,
           source = excluded.source, ai_run_id = excluded.ai_run_id,
           last_gate_result_id = excluded.last_gate_result_id,
           scheduled_for = excluded.scheduled_for, published_at = excluded.published_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        validated.id,
        validated.workspaceId,
        validated.type,
        validated.status,
        await enc(this.key, validated.topic),
        validated.structure ? await enc(this.key, JSON.stringify(validated.structure)) : null,
        await enc(this.key, validated.body),
        JSON.stringify(validated.hashtags),
        validated.cta ? await enc(this.key, validated.cta) : null,
        JSON.stringify(validated.keywordsUsed),
        validated.storyBankItemId,
        validated.source,
        validated.aiRunId,
        validated.lastGateResultId,
        validated.scheduledFor,
        validated.publishedAt,
        validated.createdAt,
        validated.updatedAt,
      );
    await this.outbox.enqueue("upsert", "content_item", validated.id, {
      id: validated.id,
      status: validated.status,
    });
    return validated;
  }

  async get(id: string): Promise<ContentItem | null> {
    const row = this.db.prepare(`SELECT * FROM content_items WHERE id = ?`).get(id) as
      | DbRow
      | undefined;
    if (!row) return null;
    return this.rowToItem(row);
  }

  async listByWorkspace(workspaceId: string, status?: ContentStatus): Promise<ContentItem[]> {
    const rows = status
      ? (this.db
          .prepare(
            `SELECT * FROM content_items WHERE workspace_id = ? AND status = ? ORDER BY updated_at DESC`,
          )
          .all(workspaceId, status) as DbRow[])
      : (this.db
          .prepare(`SELECT * FROM content_items WHERE workspace_id = ? ORDER BY updated_at DESC`)
          .all(workspaceId) as DbRow[]);
    const out: ContentItem[] = [];
    for (const r of rows) out.push(await this.rowToItem(r));
    return out;
  }

  async saveGateResult(result: ContentGateResult): Promise<void> {
    ContentGateResultSchema.parse(result);
    this.db
      .prepare(
        `INSERT INTO content_gate_results (id, content_item_id, status, checks_json, failed_reasons_json, gate_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        result.id,
        result.contentItemId,
        result.status,
        JSON.stringify(result.checks),
        JSON.stringify(result.failedReasons),
        result.gateVersion,
        result.createdAt,
      );
  }

  async getLatestGateResult(contentItemId: string): Promise<ContentGateResult | null> {
    const row = this.db
      .prepare(
        `SELECT * FROM content_gate_results WHERE content_item_id = ? ORDER BY created_at DESC LIMIT 1`,
      )
      .get(contentItemId) as DbRow | undefined;
    if (!row) return null;
    return {
      id: rowGet(row, "id"),
      contentItemId: rowGet(row, "content_item_id"),
      status: rowGet(row, "status") as ContentGateResult["status"],
      checks: JSON.parse(rowGet(row, "checks_json")),
      failedReasons: JSON.parse(rowGet(row, "failed_reasons_json")) as string[],
      gateVersion: rowGet(row, "gate_version"),
      createdAt: rowGet(row, "created_at"),
    };
  }

  private async rowToItem(row: DbRow): Promise<ContentItem> {
    const structureRaw = row["structure_json"];
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      type: rowGet(row, "type") as ContentItem["type"],
      status: rowGet(row, "status") as ContentStatus,
      topic: await dec(this.key, rowGet(row, "topic")),
      structure: structureRaw ? (JSON.parse(await dec(this.key, String(structureRaw))) as ContentItem["structure"]) : undefined,
      body: await dec(this.key, rowGet(row, "body")),
      hashtags: JSON.parse(rowGet(row, "hashtags_json")) as string[],
      cta: row["cta"] ? await dec(this.key, rowGet(row, "cta")) : undefined,
      keywordsUsed: JSON.parse(rowGet(row, "keywords_json")) as string[],
      storyBankItemId: row["story_bank_item_id"] ? String(row["story_bank_item_id"]) : null,
      source: rowGet(row, "source") as ContentItem["source"],
      aiRunId: row["ai_run_id"] ? String(row["ai_run_id"]) : null,
      lastGateResultId: row["last_gate_result_id"] ? String(row["last_gate_result_id"]) : null,
      scheduledFor: row["scheduled_for"] ? String(row["scheduled_for"]) : null,
      publishedAt: row["published_at"] ? String(row["published_at"]) : null,
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }
}

// ------------------------------------------------------------
// Interações (engagement) em posts publicados — v0.3 manual input
// ------------------------------------------------------------
export class EngagementRepository {
  constructor(
    private db: DatabaseSync,
  ) {}

  async upsert(
    engagement: Omit<PostEngagement, "createdAt" | "updatedAt" | "saves" | "longComments" | "repliedWithin90min"> &
      Partial<Pick<PostEngagement, "saves" | "longComments" | "repliedWithin90min">>,
  ): Promise<PostEngagement> {
    const now = new Date().toISOString();
    // RF-3.1 — defaults do score ponderado quando omissos (espelha o schema).
    const full: PostEngagement = {
      ...engagement,
      saves: engagement.saves ?? 0,
      longComments: engagement.longComments ?? 0,
      repliedWithin90min: engagement.repliedWithin90min ?? false,
      createdAt: now,
      updatedAt: now,
    };
    PostEngagementSchema.parse(full);
    this.db
      .prepare(
        `INSERT INTO post_engagements (id, workspace_id, content_item_id, likes, comments, shares, impressions, saves, long_comments, replied_within_90min, recorded_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           likes = excluded.likes,
           comments = excluded.comments,
           shares = excluded.shares,
           impressions = excluded.impressions,
           saves = excluded.saves,
           long_comments = excluded.long_comments,
           replied_within_90min = excluded.replied_within_90min,
           recorded_at = excluded.recorded_at,
           updated_at = excluded.updated_at`,
      )
      .run(
        full.id,
        full.workspaceId,
        full.contentItemId,
        full.likes,
        full.comments,
        full.shares,
        full.impressions,
        full.saves,
        full.longComments,
        full.repliedWithin90min ? 1 : 0,
        full.recordedAt,
        full.createdAt,
        full.updatedAt,
      );
    return full;
  }

  list(workspaceId: string): PostEngagement[] {
    const rows = this.db
      .prepare(`SELECT * FROM post_engagements WHERE workspace_id = ? ORDER BY recorded_at DESC`)
      .all(workspaceId) as DbRow[];
    return rows.map((r) => ({
      id: rowGet(r, "id"),
      workspaceId: rowGet(r, "workspace_id"),
      contentItemId: rowGet(r, "content_item_id"),
      likes: Number(rowGet(r, "likes")),
      comments: Number(rowGet(r, "comments")),
      shares: Number(rowGet(r, "shares")),
      impressions: Number(rowGet(r, "impressions")),
      saves: Number(rowGet(r, "saves")),
      longComments: Number(rowGet(r, "long_comments")),
      repliedWithin90min: rowBool(r, "replied_within_90min"),
      recordedAt: rowGet(r, "recorded_at"),
      createdAt: rowGet(r, "created_at"),
      updatedAt: rowGet(r, "updated_at"),
    })) as PostEngagement[];
  }

  listByContentItem(contentItemId: string): PostEngagement[] {
    const rows = this.db
      .prepare(`SELECT * FROM post_engagements WHERE content_item_id = ? ORDER BY recorded_at DESC`)
      .all(contentItemId) as DbRow[];
    return rows.map((r) => ({
      id: rowGet(r, "id"),
      workspaceId: rowGet(r, "workspace_id"),
      contentItemId: rowGet(r, "content_item_id"),
      likes: Number(rowGet(r, "likes")),
      comments: Number(rowGet(r, "comments")),
      shares: Number(rowGet(r, "shares")),
      impressions: Number(rowGet(r, "impressions")),
      saves: Number(rowGet(r, "saves")),
      longComments: Number(rowGet(r, "long_comments")),
      repliedWithin90min: rowBool(r, "replied_within_90min"),
      recordedAt: rowGet(r, "recorded_at"),
      createdAt: rowGet(r, "created_at"),
      updatedAt: rowGet(r, "updated_at"),
    })) as PostEngagement[];
  }

  remove(id: string): void {
    this.db.prepare(`DELETE FROM post_engagements WHERE id = ?`).run(id);
  }
}

/**
 * Pedidos de upgrade/billing (planos KZ + painel admin).
 * Não têm campos PII relevantes para cifragem além do plano/método/valor,
 * que não é segredo — persistidos em plaintext (só referências de entidades).
 */
export class BillingRequestRepository {
  constructor(
    private db: DatabaseSync,
    private outbox: Outbox,
  ) {}

  async create(input: {
    workspaceId: string;
    plan: BillingRequest["plan"];
    billingCycle?: BillingRequest["billingCycle"];
    paymentMethod: BillingRequest["paymentMethod"];
    paymentRef: string;
    amountKz: number;
    notes?: string;
  }): Promise<BillingRequest> {
    const now = new Date().toISOString();
    const req: BillingRequest = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      plan: input.plan,
      billingCycle: input.billingCycle ?? "monthly",
      paymentMethod: input.paymentMethod,
      paymentRef: input.paymentRef,
      amountKz: input.amountKz,
      status: "pending",
      notes: input.notes,
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    BillingRequestSchema.parse(req);
    this.db
      .prepare(
        `INSERT INTO billing_requests (id, workspace_id, plan, billing_cycle, payment_method, payment_ref, amount_kz, status, notes, decided_by, decided_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        req.id,
        req.workspaceId,
        req.plan,
        req.billingCycle,
        req.paymentMethod,
        req.paymentRef,
        req.amountKz,
        req.status,
        req.notes ?? null,
        null,
        null,
        req.createdAt,
        req.updatedAt,
      );
    await this.outbox.enqueue("insert", "billing_request", req.id, { id: req.id });
    return req;
  }

  async list(workspaceId?: string, status?: BillingRequest["status"]): Promise<BillingRequest[]> {
    let sql = `SELECT * FROM billing_requests`;
    const conds: string[] = [];
    const params: (string | number)[] = [];
    if (workspaceId) { conds.push(`workspace_id = ?`); params.push(workspaceId); }
    if (status) { conds.push(`status = ?`); params.push(status); }
    if (conds.length > 0) sql += ` WHERE ${conds.join(" AND ")}`;
    sql += ` ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(...params) as DbRow[];
    return rows.map((r) => this.toDomain(r));
  }

  async get(id: string): Promise<BillingRequest | null> {
    const row = this.db.prepare(`SELECT * FROM billing_requests WHERE id = ?`).get(id) as DbRow | undefined;
    return row ? this.toDomain(row) : null;
  }

  async updateStatus(id: string, status: BillingRequest["status"], decidedBy: string | null): Promise<BillingRequest | null> {
    const existing = await this.get(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(`UPDATE billing_requests SET status = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?`)
      .run(status, decidedBy, status === "pending" ? null : now, now, id);
    await this.outbox.enqueue("update", "billing_request", id, { id, status });
    return this.get(id);
  }

  private toDomain(r: DbRow): BillingRequest {
    return {
      id: rowGet(r, "id"),
      workspaceId: rowGet(r, "workspace_id"),
      plan: rowGet(r, "plan") as BillingRequest["plan"],
      billingCycle: rowGet(r, "billing_cycle") as BillingRequest["billingCycle"],
      paymentMethod: rowGet(r, "payment_method") as BillingRequest["paymentMethod"],
      paymentRef: rowGet(r, "payment_ref"),
      amountKz: Number(rowGet(r, "amount_kz")),
      status: rowGet(r, "status") as BillingRequest["status"],
      notes: r["notes"] ? rowGet(r, "notes") : undefined,
      decidedBy: r["decided_by"] ? rowGet(r, "decided_by") : null,
      decidedAt: r["decided_at"] ? rowGet(r, "decided_at") : null,
      createdAt: rowGet(r, "created_at"),
      updatedAt: rowGet(r, "updated_at"),
    };
  }
}

/**
 * Media upload — ficheiros locais (avatar, imagens, comprovativos).
 * O ficheiro é copiado para dataDir/media/; o local_path é relativo.
 * Sem campos PII — tudo em plaintext.
 */
export class MediaItemRepository {
  constructor(
    private db: DatabaseSync,
    private outbox: Outbox,
  ) {}

  async create(input: {
    workspaceId: string;
    kind: MediaItem["kind"];
    mime: string;
    originalName: string;
    size: number;
    localPath: string;
  }): Promise<MediaItem> {
    const now = new Date().toISOString();
    const item: MediaItem = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      kind: input.kind,
      mime: input.mime,
      originalName: input.originalName,
      size: input.size,
      localPath: input.localPath,
      remoteUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    MediaItemSchema.parse(item);
    this.db
      .prepare(
        `INSERT INTO media_items (id, workspace_id, kind, mime, original_name, size, local_path, remote_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(item.id, item.workspaceId, item.kind, item.mime, item.originalName, item.size, item.localPath, null, item.createdAt, item.updatedAt);
    await this.outbox.enqueue("insert", "media_item", item.id, { id: item.id });
    return item;
  }

  async list(workspaceId: string): Promise<MediaItem[]> {
    const rows = this.db
      .prepare(`SELECT * FROM media_items WHERE workspace_id = ? ORDER BY created_at DESC`)
      .all(workspaceId) as DbRow[];
    return rows.map((r) => ({
      id: rowGet(r, "id"),
      workspaceId: rowGet(r, "workspace_id"),
      kind: rowGet(r, "kind") as MediaItem["kind"],
      mime: rowGet(r, "mime"),
      originalName: rowGet(r, "original_name"),
      size: Number(rowGet(r, "size")),
      localPath: rowGet(r, "local_path"),
      remoteUrl: r["remote_url"] ? rowGet(r, "remote_url") : null,
      createdAt: rowGet(r, "created_at"),
      updatedAt: rowGet(r, "updated_at"),
    }));
  }

  async get(id: string): Promise<MediaItem | null> {
    const row = this.db.prepare(`SELECT * FROM media_items WHERE id = ?`).get(id) as DbRow | undefined;
    if (!row) return null;
    return {
      id: rowGet(row, "id"),
      workspaceId: rowGet(row, "workspace_id"),
      kind: rowGet(row, "kind") as MediaItem["kind"],
      mime: rowGet(row, "mime"),
      originalName: rowGet(row, "original_name"),
      size: Number(rowGet(row, "size")),
      localPath: rowGet(row, "local_path"),
      remoteUrl: row["remote_url"] ? rowGet(row, "remote_url") : null,
      createdAt: rowGet(row, "created_at"),
      updatedAt: rowGet(row, "updated_at"),
    };
  }

  async remove(id: string): Promise<void> {
    this.db.prepare(`DELETE FROM media_items WHERE id = ?`).run(id);
    await this.outbox.enqueue("delete", "media_item", id, { id });
  }
}
