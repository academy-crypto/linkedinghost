import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import Icon from "../Icon";
import { mensagemDeErro } from "../../lib/copy";
import type { AppStore, AuditEventItem } from "../../lib/store";

interface WorkspaceAuditLogPanelProps {
  store: AppStore;
  workspaceId: string;
}

const ACTION_LABELS: Record<string, string> = {
  "workspace.updated": "Identidade ou voz atualizada",
  "redaction_rule.created": "Regra de confidencialidade criada",
  "redaction_rule.updated": "Regra de confidencialidade atualizada",
  "redaction_rule.deleted": "Regra de confidencialidade removida",
  "member.invited": "Convite enviado para membro",
  "member.added": "Membro adicionado ao workspace",
  "member.role_updated": "Função de membro atualizada",
  "member.removed": "Membro removido do workspace",
  "invitation.revoked": "Convite pendente cancelado",
  "api_key.created": "Chave de integração criada",
  "api_key.revoked": "Chave de integração revogada",
  "content.published": "Publicação efetuada",
  "content.scheduled": "Publicação agendada",
};

function formatAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, " ");
}

export default function WorkspaceAuditLogPanel({
  store,
  workspaceId,
}: WorkspaceAuditLogPanelProps) {
  const [events, setEvents] = useState<AuditEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await store.listAuditEvents({
        workspaceId,
        limit: 25,
        offset: 0,
      });
      setEvents(list);
    } catch (err) {
      setError(mensagemDeErro(err, "Não foi possível carregar o registo de atividade."));
    } finally {
      setLoading(false);
    }
  }, [store, workspaceId]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const query = filterText.trim().toLowerCase();
  const filtered = query
    ? events.filter(
        (ev) =>
          ev.action.toLowerCase().includes(query) ||
          formatAuditAction(ev.action).toLowerCase().includes(query) ||
          (ev.entityType ?? "").toLowerCase().includes(query),
      )
    : events;

  return (
    <section
      aria-labelledby="workspace-audit-log-heading"
      className="bg-surface-container rounded-lg border border-outline-variant p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Icon icon={Activity} size={18} className="text-primary" />
            <h2
              id="workspace-audit-log-heading"
              className="font-serif text-xl font-medium text-on-surface"
            >
              Registo de Atividade do Workspace
            </h2>
          </div>
          <p className="font-sans text-xs text-on-surface-variant leading-relaxed max-w-2xl">
            Histórico recente de alterações sensíveis, acessos da equipa e ações de governação.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadEvents()}
          disabled={loading}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-container-low transition-colors disabled:opacity-60"
        >
          <Icon icon={RefreshCw} size={14} className={loading ? "animate-spin" : ""} />
          <span>Atualizar</span>
        </button>
      </div>

      {events.length > 0 && (
        <div>
          <label htmlFor="workspace-audit-filter" className="sr-only">
            Filtrar eventos do registo de atividade
          </label>
          <input
            id="workspace-audit-filter"
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filtrar por ação ou área (ex.: membro, confidencialidade, publicação)..."
            className="h-[38px] w-full sm:max-w-sm rounded-md border border-outline/40 bg-surface px-3 text-xs text-on-surface placeholder:text-outline focus:border-primary"
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p role="status" className="text-xs text-on-surface-variant">
          A carregar registo de atividade...
        </p>
      ) : filtered.length === 0 ? (
        <div className="rounded-md bg-surface-container-low p-4 text-xs text-on-surface-variant">
          {events.length === 0
            ? "Ainda não existem eventos de atividade registados para este workspace."
            : "Nenhum evento corresponde ao filtro indicado."}
        </div>
      ) : (
        <div
          tabIndex={0}
          className="overflow-x-auto rounded-md border border-outline-variant bg-surface-container-low"
        >
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-outline-variant bg-surface-container text-on-surface-variant">
                <th className="py-2.5 px-4 font-medium">Ação</th>
                <th className="py-2.5 px-4 font-medium">Área</th>
                <th className="py-2.5 px-4 font-medium text-right">Data e hora</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-surface-container/60 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-on-surface">
                    {formatAuditAction(ev.action)}
                  </td>
                  <td className="py-2.5 px-4 text-on-surface-variant">
                    {ev.entityType ? ev.entityType.replace(/_/g, " ") : "workspace"}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-on-surface-variant">
                    {new Date(ev.createdAt).toLocaleString("pt-PT")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
