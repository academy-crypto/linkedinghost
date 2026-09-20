import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { hydrateFromCloud } from "./authService";
import { MemoryStore } from "./store";

interface FakeQuery {
  select: (cols: string) => FakeQuery;
  eq: (col: string, val: unknown) => FakeQuery;
  then: (onfulfilled: (value: { data: unknown; error: unknown }) => unknown) => Promise<unknown>;
}

const h = vi.hoisted(() => {
  const WS_ID = "11111111-1111-4111-8111-111111111111";

  const tableData: Record<string, { data: unknown; error: unknown }> = {
    story_bank_items: { data: [], error: null },
    content_items: { data: [], error: null },
    calendar_entries: { data: [], error: null },
    leads: { data: [], error: null },
    maturity_snapshots: { data: [], error: null },
    contacts: { data: [], error: null },
    redaction_rules: { data: [], error: null },
    keyword_profiles: { data: [], error: null },
    billing_requests: { data: [], error: null },
    media_items: { data: [], error: null },
    reference_documents: { data: [], error: null },
    post_engagements: { data: [], error: null },
    credit_transactions: { data: [], error: null },
    subscriptions: { data: [], error: null },
    audit_events: { data: [], error: null },
    // Fase 2: banco de evidências citáveis.
    workspace_evidence: { data: [], error: null },
    profile_audits: { data: [], error: null },
    // DATA-LOSS-01: Profile do domínio (headline/about/experiência/CSV).
    profiles: { data: [], error: null },
  };

  const makeQuery = (table: string): FakeQuery => {
    const q: FakeQuery = {
      select: () => q,
      eq: () => q,
      then: (resolve) => Promise.resolve(tableData[table] ?? { data: [], error: null }).then(resolve),
    };
    return q;
  };

  const client = {
    from: (table: string): FakeQuery => makeQuery(table),
  };

  return { WS_ID, tableData, client };
});

vi.mock("@supabase/supabase-js", () => ({ createClient: () => h.client }));

function setEnv(vars: Record<string, string | undefined>): void {
  const env = import.meta.env as Record<string, string | undefined>;
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
}

