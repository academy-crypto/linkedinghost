// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ArchitectPage from "./ArchitectPage";
import { ToastProvider } from "./components/ToastProvider";
import { useAppStore } from "./lib/appState";
import type { Profile } from "@ghost/domain";

const now = new Date().toISOString();

const baseProfile: Profile = {
  id: crypto.randomUUID(),
  workspaceId: crypto.randomUUID(),
  fullName: "Ana Diretora",
  headline: "Diretora de Operações",
  summary: "Resumo inicial curto.",
  experience: [
    {
      title: "Diretora de Operações",
      company: "Hotel Atlântico",
      startDate: "2020-01",
      description: "",
      isCurrent: true,
    },
  ],
  skills: ["Liderança", "Operações"],
  languages: ["Português"],
  profileDataSource: "manual",
  createdAt: now,
  updatedAt: now,
};

async function seedArchitectWorkspace(persona: "P2" | "P4" | "P5" = "P2") {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({
    name: "Workspace Teste",
    persona,
    profile: { niche: "Segurança Corporativa", audiencePriority: "Fundadores & CEOs" },
  });
  const prof: Profile = { ...baseProfile, workspaceId: ws.id };
  await store.saveProfile(prof);
  const initialAudit = await store.auditProfile(prof);

  act(() => {
    useAppStore.setState({
      workspace: ws,
      audit: initialAudit,
      draft: null,
      page: "architect",
      user: {
        id: crypto.randomUUID(),
        email: "ana@teste.pt",
        demo: true,
        name: "Ana Diretora",
      },
    });
  });

  return { store, ws, prof, initialAudit };
}

