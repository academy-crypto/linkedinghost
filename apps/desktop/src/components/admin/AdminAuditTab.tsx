import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Search, Terminal } from "lucide-react";
import type { AdminWorkspaceOverview, AppStore, AuditEventItem } from "../../lib/store";
import { mensagemDeErro } from "../../lib/copy";
import Icon from "../Icon";
import { formatDateTimePt } from "./adminTypes";

interface AdminAuditTabProps {
  store: AppStore;
  workspaces: AdminWorkspaceOverview[];
  workspaceNames: Record<string, string>;
}

const PAGE_SIZE = 25;

function downloadFile(filename: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: unknown): string {
  const text = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export default function AdminAuditTab({
  store,
  workspaces,
  workspaceNames,
}: AdminAuditTabProps) {
  const [events, setEvents] = useState<AuditEventItem[]>([]);
  const [workspaceFilter, setWorkspaceFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const loadEvents = useCallback(
    async (offset = 0, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const rows = await store.listAuditEvents({
          ...(workspaceFilter ? { workspaceId: workspaceFilter } : {}),
          ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
          limit: PAGE_SIZE,
          offset,
        });
        setEvents((prev) => (append ? [...prev, ...rows] : rows));
        setHasMore(rows.length === PAGE_SIZE);
      } catch (err) {
        setError(mensagemDeErro(err, "Não foi possível carregar o registo de auditoria."));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [store, workspaceFilter, actionFilter],
  );

  useEffect(() => {
    void loadEvents(0, false);
  }, [loadEvents]);

  const handleExportJson = () => {
    downloadFile(
      `ghost-audit-${new Date().toISOString().slice(0, 10)}.json`,
      "application/json;charset=utf-8",
      JSON.stringify(events, null, 2),
    );
  };

  const handleExportCsv = () => {
    const header = [
      "id",
      "createdAt",
      "action",
      "workspaceId",
      "actorUserId",
      "entityType",
      "entityId",
      "payload",
    ].join(",");
    const lines = events.map((ev) =>
      [
        escapeCsvCell(ev.id),
        escapeCsvCell(ev.createdAt),
        escapeCsvCell(ev.action),
        escapeCsvCell(ev.workspaceId ?? ""),
        escapeCsvCell(ev.actorUserId ?? ""),
        escapeCsvCell(ev.entityType ?? ""),
        escapeCsvCell(ev.entityId ?? ""),
        escapeCsvCell(ev.payload),
      ].join(","),
    );
    downloadFile(
      `ghost-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8",
      [header, ...lines].join("\n"),
    );
  };

  return (
    <div className="space-y-5">
      <h2 className="sr-only">Registo de Auditoria</h2>

      {/* Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-56">
            <label htmlFor="audit-workspace-filter" className="sr-only">
              Filtrar auditoria por workspace
            </label>
            <select
              id="audit-workspace-filter"
              value={workspaceFilter}
              onChange={(e) => setWorkspaceFilter(e.target.value)}
              className="w-full px-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
            >
              <option value="">Todos os workspaces</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full sm:w-64">
            <label htmlFor="audit-action-filter" className="sr-only">
              Filtrar por ação
            </label>
            <Icon
              icon={Search}
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none"
            />
            <input
              id="audit-action-filter"
              type="search"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="Filtrar ação (ex.: billing_request)..."
              className="w-full pl-9 pr-3 h-[38px] text-[13px] rounded-sm bg-surface-container border border-outline-variant text-on-surface focus:border-primary"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadEvents(0, false)}
            className="inline-flex items-center gap-1.5 px-3 h-[38px] rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors"
          >
            <Icon icon={RefreshCw} size={14} />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={events.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-40"
          >
            <Icon icon={Download} size={14} />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            disabled={events.length === 0}
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-40"
          >
            <Icon icon={Download} size={14} />
            <span>Exportar JSON</span>
          </button>
        </div>
      </div>

      {/* Content */}
      <section className="rounded-md bg-surface-container border border-outline-variant overflow-hidden">
        {error ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <p className="text-sm text-error font-medium">{error}</p>
            <button
              type="button"
              onClick={() => void loadEvents(0, false)}
              className="px-4 h-9 rounded-sm bg-primary text-primary-foreground text-[13px] font-medium"
            >
              Tentar novamente
            </button>
          </div>
        ) : loading ? (
          <div role="status" aria-busy="true" className="p-4 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 rounded-sm bg-surface-container-low animate-pulse" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Icon icon={Terminal} size={24} className="text-on-surface-variant mx-auto" />
            <p className="text-sm text-on-surface font-medium">
              Nenhum evento de auditoria encontrado.
            </p>
            <p className="text-xs text-on-surface-variant">
              Ajusta os filtros ou executa uma ação administrativa para registar novos eventos.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <caption className="sr-only">Eventos de auditoria da plataforma</caption>
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    <th scope="col" className="py-3 px-4">
                      Data
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Ação
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Workspace
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Ator
                    </th>
                    <th scope="col" className="py-3 px-4">
                      Detalhes
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                  {events.map((ev) => {
                    const wsName = ev.workspaceId
                      ? workspaceNames[ev.workspaceId] ?? ev.workspaceId.slice(0, 8)
                      : "Plataforma";
                    const payloadPreview = Object.keys(ev.payload ?? {}).length
                      ? JSON.stringify(ev.payload)
                      : "—";

                    return (
                      <tr key={ev.id} className="hover:bg-surface-container-low/50">
                        <td className="py-3 px-4 font-mono text-xs text-on-surface-variant whitespace-nowrap tabular-nums">
                          {formatDateTimePt(ev.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-medium text-on-surface">
                          {ev.action}
                        </td>
                        <td className="py-3 px-4 text-[13px] text-on-surface">{wsName}</td>
                        <td className="py-3 px-4 font-mono text-xs text-on-surface-variant">
                          {ev.actorUserId ? ev.actorUserId.slice(0, 8) : "Sistema"}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-on-surface-variant max-w-xs truncate">
                          {payloadPreview}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasMore && (
              <div className="p-4 border-t border-outline-variant bg-surface-container-low flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadEvents(events.length, true)}
                  className="px-4 h-9 rounded-sm bg-surface border border-outline-variant text-[13px] font-medium text-on-surface hover:bg-surface-container transition-colors disabled:opacity-50"
                >
                  {loadingMore ? "A carregar..." : "Carregar mais"}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
