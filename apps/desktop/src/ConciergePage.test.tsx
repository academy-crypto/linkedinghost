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
});

describe("ConciergePage — Pacote em Bloco (Blocos 2 e 5)", () => {
  it("gerar pacote regista uso das histórias (RF-06) e aprovar persiste rascunhos + calendário real", async () => {
    const { store, ws } = await seedWorkspace();
    renderPage();

    fireEvent.click(await screen.findByText("Pacote em Bloco"));

    // O pacote é gerado ao abrir o separador (comportamento canónico —
    // Decisão 0.4) com o motor determinístico.
    const approveBtn = await screen.findByText(/Aprovar pacote em bloco/, undefined, { timeout: 4000 });

    // RF-06 (Bloco 5): cada história usada passou de 0x para 1x no banco.
    const storiesAfterGen = await store.listStories(ws.id);
    const usedAtLeastOnce = storiesAfterGen.filter((s) => s.reuseCount >= 1);
    expect(usedAtLeastOnce.length).toBeGreaterThan(0);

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

    // Bloco 2: rascunhos gateados → ContentItem `approved` (regressão CO1/R4
    // encerrada: saveDraft + aprovação explícita do utilizador).
    const contents = await store.listContent(ws.id);
    expect(contents.length).toBe(approvedCount);
    for (const item of contents) {
      expect(item.status).toBe("approved");
      expect(item.lastGateResultId).not.toBeNull(); // RF-03: aprovado tem gate
    }

    // Bloco 2: calendário sugerido entra no calendário REAL, com o conteúdo
    // da mesma história ligado (contentItemId), não só o título. Leitura pela
    // semana correta de cada entrada (invariant Bloco 4):
    const all = await store.listCalendarWeek(ws.id, await currentEntryWeekKey(store, ws.id));
    expect(all.length).toBeGreaterThan(0);
    const linked = all.filter((e) => e.contentItemId !== null);
    expect(linked.length).toBeGreaterThan(0);
    for (const e of linked) {
      const item = contents.find((c) => c.id === e.contentItemId);
      expect(item).toBeDefined();
      expect(item!.body.length).toBeGreaterThan(50); // conteúdo completo, não placeholder
      expect(e.weekKey).toBe(formatWeekKey(new Date(e.scheduledFor)));
    }
  }, 15000);
});

/** Descobre a weekKey da entrada criada pela aprovação (última semana do store). */
async function currentEntryWeekKey(store: ReturnType<typeof useAppStore.getState>["store"], workspaceId: string): Promise<string> {
  const week = formatWeekKey(new Date());
  const entries = await store.listCalendarWeek(workspaceId, week);
  if (entries.length > 0) return week;
  // O pacote distribui temas pela semana do input; se a geração atravessar a
  // meia-noite UTC entre criar e ler, tenta a semana anterior.
  const prev = formatWeekKey(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
  const prevEntries = await store.listCalendarWeek(workspaceId, prev);
  if (prevEntries.length > 0) return prev;
  throw new Error("nenhuma entrada do pacote no calendário");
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
    const entryWeek = await currentEntryWeekKey(store, ws.id);
    const entries = await store.listCalendarWeek(ws.id, entryWeek);
    expect(entries.length).toBe(1);
    expect(entries[0]!.contentItemId).toBe(item!.id);
    expect(entries[0]!.weekKey).toBe(formatWeekKey(new Date(entries[0]!.scheduledFor)));
    expect(entries[0]!.status).toBe("scheduled");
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
