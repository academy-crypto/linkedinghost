import { useEffect, useState } from "react";
import { Check, Pencil, Plus, Power, Trash2, CreditCard, AlertTriangle, ArrowRight } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, PageHeader, StatusBadge } from "./components/ui";
import Icon from "./components/Icon";
import type { BillingRequest, KeywordProfile, PersonaType, RedactionRule, ReferenceDocument, VoiceConfig } from "@ghost/domain";

type ReferenceContentType = "branding" | "seo" | "industry" | "voice";

/**
 * Ecrã Definições (Fase 6.2): perfil da conta editável a qualquer momento.
 * - T6.2.1: nome, persona, objetivos e tom de voz (hoje só existem no onboarding).
 * - T6.2.2: gestão contínua de RedactionRule (listar/adicionar/editar/remover).
 * - T6.2.3: gestão de KeywordProfile como campo próprio (nunca derivado do texto).
 * - T6.2.4: biblioteca de referência (ReferenceDocument) — adicionar/listar/remover.
 */

const FIELD_CLASS =
  "w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";
const LABEL_CLASS =
  "mb-2 block font-mono text-xs uppercase tracking-widest text-on-surface-variant";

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

  // Subscrição & Faturamento
  const [billingRequests, setBillingRequests] = useState<BillingRequest[]>([]);
  const [creditBalance, setCreditBalance] = useState<number>(10);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancellationDone, setCancellationDone] = useState(false);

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
    appState.store.listBillingRequests(ws.id).then(setBillingRequests);
    appState.store.getCreditBalance(ws.id).then(setCreditBalance);
  }, [ws?.id]);

  if (!ws) {
    return <p className="text-sm text-on-surface-variant">Completa o onboarding para aceder às definições.</p>;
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
      <PageHeader title="Definições" subtitle="Perfil da conta editável a qualquer momento — voz, keywords, regras de redação e biblioteca." />
      {error && (
        <div className="border border-outline-variant border-l-[3px] border-error bg-surface-container-high p-3 text-sm text-on-surface-variant" role="alert">
          {error}
        </div>
      )}

      {/* T6.2.1 — Conta */}
      <Card>
        <CardHeader>Conta e perfil</CardHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className={LABEL_CLASS}>Nome da conta</label>
          <input className={FIELD_CLASS} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: A minha marca" />
          <label className={LABEL_CLASS}>Persona</label>
          <select className={FIELD_CLASS} value={persona} onChange={(e) => setPersona(e.target.value as PersonaType)}>
            <option value="P1">P1 — Início de carreira</option>
            <option value="P2">P2 — Gestor de nível médio</option>
            <option value="P3">P3 — Diretor / especialista</option>
            <option value="P4">P4 — C-level / fundador</option>
            <option value="P5">P5 — Porta-voz institucional</option>
          </select>
          <label className={LABEL_CLASS}>Tom de voz</label>
          <input className={FIELD_CLASS} value={tone} onChange={(e) => setTone(e.target.value)} placeholder="Ex: prático e direto" />
          <label className={LABEL_CLASS}>Objetivos (público-alvo)</label>
          <textarea className={FIELD_CLASS} value={audience} onChange={(e) => setAudience(e.target.value)} rows={2} placeholder="Ex: gestores de equipa em scale-ups" />
        </div>
        {personaChanged && (
          <p className="mt-2 text-xs text-[#e4c56a]">
            Mudar de persona não altera as keywords já guardadas — edita-as na secção "Keywords" abaixo, se quiseres.
          </p>
        )}
        <Button size="md" onClick={() => void saveAccount()} className="mt-3">
          <Icon icon={Check} size={14} className="mr-1.5" />
          Guardar alterações
        </Button>
        {saved && (
          <span className="ml-3 inline-flex items-center gap-1 text-sm text-secondary">
            <Icon icon={Check} size={14} />
            Guardado
          </span>
        )}
      </Card>

      {/* T6.2.2 — Regras de redação */}
      <Card>
        <CardHeader>Redação de dados sensíveis</CardHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className={FIELD_CLASS} value={ruleForbidden} onChange={(e) => setRuleForbidden(e.target.value)} placeholder="Termo proibido (ex: nome do cliente X)" />
          <input className={FIELD_CLASS} value={ruleSubstitute} onChange={(e) => setRuleSubstitute(e.target.value)} placeholder="Substituto (obrigatório, ex: um cliente do setor)" />
        </div>
        <Button
          size="md"
          onClick={() => void addRule()}
          disabled={!ruleForbidden.trim() || !ruleSubstitute.trim()}
          className="mt-3"
        >
          <Icon icon={Plus} size={14} className="mr-1.5" />
          Adicionar regra
        </Button>
        <ul className="mt-3 space-y-2">
          {rules.length === 0 && <li className="text-sm text-on-surface-variant">Sem regras de redação ainda.</li>}
          {rules.map((rule) =>
            editingRuleId === rule.id ? (
              <li key={rule.id} className="border border-outline-variant bg-surface px-3 py-2 text-sm">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input className={FIELD_CLASS} value={editingForbidden} onChange={(e) => setEditingForbidden(e.target.value)} />
                  <input className={FIELD_CLASS} value={editingSubstitute} onChange={(e) => setEditingSubstitute(e.target.value)} />
                </div>
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void saveEditRule(rule)}
                    disabled={!editingForbidden.trim() || !editingSubstitute.trim()}
                  >
                    <Icon icon={Check} size={12} className="mr-1" />
                    Guardar
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setEditingRuleId(null)}>
                    Cancelar
                  </Button>
                </div>
              </li>
            ) : (
              <li key={rule.id} className="flex items-center justify-between border border-outline-variant bg-surface px-3 py-2 text-sm">
                <span className={rule.isActive ? "text-on-surface" : "text-on-surface-variant line-through"}>
                  {rule.forbiddenTerm} → {rule.substituteTerm}
                </span>
                <span className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => startEditRule(rule)} aria-label={`Editar regra ${rule.forbiddenTerm}`}>
                    <Icon icon={Pencil} size={12} className="mr-1" />
                    Editar
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void toggleRule(rule)} aria-label={`${rule.isActive ? "Desativar" : "Ativar"} regra ${rule.forbiddenTerm}`}>
                    <Icon icon={Power} size={12} className="mr-1" />
                    {rule.isActive ? "Desativar" : "Ativar"}
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void removeRule(rule.id)} aria-label={`Remover regra ${rule.forbiddenTerm}`}>
                    <Icon icon={Trash2} size={12} className="mr-1" />
                    Remover
                  </Button>
                </span>
              </li>
            ),
          )}
        </ul>
      </Card>

      {/* T6.2.3 — Keywords */}
      <Card>
        <CardHeader>Keywords (perfil de SEO)</CardHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className={LABEL_CLASS}>Keywords prioritárias</label>
          <input className={FIELD_CLASS} value={priorityKeywords} onChange={(e) => setPriorityKeywords(e.target.value)} placeholder="Ex: liderança, gestão de equipa" />
          <label className={LABEL_CLASS}>Keywords de diferenciação</label>
          <input className={FIELD_CLASS} value={differentiationKeywords} onChange={(e) => setDifferentiationKeywords(e.target.value)} placeholder="Ex: escala de equipas" />
        </div>
        <Button size="md" onClick={() => void saveKeywords()} className="mt-3">
          <Icon icon={Check} size={14} className="mr-1.5" />
          Guardar keywords
        </Button>
        {keywordProfile && <p className="mt-2 text-xs text-on-surface-variant">Preset inicial: {keywordProfile.preset ?? "personalizado"}</p>}
      </Card>

      {/* T6.2.4 — Biblioteca de referência */}
      <Card>
        <CardHeader>Biblioteca de referência</CardHeader>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className={FIELD_CLASS} value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Título (ex: Guia de branding)" />
          <input className={FIELD_CLASS} value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="URL do documento" />
          <label className={LABEL_CLASS}>Tipo de documento</label>
          <select className={FIELD_CLASS} value={docType} onChange={(e) => setDocType(e.target.value as ReferenceContentType)}>
            <option value="branding">Branding</option>
            <option value="seo">SEO</option>
            <option value="industry">Indústria</option>
            <option value="voice">Voz</option>
          </select>
        </div>
        <Button
          size="md"
          onClick={() => void addDoc()}
          disabled={!docTitle.trim() || !docUrl.trim()}
          className="mt-3"
        >
          <Icon icon={Plus} size={14} className="mr-1.5" />
          Adicionar documento
        </Button>
        <ul className="mt-3 space-y-2">
          {docs.length === 0 && <li className="text-sm text-on-surface-variant">Sem documentos na biblioteca ainda.</li>}
          {docs.map((doc) => (
            <li key={doc.id} className="flex items-center justify-between border border-outline-variant bg-surface px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-on-surface">{doc.title}</span>
                <span className="ml-2 text-xs uppercase text-on-surface-variant">{doc.contentType}</span>
                <span className="ml-2 truncate text-xs text-on-surface-variant">{doc.fileUrl}</span>
              </span>
              <Button variant="danger" size="sm" onClick={() => void removeDoc(doc.id)} className="ml-3 shrink-0" aria-label={`Remover documento ${doc.title}`}>
                <Icon icon={Trash2} size={12} className="mr-1" />
                Remover
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-on-surface-variant">
          Upload de ficheiros (Supabase Storage) fica para quando a cloud estiver configurada; por agora adiciona o URL do guia.
        </p>
      </Card>

      {/* Subscrição & Faturamento */}
      <Card>
        <CardHeader>Subscrição & Faturamento</CardHeader>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border border-outline-variant bg-surface-container p-4 rounded">
            <div>
              <p className="text-xs uppercase tracking-wider text-on-surface-variant font-mono">Plano Atual</p>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-bold text-lg text-on-surface uppercase">{ws.persona} / FREE</span>
                <span className="rounded bg-secondary/20 px-2 py-0.5 text-xs text-secondary font-medium">Ativo</span>
              </div>
              <p className="text-xs text-on-surface-variant mt-1">
                Saldo de créditos: <strong className="text-primary font-mono">{creditBalance} créditos</strong>
              </p>
            </div>

            <div className="flex gap-2">
              <Button variant="cta" onClick={() => appState.setPage("billing")}>
                <Icon icon={CreditCard} size={14} className="mr-1.5" />
                Fazer Upgrade
              </Button>
              <Button variant="danger" onClick={() => setCancelModalOpen(true)}>
                Cancelar Subscrição
              </Button>
            </div>
          </div>

          {/* Barra de quota de tokens de IA */}
          <div>
            <div className="flex justify-between text-xs text-on-surface-variant mb-1">
              <span>Quota mensal de IA</span>
              <span className="font-mono">
                {ws.aiQuotaUsedTokens.toLocaleString()} / {ws.aiQuotaMonthlyTokens.toLocaleString()} tokens
              </span>
            </div>
            <div className="h-2 w-full bg-surface-container overflow-hidden rounded">
              <div
                className="h-full bg-primary transition-all"
                style={{
                  width: `${Math.min(100, Math.round((ws.aiQuotaUsedTokens / (ws.aiQuotaMonthlyTokens || 1)) * 100))}%`,
                }}
              />
            </div>
          </div>

          {/* Histórico recente de pedidos */}
          <div>
            <p className="text-xs uppercase tracking-wider text-on-surface-variant font-mono mb-2">Pedidos de Upgrade</p>
            {billingRequests.length === 0 ? (
              <p className="text-xs text-on-surface-variant">Nenhum pedido de alteração de plano pendente ou registado.</p>
            ) : (
              <ul className="divide-y divide-outline-variant text-xs">
                {billingRequests.slice(0, 3).map((r) => (
                  <li key={r.id} className="py-2 flex items-center justify-between">
                    <span>
                      Plano <strong className="uppercase">{r.plan}</strong> ({r.billingCycle}) · Ref: <span className="font-mono">{r.paymentRef}</span>
                    </span>
                    <StatusBadge
                      status={r.status}
                      label={r.status === "approved" ? "Aprovado" : r.status === "rejected" ? "Rejeitado" : "Pendente"}
                      colorMap={{
                        pending: "bg-primary text-primary-foreground",
                        approved: "bg-secondary text-secondary-foreground",
                        rejected: "bg-[#3a2f0a] text-[#e4c56a]",
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      {/* Modal Acessível de Confirmação de Cancelamento */}
      {cancelModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md border border-outline bg-surface p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-[#e4c56a]">
              <Icon icon={AlertTriangle} size={24} />
              <h3 id="cancel-title" className="text-lg font-bold text-on-surface">Confirmar Cancelamento</h3>
            </div>
            <p className="text-sm text-on-surface-variant">
              Tens a certeza de que desejas cancelar a tua subscrição? O teu acesso continuará ativo até ao final do ciclo corrente e voltarás ao plano gratuito.
            </p>
            {cancellationDone && (
              <p className="text-xs text-secondary font-medium">Subscrição cancelada com sucesso. A conta regressou ao plano standard.</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  setCancelModalOpen(false);
                  setCancellationDone(false);
                }}
              >
                Voltar
              </Button>
              {!cancellationDone ? (
                <Button
                  variant="danger"
                  onClick={() => {
                    setCancellationDone(true);
                    setTimeout(() => {
                      setCancelModalOpen(false);
                      setCancellationDone(false);
                    }, 2000);
                  }}
                >
                  Sim, Cancelar Subscrição
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
