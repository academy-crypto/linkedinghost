import { useEffect, useState } from "react";
import { Magnet } from "lucide-react";
import { useAppStore } from "./lib/appState";
import Icon from "./components/Icon";
import { Card, CardHeader, Button, EmptyState, StatusBadge, PageHeader } from "./components/ui";
import type { Lead, LeadSource, LeadStatus, LeadTier } from "@ghost/domain";

/**
 * Lead Magnet — funil de captação de leads. Oportunidades de negócio em
 * estágios de conversão: new → contacted → qualified → nurturing → converted
 * (ou lost), com tier de prioridade (1/2/3) e origem de captação. Dados
 * cifrados em repouso no SQLite real + sync cloud.
 */

const STATUS_CONFIG: Record<LeadStatus, { label: string; color: string; bar: string }> = {
  new: { label: "Novo", color: "bg-surface text-on-surface-variant", bar: "#8f9094" },
  contacted: { label: "Contactado", color: "bg-secondary text-secondary-foreground", bar: "#c1cab3" },
  qualified: { label: "Qualificado", color: "bg-primary text-primary-foreground", bar: "#dac76a" },
  nurturing: { label: "Nurturing", color: "bg-[#3a2f0a] text-[#e4c56a]", bar: "#b45309" },
  converted: { label: "Convertido", color: "bg-[#2b3323] text-[#c1cab3]", bar: "#97a24f" },
  lost: { label: "Perdido", color: "bg-[#3a2f0a] text-[#e4c56a]", bar: "#8a5a12" },
};

const TIER_LABEL: Record<LeadTier, string> = {
  1: "Tier 1 · Alto potencial",
  2: "Tier 2 · Médio",
  3: "Tier 3 · A monitorizar",
};

const TIER_COLOR: Record<LeadTier, string> = {
  1: "bg-primary text-primary-foreground",
  2: "bg-secondary text-secondary-foreground",
  3: "bg-surface text-on-surface-variant",
};

const SOURCE_LABEL: Record<LeadSource, string> = {
  post_comment: "Comentário em post",
  dm_inbound: "DM recebida",
  connection_request: "Pedido de conexão",
  manual: "Manual",
  campaign: "Campanha",
};

const FUNNEL_ORDER: LeadStatus[] = ["new", "contacted", "qualified", "nurturing", "converted", "lost"];

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";

