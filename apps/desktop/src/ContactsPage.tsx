import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Card, CardHeader, Button, EmptyState } from "./components/ui";
import type { Contact, ContactPriority, ContactTier, ContactConnectionPhase } from "@ghost/domain";

/**
 * CRM de contactos (PRD P1): networking de alto nível com contexto da relação
 * para personalizar follow-up. Dados cifrados em repouso no SQLite real.
 */
export default function ContactsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [tags, setTags] = useState("");
  const [priority, setPriority] = useState<ContactPriority>("standard");
  // RF-4.1 — tier, fase de relação e tracking de DM/comment activity.
  const [tier, setTier] = useState<ContactTier>(2);
  const [connectionPhase, setConnectionPhase] = useState<ContactConnectionPhase>("observing");
  const [lastDMAt, setLastDMAt] = useState("");
  const [commentActivityStartedAt, setCommentActivityStartedAt] = useState("");

  useEffect(() => {
    if (!ws) return;
    appState.store.listContacts(ws.id).then(setContacts);
  }, [ws?.id]);

  const handleAdd = async () => {
    if (!ws || !name.trim()) return;
    const contact = await appState.store.upsertContact({
      id: crypto.randomUUID(),
      workspaceId: ws.id,
      name: name.trim(),
      company: company.trim() || undefined,
      role: role.trim() || undefined,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      priority,
      tier,
      connectionPhase,
      lastDMAt: lastDMAt ? new Date(`${lastDMAt}T12:00:00Z`).toISOString() : null,
      commentActivityStartedAt: commentActivityStartedAt ? new Date(`${commentActivityStartedAt}T12:00:00Z`).toISOString() : null,
      lastInteractionAt: null,
    });
    setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
    setName("");
    setCompany("");
    setRole("");
    setTags("");
    setPriority("standard");
    setTier(2);
    setConnectionPhase("observing");
    setLastDMAt("");
    setCommentActivityStartedAt("");
  };

  const handleRemove = async (id: string) => {
    await appState.store.removeContact(id);
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Contactos (CRM)</h1>

      {/* Novo contacto */}
      <Card>
        <CardHeader>Novo contacto</CardHeader>
        <div className="grid w-full grid-cols-1 gap-2 overflow-x-auto sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome"
            aria-label="Nome do contacto"
            data-testid="contact-name"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Empresa"
            aria-label="Empresa do contacto"
            data-testid="contact-company"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Função"
            aria-label="Função do contacto"
            data-testid="contact-role"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Tags (separadas por vírgula)"
            aria-label="Tags do contacto"
            data-testid="contact-tags"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as ContactPriority)}
            aria-label="Prioridade do contacto"
            data-testid="contact-priority"
            className="w-full rounded border px-3 py-1.5 text-sm"
          >
            <option value="standard">Prioridade: standard</option>
            <option value="high">Prioridade: alta</option>
            <option value="critical">Prioridade: crítica</option>
          </select>
          <select
            value={tier}
            onChange={(e) => setTier(Number(e.target.value) as ContactTier)}
            aria-label="Tier do contacto"
            data-testid="contact-tier"
            className="w-full rounded border px-3 py-1.5 text-sm"
          >
            <option value={1}>Tier 1 — novo/descoberto</option>
            <option value={2}>Tier 2 — ativo</option>
            <option value={3}>Tier 3 — prioridade máxima</option>
          </select>
          <select
            value={connectionPhase}
            onChange={(e) => setConnectionPhase(e.target.value as ContactConnectionPhase)}
            aria-label="Fase de relação"
            data-testid="contact-connection-phase"
            className="w-full rounded border px-3 py-1.5 text-sm"
          >
            <option value="observing">Fase: a observar</option>
            <option value="commenting">Fase: a comentar</option>
            <option value="connect_requested">Fase: convite enviado</option>
            <option value="connected">Fase: conectado</option>
            <option value="relationship">Fase: relação</option>
          </select>
          <input
            type="date"
            value={lastDMAt}
            onChange={(e) => setLastDMAt(e.target.value)}
            aria-label="Data do último DM"
            data-testid="contact-last-dm"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
          <input
            type="date"
            value={commentActivityStartedAt}
            onChange={(e) => setCommentActivityStartedAt(e.target.value)}
            aria-label="Início de atividade de comentário"
            data-testid="contact-comment-activity-start"
            className="w-full rounded border px-3 py-1.5 text-sm"
          />
        </div>
        <Button onClick={() => void handleAdd()} disabled={!name.trim()} className="mt-3">
          Adicionar contacto
        </Button>
      </Card>

      {/* Lista */}
      <Card>
        <CardHeader>Todos os contactos ({contacts.length})</CardHeader>
        {contacts.length === 0 ? (
          <EmptyState message="Nenhum contacto ainda. Adiciona o primeiro acima." icon="👥" />
        ) : (
          <ul className="divide-y">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-800">{c.name}</div>
                  <div className="text-xs text-slate-400">
                    {[c.company, c.role].filter(Boolean).join(" · ") || "—"}
                    {c.priority !== "standard" && (
                      <span className={`ml-2 ${c.priority === "critical" ? "text-red-600" : "text-amber-600"}`}>
                        {c.priority === "critical" ? "crítica" : "alta"}
                      </span>
                    )}
                    {c.tier !== 2 && <span className="ml-2 text-violet-600">tier {c.tier}</span>}
                    {c.connectionPhase !== "observing" && (
                      <span className="ml-2 text-emerald-600">{c.connectionPhase}</span>
                    )}
                    {c.lastDMAt && (
                      <span className="ml-2">DM {new Date(c.lastDMAt).toLocaleDateString()}</span>
                    )}
                    {c.tags.length > 0 && <span className="ml-2 text-sky-600">#{c.tags.join(" #")}</span>}
                  </div>
                </div>
                <Button variant="danger" onClick={() => void handleRemove(c.id)} className="ml-3 shrink-0" aria-label={`Remover contacto ${c.name}`}>
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
