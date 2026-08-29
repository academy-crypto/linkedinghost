import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import type { KeywordProfile, PersonaType, RedactionRule, ReferenceDocument, VoiceConfig } from "@ghost/domain";

type ReferenceContentType = "branding" | "seo" | "industry" | "voice";

/**
 * Ecrã Definições (Fase 6.2): perfil da conta editável a qualquer momento.
 * - T6.2.1: nome, persona, objetivos e tom de voz (hoje só existem no onboarding).
 * - T6.2.2: gestão contínua de RedactionRule (listar/adicionar/editar/remover).
 * - T6.2.3: gestão de KeywordProfile como campo próprio (nunca derivado do texto).
 * - T6.2.4: biblioteca de referência (ReferenceDocument) — adicionar/listar/remover.
 */
export default function SettingsPage() {
  const appState = useAppStore();
  const ws = appState.workspace;

  // T6.2.1 — conta
  const [name, setName] = useState("");
  const [persona, setPersona] = useState<PersonaType>("P2");
  const [tone, setTone] = useState("");
  const [audience, setAudience] = useState("");
  const [saved, setSaved] = useState(false);

  // T6.2.2 — redação
  const [rules, setRules] = useState<RedactionRule[]>([]);
  const [ruleForbidden, setRuleForbidden] = useState("");
  const [ruleSubstitute, setRuleSubstitute] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingForbidden, setEditingForbidden] = useState("");
  const [editingSubstitute, setEditingSubstitute] = useState("");

  // T6.2.3 — keywords
  const [keywordProfile, setKeywordProfile] = useState<KeywordProfile | null>(null);
  const [priorityKeywords, setPriorityKeywords] = useState("");
  const [differentiationKeywords, setDifferentiationKeywords] = useState("");

  // T6.2.4 — biblioteca de referência
  const [docs, setDocs] = useState<ReferenceDocument[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [docType, setDocType] = useState<ReferenceContentType>("branding");

  // Erro de escrita (gap de tratamento de erro apontado na code-review)
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ws) return;
    setName(ws.name);
    setPersona(ws.persona);
    setTone(ws.voice.tone);
    setAudience(ws.voice.audience);
    appState.store.listRedactionRules(ws.id).then(setRules);
    appState.store.getKeywordProfile(ws.id).then((k) => {
      setKeywordProfile(k);
      setPriorityKeywords((k?.priorityKeywords ?? []).join(", "));
      setDifferentiationKeywords((k?.differentiationKeywords ?? []).join(", "));
    });
    appState.store.listReferenceDocuments(ws.id).then(setDocs);
  }, [ws?.id]);

  if (!ws) {
    return <p className="text-sm text-slate-500">Completa o onboarding para aceder às definições.</p>;
  }

  const guard = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const saveAccount = () =>
    guard(async () => {
      const updated = await appState.store.updateWorkspace(ws.id, {
        name: name.trim() || ws.name,
        persona,
        voice: { tone: tone.trim() || ws.voice.tone, audience: audience.trim() || ws.voice.audience } satisfies Partial<VoiceConfig>,
      });
      appState.setWorkspace(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });

  const addRule = () =>
    guard(async () => {
      if (!ruleForbidden.trim() || !ruleSubstitute.trim()) return;
      const r = await appState.store.createRedactionRule({ workspaceId: ws.id, forbiddenTerm: ruleForbidden.trim(), substituteTerm: ruleSubstitute.trim() });
      setRules((prev) => [...prev, r]);
      setRuleForbidden("");
      setRuleSubstitute("");
    });

  const startEditRule = (rule: RedactionRule) => {
    setEditingRuleId(rule.id);
    setEditingForbidden(rule.forbiddenTerm);
    setEditingSubstitute(rule.substituteTerm);
  };

  const saveEditRule = (rule: RedactionRule) =>
    guard(async () => {
      if (!editingForbidden.trim() || !editingSubstitute.trim()) return;
      const updated = await appState.store.updateRedactionRule(rule.id, {
        forbiddenTerm: editingForbidden.trim(),
        substituteTerm: editingSubstitute.trim(),
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
      setEditingRuleId(null);
    });

  const toggleRule = (rule: RedactionRule) =>
    guard(async () => {
      const updated = await appState.store.updateRedactionRule(rule.id, { isActive: !rule.isActive });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    });

  const removeRule = (id: string) =>
    guard(async () => {
      await appState.store.removeRedactionRule(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
    });

  const saveKeywords = () =>
    guard(async () => {
      const updated = await appState.store.updateKeywordProfile(ws.id, {
        priorityKeywords: priorityKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        differentiationKeywords: differentiationKeywords.split(",").map((k) => k.trim()).filter(Boolean),
      });
      setKeywordProfile(updated);
    });

  const addDoc = () =>
    guard(async () => {
      if (!docTitle.trim() || !docUrl.trim()) return;
      const d = await appState.store.createReferenceDocument({
        workspaceId: ws.id,
        title: docTitle.trim(),
        contentType: docType,
        fileUrl: docUrl.trim(),
      });
      setDocs((prev) => [...prev, d]);
      setDocTitle("");
      setDocUrl("");
      setDocType("branding");
    });

  const removeDoc = (id: string) =>
    guard(async () => {
      await appState.store.removeReferenceDocument(id);
      setDocs((prev) => prev.filter((d) => d.id !== id));
    });

  const personaChanged = persona !== ws.persona;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Definições</h1>
      {error && <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</div>}

      {/* T6.2.1 — Conta */}
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Conta e perfil</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-sm font-medium">Nome da conta</label>
          <input className="rounded border px-3 py-1.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: A minha marca" />
          <label className="text-sm font-medium">Persona</label>
          <select className="rounded border px-3 py-1.5 text-sm" value={persona} onChange={(e) => setPersona(e.target.value as PersonaType)}>
            <option value="P1">P1 — Início de carreira</option>
            <option value="P2">P2 — Gestor de nível médio</option>
            <option value="P3">P3 — Diretor / especialista</option>
            <option value="P4">P4 — C-level / fundador</option>
            <option value="P5">P5 — Porta-voz institucional</option>
          </select>
          <label className="text-sm font-medium">Tom de voz</label>
          <input className="rounded border px-3 py-1.5 text-sm" value={tone} onChange={(e) => setTone(e.target.value)} placeholder="Ex: prático e direto" />
          <label className="text-sm font-medium">Objetivos (público-alvo)</label>
          <textarea className="rounded border px-3 py-1.5 text-sm" value={audience} onChange={(e) => setAudience(e.target.value)} rows={2} placeholder="Ex: gestores de equipa em scale-ups" />
        </div>
        {personaChanged && (
          <p className="mt-2 text-xs text-amber-700">
            Mudar de persona não altera as keywords já guardadas — edita-as na secção "Keywords" abaixo, se quiseres.
          </p>
        )}
        <button onClick={() => void saveAccount()} className="mt-3 rounded bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700">
          Guardar alterações
        </button>
        {saved && <span className="ml-3 text-sm text-emerald-600">Guardado ✓</span>}
      </section>

      {/* T6.2.2 — Regras de redação */}
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Redação de dados sensíveis</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className="rounded border px-3 py-1.5 text-sm" value={ruleForbidden} onChange={(e) => setRuleForbidden(e.target.value)} placeholder="Termo proibido (ex: nome do cliente X)" />
          <input className="rounded border px-3 py-1.5 text-sm" value={ruleSubstitute} onChange={(e) => setRuleSubstitute(e.target.value)} placeholder="Substituto (obrigatório, ex: um cliente do setor)" />
        </div>
        <button
          onClick={() => void addRule()}
          disabled={!ruleForbidden.trim() || !ruleSubstitute.trim()}
          className="mt-3 rounded bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          Adicionar regra
        </button>
        <ul className="mt-3 space-y-2">
          {rules.length === 0 && <li className="text-sm text-slate-400">Sem regras de redação ainda.</li>}
          {rules.map((rule) =>
            editingRuleId === rule.id ? (
              <li key={rule.id} className="rounded border px-3 py-2 text-sm">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input className="rounded border px-3 py-1.5 text-sm" value={editingForbidden} onChange={(e) => setEditingForbidden(e.target.value)} />
                  <input className="rounded border px-3 py-1.5 text-sm" value={editingSubstitute} onChange={(e) => setEditingSubstitute(e.target.value)} />
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() => void saveEditRule(rule)}
                    disabled={!editingForbidden.trim() || !editingSubstitute.trim()}
                    className="rounded bg-slate-800 px-2 py-1 text-xs text-white hover:bg-slate-700 disabled:opacity-50"
                  >
                    Guardar
                  </button>
                  <button onClick={() => setEditingRuleId(null)} className="rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
                    Cancelar
                  </button>
                </div>
              </li>
            ) : (
              <li key={rule.id} className="flex items-center justify-between rounded border px-3 py-2 text-sm">
                <span className={rule.isActive ? "" : "text-slate-400 line-through"}>
                  {rule.forbiddenTerm} → {rule.substituteTerm}
                </span>
                <span className="flex gap-2">
                  <button onClick={() => startEditRule(rule)} className="rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-50" aria-label={`Editar regra ${rule.forbiddenTerm}`}>
                    Editar
                  </button>
                  <button onClick={() => void toggleRule(rule)} className="rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-50" aria-label={`${rule.isActive ? "Desativar" : "Ativar"} regra ${rule.forbiddenTerm}`}>
                    {rule.isActive ? "Desativar" : "Ativar"}
                  </button>
                  <button onClick={() => void removeRule(rule.id)} className="rounded border px-2 py-1 text-xs text-red-600 hover:bg-red-50" aria-label={`Remover regra ${rule.forbiddenTerm}`}>
                    Remover
                  </button>
                </span>
              </li>
            ),
          )}
        </ul>
      </section>

      {/* T6.2.3 — Keywords */}
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Keywords (perfil de SEO)</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-sm font-medium">Keywords prioritárias</label>
          <input className="rounded border px-3 py-1.5 text-sm" value={priorityKeywords} onChange={(e) => setPriorityKeywords(e.target.value)} placeholder="Ex: liderança, gestão de equipa" />
          <label className="text-sm font-medium">Keywords de diferenciação</label>
          <input className="rounded border px-3 py-1.5 text-sm" value={differentiationKeywords} onChange={(e) => setDifferentiationKeywords(e.target.value)} placeholder="Ex: escala de equipas" />
        </div>
        <button onClick={() => void saveKeywords()} className="mt-3 rounded bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700">
          Guardar keywords
        </button>
        {keywordProfile && <p className="mt-2 text-xs text-slate-400">Preset inicial: {keywordProfile.preset ?? "personalizado"}</p>}
      </section>

      {/* T6.2.4 — Biblioteca de referência */}
      <section className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">Biblioteca de referência</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className="rounded border px-3 py-1.5 text-sm" value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Título (ex: Guia de branding)" />
          <input className="rounded border px-3 py-1.5 text-sm" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="URL do documento" />
          <label className="text-sm font-medium">Tipo de documento</label>
          <select className="rounded border px-3 py-1.5 text-sm" value={docType} onChange={(e) => setDocType(e.target.value as ReferenceContentType)}>
            <option value="branding">Branding</option>
            <option value="seo">SEO</option>
            <option value="industry">Indústria</option>
            <option value="voice">Voz</option>
          </select>
        </div>
        <button
          onClick={() => void addDoc()}
          disabled={!docTitle.trim() || !docUrl.trim()}
          className="mt-3 rounded bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          Adicionar documento
        </button>
        <ul className="mt-3 space-y-2">
          {docs.length === 0 && <li className="text-sm text-slate-400">Sem documentos na biblioteca ainda.</li>}
          {docs.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between rounded border px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-slate-800">{doc.title}</span>
                <span className="ml-2 text-xs uppercase text-slate-400">{doc.contentType}</span>
                <span className="ml-2 truncate text-xs text-slate-400">{doc.fileUrl}</span>
              </span>
              <button onClick={() => void removeDoc(doc.id)} className="ml-3 shrink-0 rounded border px-2 py-1 text-xs text-red-600 hover:bg-red-50" aria-label={`Remover documento ${doc.title}`}>
                Remover
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-400">
          Upload de ficheiros (Supabase Storage) fica para quando a cloud estiver configurada; por agora adiciona o URL do guia.
        </p>
      </section>
    </div>
  );
}