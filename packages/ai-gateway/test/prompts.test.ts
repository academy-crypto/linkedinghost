import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AiOperationSchema } from "@ghost/domain";
import {
  buildMessages,
  promptFor,
  listPromptVersions,
  PROFILE_AWARE_OPERATIONS,
} from "../src/prompts.js";
import {
  populatedProfileFields,
  profileBlock,
  workspacePromptProfile,
} from "../src/profileContext.js";

describe("prompts — novas operações Fase B (RF-4.3/4.4)", () => {
  // 1. Gerador de conexão fria (Tier 2)
  it("generate_cold_connection tem template versionado com sistema de DM", () => {
    const p = promptFor("generate_cold_connection");
    expect(p.version).toBe("1.1.0");
    expect(p.system).toContain("conexão fria");
    // Referencia a regra de escrita: sem palavras banidas, sem travessões, sem transições IA
    expect(p.system).toMatch(/sem palavras banidas|banned|palavras.*proibidas/i);
    expect(p.system).toMatch(/sem travessões|travessão/i);
  });

  it("buildMessages para generate_cold_connection usa variáveis do contacto", () => {
    const { system, user, version } = buildMessages("generate_cold_connection", {
      contact: "Ana Silva",
      topic: "Liderança em equipas",
      insight: "Aprendi a delegar com uma equipa pequena",
    });
    expect(version).toBe("1.1.0");
    expect(system).toContain("conexão fria");
    expect(user).toContain("Ana Silva");
    expect(user).toContain("Liderança");
  });

  // 2. Follow-up pós-comentário aprovado
  it("generate_follow_up tem template versionado com regras de DM", () => {
    const p = promptFor("generate_follow_up");
    expect(p.version).toBe("1.1.0");
    expect(p.system).toContain("follow-up");
    // DM regra: nunca abrir com "grato pela conexão"
    expect(p.system).toMatch(/grato pela conexão|nunca.*abrir/i);
  });

  it("buildMessages para generate_follow_up usa variáveis do contacto e contexto", () => {
    const { user } = buildMessages("generate_follow_up", {
      contact: "Carlos M.",
      detail: "Comentário sobre o post de liderança",
      topic: "Liderança",
    });
    expect(user).toContain("Carlos M.");
    expect(user).toContain("Comentário");
  });

  // 3. DM pós-conexão (48h)
  it("generate_post_connect_dm tem template versionado com regras de DM", () => {
    const p = promptFor("generate_post_connect_dm");
    expect(p.version).toBe("1.1.0");
    expect(p.system).toContain("48h");
    expect(p.system).toMatch(/grato pela conexão|nunca.*abrir.*grato/i);
  });

  it("buildMessages para generate_post_connect_dm inclui valor imediato e contacto", () => {
    const { user } = buildMessages("generate_post_connect_dm", {
      contact: "Marta",
      detail: "Setor hoteleiro",
      topic: "Gestão hoteleira",
    });
    expect(user).toContain("Marta");
    expect(user).toContain("Setor hoteleiro");
  });

  // 4. Conversão like/comentário → DM
  it("generate_dm_conversion tem template versionado com regras de DM", () => {
    const p = promptFor("generate_dm_conversion");
    expect(p.version).toBe("1.1.0");
    expect(p.system).toMatch(/converte|conversão/i);
    expect(p.system).toMatch(/grato pela conexão|nunca.*abrir.*grato/i);
  });

  it("buildMessages para generate_dm_conversion inclui trigger", () => {
    const { user } = buildMessages("generate_dm_conversion", {
      contact: "João",
      detail: "Gostou do post sobre eficiência",
      topic: "Eficiência operacional",
    });
    expect(user).toContain("João");
    expect(user).toContain("Gostou do post");
  });

  // 5. Comentário estratégico (por tipo de post)
  it("generate_strategic_comment tem template versionado com regras de comentário", () => {
    const p = promptFor("generate_strategic_comment");
    expect(p.version).toBe("1.1.0");
    expect(p.system).toContain("comentário estratégico");
    // Regras de humanização: sem estrutura fixa de 3 partes, sem citação isolada, sem máximas
    expect(p.system).toMatch(/sem estrutura fixa|sem.*3 partes|sem.*citação.*isolada|sem.*máximas/i);
    // Ângulo por postType
    expect(p.system).toMatch(/postType|tipo de post|técnico|motivacional|dados|polémico|inglês/i);
  });

  it("buildMessages para generate_strategic_comment usa postText e postType", () => {
    const { user } = buildMessages("generate_strategic_comment", {
      postText: "Novo estudo sobre eficiência energética",
      postType: "dados",
      contact: "Rui",
      topic: "Eficiência",
    });
    expect(user).toContain("Novo estudo");
    expect(user).toContain("dados");
    expect(user).toContain("Rui");
  });
});

