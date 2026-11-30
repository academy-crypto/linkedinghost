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
import { beforeEach, describe, expect, it, vi } from "vitest";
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

describe("ConciergePage — integridade da copy e estado vazio (Blocos 1 e 6)", () => {
  it("abre sem conversa seed, sem claims falsos e com identidade real", async () => {
    await seedWorkspace();
    renderPage();

    // Estado vazio REAL (Bloco 6) em vez da conversa seed dos 250k€.
    expect(await screen.findByText(/Ainda não há conversa/)).toBeTruthy();
    expect(screen.queryByText(/250\.000/)).toBeNull();
    expect(screen.queryByText(/contrato governamental/)).toBeNull();

    // Bloco 1: zero copy que afirme capacidades inexistentes.
    expect(screen.queryByText(/Claude 3\.7/)).toBeNull();
    expect(screen.queryByText(/persona P2/i)).toBeNull();
    expect(screen.queryByText(/Gate Editorial RF-03 validad/i)).toBeNull();
    expect(screen.queryByText(/118%/)).toBeNull();
    expect(screen.queryByText(/perdemos 15%/i)).toBeNull();
    expect(screen.queryByText(/90% das empresas/i)).toBeNull();

    // Identidade vem da sessão (avatar/nome deixam de ser "LA"/"Luciano").
    // O avatar com iniciais reais só aparece em mensagens do utilizador,
    // portanto aqui provamos pela saudação e pela ABSENCIA do hardcode.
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

    fireEvent.click(await screen.findByText("Pacote em Bloco"));

    // O pacote é gerado ao abrir o separador (comportamento canónico —
    // Decisão 0.4) com o motor determinístico.
    const approveBtn = await screen.findByText(/Aprovar pacote em bloco/, undefined, { timeout: 10000 });

    // RF-06 SÓ conta na aprovação única: abrir o separador/gerar não pode
    // inflacionar a rotação (code-review spec c4).
    const storiesAfterGen = await store.listStories(ws.id);
    expect(storiesAfterGen.every((s) => s.reuseCount === 0)).toBe(true);

    // Ainda nada persistido em Conteúdos/Calendário antes da aprovação.
    expect((await store.listContent(ws.id)).length).toBe(0);

    const approvedMatch = approveBtn.textContent?.match(/\((\d+)\)/);
    const approvedCount = Number(approvedMatch?.[1] ?? 0);
    expect(approvedCount).toBeGreaterThan(0); // os fixtures passam o gate

    fireEvent.click(approveBtn);

    // RF-05: exige confirmação via ConfirmDialog antes de persistir/aprovar o lote
    const confirmDialog = await screen.findByRole("dialog");
    expect(confirmDialog.textContent).toContain("Confirmar aprovação e agendamento do lote?");
    expect(confirmDialog.textContent).toContain(`Custo total: ${approvedCount} crédito(s)`);
    expect((await store.listContent(ws.id)).length).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Confirmar e agendar lote" }));

    await waitFor(
      // Banner de aprovação (distinto do toast, mesma frase em parte).
      () => expect(screen.getByText(/rascunhos guardados como aprovados/)).toBeTruthy(),
      { timeout: 4000 },
    );

    // RF-06 (Bloco 5): agora sim — cada história usada passou de 0x para 1x.
    const storiesAfterApprove = await store.listStories(ws.id);
    expect(storiesAfterApprove.filter((s) => s.reuseCount >= 1).length).toBeGreaterThan(0);

    // Bloco 2: rascunhos gateados → ContentItem `approved` (regressão CO1/R4
    // encerrada: saveDraft + aprovação explícita do utilizador).
    const contents = await store.listContent(ws.id);
    expect(contents.length).toBe(approvedCount);
    for (const item of contents) {
      expect(item.status).toBe("approved");
      expect(item.lastGateResultId).not.toBeNull(); // RF-03: aprovado tem gate
    }

    // Bloco 2: calendário sugerido entra no calendário REAL, com o conteúdo
    // da mesma história ligado (contentItemId), não só o título.
    const entries = await allEntryWeeks(store, ws.id);
    expect(entries.length).toBeGreaterThan(0);
    const linked = entries.filter((e) => e.contentItemId !== null);
    expect(linked.length).toBeGreaterThan(0);
    for (const e of linked) {
      const item = contents.find((c) => c.id === e.contentItemId);
      expect(item).toBeDefined();
      expect(item!.body.length).toBeGreaterThan(50); // conteúdo completo, não placeholder
      expect(e.weekKey).toBe(formatWeekKey(new Date(e.scheduledFor)));
      // code-review spec c2: aprovar LIBERTA para agendamento futuro — nunca
      // slots passados que o ciclo de 60s publicaria de imediato.
      expect(new Date(e.scheduledFor).getTime()).toBeGreaterThan(Date.now() - 120_000);
    }
  }, 15000);
});

