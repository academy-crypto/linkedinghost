import { describe, expect, it } from "vitest";
import { buildMessages, promptFor, listPromptVersions } from "../src/prompts.js";

describe("prompts — novas operações Fase B (RF-4.3/4.4)", () => {
  // 1. Gerador de conexão fria (Tier 2)
  it("generate_cold_connection tem template versionado com sistema de DM", () => {
    const p = promptFor("generate_cold_connection");
    expect(p.version).toBe("1.0.0");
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
    expect(version).toBe("1.0.0");
    expect(system).toContain("conexão fria");
    expect(user).toContain("Ana Silva");
    expect(user).toContain("Liderança");
  });

  // 2. Follow-up pós-comentário aprovado
  it("generate_follow_up tem template versionado com regras de DM", () => {
    const p = promptFor("generate_follow_up");
    expect(p.version).toBe("1.0.0");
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
    expect(p.version).toBe("1.0.0");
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
    expect(p.version).toBe("1.0.0");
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
    expect(p.version).toBe("1.0.0");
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
    expect(v.generate_cold_connection).toBe("1.0.0");
    expect(v.generate_follow_up).toBe("1.0.0");
    expect(v.generate_post_connect_dm).toBe("1.0.0");
    expect(v.generate_dm_conversion).toBe("1.0.0");
    expect(v.generate_strategic_comment).toBe("1.0.0");
  });
});