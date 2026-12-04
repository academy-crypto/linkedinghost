import type { Contact, Lead, RedactionRule, StoryBankItem, Workspace } from "@ghost/domain";

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export function exportStoriesToCsv(stories: readonly StoryBankItem[]): string {
  return toCsv(
    ["Título", "Categorias", "Contexto", "Facto", "Métrica", "Sensível NDA", "Usos", "Último uso", "Criado em"],
    stories.map((s) => [
      s.title,
      s.categories.join("; "),
      s.context,
      s.fact,
      s.number ?? "",
      s.sensitive ? "Sim" : "Não",
      s.reuseCount,
      s.lastUsedAt ?? "",
      s.createdAt,
    ]),
  );
}

export function exportStoriesToMarkdown(stories: readonly StoryBankItem[]): string {
  const lines: string[] = [
    "# Banco de Histórias — Ghost Profile",
    "",
    `Exportado em: ${new Date().toLocaleDateString("pt-PT")}`,
    `Total de histórias: ${stories.length}`,
    "",
  ];

  for (const s of stories) {
    lines.push(`## ${s.title}${s.sensitive ? " [NDA]" : ""}`);
    lines.push(`- **Categorias:** ${s.categories.join(", ")}`);
    lines.push(`- **Usos:** ${s.reuseCount}${s.lastUsedAt ? ` · Último uso: ${s.lastUsedAt}` : ""}`);
    if (s.number) lines.push(`- **Métrica:** ${s.number}`);
    lines.push("", `**Contexto:** ${s.context}`, "", `**Facto / Viragem:** ${s.fact}`, "", "---", "");
  }

  return lines.join("\n");
}

export function exportContactsToCsv(contacts: readonly Contact[]): string {
  return toCsv(
    ["Nome", "Empresa", "Cargo", "Tier", "Prioridade", "Fase", "LinkedIn", "Email", "Interações registadas", "Última interação", "Última DM", "Notas"],
    contacts.map((c) => [
      c.name,
      c.company ?? "",
      c.role ?? "",
      c.tier,
      c.priority,
      c.connectionPhase,
      c.linkedinUrl ?? "",
      c.email ?? "",
      c.interactionHistory?.length ?? (c.lastInteractionAt ? 1 : 0),
      c.lastInteractionAt ?? "",
      c.lastDMAt ?? "",
      c.notes ?? "",
    ]),
  );
}

export function exportLeadsToCsv(leads: readonly Lead[]): string {
  return toCsv(
    ["Nome", "Empresa", "Cargo", "Estado", "Tier", "Origem", "LinkedIn", "Email", "Abordagens registadas", "Último contacto", "Notas"],
    leads.map((l) => [
      l.name,
      l.company ?? "",
      l.position ?? "",
      l.status,
      l.tier,
      l.source,
      l.linkedinUrl ?? "",
      l.email ?? "",
      l.interactionHistory?.length ?? (l.lastContactAt ? 1 : 0),
      l.lastContactAt ?? "",
      l.notes ?? "",
    ]),
  );
}

export function exportEditorialArchiveMarkdown(params: {
  workspace: Pick<Workspace, "name" | "persona" | "voice">;
  stories: readonly StoryBankItem[];
  evidences: ReadonlyArray<{ claim: string; number?: string | null; source: string; date: string }>;
  redactionRules: readonly RedactionRule[];
  contacts: readonly Contact[];
}): string {
  const { workspace, stories, evidences, redactionRules, contacts } = params;
  const lines: string[] = [
    `# Acervo Editorial — ${workspace.name}`,
    "",
    `- **Persona:** ${workspace.persona}`,
    `- **Tom de voz:** ${workspace.voice.tone}`,
    `- **Audiência:** ${workspace.voice.audience}`,
    `- **Idioma:** ${workspace.voice.language}`,
    `- **Exportado em:** ${new Date().toISOString()}`,
    "",
    "---",
    "",
    `## Histórias (${stories.length})`,
    "",
  ];

  if (stories.length === 0) {
    lines.push("_Sem histórias registadas._", "");
  } else {
    for (const s of stories) {
      lines.push(`### ${s.title}${s.sensitive ? " [NDA]" : ""}`);
      lines.push(`- Categorias: ${s.categories.join(", ")} · Usos: ${s.reuseCount}`);
      if (s.number) lines.push(`- Métrica: ${s.number}`);
      lines.push("", s.context, "", s.fact, "");
    }
  }

  lines.push(`## Evidências Verificadas (${evidences.length})`, "");
  if (evidences.length === 0) {
    lines.push("_Sem evidências registadas._", "");
  } else {
    for (const e of evidences) {
      lines.push(`- ${e.number ? `**${e.number}** — ` : ""}${e.claim} _(fonte: ${e.source}, ${e.date})_`);
    }
    lines.push("");
  }

  lines.push(`## Regras NDA Ativas (${redactionRules.filter((r) => r.isActive).length})`, "");
  for (const r of redactionRules.filter((x) => x.isActive)) {
    lines.push(`- \`${r.forbiddenTerm}\` → \`${r.substituteTerm}\``);
  }
  lines.push("");

  lines.push(`## Contactos na Rede (${contacts.length})`, "");
  for (const c of contacts) {
    lines.push(
      `- **${c.name}**${c.company ? ` (${c.company})` : ""} · Tier ${c.tier} · ${c.connectionPhase}`,
    );
  }

  return lines.join("\n");
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
