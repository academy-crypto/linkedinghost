import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import type { Contact } from "@ghost/domain";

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
      lastInteractionAt: null,
    });
    setContacts((prev) => [...prev, contact].sort((a, b) => a.name.localeCompare(b.name)));
    setName("");
    setCompany("");
    setRole("");
    setTags("");
  };

  const handleRemove = async (id: string) => {
    await appState.store.removeContact(id);
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Contactos (CRM)</h1>

      {/* Novo contacto */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Novo contacto</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome"
            data-testid="contact-name"
            className="rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Empresa"
            data-testid="contact-company"
            className="rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Função"
            data-testid="contact-role"
            className="rounded border px-3 py-1.5 text-sm"
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Tags (separadas por vírgula)"
            data-testid="contact-tags"
            className="rounded border px-3 py-1.5 text-sm"
          />
        </div>
        <button
          onClick={handleAdd}
          disabled={!name.trim()}
          className="mt-3 rounded bg-slate-800 px-4 py-1.5 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          Adicionar contacto
        </button>
      </div>

      {/* Lista */}
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Todos os contactos ({contacts.length})</h2>
        {contacts.length === 0 && <p className="text-sm text-slate-400">Nenhum contacto ainda.</p>}
        {contacts.map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b py-3 text-sm last:border-0">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800">{c.name}</div>
              <div className="text-xs text-slate-400">
                {[c.company, c.role].filter(Boolean).join(" · ") || "—"}
                {c.tags.length > 0 && <span className="ml-2 text-sky-600">#{c.tags.join(" #")}</span>}
              </div>
            </div>
            <button
              onClick={() => handleRemove(c.id)}
              className="ml-3 shrink-0 rounded border px-2 py-1 text-xs text-red-600 hover:bg-red-50"
            >
              Remover
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
