// @vitest-environment jsdom
/**
 * ConciergePage — teste de componente da auditoria 2026-09-15.
 *
 * Cobre as costuras que a auditoria provou em runtime (Chromium) e que este
 * plano tinha de transformar em código:
 *  - Bloco 1: zero copy falsa (Claude 3.7, persona P2, "gate validado",
 *    estatísticas inventadas, seed 250k€, identidade hardcoded).
 *  - Bloco 6: chat abre com estado vazio real; labels de acessibilidade.
 *  - Bloco 5: gerar pacote → registerStoryUse dispara para cada história
 *    usada (RF-06 deixa de ficar em 0x).
 *  - Bloco 2: "Aprovar pacote em bloco" guarda rascunhos gateados como
 *    `approved` (saveDraft, regressão CO1/R4) e envia os temas para o
 *    Calendário real com o conteúdo ligado.
 *  - Bloco 3/4 (via chat): "Inserir no Calendário" persiste o CONTEÚDO com
 *    weekKey derivado do scheduledFor (helper partilhado de dates.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ConciergePage from "./ConciergePage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import { listPublishTargets } from "./lib/multichannelService";
import { formatWeekKey } from "./lib/dates";
import type { Profile } from "@ghost/domain";

const now = new Date().toISOString();

const profile: Profile = {
  id: crypto.randomUUID(),
  workspaceId: crypto.randomUUID(), // substituído pelo ws real
  fullName: "Ana Teste",
  headline: "Diretora de Engenharia com 12 anos a escalar equipas e produtos",
  summary:
    "Lidero equipas de engenharia em scale-ups. Reduzi o onboarding de novas contratações de 3 semanas para 5 dias e dupliquei a velocidade de entrega. Escrevo sobre liderança, processos e crescimento.",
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

async function seedWorkspace() {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({ name: "Conta Ana", persona: "P2" });
  await store.saveProfile({ ...profile, workspaceId: ws.id });
  const s1 = await store.createStory({
    workspaceId: ws.id,
    title: "Como reduzimos o onboarding de 3 semanas para 5 dias",
    context: "Equipa a crescer rápido demais",
    fact: "redesenhámos o onboarding com mentoria par a par",
    number: "5 dias",
    categories: ["win"],
  });
  const s2 = await store.createStory({
    workspaceId: ws.id,
    title: "A decisão de liderança que duplicou a velocidade de entrega",
    context: "Pressão do mercado sobre a roadmap",
    fact: "cortámos work in progress e a decisão foi nossa",
    number: "2x",
    categories: ["decision"],
  });
  act(() => {
    useAppStore.setState({
      workspace: ws,
      user: { id: crypto.randomUUID(), email: "ana@teste.pt", demo: true, name: "Ana Teste" },
    });
  });
  return { store, ws, s1, s2 };
}

function renderPage() {
  return render(
    <ToastProvider>
      <ConciergePage />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  // jsdom não implementa scrollIntoView (auto-scroll do chat); stub ambiental.
  Element.prototype.scrollIntoView = () => { };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function openAdvancedPanel() {
  const btn = screen.getByRole("button", { name: /^Avançado$/i });
  if (btn.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(btn);
  }
  return btn;
}

describe("ConciergePage — integridade da copy e estado vazio (Blocos 1 e 6)", () => {
  it("abre sem conversa seed, sem claims falsos e com identidade real", async () => {
    await seedWorkspace();
    renderPage();

    // Estado vazio REAL e minimalista em vez da conversa seed dos 250k€.
    expect(await screen.findByText(/O que vamos escrever hoje\?/)).toBeTruthy();
    expect(screen.queryByText(/250\.000/)).toBeNull();
    expect(screen.queryByText(/contrato governamental/)).toBeNull();

    // Painel Avançado colapsado por defeito.
    expect(screen.getByRole("button", { name: /^Avançado$/i }).getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("concierge-advanced-panel")).toBeNull();

    // Bloco 1: zero copy que afirme capacidades inexistentes ou jargão técnico.
    expect(screen.queryByText(/Claude 3\.7/)).toBeNull();
    expect(screen.queryByText(/persona P2/i)).toBeNull();
    expect(screen.queryByText(/Gate Editorial RF-03 validad/i)).toBeNull();
    expect(screen.queryByText(/118%/)).toBeNull();
    expect(screen.queryByText(/perdemos 15%/i)).toBeNull();
    expect(screen.queryByText(/90% das empresas/i)).toBeNull();
    expect(screen.queryByText(/ai-gateway/i)).toBeNull();
    expect(screen.queryByText(/NVIDIA Nemotron/i)).toBeNull();

    // Identidade vem da sessão (avatar/nome deixam de ser "LA"/"Luciano").
    expect(screen.getByText(/Olá, Ana Teste/)).toBeTruthy();
    expect(screen.queryByText(/^LA$/)).toBeNull();
    expect(screen.queryByText(/Luciano/)).toBeNull();

    // Bloco 6: acessibilidade do composer.
    expect(document.getElementById("concierge-composer")).toBeTruthy();
    expect(screen.getByLabelText("Mensagem para o Concierge")).toBeTruthy();
    expect(screen.getByLabelText("Enviar mensagem")).toBeTruthy();
  });

  it("numera rascunhos consecutivos sem saltos (fecho obsoleto do setTimeout, code-review)", async () => {
    await seedWorkspace();
    renderPage();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    const send = () => fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    fireEvent.change(composer, { target: { value: "Primeiro tema" } });
    send();
    await screen.findByText(/Rascunho Editorial #1/, undefined, { timeout: 4000 });
    // Iniciais reais da sessão: "Ana Teste" → "AT" (não "AN" de slice(0,2)).
    expect(screen.getByText("AT")).toBeTruthy();

    fireEvent.change(composer, { target: { value: "Segundo tema" } });
    send();
    // Com o bug (messages.length lido dentro do timer) saía "#3".
    await screen.findByText(/Rascunho Editorial #2/, undefined, { timeout: 4000 });
    expect(screen.queryByText(/Rascunho Editorial #3/)).toBeNull();
  });
});

describe("ConciergePage — Pacote em Bloco (Blocos 2 e 5)", () => {
  it("aprovar persiste rascunhos + calendário real futuro e só então regista RF-06", async () => {
    const { store, ws } = await seedWorkspace();
    renderPage();

    openAdvancedPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Gerar semana em bloco/i }));

    // O pacote é gerado ao abrir a vista em bloco com o motor determinístico.
    const approveBtn = await screen.findByText(/Aprovar pacote em bloco/, undefined, { timeout: 10000 });

    // RF-06 SÓ conta na aprovação única: gerar o pacote não pode inflacionar a rotação.
    const storiesAfterGen = await store.listStories(ws.id);
    expect(storiesAfterGen.every((s) => s.reuseCount === 0)).toBe(true);

    // Ainda nada persistido em Conteúdos/Calendário antes da aprovação.
    expect((await store.listContent(ws.id)).length).toBe(0);

    const approvedMatch = approveBtn.textContent?.match(/\((\d+)\)/);
    const approvedCount = Number(approvedMatch?.[1] ?? 0);
    expect(approvedCount).toBeGreaterThan(0);

    fireEvent.click(approveBtn);

    // RF-05: exige confirmação via ConfirmDialog antes de persistir/aprovar o lote
    const confirmDialog = await screen.findByRole("dialog");
    expect(confirmDialog.textContent).toContain("Confirmar aprovação e agendamento do lote?");
    expect(confirmDialog.textContent).toContain(`Custo total: ${approvedCount} crédito(s)`);
    expect((await store.listContent(ws.id)).length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Confirmar e agendar lote" }));

    await waitFor(
      () => expect(screen.getByText(/rascunhos guardados como aprovados/)).toBeTruthy(),
      { timeout: 4000 },
    );

    // RF-06 (Bloco 5): agora sim — cada história usada passou de 0x para 1x.
    const storiesAfterApprove = await store.listStories(ws.id);
    expect(storiesAfterApprove.filter((s) => s.reuseCount >= 1).length).toBeGreaterThan(0);

    // Bloco 2: rascunhos gateados → ContentItem `approved`.
    const contents = await store.listContent(ws.id);
    expect(contents.length).toBe(approvedCount);
    for (const item of contents) {
      expect(item.status).toBe("approved");
      expect(item.lastGateResultId).not.toBeNull();
    }

    // Bloco 2: calendário sugerido entra no calendário REAL com o conteúdo ligado.
    const entries = await allEntryWeeks(store, ws.id);
    expect(entries.length).toBeGreaterThan(0);
    const linked = entries.filter((e) => e.contentItemId !== null);
    expect(linked.length).toBeGreaterThan(0);
    for (const e of linked) {
      const item = contents.find((c) => c.id === e.contentItemId);
      expect(item).toBeDefined();
      expect(item!.body.length).toBeGreaterThan(50);
      expect(e.weekKey).toBe(formatWeekKey(new Date(e.scheduledFor)));
      expect(new Date(e.scheduledFor).getTime()).toBeGreaterThan(Date.now() - 120_000);
    }
  }, 15000);
});

/** Todas as entradas do workspace nas semanas em torno de agora. */
async function allEntryWeeks(
  store: ReturnType<typeof useAppStore.getState>["store"],
  workspaceId: string,
) {
  const found: Awaited<ReturnType<typeof store.listCalendarWeek>> = [];
  for (let w = -1; w <= 3; w += 1) {
    const key = formatWeekKey(new Date(Date.now() + w * 7 * 24 * 60 * 60 * 1000));
    found.push(...(await store.listCalendarWeek(workspaceId, key)));
  }
  if (found.length === 0) throw new Error("nenhuma entrada do pacote no calendário");
  return found;
}