describe("listPromptVersions — Fase B", () => {
  it("inclui todas as 5 novas operações", () => {
    const v = listPromptVersions();
    expect(v.generate_cold_connection).toBe("1.1.0");
    expect(v.generate_follow_up).toBe("1.1.0");
    expect(v.generate_post_connect_dm).toBe("1.1.0");
    expect(v.generate_dm_conversion).toBe("1.1.0");
    expect(v.generate_strategic_comment).toBe("1.1.0");
  });
});

describe("prompts — adapt_platform_variant (multi-canal)", () => {
  it("está incluído em PROFILE_AWARE_OPERATIONS e tem versão 1.2.0", () => {
    expect(PROFILE_AWARE_OPERATIONS).toContain("adapt_platform_variant");
    const p = promptFor("adapt_platform_variant");
    expect(p.version).toBe("1.2.0");
    expect(listPromptVersions().adapt_platform_variant).toBe("1.2.0");
  });

  it("inclui regras de escrita, sem travessões/clichês/emojis decorativos e formato nativo + separador de thread", () => {
    const p = promptFor("adapt_platform_variant");
    expect(p.system).toMatch(/sem palavras.*banidas|BANNED_WORDS/i);
    expect(p.system).toMatch(/sem travessões/i);
    expect(p.system).toMatch(/sem clichês/i);
    expect(p.system).toMatch(/sem emojis decorativos/i);
    expect(p.system).toContain("\\n---\\n");
    for (const platform of ["x", "threads", "bluesky", "mastodon", "linkedin"]) {
      expect(p.system).toContain(platform);
    }
  });

  it("buildMessages monta variáveis sourceBody, targetPlatform, maxChars e threadMode (single e thread)", () => {
    const single = buildMessages("adapt_platform_variant", {
      sourceBody: "Texto original sobre liderança prática.",
      targetPlatform: "bluesky",
      maxChars: "300",
      threadMode: "single",
    });
    expect(single.version).toBe("1.2.0");
    expect(single.user).toContain("Texto original sobre liderança prática.");
    expect(single.user).toContain("bluesky");
    expect(single.user).toContain("300");
    expect(single.user).toContain("single");

    const thread = buildMessages("adapt_platform_variant", {
      sourceBody: "Texto longo dividido em pontos.",
      targetPlatform: "x",
      maxChars: "280",
      threadMode: "thread",
      feedback: "Remove travessões.",
    });
    expect(thread.user).toContain("x");
    expect(thread.user).toContain("280");
    expect(thread.user).toContain("thread");
    expect(thread.user).toContain("---");
    expect(thread.user).toContain("Remove travessões.");
  });

  it("injeta Voice DNA do perfil e EVIDENCE_INTEGRITY_RULE quando há evidências", () => {
    const { context: withEvidence } = workspacePromptProfile(
      {
        persona: "P3",
        voice: { tone: "direto e analítico", audience: "CTOs", language: "pt-PT" },
        profile: { niche: "arquitetura cloud", bannedFramings: ["disruptivo"] },
      },
      [
        {
          claim: "reduzimos latência em 40%",
          number: "40%",
          source: "telemetria Q2",
          occurred_on: "2026-06-15",
        },
      ],
    );

    const msgWithEvidence = buildMessages(
      "adapt_platform_variant",
      {
        sourceBody: "Reduzimos latência em 40%.",
        targetPlatform: "threads",
        maxChars: "500",
        threadMode: "single",
      },
      { profile: withEvidence },
    );

    expect(msgWithEvidence.system).toContain("arquitetura cloud");
    expect(msgWithEvidence.system).toContain("direto e analítico");
    expect(msgWithEvidence.system).toContain("disruptivo");
    expect(msgWithEvidence.system).toContain("40%");
    expect(msgWithEvidence.system).toContain("Integridade factual");

    const { context: withoutEvidence } = workspacePromptProfile(
      {
        persona: "P3",
        voice: { tone: "direto e analítico", audience: "CTOs", language: "pt-PT" },
        profile: { niche: "arquitetura cloud" },
      },
      [],
    );
    const msgWithoutEvidence = buildMessages(
      "adapt_platform_variant",
      {
        sourceBody: "Texto sem números.",
        targetPlatform: "mastodon",
        maxChars: "500",
        threadMode: "single",
      },
      { profile: withoutEvidence },
    );
    expect(msgWithoutEvidence.system).toContain("arquitetura cloud");
    expect(msgWithoutEvidence.system).not.toContain("Integridade factual");
  });
});