/** Todas as entradas do workspace nas semanas em torno de agora (os slots
 * repositionados podem atravessar a virada de semana). */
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

    fireEvent.click(await screen.findByText("Pacote em Bloco")); // garante load de stories
    fireEvent.click(screen.getByText("Chat Copiloto"));

    // Mudar para o modo Auditoria para escolher o canned de auditoria.
    fireEvent.click(screen.getByRole("button", { name: /Auditoria de Hook/i }));
    fireEvent.click(screen.getByText(/Reescrever o rascunho com tom mais afirmativo/));
    const insertBtn = await screen.findByText("Inserir no Calendário Editorial", undefined, { timeout: 4000 });

    fireEvent.click(insertBtn);

    await waitFor(async () => {
      const contents = await store.listContent(ws.id);
      expect(contents.length).toBe(1);
    });
    const [item] = await store.listContent(ws.id);
    // O corpo guardado é o texto completo visto no ecrã (não só o título).
    expect(item!.body).toContain("O erro mais comum ao escalar");

    // Bloco 4: a entrada é recuperável pela semana do SEU scheduledFor,
    // mesmo gerada num sábado (invariant provado em dates.test.ts).
    const entries = await allEntryWeeks(store, ws.id);
    expect(entries.length).toBe(1);
    expect(entries[0]!.contentItemId).toBe(item!.id);
    expect(entries[0]!.weekKey).toBe(formatWeekKey(new Date(entries[0]!.scheduledFor)));
    // Domínio (entities/calendar.ts): "scheduled" exige conteúdo APROVADO.
    // O rascunho do chat está em draft (RF-05 proíbe aprovação implícita),
    // logo a entrada nasce "draft" — posição marcada, publicação bloqueada.
    expect(entries[0]!.status).toBe("draft");
    expect(new Date(entries[0]!.scheduledFor).getTime()).toBeGreaterThan(Date.now());
  }, 15000);

  it("Variação de Hook gera ganchos distintos com o motor local (não o canned repetido)", async () => {
    await seedWorkspace();
    renderPage();

    fireEvent.click(screen.getByText("Refinamento")); // dispara resposta de ghostwriting com cartão
    const hookBtn = await screen.findByText("Variação de Hook", undefined, { timeout: 4000 });

    fireEvent.click(hookBtn);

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

    fireEvent.click(await screen.findByText("Pacote em Bloco"));
    await screen.findByText(/Rascunhos Gerados em Bloco/, undefined, { timeout: 10000 });

    // Custo total em créditos visível
    expect(screen.getByTestId("package-credit-cost")).toBeTruthy();

    // Motivos do gate por rascunho visíveis (regra de redação "mentoria" bloqueia pelo menos um)
    expect(screen.getAllByText(/critérios do Gate/i).length).toBeGreaterThan(0);

    // Texto expansível: por defeito tem "Ler texto integral", ao clicar remove line-clamp-3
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
      expect(screen.getAllByText("História exclusiva da Conta B").length).toBeGreaterThan(0);
    });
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
    expect(await screen.findByText(/Ainda não há conversa/)).toBeTruthy();

    // Mesmo após o tempo da resposta simulada, nenhuma mensagem antiga deve reaparecer
    await new Promise((r) => setTimeout(r, 1400));
    expect(screen.queryByText(/Rascunho Editorial #1/)).toBeNull();
    expect(screen.getByText(/Ainda não há conversa/)).toBeTruthy();
  });

  it("P1-5: bloqueia geração se getCreditBalance falhar e bloqueia aprovação se deductCredits falhar", async () => {
    const { store, ws } = await seedWorkspace();

    // 1. Falha ao ler saldo bloqueia geração do pacote (sem .catch(() => Infinity))
    const balanceSpy = vi.spyOn(store, "getCreditBalance").mockRejectedValueOnce(new Error("RPC saldo offline"));
    const firstRender = renderPage();
    fireEvent.click(await screen.findByText("Pacote em Bloco"));

    await waitFor(() => {
      expect(balanceSpy).toHaveBeenCalledWith(ws.id);
      expect(screen.queryByText(/Aprovar pacote em bloco/)).toBeNull();
    });

    // 2. Gera normalmente, mas falha em deductCredits bloqueia a aprovação (nenhum conteúdo guardado)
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

    // Story cards são botões nativos acessíveis por teclado
    const storyBtn = await screen.findByRole("button", { name: /Como reduzimos o onboarding/i });
    expect(storyBtn.tagName).toBe("BUTTON");

    // Clica para gerar rascunho (double-click rápido só envia 1 vez graças ao guard síncrono)
    fireEvent.click(storyBtn);
    fireEvent.click(storyBtn);

    const crmBtn = await screen.findByRole("button", { name: /^CRM$/i }, { timeout: 4000 });
    // Brain na mensagem concluída não deve ter animate-spin
    const details = document.querySelector("details");
    expect(details?.querySelector(".animate-spin")).toBeNull();

    // Abre CrmTraceModal e testa toast de erro real
    fireEvent.click(crmBtn);
    const modal = await screen.findByRole("dialog");
    expect(modal.textContent).toContain("Registar no CRM");

    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: "João CEO" } });
    fireEvent.click(screen.getByRole("button", { name: /Registar Lead/i }));

    await waitFor(() => {
      expect(createLeadSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Não foi possível registar no CRM/i)).toBeTruthy();
    });

    // Fecha CrmTraceModal com Escape a nível de document
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // P2-1: purgeOnLogout limpa chaves ghost_concierge_chat_* do localStorage
    localStorage.setItem(`ghost_concierge_chat_${ws.id}`, JSON.stringify([{ id: "1" }]));
    store.purgeOnLogout();
    expect(localStorage.getItem(`ghost_concierge_chat_${ws.id}`)).toBeNull();
  }, 15000);
});

