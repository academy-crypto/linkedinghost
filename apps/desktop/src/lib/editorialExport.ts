import type {
  Contact,
  ContentItem,
  KeywordProfile,
  Lead,
  MaturitySnapshot,
  MediaItem,
  ProfileSnapshot,
  RedactionRule,
  StoryBankItem,
  Workspace,
} from "@ghost/domain";
import { rotuloEstadoPost } from "./copy";

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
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

export function exportContentToMarkdown(
  items: readonly ContentItem[],
  workspaceName?: string,
): string {
  const header = workspaceName
    ? `# Publicações & Rascunhos — ${workspaceName}`
    : "# Publicações & Rascunhos — Ghost Profile";
  const lines: string[] = [
    header,
    "",
    `Exportado em: ${new Date().toISOString()}`,
    `Total de conteúdos: ${items.length}`,
    "",
  ];

  if (items.length === 0) {
    lines.push("_Sem conteúdos registados._", "");
    return lines.join("\n");
  }

  for (const item of items) {
    const statusLabel = rotuloEstadoPost(item.status);
    const refDate = item.publishedAt ?? item.scheduledFor ?? item.updatedAt;
    lines.push(`## ${item.topic} [${statusLabel}]`);
    lines.push(`- **Tipo:** ${item.type} · **Origem:** ${item.source} · **Data:** ${refDate}`);
    if (item.keywordsUsed.length > 0) {
      lines.push(`- **Palavras-chave:** ${item.keywordsUsed.join(", ")}`);
    }
    if (item.hashtags.length > 0) {
      lines.push(`- **Hashtags:** ${item.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}`);
    }
    lines.push("", item.body || "_Sem corpo de texto._");
    if (item.cta) {
      lines.push("", `**CTA:** ${item.cta}`);
    }
    lines.push("", "---", "");
  }

  return lines.join("\n");
}

export function exportEditorialArchiveMarkdown(params: {
  workspace: Pick<Workspace, "name" | "persona" | "voice"> & {
    profile?: ProfileSnapshot | null;
  };
  stories: readonly StoryBankItem[];
  evidences: ReadonlyArray<{ claim: string; number?: string | null; source: string; date: string }>;
  redactionRules: readonly RedactionRule[];
  contacts: readonly Contact[];
  contentItems?: readonly ContentItem[];
  mediaItems?: readonly MediaItem[];
  keywords?: KeywordProfile | null;
  leads?: readonly Lead[];
  maturitySnapshots?: readonly MaturitySnapshot[];
  profile?: ProfileSnapshot | null;
}): string {
  const {
    workspace,
    stories,
    evidences,
    redactionRules,
    contacts,
    contentItems,
    mediaItems,
    keywords,
    leads,
    maturitySnapshots,
    profile,
  } = params;
  const resolvedProfile = profile ?? workspace.profile ?? null;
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
  ];

  if (resolvedProfile || keywords) {
    lines.push("## Topic DNA & Palavras-chave", "");
    if (resolvedProfile?.niche) lines.push(`- **Nicho / Topic DNA:** ${resolvedProfile.niche}`);
    if (resolvedProfile?.audiencePriority) {
      lines.push(`- **Público prioritário:** ${resolvedProfile.audiencePriority}`);
    }
    if (resolvedProfile?.bannedFramings && resolvedProfile.bannedFramings.length > 0) {
      lines.push(`- **Enquadramentos banidos:** ${resolvedProfile.bannedFramings.join("; ")}`);
    }
    if (resolvedProfile?.vocabulary && resolvedProfile.vocabulary.length > 0) {
      lines.push(`- **Vocabulário a evitar:** ${resolvedProfile.vocabulary.join(", ")}`);
    }
    if (keywords?.priorityKeywords && keywords.priorityKeywords.length > 0) {
      lines.push(`- **Palavras-chave prioritárias:** ${keywords.priorityKeywords.join(", ")}`);
    }
    if (keywords?.differentiationKeywords && keywords.differentiationKeywords.length > 0) {
      lines.push(`- **Palavras-chave de diferenciação:** ${keywords.differentiationKeywords.join(", ")}`);
    }
    lines.push("");
  }

  lines.push(`## Histórias (${stories.length})`, "");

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

  if (contentItems !== undefined) {
    lines.push(`## Conteúdos & Rascunhos (${contentItems.length})`, "");
    if (contentItems.length === 0) {
      lines.push("_Sem conteúdos registados._", "");
    } else {
      for (const item of contentItems) {
        const refDate = item.publishedAt ?? item.scheduledFor ?? item.updatedAt;
        lines.push(`### ${item.topic} [${rotuloEstadoPost(item.status)}]`);
        lines.push(`- Tipo: ${item.type} · Data: ${refDate}`);
        lines.push("", item.body || "_Sem texto._", "");
      }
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

  const activeRules = redactionRules.filter((x) => x.isActive);
  const inactiveRules = redactionRules.filter((x) => !x.isActive);
  lines.push(`## Regras NDA (${activeRules.length} ativas · ${inactiveRules.length} inativas)`, "");
  for (const r of activeRules) {
    lines.push(`- \`${r.forbiddenTerm}\` → \`${r.substituteTerm}\``);
  }
  for (const r of inactiveRules) {
    lines.push(`- [Inativa] \`${r.forbiddenTerm}\` → \`${r.substituteTerm}\``);
  }
  lines.push("");

  if (mediaItems !== undefined) {
    lines.push(`## Biblioteca de Media (${mediaItems.length})`, "");
    if (mediaItems.length === 0) {
      lines.push("_Sem ficheiros de media registados._", "");
    } else {
      for (const m of mediaItems) {
        lines.push(`- **${m.originalName}** (${m.kind} · ${m.mime} · ${m.size} bytes)`);
      }
      lines.push("");
    }
  }

  lines.push(`## Contactos na Rede (${contacts.length})`, "");
  for (const c of contacts) {
    const details = [
      `Tier ${c.tier}`,
      c.connectionPhase,
      c.email || null,
      c.linkedinUrl || null,
      c.interactionHistory?.length ? `${c.interactionHistory.length} interações` : null,
    ].filter(Boolean);
    lines.push(`- **${c.name}**${c.company ? ` (${c.company})` : ""} · ${details.join(" · ")}`);
    if (c.notes?.trim()) lines.push(`  - Notas: ${c.notes.trim()}`);
  }

  if (leads !== undefined) {
    lines.push("", `## Leads & Pipeline (${leads.length})`, "");
    if (leads.length === 0) {
      lines.push("_Sem leads registadas._");
    } else {
      for (const l of leads) {
        const details = [
          l.status,
          `Tier ${l.tier}`,
          l.email || null,
          l.linkedinUrl || null,
          l.interactionHistory?.length ? `${l.interactionHistory.length} interações` : null,
        ].filter(Boolean);
        lines.push(`- **${l.name}**${l.company ? ` (${l.company})` : ""} · ${details.join(" · ")}`);
        if (l.notes?.trim()) lines.push(`  - Notas: ${l.notes.trim()}`);
      }
    }
  }

  if (maturitySnapshots !== undefined) {
    lines.push("", `## Histórico de Maturidade & SSI (${maturitySnapshots.length})`, "");
    if (maturitySnapshots.length === 0) {
      lines.push("_Sem medições registadas._");
    } else {
      for (const snap of maturitySnapshots) {
        lines.push(
          `- ${snap.computedAt} · Nível ${snap.level}${snap.selfReportedSSI !== null ? ` · SSI ${snap.selfReportedSSI}/100` : ""}`,
        );
      }
    }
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
