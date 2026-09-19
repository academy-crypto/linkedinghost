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
import { beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ConciergePage from "./ConciergePage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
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
  Element.prototype.scrollIntoView = () => {};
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

    fireEvent.click(screen.getByText("Ideação")); // dispara resposta canned
    const hookBtn = await screen.findByText("Variação de Hook", undefined, { timeout: 4000 });

    fireEvent.click(hookBtn);

    const titles = await screen.findAllByText(/^Variação de Hook · /, undefined, { timeout: 4000 });
    expect(titles.length).toBe(3);
    const texts = titles.map((t) => t.textContent);
    expect(new Set(texts).size).toBe(3);
  }, 15000);
});