describe("ConciergePage — P0–P2 closures, modo strategy, compositor e pacote semanal", () => {
  it("traduz categorias de história para PT-PT, limpa labels do dropdown e envia a 2.ª história sem bug de closure", async () => {
    const { store, ws, s2 } = await seedWorkspace();
    const sLearning = await store.createStory({
      workspaceId: ws.id,
      title: "Curto",
      context: "Contexto curto",
      fact: "Facto curto",
      categories: ["learning"],
    });
    expect(sLearning).toBeTruthy();

    renderPage();

    // Categorias PT-PT nos cards (win -> Resultado, decision -> Decisão)
    expect(await screen.findByText("Resultado")).toBeTruthy();
    expect(screen.getByText("Decisão")).toBeTruthy();
    expect(screen.queryByText(/^LEARNING$/i)).toBeNull();

    // Dropdown não coloca "#" em opções nem "…" em títulos curtos; títulos longos truncam apenas aos >36 chars
    const optionS2 = screen.getByRole("option", { name: /A decisão de liderança que duplicou/i }) as HTMLOptionElement;
    expect(optionS2.textContent).not.toContain("#");
    const optionShort = await screen.findByRole("option", { name: "Curto" }) as HTMLOptionElement;
    expect(optionShort.textContent).toBe("Curto");

    // Clica em "Destilar →" na 2.ª história mesmo tendo a 1.ª selecionada inicialmente
    const secondStoryBtn = await screen.findByRole("button", {
      name: /A decisão de liderança que duplicou a velocidade de entrega/i,
    });
    fireEvent.click(secondStoryBtn);

    expect(
      await screen.findByText(/História anexada ao contexto: "A decisão de liderança que duplicou a velocidade de entrega"/, undefined, { timeout: 4000 }),
    ).toBeTruthy();
  }, 15000);

  it("cartões Ideação e Auditoria ativam o respetivo modo; saudação demo não mente sobre ai-gateway", async () => {
    await seedWorkspace();
    renderPage();

    // 1. Saudação offline diz explicitamente modo demonstração local
    const composer = screen.getByLabelText("Mensagem para o Concierge");
    fireEvent.change(composer, { target: { value: "Olá" } });
    fireEvent.click(screen.getByLabelText("Enviar mensagem"));

    expect(await screen.findByText(/Modo demonstração local/, undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/ai-gateway ativo/)).toBeNull();

    // 2. Cartão Ideação muda modo para strategy e gera ângulos acionáveis sem cartão de post pronto
    fireEvent.click(screen.getByRole("button", { name: /Ideação/i }));
    expect(await screen.findByText(/Redigir ângulo 1: A Dor Operacional/, undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Estratégia & Teses/i }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText(/Rascunho Editorial #1/)).toBeNull();

    // 3. Cartão Auditoria muda modo para audit
    fireEvent.click(screen.getByRole("button", { name: /Avaliar o gancho de abertura/i }));
    await screen.findByText(/Auditoria & Refinamento de Gancho/, undefined, { timeout: 4000 });
    expect(screen.getByRole("button", { name: /Auditoria de Hook/i }).getAttribute("aria-pressed")).toBe("true");
  }, 15000);

  it("botão Abrir no Compositor hidrata appState.draft e navega para composer", async () => {
    await seedWorkspace();
    renderPage();

    fireEvent.click(screen.getByText("Refinamento"));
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
    // Regista evidências reais para os números das 2 histórias (assim ambas passam no Gate)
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
    // 2 histórias no seed -> 2 créditos devem bastar (antes exigia 5 e bloqueava)
    vi.spyOn(store, "getCreditBalance").mockResolvedValue(2);

    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: /Gerar semana em bloco/i }));

    expect(await screen.findByText("Pacote Editorial Semanal")).toBeTruthy();
    await screen.findByText(/Rascunhos Gerados em Bloco \(2\)/, undefined, { timeout: 10000 });

    // Custo inicial = 2
    expect(screen.getByTestId("package-credit-cost").textContent).toBe("2");

    // Auditoria sincronizada no store (para Dashboard/Progresso)
    await waitFor(async () => {
      const latestAudit = await store.getLatestAudit(ws.id);
      expect(latestAudit).not.toBeNull();
    });

    // Desmarca 1 dos 2 rascunhos -> custo cai para 1
    const checkboxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(checkboxes.length).toBe(2);
    fireEvent.click(checkboxes[0]!);
    expect(screen.getByTestId("package-credit-cost").textContent).toBe("1");

    // Aprova lote -> guarda só 1 conteúdo e cria PublishTarget na Fila & Entregas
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