describe("hydrateFromCloud (Fase 3 — fechar o loop cloud→front)", () => {
  beforeEach(() => {
    setEnv({
      VITE_SUPABASE_URL: "https://grpxjyubijnueirmoinp.supabase.co",
      VITE_SUPABASE_ANON_KEY: "anon-token-123",
    });
  });

  afterEach(() => {
    h.tableData.story_bank_items = { data: [], error: null };
    h.tableData.content_items = { data: [], error: null };
    h.tableData.calendar_entries = { data: [], error: null };
    h.tableData.leads = { data: [], error: null };
    h.tableData.maturity_snapshots = { data: [], error: null };
    h.tableData.contacts = { data: [], error: null };
    h.tableData.redaction_rules = { data: [], error: null };
    h.tableData.keyword_profiles = { data: [], error: null };
    h.tableData.billing_requests = { data: [], error: null };
    h.tableData.media_items = { data: [], error: null };
    h.tableData.reference_documents = { data: [], error: null };
    h.tableData.post_engagements = { data: [], error: null };
    h.tableData.credit_transactions = { data: [], error: null };
    h.tableData.subscriptions = { data: [], error: null };
    h.tableData.audit_events = { data: [], error: null };
    h.tableData.profile_audits = { data: [], error: null };
    h.tableData.profiles = { data: [], error: null };
  });

  it("hidrata com sucesso as entidades da cloud no MemoryStore", async () => {
    const store = new MemoryStore();

    // 1. Stories
    h.tableData.story_bank_items = {
      data: [
        {
          id: "aaaa1111-0000-4000-8000-000000000001",
          workspace_id: h.WS_ID,
          title: "História de Liderança",
          context: "Contexto inicial",
          fact: "Facto relevante",
          number: "+45% MRR",
          categories: ["win", "team"],
          reuse_count: 3,
          last_used_at: "2026-09-01T10:00:00.000Z",
          sensitive: false,
          created_at: "2026-08-01T10:00:00.000Z",
          updated_at: "2026-09-01T10:00:00.000Z",
        },
      ],
      error: null,
    };

    // 2. Content
    h.tableData.content_items = {
      data: [
        {
          id: "bbbb2222-0000-4000-8000-000000000002",
          workspace_id: h.WS_ID,
          type: "post",
          status: "ready",
          topic: "Estratégia B2B",
          body: "Hook forte\n\nDesenvolvimento claro\n\nConclusão",
          hashtags: ["#growth", "#b2b"],
          keywords_used: ["estratégia"],
          story_bank_item_id: "aaaa1111-0000-4000-8000-000000000001",
          source: "ai_generated",
          ai_run_id: null,
          last_gate_result_id: "cccc3333-0000-4000-8000-000000000003",
          scheduled_for: null,
          published_at: null,
          created_at: "2026-09-10T12:00:00.000Z",
          updated_at: "2026-09-10T12:00:00.000Z",
        },
      ],
      error: null,
    };

    // 3. Calendar
    h.tableData.calendar_entries = {
      data: [
        {
          id: "dddd4444-0000-4000-8000-000000000004",
          workspace_id: h.WS_ID,
          scheduled_for: "2026-09-15T09:00:00.000Z",
          week_key: "2026-09-15",
          topic: "Post de Terça",
          status: "scheduled",
          content_item_id: "bbbb2222-0000-4000-8000-000000000002",
          published_at: null,
          publish_error: null,
          created_at: "2026-09-10T14:00:00.000Z",
          updated_at: "2026-09-10T14:00:00.000Z",
        },
      ],
      error: null,
    };

    // 4. Leads
    h.tableData.leads = {
      data: [
        {
          id: "eeee5555-0000-4000-8000-000000000005",
          workspace_id: h.WS_ID,
          name: "Carlos Ferreira",
          email: "carlos@empresa.pt",
          linkedin_url: "https://linkedin.com/in/carlos",
          company: "Empresa XPTO",
          position: "CEO",
          status: "qualified",
          tier: 1,
          source: "post_comment",
          notes: "Muito interessado na demo",
          last_contact_at: "2026-09-11T08:00:00.000Z",
          created_at: "2026-09-10T15:00:00.000Z",
          updated_at: "2026-09-11T08:00:00.000Z",
        },
      ],
      error: null,
    };

    // 5. Maturity Snapshots
    h.tableData.maturity_snapshots = {
      data: [
        {
          id: "ffff6666-0000-4000-8000-000000000006",
          workspace_id: h.WS_ID,
          level: "solid_profile",
          checks_json: [{ key: "workspace_configured", passed: true, message: "OK" }],
          maturity_version: "0.2.0",
          self_reported_ssi: 72,
          self_nomination_submitted: false,
          computed_at: "2026-09-10T18:00:00.000Z",
          created_at: "2026-09-10T18:00:00.000Z",
          updated_at: "2026-09-10T18:00:00.000Z",
        },
      ],
      error: null,
    };

    // 6. Contacts
    h.tableData.contacts = {
      data: [
        {
          id: "11112222-3333-4444-5555-666677778888",
          workspace_id: h.WS_ID,
          name: "Ana Silva",
          company: "Tech Corp",
          role: "Head of Marketing",
          linkedin_url: "https://linkedin.com/in/anasilva",
          email: "ana@techcorp.com",
          tags: ["b2b", "lead"],
          priority: "high",
          tier: 1,
          connection_phase: "messaging",
          last_dm_at: "2026-09-10T11:00:00.000Z",
          comment_activity_started_at: "2026-09-01T09:00:00.000Z",
          linkedin_ssi_relevance: 85,
          notes: "Lead quente",
          last_interaction_at: "2026-09-10T11:00:00.000Z",
          created_at: "2026-09-01T09:00:00.000Z",
          updated_at: "2026-09-10T11:00:00.000Z",
        },
      ],
      error: null,
    };

    // 7. Redaction Rules
    h.tableData.redaction_rules = {
      data: [
        {
          id: "99998888-7777-6666-5555-444433332222",
          workspace_id: h.WS_ID,
          forbidden_term: "Projeto Secreto",
          substitute_term: "Iniciativa Confidencial",
          is_active: true,
          created_at: "2026-09-01T10:00:00.000Z",
          updated_at: "2026-09-01T10:00:00.000Z",
        },
      ],
      error: null,
    };

    const res = await hydrateFromCloud(h.WS_ID, store);

    expect(res.success).toBe(true);
    expect(res.counts.stories).toBe(1);
    expect(res.counts.contents).toBe(1);
    expect(res.counts.calendar).toBe(1);
    expect(res.counts.leads).toBe(1);
    expect(res.counts.maturitySnapshots).toBe(1);
    expect(res.counts.contacts).toBe(1);
    expect(res.counts.redactionRules).toBe(1);
    expect(res.errors).toHaveLength(0);

    // Verifica que o MemoryStore agora contém esses dados em camelCase
    const stories = await store.listStories(h.WS_ID);
    expect(stories).toHaveLength(1);
    expect(stories[0]!.title).toBe("História de Liderança");
    expect(stories[0]!.number).toBe("+45% MRR");
    expect(stories[0]!.reuseCount).toBe(3);

    const contents = await store.listContent(h.WS_ID);
    expect(contents).toHaveLength(1);
    expect(contents[0]!.topic).toBe("Estratégia B2B");
    expect(contents[0]!.status).toBe("ready");

    const week = await store.listCalendarWeek(h.WS_ID, "2026-09-15");
    expect(week).toHaveLength(1);
    expect(week[0]!.topic).toBe("Post de Terça");

    const leads = await store.listLeads(h.WS_ID);
    expect(leads).toHaveLength(1);
    expect(leads[0]!.name).toBe("Carlos Ferreira");
    expect(leads[0]!.tier).toBe(1);

    const snaps = await store.listMaturitySnapshots(h.WS_ID);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.level).toBe("solid_profile");
    expect(snaps[0]!.selfReportedSSI).toBe(72);

    const contacts = await store.listContacts(h.WS_ID);
    expect(contacts).toHaveLength(1);
    expect(contacts[0]!.name).toBe("Ana Silva");
    expect(contacts[0]!.lastDMAt).toBe("2026-09-10T11:00:00.000Z");
    expect(contacts[0]!.linkedinSsiRelevance).toBe(85);

    const rules = await store.listRedactionRules(h.WS_ID);
    expect(rules).toHaveLength(1);
    expect(rules[0]!.forbiddenTerm).toBe("Projeto Secreto");
    expect(rules[0]!.substituteTerm).toBe("Iniciativa Confidencial");
  });

  it("resolve conflitos atualizando dados locais com os da cloud e preservando não colidentes", async () => {
    const store = new MemoryStore();

    // Cria um item existente na store
    const storyId = "aaaa1111-0000-4000-8000-000000000001";
    store.hydrateStories([
      {
        id: storyId,
        workspaceId: h.WS_ID,
        title: "Versão Local Antiga",
        context: "ctx",
        fact: "fact",
        categories: ["learning"],
        reuseCount: 0,
        lastUsedAt: null,
        sensitive: false,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-01T00:00:00.000Z",
      },
      {
        id: "local-only-story-999",
        workspaceId: h.WS_ID,
        title: "História Local Não Sincronizada",
        context: "ctx",
        fact: "fact",
        categories: ["brand"],
        reuseCount: 0,
        lastUsedAt: null,
        sensitive: false,
        createdAt: "2026-09-11T00:00:00.000Z",
        updatedAt: "2026-09-11T00:00:00.000Z",
      },
    ]);

    // Cloud retorna versão mais recente do storyId
    h.tableData.story_bank_items = {
      data: [
        {
          id: storyId,
          workspace_id: h.WS_ID,
          title: "Versão Atualizada da Cloud",
          context: "ctx cloud",
          fact: "fact cloud",
          categories: ["win"],
          reuse_count: 5,
          last_used_at: "2026-09-11T12:00:00.000Z",
          sensitive: false,
          created_at: "2026-09-01T00:00:00.000Z",
          updated_at: "2026-09-11T12:00:00.000Z",
        },
      ],
      error: null,
    };

    await hydrateFromCloud(h.WS_ID, store);

    const stories = await store.listStories(h.WS_ID);
    expect(stories).toHaveLength(2);

    const updated = stories.find((s) => s.id === storyId);
    expect(updated?.title).toBe("Versão Atualizada da Cloud");
    expect(updated?.reuseCount).toBe(5);

    // O item local não colidente sobrevive
    const localOnly = stories.find((s) => s.id === "local-only-story-999");
    expect(localOnly?.title).toBe("História Local Não Sincronizada");
  });

  it("tolera erros parciais sem quebrar as outras tabelas", async () => {
    const store = new MemoryStore();

    h.tableData.story_bank_items = {
      data: [
        {
          id: "story-ok",
          workspace_id: h.WS_ID,
          title: "Story Ok",
          context: "ctx",
          fact: "fact",
          categories: ["team"],
          reuse_count: 0,
          last_used_at: null,
          sensitive: false,
          created_at: "2026-09-11T00:00:00.000Z",
          updated_at: "2026-09-11T00:00:00.000Z",
        },
      ],
      error: null,
    };

    // Simula erro na tabela de leads
    h.tableData.leads = {
      data: null,
      error: { message: "503 Service Unavailable" },
    };

    const res = await hydrateFromCloud(h.WS_ID, store);

    expect(res.success).toBe(false);
    expect(res.errors).toContain("leads: 503 Service Unavailable");
    // Mas a tabela de stories foi hidratada normalmente
    expect(res.counts.stories).toBe(1);
    const stories = await store.listStories(h.WS_ID);
    expect(stories).toHaveLength(1);
    expect(stories[0]!.id).toBe("story-ok");
  });

  it("F4: keyword_profiles editado na cloud é trazido pelo pull (hydrateFromCloud)", async () => {
    const store = new MemoryStore();
    h.tableData.keyword_profiles = {
      data: [
        {
          id: "kw-cloud-123",
          workspace_id: h.WS_ID,
          priority_keywords: ["Fintech", "Angola", "B2B"],
          differentiation_keywords: ["Execução local", "Mercado Angolano"],
          preset: "thought_leader",
          is_active: true,
          created_at: "2026-09-01T10:00:00.000Z",
          updated_at: "2026-09-12T10:00:00.000Z",
        },
      ],
      error: null,
    };

    const res = await hydrateFromCloud(h.WS_ID, store);
    expect(res.success).toBe(true);
    expect(res.counts.keywordProfiles).toBe(1);

    const profile = await store.getKeywordProfile(h.WS_ID);
    expect(profile).not.toBeNull();
    expect(profile?.priorityKeywords).toEqual(["Fintech", "Angola", "B2B"]);
    expect(profile?.differentiationKeywords).toEqual(["Execução local", "Mercado Angolano"]);
  });

  it("WP-02: hidrata novas entidades (billing, media, ref docs, engajamentos, créditos, subscriptions, audit)", async () => {
    const store = new MemoryStore();

    h.tableData.billing_requests = {
      data: [
        {
          id: "br-1",
          workspace_id: h.WS_ID,
          plan: "pro",
          billing_cycle: "monthly",
          payment_method: "transferencia",
          payment_ref: "REF-123",
          amount_kz: 25000,
          status: "approved",
          created_at: "2026-09-10T10:00:00.000Z",
          updated_at: "2026-09-10T11:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.media_items = {
      data: [
        {
          id: "med-1",
          workspace_id: h.WS_ID,
          kind: "avatar",
          mime: "image/png",
          original_name: "avatar.png",
          size: 1024,
          local_path: "/data/avatar.png",
          remote_url: "https://cloud.storage/avatar.png",
          created_at: "2026-09-10T10:00:00.000Z",
          updated_at: "2026-09-10T10:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.reference_documents = {
      data: [
        {
          id: "ref-1",
          workspace_id: h.WS_ID,
          title: "Guia de Tom",
          content_type: "voice",
          file_url: "https://docs.local/guia.pdf",
          size_bytes: 2048,
          is_active: true,
          created_at: "2026-09-10T10:00:00.000Z",
          updated_at: "2026-09-10T10:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.post_engagements = {
      data: [
        {
          id: "eng-1",
          workspace_id: h.WS_ID,
          content_item_id: "post-1",
          likes: 20,
          comments: 5,
          shares: 2,
          impressions: 500,
          saves: 4,
          long_comments: 2,
          replied_within_90min: true,
          recorded_at: "2026-09-10T12:00:00.000Z",
          created_at: "2026-09-10T12:00:00.000Z",
          updated_at: "2026-09-10T12:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.credit_transactions = {
      data: [
        {
          id: "ctx-1",
          workspace_id: h.WS_ID,
          amount: -10,
          balance_after: 90,
          reason: "generate_content",
          created_at: "2026-09-10T12:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.subscriptions = {
      data: [
        {
          id: "sub-1",
          workspace_id: h.WS_ID,
          plan: "pro",
          status: "active",
          created_at: "2026-09-01T00:00:00.000Z",
          updated_at: "2026-09-01T00:00:00.000Z",
        },
      ],
      error: null,
    };

    h.tableData.audit_events = {
      data: [
        {
          id: "aud-1",
          workspace_id: h.WS_ID,
          action: "login",
          created_at: "2026-09-10T08:00:00.000Z",
        },
      ],
      error: null,
    };

    const res = await hydrateFromCloud(h.WS_ID, store);
    expect(res.success).toBe(true);
    expect(res.counts.billingRequests).toBe(1);
    expect(res.counts.mediaItems).toBe(1);
    expect(res.counts.referenceDocuments).toBe(1);
    expect(res.counts.postEngagements).toBe(1);
    expect(res.counts.creditTransactions).toBe(1);
    expect(res.counts.subscriptions).toBe(1);
    expect(res.counts.auditEvents).toBe(1);

    // Valida armazenamento no MemoryStore
    const billings = await store.listBillingRequests(h.WS_ID);
    expect(billings).toHaveLength(1);
    expect(billings[0]!.paymentRef).toBe("REF-123");

    const media = await store.listMediaItems(h.WS_ID);
    expect(media).toHaveLength(1);
    expect(media[0]!.originalName).toBe("avatar.png");

    const refDocs = await store.listReferenceDocuments(h.WS_ID);
    expect(refDocs).toHaveLength(1);
    expect(refDocs[0]!.title).toBe("Guia de Tom");

    const creditTx = await store.listCreditTransactions(h.WS_ID);
    expect(creditTx).toHaveLength(1);
    expect(creditTx[0]!.balanceAfter).toBe(90);

    const sub = await store.getSubscription(h.WS_ID);
    expect(sub?.plan).toBe("pro");

    const audit = await store.listAuditEvents(h.WS_ID);
    expect(audit).toHaveLength(1);
    expect(audit[0]!.action).toBe("login");
  });

  it("hidrata profile_audits para o MemoryStore", async () => {
    const store = new MemoryStore();
    h.tableData.profile_audits = {
      data: [
        {
          id: "audit-cloud-1",
          workspace_id: h.WS_ID,
          profile_id: "prof-1",
          status: "completed",
          completeness_score: 85,
          strengths: ["headline", "summary"],
          weaknesses: ["skills"],
          opportunities: ["Adicionar mais skills"],
          recommendations: ["Perfil forte."],
          ai_run_id: null,
          created_at: "2026-09-18T10:00:00.000Z",
          updated_at: "2026-09-18T10:00:00.000Z",
        },
      ],
      error: null,
    };

    const res = await hydrateFromCloud(h.WS_ID, store);
    expect(res.success).toBe(true);
    expect(res.counts.profileAudits).toBe(1);

    const latest = await store.getLatestAudit(h.WS_ID);
    expect(latest?.id).toBe("audit-cloud-1");
    expect(latest?.completenessScore).toBe(85);
    expect(latest?.strengths).toEqual(["headline", "summary"]);
  });

  // AUDITORIA 2026-09-20 — DATA-LOSS-01. Fecha o outro lado do teste que já
  // existe em store.test.ts: aqui não é `hydrateProfiles` chamado à mão, é o
  // caminho real — `hydrateFromCloud` a ler `profiles` da "cloud" (fake) e a
  // converter snake_case → camelCase, tal como acontece no arranque da app.
  it("hidrata profiles (DATA-LOSS-01) para o MemoryStore, incluindo a proveniência do import", async () => {
    const store = new MemoryStore();
    h.tableData.profiles = {
      data: [
        {
          id: "prof-cloud-1",
          workspace_id: h.WS_ID,
          full_name: "Ana Silva",
          headline: "Chief Technology Officer @ Nexus",
          summary: "Líder tecnológica com 15 anos de experiência.",
          industry: "Computer Software",
          location: "Lisbon, Portugal",
          experience: [],
          skills: ["liderança", "cloud"],
          languages: ["Português", "Inglês"],
          photo_url: null,
          profile_data_source: "csv_import",
          profile_imported_at: "2026-09-19T10:00:00.000Z",
          created_at: "2026-09-19T10:00:00.000Z",
          updated_at: "2026-09-19T10:00:00.000Z",
        },
      ],
      error: null,
    };

    const res = await hydrateFromCloud(h.WS_ID, store);
    expect(res.success).toBe(true);
    expect(res.counts.profiles).toBe(1);

    // É exactamente isto que morria no F5 antes da correcção: o headline, o
    // summary e a proveniência do import sobrevivem porque agora vêm da cloud,
    // não de um Map que nasce vazio a cada arranque.
    const profile = await store.getProfile(h.WS_ID);
    expect(profile).not.toBeNull();
    expect(profile?.headline).toBe("Chief Technology Officer @ Nexus");
    expect(profile?.summary).toBe("Líder tecnológica com 15 anos de experiência.");
    expect(profile?.profileDataSource).toBe("csv_import");
    expect(profile?.profileImportedAt).toBe("2026-09-19T10:00:00.000Z");
  });

  it("workspace sem profile na cloud não inventa um perfil vazio — getProfile continua null", async () => {
    const store = new MemoryStore();
    // h.tableData.profiles fica no default do beforeEach: { data: [], error: null }.

    const res = await hydrateFromCloud(h.WS_ID, store);
    expect(res.success).toBe(true);
    expect(res.counts.profiles).toBe(0);
    expect(await store.getProfile(h.WS_ID)).toBeNull();
  });
});