function renderArchitect() {
  return render(
    <ToastProvider>
      <ArchitectPage />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("ArchitectPage — P0–P2 Gate, estado vazio, toolbar, Limpar, Compositor e Tab 2", () => {
  it("estado vazio exibe '0 palavras' sem '15 seg', sem 8x 'Por validar' e desativa ações de rascunho", async () => {
    await seedArchitectWorkspace("P5");
    renderArchitect();

    expect(screen.getByText("0 palavras")).toBeTruthy();
    expect(screen.queryByText(/15 seg/)).toBeNull();
    expect(screen.getAllByText(/Por validar/).length).toBe(1);

    expect((screen.getByRole("button", { name: /Copiar Rascunho/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Guardar no Banco/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Abrir no Compositor/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Agendar no Calendário/i }) as HTMLButtonElement).disabled).toBe(true);

    // Contradição P5 corrigida: deve mostrar "P5 — Porta-voz institucional"
    const personaSelect = screen.getByLabelText("Persona") as HTMLSelectElement;
    expect(personaSelect.selectedOptions[0]?.textContent).toBe("P5 — Porta-voz institucional");
  });

  it("corrige falso-positivo de three_acts em texto de 1 palavra e usa '• ' na toolbar sem acionar no_dashes", async () => {
    await seedArchitectWorkspace();
    renderArchitect();

    const editor = screen.getByPlaceholderText(/Escreve ou edita o rascunho/i) as HTMLTextAreaElement;

    // Antes "Oi" passava no_dashes / three_acts porque structure era fabricado como 3 cópias
    fireEvent.change(editor, { target: { value: "Oi" } });
    await waitFor(() => {
      const cardText = screen.getByTestId("architect-guardrails-card").textContent ?? "";
      expect(cardText).toMatch(/Estrutura em três atos/i);
    });

    // Botão Lista insere "• " e NÃO dispara regra "Hífen no início de linha"
    fireEvent.change(editor, { target: { value: "Item operacional" } });
    editor.setSelectionRange(0, 16);
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(editor.value).toBe("• Item operacional");
    expect(screen.getByTestId("architect-guardrails-card").textContent).not.toMatch(/Hífen no início de linha/i);
  });

  it("Limpar exige confirmação quando há texto, reseta appState.draft e Abrir no Compositor hidrata o editor", async () => {
    const { ws } = await seedArchitectWorkspace();
    act(() => {
      useAppStore.setState({
        draft: {
          item: {
            id: "draft-prev-id",
            workspaceId: ws.id,
            type: "post",
            status: "draft",
            topic: "Tema anterior",
            body: "Primeiro bloco de texto.\n\nSegundo bloco prático.\n\nQual a tua abordagem?",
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

    renderArchitect();
    const editor = screen.getByPlaceholderText(/Escreve ou edita o rascunho/i) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toContain("Primeiro bloco"));

    // Abrir no Compositor navega e preserva draft
    fireEvent.click(screen.getByRole("button", { name: /Abrir no Compositor/i }));
    expect(useAppStore.getState().page).toBe("composer");
    expect(useAppStore.getState().draft?.item.id).toBe("draft-prev-id");

    // Limpar pede ConfirmDialog e limpa também useAppStore.draft para evitar reutilizar draft-prev-id
    fireEvent.click(screen.getByRole("button", { name: /Limpar/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Limpar rascunho" }));

    expect(editor.value).toBe("");
    expect(useAppStore.getState().draft).toBeNull();
  });

  it("Tab Otimização de Perfil mostra lacunas reais, limpa prefixos de headline, reaudita ao guardar e persiste hashtags nas keywords", async () => {
    const { store, ws } = await seedArchitectWorkspace();
    const saveProfileSpy = vi.spyOn(store, "saveProfile");
    const auditProfileSpy = vi.spyOn(store, "auditProfile");
    const updateKwSpy = vi.spyOn(store, "updateKeywordProfile");

    renderArchitect();

    fireEvent.click(screen.getByRole("tab", { name: /Otimização de Perfil/i }));

    // Mostra diagnóstico real do perfil e botões acessíveis
    expect(await screen.findByText(/Diagnóstico & Identidade do Perfil/i)).toBeTruthy();
    expect(screen.getByText(/Lacunas detetadas/i)).toBeTruthy();

    // Nicho já pré-preenchido a partir de ws.profile.niche
    const nicheInput = screen.getByLabelText(/Nicho \/ Área de Atuação/i) as HTMLInputElement;
    expect(nicheInput.value).toBe("Segurança Corporativa");

    const resultInput = screen.getByLabelText(/Resultado Principal/i) as HTMLInputElement;
    fireEvent.change(resultInput, { target: { value: "reduzir risco operacional em hotelaria" } });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Headlines/i }));

    // Headlines renderizadas como <button> acessíveis e sem prefixo "1. "
    const headlineBtns = await screen.findAllByRole("button", { name: /Guardar no perfil/i });
    expect(headlineBtns.length).toBe(3);

    fireEvent.click(headlineBtns[0]!);

    await waitFor(() => {
      expect(saveProfileSpy).toHaveBeenCalledTimes(1);
      expect(auditProfileSpy).toHaveBeenCalled();
    });

    const savedHeadline = saveProfileSpy.mock.calls[0]![0].headline;
    expect(savedHeadline).not.toMatch(/^\d+\./);
    expect(useAppStore.getState().audit?.completenessScore).toBeGreaterThanOrEqual(0);

    // Hashtags estratégicas -> Guardar nas keywords
    const topicInput = screen.getByLabelText(/Tema do Conteúdo/i) as HTMLInputElement;
    fireEvent.change(topicInput, { target: { value: "Liderança Operacional" } });
    fireEvent.click(screen.getByRole("button", { name: /Gerar Hashtags/i }));

    const saveKwBtn = await screen.findByRole("button", { name: /Guardar nas keywords/i });
    fireEvent.click(saveKwBtn);

    await waitFor(() => {
      expect(updateKwSpy).toHaveBeenCalledWith(
        ws.id,
        expect.objectContaining({
          priorityKeywords: expect.arrayContaining(["LiderançaOperacional"]),
        }),
      );
    });
  });
});
