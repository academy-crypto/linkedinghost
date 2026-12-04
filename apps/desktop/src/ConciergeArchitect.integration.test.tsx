// @vitest-environment jsdom
/**
 * Integração Concierge ↔ Architect — auditoria 2026-09-18.
 *
 * A auditoria de 09/15 fechou CO1/R4 (aprovação em bloco) mas deixou quatro
 * costuras partidas entre os dois módulos. Este ficheiro transforma cada uma
 * num teste que falha contra o código anterior:
 *
 *  1. O chat responde COM O INPUT DO UTILIZADOR via `ai-gateway` — o pedido
 *     sai com o texto escrito e o corpo da resposta aparece no ecrã (não a
 *     resposta canned do catálogo local).
 *  2. A proveniência sobrevive: texto do `ai-gateway` persiste como
 *     `ai_generated` + `aiRunId` (era gravado como `template_offline`/null).
 *  3. "Abrir no Architect" hidrata mesmo o editor. A guarda antiga
 *     (`!draftBody`) nunca disparava porque o editor abria pré-preenchido.
 *  4. O gate de evidência corre no caminho de persistência do chat — antes
 *     `runGate` era chamado sem `evidence` e o check de números era saltado.
 *
 * Nota sobre o alcance: o `ai-gateway` é aqui um duplo de teste sobre `fetch`.
 * O que isto prova é o contrato do cliente (URL, JWT, payload, parsing,
 * render, persistência). Provar o modelo a responder exige a Edge Function
 * publicada com chave de provedor — é verificação de ambiente, não de código.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ConciergePage from "./ConciergePage";
import ArchitectPage from "./ArchitectPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { EVIDENCE_GATE_CHECK_KEY } from "@ghost/domain";
import type { Profile } from "@ghost/domain";

const SUPABASE_URL = "https://exemplo.supabase.co";

/** Texto que só pode ter vindo do duplo do ai-gateway. */
const AI_TEXT = [
  "Contratar sénior para resolver processo partido é comprar tempo, não capacidade.",
  "Tínhamos três squads bloqueadas na mesma revisão de código e a resposta reflexa foi abrir vaga.",
  "O que destravou foi cortar a revisão obrigatória a dois aprovadores e escrever a norma.",
  "Como é que decides entre contratar e arrumar o processo?",
  "#liderança #engenharia",
].join("\n\n");

const now = new Date().toISOString();

const profile: Profile = {
  id: crypto.randomUUID(),
  workspaceId: crypto.randomUUID(),
  fullName: "Ana Teste",
  headline: "Diretora de Engenharia com 12 anos a escalar equipas e produtos",
  summary:
    "Lidero equipas de engenharia em scale-ups. Redesenhei o onboarding de novas contratações e acelerei a entrega. Escrevo sobre liderança, processos e crescimento.",
  experience: [
    {
      title: "Diretora de Engenharia",
      company: "ScaleUp SA",
      startDate: "2019-01",
      description: "Responsável por 4 squads e 25 engenheiros.",
      isCurrent: true,
    },
  ],
  skills: ["Liderança", "TypeScript", "Gestão de produto", "Recrutamento", "FinOps", "Mentoria", "SQL", "AWS", "Docker", "CI/CD"],
  languages: ["Português", "Inglês"],
  createdAt: now,
  updatedAt: now,
};

/**
 * Workspace com sessão de NUVEM (accessToken + demo:false). É esta combinação
 * que `isConciergeAiConnected` exige para o chat sair do catálogo local.
 */
async function seedCloudWorkspace() {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({ name: "Conta Ana", persona: "P2" });
  await store.saveProfile({ ...profile, workspaceId: ws.id });
  const story = await store.createStory({
    workspaceId: ws.id,
    title: "A vaga que não abrimos",
    context: "Três squads bloqueadas na mesma revisão de código",
    fact: "cortámos a revisão obrigatória a dois aprovadores em vez de contratar",
    categories: ["decision"],
  });
  act(() => {
    useAppStore.setState({
      workspace: ws,
      draft: null,
      user: {
        id: crypto.randomUUID(),
        email: "ana@teste.pt",
        demo: false,
        accessToken: "jwt-de-teste",
        name: "Ana Teste",
      },
    });
  });
  return { store, ws, story };
}

/** Duplo do `ai-gateway`: devolve sempre AI_TEXT e regista os pedidos. */
function stubAiGateway() {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("ai-gateway")) {
      calls.push({
        url,
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          text: AI_TEXT,
          runId: "run-ai-gateway-0001",
          model: "nvidia/nemotron",
          promptVersion: "generate_content@v3",
        }),
      } as unknown as Response;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({}),
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

function renderConcierge() {
  return render(
    <ToastProvider>
      <ConciergePage />
    </ToastProvider>,
  );
}