/** Mini-gráfico de funil (CSS — sem dependência de charts). */
function FunnelBars({ byStatus }: { byStatus: Record<LeadStatus, number> }) {
  const max = Math.max(1, ...FUNNEL_ORDER.map((s) => byStatus[s] ?? 0));
  return (
    <div className="space-y-2" role="img" aria-label="Distribuição de leads por estágio do funil">
      {FUNNEL_ORDER.map((status) => {
        const count = byStatus[status] ?? 0;
        const pct = Math.round((count / max) * 100);
        return (
          <div key={status} className="flex items-center gap-2 text-xs">
            <span className="w-24 shrink-0 text-on-surface-variant">{STATUS_CONFIG[status].label}</span>
            <div className="h-3 flex-1 overflow-hidden bg-surface">
              <div
                className="h-full"
                style={{ width: `${pct}%`, backgroundColor: STATUS_CONFIG[status].bar }}
              />
            </div>
            <span className="w-8 shrink-0 text-right font-medium text-on-surface">{count}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function LeadsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filter, setFilter] = useState<LeadStatus | "all">("all");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [source, setSource] = useState<LeadSource>("manual");
  const [tier, setTier] = useState<LeadTier>(2);

  useEffect(() => {
    if (!ws) return;
    appState.store.listLeads(ws.id).then(setLeads);
  }, [ws?.id]);

  const stats = ws ? appState.store.leadStats(ws.id) : null;
  const visible = filter === "all" ? leads : leads.filter((l) => l.status === filter);

  const handleAdd = async () => {
    if (!ws || !name.trim()) return;
    const lead = await appState.store.createLead({
      workspaceId: ws.id,
      name: name.trim(),
      email: email.trim() || undefined,
      company: company.trim() || undefined,
      position: position.trim() || undefined,
      linkedinUrl: linkedinUrl.trim() || undefined,
      source,
      tier,
    });
    setLeads((prev) => [lead, ...prev]);
    setName(""); setEmail(""); setCompany(""); setPosition(""); setLinkedinUrl("");
    setSource("manual"); setTier(2);
  };

  const handleStatusChange = async (id: string, status: LeadStatus) => {
    const updated = await appState.store.updateLead(id, { status });
    if (updated) setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
  };

  const handleRemove = async (id: string) => {
    await appState.store.removeLead(id);
    setLeads((prev) => prev.filter((l) => l.id !== id));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lead Magnet"
        subtitle="Funil de captação de oportunidades — cada lead avança até conversão (ou perda)."
      />

      {/* Estatísticas + mini funil */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Total de leads</p>
          <p className="mt-1 font-mono text-3xl font-bold text-on-surface">{stats?.total ?? 0}</p>
        </Card>
        <Card>
          <p className="font-mono text-xs uppercase tracking-wider text-on-surface-variant">Taxa de conversão</p>
          <p className="mt-1 font-mono text-3xl font-bold text-primary">{stats?.conversionRate ?? 0}%</p>
        </Card>
        <Card>
          <p className="mb-2 font-mono text-xs uppercase tracking-wider text-on-surface-variant">Funil</p>
          {stats && <FunnelBars byStatus={stats.byStatus} />}
        </Card>
      </div>

      {/* Novo lead */}
      <Card>
        <CardHeader>Novo lead</CardHeader>
        <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome *" aria-label="Nome do lead" data-testid="lead-name" className={FIELD_CLASS} />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" aria-label="Email do lead" data-testid="lead-email" className={FIELD_CLASS} />
          <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Empresa" aria-label="Empresa do lead" data-testid="lead-company" className={FIELD_CLASS} />
          <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Função" aria-label="Função do lead" data-testid="lead-position" className={FIELD_CLASS} />
          <input value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="URL LinkedIn" aria-label="URL LinkedIn do lead" data-testid="lead-linkedin" className={FIELD_CLASS} />
          <select value={source} onChange={(e) => setSource(e.target.value as LeadSource)} aria-label="Origem do lead" data-testid="lead-source" className={FIELD_CLASS}>
            {(Object.keys(SOURCE_LABEL) as LeadSource[]).map((s) => (
              <option key={s} value={s}>{SOURCE_LABEL[s]}</option>
            ))}
          </select>
          <select value={tier} onChange={(e) => setTier(Number(e.target.value) as LeadTier)} aria-label="Tier do lead" data-testid="lead-tier" className={FIELD_CLASS}>
            <option value={1}>Tier 1 · Alto potencial</option>
            <option value={2}>Tier 2 · Médio</option>
            <option value={3}>Tier 3 · A monitorizar</option>
          </select>
        </div>
        <Button onClick={() => void handleAdd()} disabled={!name.trim()} className="mt-3" data-testid="lead-add">
          Adicionar lead
        </Button>
      </Card>

      {/* Filtro por estágio */}
      <div className="flex flex-wrap gap-1">
        {(["all", ...FUNNEL_ORDER] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            aria-pressed={filter === s}
            className={`px-3 py-1.5 text-sm ${filter === s ? "bg-primary text-primary-foreground" : "text-on-surface-variant hover:bg-surface-container"}`}
          >
            {s === "all" ? "Todos" : STATUS_CONFIG[s].label}
          </button>
        ))}
      </div>

      {/* Lista */}
      <Card>
        <CardHeader>Leads ({visible.length})</CardHeader>
        {visible.length === 0 ? (
          <EmptyState message="Nenhum lead neste estágio. Adiciona o primeiro acima." icon={<Icon icon={Magnet} />} />
        ) : (
          <ul className="divide-y">
            {visible.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-on-surface">{l.name}</div>
                  <div className="text-xs text-on-surface-variant">
                    {[l.position, l.company].filter(Boolean).join(" · ") || "—"}
                    {l.email && <span className="ml-2">{l.email}</span>}
                    {l.source !== "manual" && <span className="ml-2 text-primary">{SOURCE_LABEL[l.source]}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge status={l.status} label={STATUS_CONFIG[l.status].label} colorMap={Object.fromEntries(FUNNEL_ORDER.map((s) => [s, STATUS_CONFIG[s].color]))} />
                  <span className={`px-2 py-0.5 text-xs font-medium ${TIER_COLOR[l.tier]}`}>{TIER_LABEL[l.tier].split(" · ")[0]}</span>
                  <select
                    value={l.status}
                    onChange={(e) => void handleStatusChange(l.id, e.target.value as LeadStatus)}
                    aria-label={`Mudar estágio de ${l.name}`}
                    className="border border-outline-variant bg-surface px-2 py-1 text-xs text-on-surface"
                  >
                    {FUNNEL_ORDER.map((s) => (
                      <option key={s} value={s}>{STATUS_CONFIG[s].label}</option>
                    ))}
                  </select>
                  <Button variant="danger" onClick={() => void handleRemove(l.id)} className="shrink-0" aria-label={`Remover lead ${l.name}`}>
                    Remover
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