describe("ConciergePage — ações do chat (Blocos 3 e 4)", () => {
  it("Inserir no Calendário persiste o conteúdo completo com weekKey coerente", async () => {
    const { store, ws } = await seedWorkspace();
    renderPage();

    // Ativar modo Auditoria no painel Avançado e enviar sugestão de Refinamento.
    openAdvancedPanel();
    fireEvent.click(screen.getByRole("button", { name: /Auditoria de Hook/i }));
    fireEvent.click(screen.getByRole("button", { name: /Refinamento/i }));

    const moreBtn = await screen.findByRole("button", { name: /Mais ações/i }, { timeout: 4000 });
    fireEvent.click(moreBtn);
    const insertItem = screen.getByRole("menuitem", { name: /Inserir no Calendário Editorial/i });
    fireEvent.click(insertItem);

    await waitFor(async () => {
      const contents = await store.listContent(ws.id);
      expect(contents.length).toBe(1);
    });
    const [item] = await store.listContent(ws.id);
    // O corpo guardado é o texto completo visto no ecrã (não só o título).
    expect(item!.body).toContain("O erro mais comum ao escalar");

    // Bloco 4: entrada recuperável pela semana do scheduledFor em estado draft (RF-05).
    const entries = await allEntryWeeks(store, ws.id);
    expect(entries.length).toBe(1);
    expect(entries[0]!.contentItemId).toBe(item!.id);
    expect(entries[0]!.weekKey).toBe(formatWeekKey(new Date(entries[0]!.scheduledFor)));
    expect(entries[0]!.status).toBe("draft");
    expect(new Date(entries[0]!.scheduledFor).getTime()).toBeGreaterThan(Date.now());
  }, 15000);

  it("Variação de Hook gera ganchos distintos com o motor local (não o canned repetido)", async () => {
    await seedWorkspace();
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /Refinamento/i }));
    const moreBtn = await screen.findByRole("button", { name: /Mais ações/i }, { timeout: 4000 });
    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole("menuitem", { name: /Variação de Hook/i }));

    const titles = await screen.findAllByText(/^Variação de Hook · /, undefined, { timeout: 4000 });
    expect(titles.length).toBe(3);
    const texts = titles.map((t) => t.textContent);
    expect(new Set(texts).size).toBe(3);
  }, 15000);
});

