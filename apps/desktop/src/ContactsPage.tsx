import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { useAppStore } from "./lib/appState";
import Icon from "./components/Icon";
import { Card, CardHeader, Button, EmptyState } from "./components/ui";
import { suggestNextAction } from "./lib/networkingSuggestions";
import type { Contact, ContactPriority } from "@ghost/domain";

/**
 * CRM de contactos (PRD P1): networking de alto nível com contexto da relação
 * para personalizar follow-up. Dados cifrados em repouso no SQLite real.
 */

const PRIORITY_CONFIG: Record<ContactPriority, { label: string; color: string }> = {
  high: { label: "alta", color: "bg-[#3a2f0a] text-[#e4c56a]" },
  medium: { label: "média", color: "bg-secondary text-secondary-foreground" },
  low: { label: "baixa", color: "bg-surface text-on-surface-variant" },
};

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";

export default function ContactsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [tags, setTags] = useState("");
  const [priority, setPriority] = useState<ContactPriority>("medium");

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
      lastInteractionAt: null,
    });
    setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
    setName("");
    setCompany("");
    setRole("");
    setTags("");
    setPriority("medium");
  };

  const handleRemove = async (id: string) => {
    await appState.store.removeContact(id);
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-2xl font-bold text-on-surface">Contactos (CRM)</h1>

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
            className={FIELD_CLASS}
          />
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Empresa"
            aria-label="Empresa do contacto"
            data-testid="contact-company"
            className={FIELD_CLASS}
          />
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Função"
            aria-label="Função do contacto"
            data-testid="contact-role"
            className={FIELD_CLASS}
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Tags (separadas por vírgula)"
            aria-label="Tags do contacto"
            data-testid="contact-tags"
            className={FIELD_CLASS}
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as ContactPriority)}
            aria-label="Prioridade do contacto"
            data-testid="contact-priority"
            className={FIELD_CLASS}
          >
            <option value="high">Prioridade: alta</option>
            <option value="medium">Prioridade: média</option>
            <option value="low">Prioridade: baixa</option>
          </select>
        </div>
        <Button onClick={() => void handleAdd()} disabled={!name.trim()} className="mt-3">
          Adicionar contacto
        </Button>
      </Card>

      {/* Lista */}
      <Card>
        <CardHeader>Todos os contactos ({contacts.length})</CardHeader>
        {contacts.length === 0 ? (
          <EmptyState message="Nenhum contacto ainda. Adiciona o primeiro acima." icon={<Icon icon={Users} />} />
        ) : (
          <ul className="divide-y">
            {contacts.map((c) => {
              const s = suggestNextAction(c);
              return (
                <li key={c.id} className="flex items-center justify-between py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-on-surface">{c.name}</div>
                    <div className="text-xs text-on-surface-variant">
                      {[c.company, c.role].filter(Boolean).join(" · ") || "—"}
                      <span className={`ml-2 px-1.5 py-0.5 text-xs font-medium ${PRIORITY_CONFIG[c.priority].color}`}>
                        {PRIORITY_CONFIG[c.priority].label}
                      </span>
                      {c.tags.length > 0 && (
                        <span className="ml-2 text-primary">{c.tags.map((t) => `#${t}`).join(" ")}</span>
                      )}
                    </div>
                    {/* ADMIN-01: ApproachGuard (RF-4.2) — próxima ação sugerida, gerada offline. */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-mono text-[10px] uppercase tracking-widest text-on-surface-variant">
                        Próxima ação
                      </span>
                      <span className={s.allowed ? "text-on-surface" : "text-[#e4c56a]"}>{s.action}</span>
                      <span className="text-on-surface-variant/60">· offline</span>
                    </div>
                  </div>
                  <Button variant="danger" onClick={() => void handleRemove(c.id)} className="ml-3 shrink-0" aria-label={`Remover contacto ${c.name}`}>
                    Remover
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
