import { useState } from "react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { Button, Card, CardHeader, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import {
  aboutVariables,
  extractHashtags,
  hashtagsVariables,
  headlineVariables,
  runArchitectGenerator,
  splitLines,
} from "./lib/generateArchitect";

/**
 * The Architect — otimização de perfil LinkedIn.
 * Geradores dedicados: headline (3 variantes), secção About e hashtags,
 * todos via AiGateway (quota + AiRun + prompts versionados).
 */

export default function ArchitectPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const audit = appState.audit;

  // Headline
  const [niche, setNiche] = useState("");
  const [result, setResult] = useState("");
  const [headlines, setHeadlines] = useState<string[]>([]);
  const [generatingHeadline, setGeneratingHeadline] = useState(false);

  // About
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState("");
  const [about, setAbout] = useState("");
  const [generatingAbout, setGeneratingAbout] = useState(false);

  // Hashtags
  const [topic, setTopic] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [generatingHashtags, setGeneratingHashtags] = useState(false);

  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  const generateHeadline = async () => {
    if (!ws || !niche.trim() || !result.trim()) return;
    setError(null);
    setGeneratingHeadline(true);
    try {
      const out = await runArchitectGenerator(appState.store, ws, {
        workspaceId: ws.id,
        operation: "generate_headline",
        variables: headlineVariables({ niche, result, fullName: ws.name }),
      });
      setHeadlines(splitLines(out.text));
      toast.success("3 variantes de headline geradas com sucesso!");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha ao gerar headlines";
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingHeadline(false);
    }
  };

  const generateAbout = async () => {
    if (!ws || !problem.trim() || !solution.trim()) return;
    setError(null);
    setGeneratingAbout(true);
    try {
      const out = await runArchitectGenerator(appState.store, ws, {
        workspaceId: ws.id,
        operation: "generate_about",
        variables: aboutVariables({ problem, solution, fullName: ws.name }),
      });
      setAbout(out.text);
      toast.success("Secção About gerada com sucesso!");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha ao gerar about";
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingAbout(false);
    }
  };

  const generateHashtags = async () => {
    if (!ws || !topic.trim()) return;
    setError(null);
    setGeneratingHashtags(true);
    try {
      const out = await runArchitectGenerator(appState.store, ws, {
        workspaceId: ws.id,
        operation: "generate_hashtags",
        variables: hashtagsVariables({ topic, niche }),
      });
      setHashtags(extractHashtags(out.text).length > 0 ? extractHashtags(out.text) : splitLines(out.text));
      toast.success("Hashtags estratégicas geradas!");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Falha ao gerar hashtags";
      setError(msg);
      toast.error(msg);
    } finally {
      setGeneratingHashtags(false);
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      toast.success("Texto copiado para a área de transferência!");
    }).catch(() => {
      toast.error("Não foi possível copiar.");
    });
  };

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="The Architect"
        subtitle="Auditoria + reconstrução estratégica do perfil LinkedIn: headline, about e hashtags com IA."
        action={
          <StatusBadge
            status="ai"
            label="IA-powered"
            colorMap={{ ai: "bg-primary text-primary-foreground" }}
          />
        }
      />

      {error && (
        <p
          className="border-l-[3px] border-error bg-surface-container-high px-3 py-2 text-sm text-on-surface-variant"
          role="alert"
        >
          {error}
        </p>
      )}

      {audit && (
        <Card>
          <CardHeader>Auditoria da estratégia</CardHeader>
          <div className="mb-2 flex items-center gap-3">
            <div className="font-mono text-3xl font-bold text-primary">{audit.completenessScore}</div>
            <div className="text-sm text-on-surface-variant">/ 100</div>
          </div>
          {audit.weaknesses.length > 0 && (
            <div className="mb-2">
              <span className="font-mono text-xs uppercase tracking-widest text-[#e4c56a]">Lacunas</span>
              <ul className="mt-1 list-inside list-disc text-xs text-on-surface-variant">
                {audit.weaknesses.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {audit.recommendations.length > 0 && (
            <div className="mb-2">
              <span className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                Recomendações
              </span>
              <ul className="mt-1 list-inside list-disc text-xs text-on-surface-variant">
                {audit.recommendations.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          {audit.opportunities.length > 0 && (
            <div>
              <span className="font-mono text-xs uppercase tracking-widest text-on-surface-variant">
                Oportunidades
              </span>
              <ul className="mt-1 list-inside list-disc text-xs text-on-surface-variant">
                {audit.opportunities.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Gerador de Headline */}
        <Card>
          <CardHeader>Gerador de Headline</CardHeader>
          <div className="space-y-3">
            <input
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              placeholder="Nicho / área de atuação (ex: Growth Marketing para SaaS)"
              aria-label="Nicho do headline"
              data-testid="architect-niche"
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            <input
              value={result}
              onChange={(e) => setResult(e.target.value)}
              placeholder="Resultado que entregas (ex: Dobrar MRR em 6 meses)"
              aria-label="Resultado do headline"
              data-testid="architect-result"
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            <Button onClick={() => void generateHeadline()} disabled={generatingHeadline || !niche.trim() || !result.trim()} data-testid="architect-gen-headline">
              {generatingHeadline ? "A gerar..." : "Gerar 3 headlines"}
            </Button>
            {headlines.length > 0 && (
              <ul className="space-y-2 pt-2" data-testid="architect-headlines">
                {headlines.map((h, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 border border-outline-variant bg-surface p-2 text-sm">
                    <span className="flex-1 text-on-surface">{h}</span>
                    <Button variant="ghost" onClick={() => copy(h)} aria-label={`Copiar headline ${i + 1}`}>
                      Copiar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        {/* Gerador de About */}
        <Card>
          <CardHeader>Gerador de About</CardHeader>
          <div className="space-y-3">
            <textarea
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              placeholder="Problema que resolves (ex: Startups queimam dinheiro em ads sem retorno previsível...)"
              aria-label="Problema do about"
              data-testid="architect-problem"
              rows={3}
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            <textarea
              value={solution}
              onChange={(e) => setSolution(e.target.value)}
              placeholder="Como resolves (ex: Implemento tracking, otimizo criativos e foco em canais de alta intenção...)"
              aria-label="Solução do about"
              data-testid="architect-solution"
              rows={3}
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            <Button onClick={() => void generateAbout()} disabled={generatingAbout || !problem.trim() || !solution.trim()} data-testid="architect-gen-about">
              {generatingAbout ? "A gerar..." : "Gerar secção About"}
            </Button>
            {about && (
              <div className="border border-outline-variant bg-surface p-3" data-testid="architect-about">
                <p className="mb-2 whitespace-pre-wrap text-sm text-on-surface">{about}</p>
                <Button variant="ghost" onClick={() => copy(about)}>
                  Copiar
                </Button>
              </div>
            )}
          </div>
        </Card>

        {/* Gerador de Hashtags */}
        <Card className="lg:col-span-2">
          <CardHeader>Gerador de Hashtags</CardHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Tema do post (ex: Automação de marketing B2B)"
              aria-label="Tema das hashtags"
              data-testid="architect-topic"
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            <input
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              placeholder="Nicho (opcional, ex: Marketing B2B)"
              aria-label="Nicho das hashtags"
              data-testid="architect-hashtag-niche"
              className="w-full border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
          </div>
          <Button onClick={() => void generateHashtags()} disabled={generatingHashtags || !topic.trim()} className="mt-3" data-testid="architect-gen-hashtags">
            {generatingHashtags ? "A gerar..." : "Gerar hashtags"}
          </Button>
          {hashtags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2" data-testid="architect-hashtags">
              {hashtags.map((h, i) => (
                <span key={i} className="bg-surface-variant px-2 py-1 text-sm text-on-surface-variant">
                  {h}
                </span>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