describe("ConciergePage — P0-6 reset por workspace e P0-8 pacote expansível", () => {
  it("na aba package permite expandir texto integral, exibe motivos do gate, datas reais e custo em créditos", async () => {
    const { store, ws } = await seedWorkspace();
    await store.createRedactionRule({
      workspaceId: ws.id,
      forbiddenTerm: "mentoria",
      substituteTerm: "acompanhamento",
    });
    renderPage();

    openAdvancedPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Gerar semana em bloco/i }));
    await screen.findByText(/Rascunhos Gerados em Bloco/, undefined, { timeout: 10000 });

    // Custo total em créditos visível
    expect(screen.getByTestId("package-credit-cost")).toBeTruthy();

    // Motivos do gate por rascunho visíveis
    expect(screen.getAllByText(/critérios do Gate/i).length).toBeGreaterThan(0);

    // Texto expansível
    const expandBtns = screen.getAllByRole("button", { name: "Ler texto integral" });
    expect(expandBtns.length).toBeGreaterThan(0);
    fireEvent.click(expandBtns[0]!);
    expect(screen.getByRole("button", { name: "Recolher texto" }).getAttribute("aria-expanded")).toBe("true");
  }, 15000);

  it("reseta pkg, stories, selectedStoryId e ignora rascunho de outro workspace ao mudar ws.id", async () => {
    const { store, ws } = await seedWorkspace();
    const ws2 = await store.createWorkspace({ name: "Conta B", persona: "P4" });
    const sB = await store.createStory({
      workspaceId: ws2.id,
      title: "História exclusiva da Conta B",
      context: "Contexto B",
      fact: "Facto B",
      categories: ["decision"],
    });

    // Coloca um draft pertencente ao ws1 em memória
    act(() => {
      useAppStore.setState({
        draft: {
          item: {
            id: crypto.randomUUID(),
            workspaceId: ws.id,
            type: "post",
            status: "draft",
            topic: "Rascunho privado de Conta Ana",
            body: "Corpo de teste da Conta Ana.",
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

    renderPage();
    expect(await screen.findByText(/Rascunho privado de Conta Ana/)).toBeTruthy();

    // Troca de workspace para ws2 mantendo draft antigo no store global
    act(() => {
      useAppStore.setState({ workspace: ws2 });
    });

    await waitFor(() => {
      expect(screen.queryByText(/Rascunho privado de Conta Ana/)).toBeNull();
      expect(screen.getAllByText(/História exclusiva da Conta B/).length).toBeGreaterThan(0);
    });
    openAdvancedPanel();
    const select = document.getElementById("concierge-story-select") as HTMLSelectElement;
    expect(select.value).toBe(sB.id);
  });
});

describe("ConciergePage — P1-5, P1-9, P2-1, P2-7, P2-8 resiliência e a11y", () => {
  it("P1-9: handleResetSession descarta respostas assíncronas pendentes da sessão anterior", async () => {
    await seedWorkspace();
    renderPage();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Mensagem antes do reset" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    // Reset exige confirmação; cancelar preserva e confirmar descarta respostas assíncronas pendentes
    fireEvent.click(screen.getByRole("button", { name: /Limpar conversa e iniciar nova sessão/i }));
    const resetDialog = await screen.findByRole("dialog");
    expect(resetDialog.textContent).toContain("Limpar conversa atual?");
    fireEvent.click(screen.getByRole("button", { name: "Manter conversa" }));
    expect(screen.getByText("Mensagem antes do reset")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Limpar conversa e iniciar nova sessão/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Limpar conversa" }));
    expect(await screen.findByText(/O que vamos escrever hoje\?/)).toBeTruthy();

    // Mesmo após o tempo da resposta simulada, nenhuma mensagem antiga deve reaparecer
    await new Promise((r) => setTimeout(r, 1400));
    expect(screen.queryByText(/Rascunho Editorial #1/)).toBeNull();
    expect(screen.getByText(/O que vamos escrever hoje\?/)).toBeTruthy();
  });

  it("P1-5: bloqueia geração se getCreditBalance falhar e bloqueia aprovação se deductCredits falhar", async () => {
    const { store, ws } = await seedWorkspace();

    const balanceSpy = vi.spyOn(store, "getCreditBalance").mockRejectedValueOnce(new Error("RPC saldo offline"));
    const firstRender = renderPage();
    openAdvancedPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Gerar semana em bloco/i }));

    await waitFor(() => {
      expect(balanceSpy).toHaveBeenCalledWith(ws.id);
      expect(screen.queryByText(/Aprovar pacote em bloco/)).toBeNull();
    });

    balanceSpy.mockRestore();
    const deductSpy = vi.spyOn(store, "deductCredits").mockRejectedValueOnce(new Error("Créditos insuficientes"));

    fireEvent.click(screen.getByRole("button", { name: /Regenerar Pacote/i }));
    const approveBtn = await screen.findByText(/Aprovar pacote em bloco/, undefined, { timeout: 10000 });
    fireEvent.click(approveBtn);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e agendar lote" }));

    await waitFor(() => {
      expect(deductSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(/rascunhos guardados como aprovados/)).toBeNull();
    expect((await store.listContent(ws.id)).length).toBe(0);
    firstRender.unmount();
  }, 15000);

  it("P2-8/P2-1: story cards são <button>, CrmTraceModal fecha com Escape e mostra toast de erro, e logout limpa chats", async () => {
    const { store, ws } = await seedWorkspace();
    const createLeadSpy = vi.spyOn(store, "createLead").mockRejectedValueOnce(new Error("Falha de rede CRM"));

    renderPage();
    openAdvancedPanel();

    const storyBtn = await screen.findByRole("button", { name: /Como reduzimos o onboarding/i });
    expect(storyBtn.tagName).toBe("BUTTON");

    fireEvent.click(storyBtn);
    fireEvent.click(storyBtn);

    const moreBtn = await screen.findByRole("button", { name: /Mais ações/i }, { timeout: 4000 });
    const details = document.querySelector("details");
    expect(details?.querySelector(".animate-spin")).toBeNull();

    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole("menuitem", { name: /Registar no CRM/i }));

    const modal = await screen.findByRole("dialog");
    expect(modal.textContent).toContain("Registar no CRM");

    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: "João CEO" } });
    fireEvent.click(screen.getByRole("button", { name: /Registar Lead/i }));

    await waitFor(() => {
      expect(createLeadSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Não foi possível registar no CRM/i)).toBeTruthy();
    });

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    localStorage.setItem(`ghost_concierge_chat_${ws.id}`, JSON.stringify([{ id: "1" }]));
    store.purgeOnLogout();
    expect(localStorage.getItem(`ghost_concierge_chat_${ws.id}`)).toBeNull();
  }, 15000);
});

describe("ConciergePage — P0–P2 closures, modo strategy, compositor e pacote semanal", () => {
  it("traduz categorias de história para PT-PT, limpa labels do dropdown e envia a 2.ª história sem bug de closure", async () => {
    const { store, ws } = await seedWorkspace();
    const sLearning = await store.createStory({
      workspaceId: ws.id,
      title: "Curto",
      context: "Contexto curto",
      fact: "Facto curto",
      categories: ["learning"],
    });
    expect(sLearning).toBeTruthy();

    renderPage();
    openAdvancedPanel();

    expect(await screen.findByText("Resultado")).toBeTruthy();
    expect(screen.getByText("Decisão")).toBeTruthy();
    expect(screen.queryByText(/^LEARNING$/i)).toBeNull();

    const optionS2 = screen.getByRole("option", { name: /A decisão de liderança que duplicou/i }) as HTMLOptionElement;
    expect(optionS2.textContent).not.toContain("#");
    const optionShort = (await screen.findByRole("option", { name: "Curto" })) as HTMLOptionElement;
    expect(optionShort.textContent).toBe("Curto");

    const secondStoryBtn = await screen.findByRole("button", {
      name: /A decisão de liderança que duplicou a velocidade de entrega/i,
    });
    fireEvent.click(secondStoryBtn);

    expect(
      await screen.findByText(
        /História anexada ao contexto: "A decisão de liderança que duplicou a velocidade de entrega"/,
        undefined,
        { timeout: 4000 },
      ),
    ).toBeTruthy();
  }, 15000);

  it("sugestões Ideação e Auditoria ativam o respetivo modo; saudação demo não mente sobre ai-gateway", async () => {
    await seedWorkspace();
    renderPage();

    // 1. Saudação offline diz explicitamente modo demonstração local
    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Olá" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    expect(await screen.findByText(/Modo demonstração local/, undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/ai-gateway ativo/)).toBeNull();

    // Limpar sessão para voltar aos chips iniciais
    fireEvent.click(screen.getByRole("button", { name: /Limpar conversa e iniciar nova sessão/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Limpar conversa" }));

    // 2. Ideação muda modo para strategy e gera ângulos acionáveis sem cartão de post pronto
    fireEvent.click(await screen.findByRole("button", { name: /Ideação · Explorar 3 ângulos/i }));
    expect(await screen.findByText(/Redigir ângulo 1: A Dor Operacional/, undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Modo: Estratégia & Teses")).toBeTruthy();
    openAdvancedPanel();
    expect(screen.getByRole("button", { name: /Estratégia & Teses/i }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/Rascunho Editorial #1/)).toBeNull();

    // 3. Limpar e testar Auditoria
    fireEvent.click(screen.getByRole("button", { name: /Limpar conversa e iniciar nova sessão/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Limpar conversa" }));

    fireEvent.click(await screen.findByRole("button", { name: /Auditoria · Avaliar o gancho de abertura/i }));
    await screen.findByText(/Auditoria & Refinamento de Gancho/, undefined, { timeout: 4000 });
    expect(screen.getByText("Modo: Auditoria de Hook")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Auditoria de Hook/i }).getAttribute("aria-pressed")).toBe("true");
  }, 15000);

  it("botão Abrir no Compositor hidrata appState.draft e navega para composer", async () => {
    await seedWorkspace();
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /Refinamento/i }));
    const openComposerBtn = await screen.findByRole("button", { name: /Abrir no Compositor/i }, { timeout: 4000 });
    fireEvent.click(openComposerBtn);

    await waitFor(() => {
      expect(useAppStore.getState().page).toBe("composer");
      expect(useAppStore.getState().draft?.item.body).toContain("equipas seniores");
      expect(useAppStore.getState().draft?.gate).toBeTruthy();
    });
  }, 15000);

  it("Pacote Editorial Semanal valida créditos pelas histórias reais, permite desmarcar, cria PublishTarget e sincroniza auditoria", async () => {
    const { store, ws } = await seedWorkspace();
    await store.createEvidence({
      workspaceId: ws.id,
      claim: "Reduzimos o onboarding de 3 semanas para 5 dias",
      number: "5 dias",
      source: "Registo interno de engenharia",
      date: "2026-10-01",
    });
    await store.createEvidence({
      workspaceId: ws.id,
      claim: "Tempo anterior de onboarding",
      number: "3 semanas",
      source: "Registo interno de engenharia",
      date: "2026-10-01",
    });
    await store.createEvidence({
      workspaceId: ws.id,
      claim: "Velocidade de entrega duplicada",
      number: "2x",
      source: "Métricas de sprint",
      date: "2026-10-15",
    });
    vi.spyOn(store, "getCreditBalance").mockResolvedValue(2);

    renderPage();
    openAdvancedPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Gerar semana em bloco/i }));

    expect(await screen.findByText("Pacote Editorial Semanal")).toBeTruthy();
    await screen.findByText(/Rascunhos Gerados em Bloco \(2\)/, undefined, { timeout: 10000 });

    expect(screen.getByTestId("package-credit-cost").textContent).toBe("2");

    await waitFor(async () => {
      const latestAudit = await store.getLatestAudit(ws.id);
      expect(latestAudit).not.toBeNull();
    });

    const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(checkboxes.length).toBe(2);
    fireEvent.click(checkboxes[0]!);
    expect(screen.getByTestId("package-credit-cost").textContent).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: /Aprovar pacote em bloco \(1\)/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e agendar lote" }));

    await waitFor(() => {
      expect(screen.getByText(/1 rascunhos guardados como aprovados/)).toBeTruthy();
    });

    const contents = await store.listContent(ws.id);
    expect(contents.length).toBe(1);

    const targets = await listPublishTargets(ws.id);
    expect(targets.length).toBe(1);
    expect(targets[0]!.contentItemId).toBe(contents[0]!.id);
  }, 15000);
});

describe("ConciergePage — interface simplificada e modelos OpenRouter gratuitos", () => {
  it("painel Avançado inicia fechado, abre no clique e fecha com Escape", async () => {
    await seedWorkspace();
    renderPage();

    const advBtn = screen.getByRole("button", { name: /^Avançado$/i });
    expect(advBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("concierge-advanced-panel")).toBeNull();

    fireEvent.click(advBtn);
    expect(advBtn.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("concierge-advanced-panel")).not.toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(advBtn.getAttribute("aria-expanded")).toBe("false");
      expect(document.getElementById("concierge-advanced-panel")).toBeNull();
    });
  });

  it("desmonta o estado vazio após enviar mensagem e gere chips de contexto ativo", async () => {
    await seedWorkspace();
    renderPage();

    // Seleciona modo Estratégia e verifica remoção pelos chips de contexto
    openAdvancedPanel();
    fireEvent.click(screen.getByRole("button", { name: /Estratégia & Teses/i }));
    expect(screen.getByText("Modo: Estratégia & Teses")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Repor modo predefinido" }));
    expect(screen.queryByText("Modo: Estratégia & Teses")).toBeNull();

    // Desanexa história pelo chip e envia mensagem para desmontar empty state
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Remover história do contexto" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Remover história do contexto" }));
    expect(screen.queryByRole("button", { name: "Remover história do contexto" })).toBeNull();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Nova tese editorial" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    await waitFor(() => {
      expect(screen.queryByText(/O que vamos escrever hoje\?/)).toBeNull();
    });
  });

  it("permite escolher modelo OpenRouter gratuito, reencaminha preferredModel e não expõe jargão técnico", async () => {
    const { store, ws } = await seedWorkspace();
    act(() => {
      useAppStore.setState({
        workspace: ws,
        user: {
          id: crypto.randomUUID(),
          email: "ana@teste.pt",
          demo: false,
          accessToken: "jwt-openrouter",
          name: "Ana Teste",
        },
      });
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://stub.supabase.co");
    const fetchCalls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes("ai-gateway")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          fetchCalls.push(parsed);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              text: "Cortar ruído é a forma mais rápida de escalar.\n\nQuando reduzimos reuniões pela metade, a entrega ganhou ritmo.\n\nQue reunião tiravas esta semana?",
              runId: "run-or-12345678",
              model: "nvidia/nemotron-3-ultra-550b-a55b:free",
              resolvedModel: "nvidia/nemotron-3-ultra-550b-a55b:free",
              provider: "openrouter",
              promptVersion: "generate_content@v3",
            }),
          } as unknown as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      }),
    );

    renderPage();
    openAdvancedPanel();

    const modelSelect = document.getElementById("concierge-model-select") as HTMLSelectElement;
    expect(modelSelect.disabled).toBe(false);
    expect(modelSelect.value).toBe("mimo-v2.6-flash:free");

    fireEvent.change(modelSelect, { target: { value: "nvidia/nemotron-3-ultra-550b-a55b:free" } });
    expect(modelSelect.value).toBe("nvidia/nemotron-3-ultra-550b-a55b:free");

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Escreve sobre foco executivo" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    await waitFor(() => expect(fetchCalls.length).toBe(1));
    expect(fetchCalls[0]!.preferredModel).toBe("nvidia/nemotron-3-ultra-550b-a55b:free");

    expect(await screen.findByText(/Cortar ruído é a forma mais rápida de escalar/)).toBeTruthy();
    expect(screen.getAllByText(/Nemotron 3 Ultra/).length).toBeGreaterThan(0);

    // Zero jargão técnico na interface visível
    const textContent = document.body.textContent ?? "";
    expect(textContent).not.toContain("ai-gateway");
    expect(textContent).not.toContain("runId");
    expect(textContent).not.toContain("template_offline");
    expect(textContent).not.toContain("NVIDIA Nemotron");
    expect(store).toBeTruthy();
  });

  it("desativa seletor de modelo em modo demonstração, fecha Mais ações com Escape e expande critérios do Gate", async () => {
    await seedWorkspace();
    renderPage();

    openAdvancedPanel();
    const modelSelect = document.getElementById("concierge-model-select") as HTMLSelectElement;
    expect(modelSelect.disabled).toBe(true);
    expect(screen.getByText(/Disponível com ligação à IA ativa/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Refinamento/i }));
    const moreBtn = await screen.findByRole("button", { name: /Mais ações/i }, { timeout: 4000 });
    expect(moreBtn.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(moreBtn);
    expect(moreBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu", { name: /Mais ações do rascunho/i })).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull();
      expect(moreBtn.getAttribute("aria-expanded")).toBe("false");
    });

    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole("menuitem", { name: /Ver critérios do Gate/i }));

    expect(await screen.findByText(/Critérios do Gate editorial/i)).toBeTruthy();
    expect(await screen.findByText(/Gancho nas primeiras linhas/)).toBeTruthy();
  }, 15000);

  it("botão Voltar ao Chat regressa do Pacote em Bloco para o Chat", async () => {
    await seedWorkspace();
    renderPage();

    openAdvancedPanel();
    fireEvent.click(await screen.findByRole("button", { name: /Gerar semana em bloco/i }));
    expect(await screen.findByText("Pacote Editorial Semanal")).toBeTruthy();

    const backBtn = await screen.findByRole("button", { name: /Voltar ao Chat/i });
    fireEvent.click(backBtn);

    expect(await screen.findByLabelText("Mensagem para o Concierge")).toBeTruthy();
  }, 15000);

  it("em sessão cloud envia cumprimentos/perguntas livres à IA sem forçar cartão de post e mostra estado a pensar", async () => {
    const { ws } = await seedWorkspace();
    act(() => {
      useAppStore.setState({
        workspace: ws,
        user: {
          id: crypto.randomUUID(),
          email: "ana@teste.pt",
          demo: false,
          accessToken: "jwt-openrouter",
          name: "Ana Teste",
        },
      });
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://stub.supabase.co");
    let resolvePending: ((value: Response) => void) | null = null;
    const fetchCalls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes("ai-gateway")) {
          fetchCalls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return await new Promise<Response>((resolve) => {
            resolvePending = resolve;
          });
        }
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      }),
    );

    renderPage();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Como posso melhorar a comunicação numa equipa remota?" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    // Mostra estado visível "A pensar com ..." enquanto aguarda
    expect(await screen.findByText(/A pensar com MiMo V2\.6 Flash/)).toBeTruthy();

    await waitFor(() => expect(fetchCalls.length).toBe(1));
    expect((fetchCalls[0]!.variables as Record<string, string>).topic).toContain("Conversa livre");

    act(() => {
      resolvePending!({
        ok: true,
        status: 200,
        json: async () => ({
          text: "Define canais claros para comunicação assíncrona e reserva síncrono só para decisões bloqueadas.",
          runId: "run-chat-0001",
          model: "nvidia/nemotron-3.5-super-vl:free",
          resolvedModel: "nvidia/nemotron-3.5-super-vl:free",
          provider: "openrouter",
          promptVersion: "1.1.0",
        }),
      } as unknown as Response);
    });

    expect(await screen.findByText(/Define canais claros para comunicação assíncrona/)).toBeTruthy();
    expect(screen.queryByText(/Rascunho Editorial #1/)).toBeNull();
  });

  it("em erro da IA online explica a falha em vez de responder com exemplo offline genérico", async () => {
    const { ws } = await seedWorkspace();
    act(() => {
      useAppStore.setState({
        workspace: ws,
        user: {
          id: crypto.randomUUID(),
          email: "ana@teste.pt",
          demo: false,
          accessToken: "jwt-openrouter",
          name: "Ana Teste",
        },
      });
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://stub.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("ai-gateway")) {
          return {
            ok: false,
            status: 502,
            json: async () => ({ error: "provedor de IA indisponível" }),
          } as unknown as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      }),
    );

    renderPage();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "olá" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    expect(await screen.findByText(/Não foi possível obter resposta da IA agora/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tentar novamente/i })).toBeTruthy();
    expect(screen.queryByText(/A maior mentira que contam aos líderes técnicos/)).toBeNull();
  });

  it("aceita posts longos (>2500 chars) sem exceder topic e renderiza **negrito** como <strong>", async () => {
    const { ws } = await seedWorkspace();
    act(() => {
      useAppStore.setState({
        workspace: ws,
        user: {
          id: crypto.randomUUID(),
          email: "ana@teste.pt",
          demo: false,
          accessToken: "jwt-openrouter",
          name: "Ana Teste",
        },
      });
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://stub.supabase.co");
    const fetchCalls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes("ai-gateway")) {
          fetchCalls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              text: "Aqui está uma **estratégia clara**.\n\n**Primeiro passo**: define a tese sem copiar a referência.",
              runId: "run-long-0001",
              model: "mimo-v2.6-flash:free",
              resolvedModel: "mimo-v2.6-flash:free",
              provider: "tokenharbor",
              promptVersion: "1.1.0",
            }),
          } as unknown as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      }),
    );

    renderPage();

    const longReference =
      "Cria um post inspirado neste texto sem plagiar: " +
      "Na hotelaria de luxo, a segurança não se vê mas sente-se em cada decisão operacional. ".repeat(35);
    expect(longReference.length).toBeGreaterThan(2500);

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: longReference } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    await waitFor(() => expect(fetchCalls.length).toBe(1));
    const vars = fetchCalls[0]!.variables as Record<string, string>;
    expect((vars.topic ?? "").length).toBeLessThanOrEqual(8000);
    expect((vars.story ?? "").length).toBeGreaterThan(2000);

    const strongEl = await screen.findByText("estratégia clara");
    expect(strongEl.tagName).toBe("STRONG");
  });

  it("em erro unsupported_evidence mostra botões Gerar sem números e Abrir Banco de Evidências", async () => {
    const { ws } = await seedWorkspace();
    act(() => {
      useAppStore.setState({
        workspace: ws,
        user: {
          id: crypto.randomUUID(),
          email: "ana@teste.pt",
          demo: false,
          accessToken: "jwt-openrouter",
          name: "Ana Teste",
        },
      });
    });

    vi.stubEnv("VITE_SUPABASE_URL", "https://stub.supabase.co");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("ai-gateway")) {
          return {
            ok: false,
            status: 422,
            json: async () => ({
              code: "unsupported_evidence",
              error: "Números sem evidência registada: 25.",
              unsupportedNumbers: ["25"],
              runId: "run-ev-422",
            }),
          } as unknown as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
      }),
    );

    renderPage();

    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Cria um post sobre os 25 anos na hotelaria" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    expect((await screen.findAllByText(/A proteção editorial bloqueou esta resposta/i)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Gerar sem números/i })).toBeTruthy();

    const bankBtn = screen.getByRole("button", { name: /Abrir Banco de Evidências/i });
    fireEvent.click(bankBtn);
    expect(useAppStore.getState().page).toBe("settings");
  });

  it("tablist permanente no cabeçalho navega por setas, consome conciergeTargetTab e mostra badge quando há pacote em cache", async () => {
    await seedWorkspace();
    act(() => {
      useAppStore.getState().setConciergeTargetTab("package");
    });

    renderPage();

    const tablist = screen.getByRole("tablist", { name: /Vistas do Modo Concierge/i });
    expect(tablist).toBeTruthy();

    const chatTab = screen.getByRole("tab", { name: "Conversa" });
    const packageTab = screen.getByRole("tab", { name: /Pacote Semanal/i });

    expect(packageTab.getAttribute("aria-selected")).toBe("true");
    expect(chatTab.getAttribute("aria-selected")).toBe("false");
    expect(useAppStore.getState().conciergeTargetTab).toBeNull();

    expect(await screen.findByText("Pacote Editorial Semanal")).toBeTruthy();
    expect(await screen.findByTestId("concierge-package-cached-badge")).toBeTruthy();

    // Navegação por setas volta para Conversa
    fireEvent.keyDown(packageTab, { key: "ArrowLeft" });
    expect(chatTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Mensagem para o Concierge")).toBeTruthy();

    // Seta direita volta para Pacote Semanal
    fireEvent.keyDown(chatTab, { key: "ArrowRight" });
    expect(packageTab.getAttribute("aria-selected")).toBe("true");
  });

  it("usa rótulos editoriais neutros nos optgroups de modelos e filtra histórias além das 4 iniciais", async () => {
    const { store, ws } = await seedWorkspace();
    for (let i = 1; i <= 4; i += 1) {
      await store.createStory({
        workspaceId: ws.id,
        title: `História Operacional Inicial #${i}`,
        context: "Operação diária",
        fact: "Decisão com evidência",
        categories: ["decision"],
      });
    }
    await store.createStory({
      workspaceId: ws.id,
      title: "História Rara de Auditoria FinOps",
      context: "Controlo de custos cloud",
      fact: "Reduzimos custos em 28% com governação",
      categories: ["win"],
    });
    for (let i = 1; i <= 4; i += 1) {
      await store.createStory({
        workspaceId: ws.id,
        title: `História Operacional Recente #${i}`,
        context: "Operação diária",
        fact: "Decisão com evidência",
        categories: ["learning"],
      });
    }

    renderPage();
    openAdvancedPanel();

    const modelSelect = document.getElementById("concierge-model-select") as HTMLSelectElement;
    const optgroupLabels = Array.from(modelSelect.querySelectorAll("optgroup")).map((g) => g.label);
    expect(optgroupLabels).toEqual([
      "Motor Editorial · Rápido",
      "Motor Editorial · Alternativo",
    ]);
    expect(document.body.textContent ?? "").not.toContain("Token Harbor (Grátis");
    expect(document.body.textContent ?? "").not.toContain("OpenRouter (Grátis");

    const filterInput = await screen.findByLabelText("Filtrar histórias do banco");
    expect(screen.queryByRole("button", { name: /História Rara de Auditoria FinOps/i })).toBeNull();

    fireEvent.change(filterInput, { target: { value: "FinOps" } });
    expect(await screen.findByRole("button", { name: /História Rara de Auditoria FinOps/i })).toBeTruthy();
  });
});