async function sendMessage(text: string) {
  const composer = await screen.findByLabelText("Mensagem para o Concierge");
  fireEvent.change(composer, { target: { value: text } });
  fireEvent.click(screen.getByLabelText("Enviar mensagem"));
}

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => { };
  vi.stubEnv("VITE_SUPABASE_URL", SUPABASE_URL);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Concierge — a IA responde ao input do utilizador", () => {
  it("envia o texto escrito para o ai-gateway com o JWT e mostra a resposta do modelo", async () => {
    await seedCloudWorkspace();
    const { calls } = stubAiGateway();
    renderConcierge();

    const pergunta = "Escreve um post sobre a vaga de engenharia que decidimos não abrir";
    await sendMessage(pergunta);

    await waitFor(() => expect(calls.length).toBe(1));

    const [call] = calls;
    // Contrato do cliente: endpoint certo, JWT da sessão, nunca uma chave.
    expect(call!.url).toBe(`${SUPABASE_URL}/functions/v1/ai-gateway`);
    expect(call!.headers.Authorization).toBe("Bearer jwt-de-teste");
    expect(JSON.stringify(call!.body)).not.toMatch(/api[_-]?key/i);

    // O INPUT do utilizador é mesmo o que viaja — não um prompt fixo.
    const variables = call!.body.variables as Record<string, string>;
    expect(call!.body.operation).toBe("generate_content");
    expect(variables.topic).toContain("a vaga de engenharia que decidimos não abrir");

    // E é a resposta do modelo que aparece no ecrã (sem expor runId técnico na interface).
    expect(await screen.findByText(/comprar tempo, não capacidade/)).toBeTruthy();
    expect(await screen.findByText(/Rascunho Editorial #1/)).toBeTruthy();
    expect(screen.queryByText(/run-ai-g/)).toBeNull();
    // Nenhuma frase do catálogo local se mistura com a resposta real.
    expect(screen.queryByText(/A maior mentira que contam aos líderes técnicos/)).toBeNull();
  });

  it("modos auditoria e estratégia enviam instruções diferentes para o mesmo input", async () => {
    await seedCloudWorkspace();
    const { calls } = stubAiGateway();
    renderConcierge();

    await sendMessage("onboarding de engenharia");
    await waitFor(() => expect(calls.length).toBe(1));
    expect(await screen.findByText(/comprar tempo, não capacidade/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Avançado$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Auditoria de Hook/i }));
    await sendMessage("onboarding de engenharia");
    await waitFor(() => expect(calls.length).toBe(2));

    const ghostwriting = (calls[0]!.body.variables as Record<string, string>).topic;
    const auditoria = (calls[1]!.body.variables as Record<string, string>).topic;
    expect(auditoria).not.toBe(ghostwriting);
    expect(auditoria).toMatch(/[Aa]udita/);
  });

  it("sem sessão de nuvem não chama o ai-gateway (cai no motor local, sem fingir IA)", async () => {
    await seedCloudWorkspace();
    act(() => {
      const user = useAppStore.getState().user!;
      useAppStore.setState({ user: { ...user, demo: true, accessToken: undefined } });
    });
    const { fetchMock } = stubAiGateway();
    renderConcierge();

    await sendMessage("Escreve um post sobre delegação");

    await waitFor(() => expect(screen.queryByText(/A pensar|A escrever/i)).toBeNull(), { timeout: 4000 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Concierge → persistência: proveniência e gate de evidência", () => {
  it("guarda o rascunho da IA como ai_generated com o runId, e não como template offline", async () => {
    const { store, ws } = await seedCloudWorkspace();
    const upsertSpy = vi.spyOn(store, "upsertCalendarEntry");
    stubAiGateway();
    renderConcierge();

    await sendMessage("Escreve um post sobre a vaga que não abrimos");
    await screen.findByText(/comprar tempo, não capacidade/);

    fireEvent.click(await screen.findByRole("button", { name: /Mais ações/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Inserir no Calendário/i }));

    await waitFor(async () => {
      const items = await store.listContent(ws.id);
      expect(items.length).toBeGreaterThan(0);
    });

    const items = await store.listContent(ws.id);
    const saved = items.find((i) => i.body.includes("comprar tempo"));
    expect(saved).toBeTruthy();
    expect(saved!.source).toBe("ai_generated");
    expect(saved!.aiRunId).toBe("run-ai-gateway-0001");
    // Keywords do prompt sobrevivem: sem elas, o gate no re-run discordava.
    expect(saved!.keywordsUsed.length).toBeGreaterThan(0);

    // E a entrada de calendário aponta para o conteúdo REAL, em "draft" (RF-05).
    const entry = upsertSpy.mock.calls.map(([e]) => e).find((e) => e.contentItemId === saved!.id);
    expect(entry).toBeTruthy();
    expect(entry!.status).toBe("draft");
  });

  it("corre o check de números no caminho de persistência (evidence deixa de ser saltado)", async () => {
    const { store } = await seedCloudWorkspace();
    const saveSpy = vi.spyOn(store, "saveDraft");
    stubAiGateway();
    renderConcierge();

    await sendMessage("Escreve um post sobre a vaga que não abrimos");
    await screen.findByText(/comprar tempo, não capacidade/);

    fireEvent.click(await screen.findByRole("button", { name: /Mais ações/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Inserir no Calendário/i }));

    await waitFor(() => expect(saveSpy).toHaveBeenCalled());

    const [{ gateResult }] = saveSpy.mock.calls[0]!;
    // `runGate` só acrescenta este check quando recebe `evidence`. O caminho de
    // persistência chamava-o sem evidência: o rascunho aprovado no chat COM
    // verificação era guardado SEM ela.
    expect(gateResult.checks.some((c) => c.key === EVIDENCE_GATE_CHECK_KEY)).toBe(true);
  });
});

describe("Handoff Concierge → The Architect", () => {
  it("abre o rascunho no editor do Architect em vez de deixar texto de exemplo", async () => {
    await seedCloudWorkspace();
    stubAiGateway();
    const concierge = renderConcierge();

    await sendMessage("Escreve um post sobre a vaga que não abrimos");
    await screen.findByText(/comprar tempo, não capacidade/);

    fireEvent.click(await screen.findByRole("button", { name: /Mais ações/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Abrir no Arquiteto Editorial/i }));

    await waitFor(() => expect(useAppStore.getState().draft?.item.body).toContain("comprar tempo"));
    expect(useAppStore.getState().page).toBe("architect");

    concierge.unmount();
    render(
      <ToastProvider>
        <ArchitectPage />
      </ToastProvider>,
    );

    // O editor mostra o rascunho que veio do Concierge...
    const editor = (await screen.findByPlaceholderText(/Escreve ou edita o rascunho/)) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toContain("comprar tempo, não capacidade"));
    // ...e não o post de exemplo com métricas inventadas.
    expect(editor.value).not.toMatch(/-40% no tempo até autonomia real/);
  });
});

describe("The Architect — persistência do rascunho", () => {
  it("agendar guarda o ContentItem e liga a entrada de calendário ao id real", async () => {
    const { store, ws } = await seedCloudWorkspace();
    const upsertSpy = vi.spyOn(store, "upsertCalendarEntry");
    render(
      <ToastProvider>
        <ArchitectPage />
      </ToastProvider>,
    );

    const editor = (await screen.findByPlaceholderText(/Escreve ou edita o rascunho/)) as HTMLTextAreaElement;
    const texto = [
      "Despedimo-nos da reunião semanal de estado e ninguém deu por falta dela.",
      "Durante meses, doze pessoas passaram uma hora a repetir o que já estava escrito no quadro.",
      "Trocámos por uma nota assíncrona às segundas e recuperámos a manhã inteira da equipa.",
      "O que é que a tua equipa faria com uma hora por semana?",
    ].join("\n\n");
    fireEvent.change(editor, { target: { value: texto } });

    fireEvent.click(screen.getByRole("button", { name: /Agendar no Calendário/i }));

    await waitFor(async () => {
      expect((await store.listContent(ws.id)).length).toBeGreaterThan(0);
    });

    const items = await store.listContent(ws.id);
    const saved = items.find((i) => i.body.includes("reunião semanal de estado"));
    // O Architect não persistia nada: isto falhava aqui.
    expect(saved).toBeTruthy();
    // O corpo guardado é o do EDITOR, não uma versão pré-edição.
    expect(saved!.body).toBe(texto);

    const entry = upsertSpy.mock.calls.map(([e]) => e).find((e) => e.contentItemId === saved!.id);
    // FK de calendar_entries.content_item_id: o id tem de existir de facto.
    expect(entry).toBeTruthy();
    // RF-05: "scheduled" é publicável pelo cron; a entrada nasce "draft".
    expect(entry!.status).toBe("draft");
  });

  it("P0-9: não mostra métricas ou guardrails hardcoded e valida em tempo real via runGate + validateWriting", async () => {
    await seedCloudWorkspace();
    render(
      <ToastProvider>
        <ArchitectPage />
      </ToastProvider>,
    );

    const editor = (await screen.findByPlaceholderText(/Escreve ou edita o rascunho/)) as HTMLTextAreaElement;

    // Estado inicial vazio: honesto ("Por validar") e zero textos hardcoded
    expect(screen.getByTestId("architect-gate-badge").textContent).toBe("Por validar");
    expect(screen.queryByText(/Gate v0\.3\.0 · APROVADO/)).toBeNull();
    expect(screen.queryByText(/0 clichês corporativos detetados/)).toBeNull();
    expect(screen.queryByText(/Primeira linha tem exactamente 84 chars/)).toBeNull();
    expect(screen.queryByText(/100% Validado/)).toBeNull();
    expect(screen.queryByText(/Alto \(89% retenção > 3s\)/)).toBeNull();
    expect(screen.queryByText(/Top 5% B2B/)).toBeNull();

    // Escrever texto com palavra banida + travessão atualiza guardrails em tempo real
    fireEvent.change(editor, {
      target: { value: "Sinergias — entre equipas." },
    });

    await waitFor(() => {
      expect(screen.getByTestId("architect-gate-badge").textContent).toContain("Por rever");
      expect(screen.getByTestId("architect-guardrails-card").textContent).toContain("Palavra banida");
    });
  });

  it("P0-6: reseta draftBody/coreIdea/headlines/about/hashtags ao mudar ws.id e só hidrata draft do mesmo workspace", async () => {
    const { store, ws } = await seedCloudWorkspace();
    const ws2 = await store.createWorkspace({ name: "Conta B", persona: "P4" });

    render(
      <ToastProvider>
        <ArchitectPage />
      </ToastProvider>,
    );

    const editor = (await screen.findByPlaceholderText(/Escreve ou edita o rascunho/)) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "Texto exclusivo da Conta Ana." } });
    expect(editor.value).toBe("Texto exclusivo da Conta Ana.");

    // Coloca um draft do ws1 no estado global e troca para ws2
    act(() => {
      useAppStore.setState({
        workspace: ws2,
        draft: {
          item: {
            id: crypto.randomUUID(),
            workspaceId: ws.id,
            type: "post",
            status: "draft",
            topic: "Tópico de ws1",
            body: "Corpo de ws1 que não pode vazar para ws2.",
            hashtags: [],
            keywordsUsed: [],
            storyBankItemId: null,
            source: "user_written",
            aiRunId: null,
            lastGateResultId: null,
            scheduledFor: null,
            publishedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        },
      });
    });

    await waitFor(() => {
      expect(editor.value).toBe("");
    });
  });

  it("P1-11/P1-12/P1-14: toolbar formata apenas a seleção, exige ConfirmDialog ao regenerar, propaga persona e alinha Estrutura 3 Atos", async () => {
    const { store } = await seedCloudWorkspace();
    const updateWsSpy = vi.spyOn(store, "updateWorkspace");
    render(
      <ToastProvider>
        <ArchitectPage />
      </ToastProvider>,
    );

    // Estrutura 3 Atos alinhada (sem 4 atos)
    expect(screen.getByText("ESTRUTURA 3 ATOS")).toBeTruthy();
    expect(screen.queryByText("ESTRUTURA 4 ATOS")).toBeNull();

    // Botão "Gerar narrativa com IA" desativado quando coreIdea está vazio
    const generateBtn = screen.getByRole("button", { name: /Gerar narrativa com IA/i }) as HTMLButtonElement;
    expect(generateBtn.disabled).toBe(true);

    // Mudar persona propaga para useAppStore.workspace
    const personaSelect = screen.getByLabelText("Persona") as HTMLSelectElement;
    fireEvent.change(personaSelect, { target: { value: "P4" } });
    await waitFor(() => {
      expect(updateWsSpy).toHaveBeenCalledWith(expect.any(String), { persona: "P4" });
      expect(useAppStore.getState().workspace?.persona).toBe("P4");
    });

    // Formatação segura para LinkedIn atua apenas na seleção sem injetar Markdown nem hífens proibidos
    const editor = (await screen.findByPlaceholderText(/Escreve ou edita o rascunho/)) as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: "Antes importante depois" } });
    editor.setSelectionRange(6, 16); // "importante"
    fireEvent.click(screen.getByRole("button", { name: "Citação" }));
    expect(editor.value).toBe("Antes «importante» depois");

    // Botão Lista usa "• " em vez de "- " (não dispara BANNED_PUNCTUATION)
    fireEvent.change(editor, { target: { value: "Ponto um" } });
    editor.setSelectionRange(0, 8);
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(editor.value).toBe("• Ponto um");

    // Preenche coreIdea e testa confirmação ConfirmDialog ao regenerar com texto existente
    const ideaInput = screen.getByLabelText(/Ideia Central/i);
    fireEvent.change(ideaInput, { target: { value: "Decisão técnica sobre revisões assíncronas" } });
    expect(generateBtn.disabled).toBe(false);

    const regenBtn = screen.getByRole("button", { name: /Regenerar rascunho com IA/i });
    fireEvent.click(regenBtn);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Substituir rascunho atual?");
    // Cancelar preserva o texto atual
    fireEvent.click(screen.getByRole("button", { name: "Manter texto atual" }));
    expect(editor.value).toBe("• Ponto um");
  });
});