describe("migration 20260924000000_ai_runs_adapt_variant_operation.sql", () => {
  const migrationPath = fileURLToPath(
    new URL(
      "../../../supabase/migrations/20260924000000_ai_runs_adapt_variant_operation.sql",
      import.meta.url,
    ),
  );
  const rawSql = readFileSync(migrationPath, "utf8");
  const normalized = rawSql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  it("é estritamente aditiva e idempotente na atualização dinâmica da CHECK constraint", () => {
    expect(normalized).not.toMatch(/\bdrop\s+table\b/);
    expect(normalized).not.toMatch(/\btruncate\s+table\b/);
    expect(normalized).toContain("pg_constraint");
    expect(normalized).toContain("drop constraint if exists ai_runs_operation_check");
    expect(normalized).toContain("add constraint ai_runs_operation_check");
  });

  it("inclui adapt_platform_variant na migration 20260924000000 e todas as operações de AiOperationSchema na migration mais recente", () => {
    const match = normalized.match(/check\s*\(\s*operation\s+in\s*\(([\s\S]*?)\)\s*\)/i);
    expect(match).not.toBeNull();
    const ops = (match![1] ?? "")
      .split(",")
      .map((s) => s.replace(/['"\s]/g, ""))
      .filter(Boolean);

    expect(ops).toContain("adapt_platform_variant");

    const studioMigrationPath = fileURLToPath(
      new URL(
        "../../../supabase/migrations/20261004000000_profile_studio_data.sql",
        import.meta.url,
      ),
    );
    const studioNormalized = readFileSync(studioMigrationPath, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\n]*/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const studioMatch = studioNormalized.match(/check\s*\(\s*operation\s+in\s*\(([\s\S]*?)\)\s*\)/i);
    expect(studioMatch).not.toBeNull();
    const studioOps = (studioMatch![1] ?? "")
      .split(",")
      .map((s) => s.replace(/['"\s]/g, ""))
      .filter(Boolean);

    for (const op of AiOperationSchema.options) {
      expect(studioOps).toContain(op);
    }
  });
});

describe("prompts — Estúdio de Perfil (audit_profile_section e generate_section_proposals)", () => {
  it("ambas estão incluídas em PROFILE_AWARE_OPERATIONS com versão 1.1.0", () => {
    expect(PROFILE_AWARE_OPERATIONS).toContain("audit_profile_section");
    expect(PROFILE_AWARE_OPERATIONS).toContain("generate_section_proposals");
    expect(promptFor("audit_profile_section").version).toBe("1.1.0");
    expect(promptFor("generate_section_proposals").version).toBe("1.1.0");
  });

  it("buildMessages injeta Voice DNA e monta sectionKey/sectionContent corretamente", () => {
    const { context } = workspacePromptProfile(
      { persona: "P2", voice: { tone: "executivo direto", audience: "Diretores", language: "pt-PT" }, profile: { niche: "Segurança Corporativa" } },
      [],
    );
    const auditMsg = buildMessages(
      "audit_profile_section",
      { sectionKey: "hero", sectionLabel: "Headline & Hero", sectionContent: "Security Manager" },
      { profile: context },
    );
    expect(auditMsg.system).toContain("Segurança Corporativa");
    expect(auditMsg.user).toContain("Headline & Hero");
    expect(auditMsg.user).toContain("Security Manager");

    const propMsg = buildMessages(
      "generate_section_proposals",
      { sectionKey: "about", sectionLabel: "Sobre", sectionContent: "Texto atual" },
      { profile: context },
    );
    expect(propMsg.system).toContain("Executivo");
    expect(propMsg.user).toContain("Texto atual");
  });
});

describe("P2-7 — Biblioteca de Referência no profileBlock e workspacePromptProfile", () => {
  it("injeta guias ativos na secção de Documentos de referência do system prompt", () => {
    const profile = workspacePromptProfile(
      { persona: "P3", voice: { tone: "direto", language: "pt-PT" }, profile: { niche: "SaaS B2B" } },
      [],
      [
        {
          title: "Manual de Marca 2026",
          description: "Evitar jargão corporativo e privilegiar verbos concretos.",
          content_type: "branding",
          is_active: true,
        },
        {
          title: "Guia Inativo",
          description: "Não deve entrar",
          content_type: "voice",
          is_active: false,
        },
      ],
    );

    expect(profile.context.references).toHaveLength(1);
    expect(profile.context.references?.[0]?.category).toBe("Branding");
    expect(populatedProfileFields(profile.context)).toContain("references");

    const rendered = profileBlock(profile.context);
    expect(rendered).toContain("Documentos de referência do workspace");
    expect(rendered).toContain("[Branding] Manual de Marca 2026");
    expect(rendered).not.toContain("Guia Inativo");
  });
});