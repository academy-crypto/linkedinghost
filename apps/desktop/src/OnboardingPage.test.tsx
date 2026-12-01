// @vitest-environment jsdom
/**
 * OnboardingPage — testes do fluxo de 2 passos (Identidade -> 1.º Post -> Rascunho).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RedactionRuleSchema } from "@ghost/domain";
import OnboardingPage from "./OnboardingPage";
import { setOnboardingStorageAdapter, useOnboardingStore } from "./stores/onboarding";
import { useAppStore } from "./lib/appState";
import {
  INSTITUTIONAL_ARCHETYPE,
  PRIMARY_ARCHETYPES,
  STARTER_POST_IDEAS,
} from "./lib/archetypes";
import { MemoryStore } from "./lib/store";
import * as syncService from "./lib/syncService";
import * as authService from "./lib/authService";
import * as generateAi from "./lib/generateAi";

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

function grelha(): HTMLElement {
  return screen.getByRole("group", { name: /Objetivo no LinkedIn/i });
}

function cartaoPrimario(titulo: string): HTMLElement {
  return within(grelha()).getByRole("button", { name: new RegExp(titulo, "i") });
}

function cartoesPrimariosAcesos(): HTMLElement[] {
  return within(grelha())
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true");
}

const nomeInput = () => screen.getByLabelText("Como te chamas?") as HTMLInputElement;
const nichoInput = () =>
  screen.getByLabelText("Sobre o que escreves? (opcional)") as HTMLInputElement;
const continuarBtn = () =>
  screen.getByRole("button", { name: /^Continuar$/i }) as HTMLButtonElement;
const saltarBtn = () =>
  screen.getByRole("button", { name: /Saltar e explorar a app/i }) as HTMLButtonElement;

describe("OnboardingPage — Cabeçalho e Passo 1 (Identidade)", () => {
  let store: MemoryStore;

  beforeEach(() => {
    cleanup();
    setOnboardingStorageAdapter(createMockStorage());
    localStorage.clear();
    store = new MemoryStore();
    useAppStore.setState({
      store,
      workspace: null,
      draft: null,
      user: {
        id: "user-1",
        email: "maria.silva@empresa.pt",
        name: "Maria Silva",
        demo: true,
      },
      currentUserRole: null,
      page: "onboarding",
    });
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    cleanup();
    setOnboardingStorageAdapter(null);
    vi.restoreAllMocks();
  });

  it("exibe cabeçalho com 'Ghost Profile', 'Passo 1 de 2' e botão 'Sair' funcional", () => {
    const onSignOut = vi.fn();
    render(<OnboardingPage onSignOut={onSignOut} />);

    const header = screen.getByRole("banner");
    expect(within(header).getByText("Ghost Profile")).toBeTruthy();
    expect(within(header).getByText("Passo 1 de 2")).toBeTruthy();

    const sairBtn = within(header).getByRole("button", { name: /Sair/i });
    expect(sairBtn.className).toContain("min-h-[44px]");
    fireEvent.click(sairBtn);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("pré-preenche o nome a partir de user.name ou do prefixo do email sem sobrescrever edição manual", () => {
    render(<OnboardingPage />);
    expect(nomeInput().value).toBe("Maria Silva");

    // Se utilizador limpar e escrever à mão, não volta a sobrescrever
    fireEvent.change(nomeInput(), { target: { value: "Nome Personalizado" } });
    expect(nomeInput().value).toBe("Nome Personalizado");

    // Caso sem user.name -> usa prefixo do email
    cleanup();
    useOnboardingStore.getState().resetOnboarding();
    useAppStore.setState({
      user: { id: "user-2", email: "joao.costa@exemplo.pt", demo: true },
    });
    render(<OnboardingPage />);
    expect(nomeInput().value).toBe("joao.costa");
  });

  it("valida nome vazio no Passo 1 com role='alert'", async () => {
    useAppStore.setState({
      user: { id: "user-empty", email: "", demo: true },
    });
    render(<OnboardingPage />);
    expect(nomeInput().value).toBe("");

    fireEvent.click(continuarBtn());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Indica o teu nome/i);
    expect(nomeInput().getAttribute("aria-invalid")).toBe("true");
    expect(useOnboardingStore.getState().step).toBe("identidade");
  });

  it("mostra os 4 cartões primários P1–P4 e o toggle secundário P5 com seleção única", () => {
    render(<OnboardingPage />);

    const primaryButtons = within(grelha()).getAllByRole("button");
    expect(primaryButtons).toHaveLength(4);
    for (const arch of PRIMARY_ARCHETYPES) {
      expect(cartaoPrimario(arch.title)).toBeTruthy();
    }

    fireEvent.click(cartaoPrimario("Liderança executiva / Fundador"));
    expect(cartoesPrimariosAcesos()).toHaveLength(1);
    expect(useOnboardingStore.getState().persona).toBe("P4");
    expect(useOnboardingStore.getState().archetypeId).toBe("executive_founder");

    const p5Toggle = screen.getByRole("button", {
      name: /Comunico em nome de uma marca ou instituição/i,
    });
    fireEvent.click(p5Toggle);
    expect(p5Toggle.getAttribute("aria-pressed")).toBe("true");
    expect(cartoesPrimariosAcesos()).toHaveLength(0);
    expect(useOnboardingStore.getState().persona).toBe("P5");
    expect(useOnboardingStore.getState().archetypeId).toBe(INSTITUTIONAL_ARCHETYPE.id);
  });

  it("Continuar grava workspace + nicho opcional, executa runSync + markWorkspaceWelcomed e avança para Passo 2", async () => {
    const runSyncSpy = vi.spyOn(syncService, "runSync").mockResolvedValue({
      sent: 1,
      failed: 0,
      demo: true,
    });
    const welcomedSpy = vi.spyOn(authService, "markWorkspaceWelcomed").mockResolvedValue();

    render(<OnboardingPage />);
    fireEvent.change(nomeInput(), { target: { value: "Ana Executiva" } });
    fireEvent.click(cartaoPrimario("Autoridade técnica ou comercial"));
    fireEvent.change(nichoInput(), { target: { value: "Cibersegurança & Cloud" } });

    fireEvent.click(continuarBtn());

    await waitFor(() => {
      expect(useOnboardingStore.getState().step).toBe("primeiro_post");
    });

    const ws = useAppStore.getState().workspace!;
    expect(ws).toBeTruthy();
    expect(ws.name).toBe("Ana Executiva");
    expect(ws.persona).toBe("P3");
    expect(ws.profile?.niche).toBe("Cibersegurança & Cloud");
    expect(useAppStore.getState().currentUserRole).toBe("owner");

    const profile = await store.getProfile(ws.id);
    expect(profile).toBeTruthy();

    expect(runSyncSpy).toHaveBeenCalledWith(store, useAppStore.getState().user);
    expect(welcomedSpy).toHaveBeenCalledWith(ws.id);
    expect(screen.getByText("Passo 2 de 2")).toBeTruthy();
  });

  it("Saltar e explorar a app prepara workspace, chama runSync + markWorkspaceWelcomed, markDone e navega para dashboard", async () => {
    const runSyncSpy = vi.spyOn(syncService, "runSync").mockResolvedValue({
      sent: 1,
      failed: 0,
      demo: true,
    });
    const welcomedSpy = vi.spyOn(authService, "markWorkspaceWelcomed").mockResolvedValue();

    render(<OnboardingPage />);
    fireEvent.click(saltarBtn());

    await waitFor(() => {
      expect(useAppStore.getState().page).toBe("dashboard");
    });

    const ws = useAppStore.getState().workspace!;
    expect(ws).toBeTruthy();
    expect(ws.persona).toBe("P2");
    expect(useOnboardingStore.getState().step).toBe("done");
    expect(runSyncSpy).toHaveBeenCalledTimes(1);
    expect(welcomedSpy).toHaveBeenCalledWith(ws.id);
  });
});

describe("OnboardingPage — Passo 2 (1.º Post) e Ecrã de Rascunho", () => {
  let store: MemoryStore;

  beforeEach(() => {
    cleanup();
    setOnboardingStorageAdapter(createMockStorage());
    localStorage.clear();
    store = new MemoryStore();
    useAppStore.setState({
      store,
      workspace: null,
      draft: null,
      user: {
        id: "user-step2",
        email: "step2@empresa.pt",
        name: "Diogo Mendes",
        demo: true,
      },
      currentUserRole: null,
      page: "onboarding",
    });
    useOnboardingStore.getState().resetOnboarding();
  });

  afterEach(() => {
    cleanup();
    setOnboardingStorageAdapter(null);
    vi.restoreAllMocks();
  });

  async function goToStep2(personaTitle = "Liderar equipas e execução") {
    vi.spyOn(syncService, "runSync").mockResolvedValue({ sent: 1, failed: 0, demo: true });
    vi.spyOn(authService, "markWorkspaceWelcomed").mockResolvedValue();

    render(<OnboardingPage />);
    fireEvent.click(cartaoPrimario(personaTitle));
    fireEvent.click(continuarBtn());
    await screen.findByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i });
  }

  it("chips de ideias iniciais preenchem a textarea e desbloqueiam a geração", async () => {
    await goToStep2("Liderar equipas e execução");

    const submitBtn = screen.getByRole("button", {
      name: /Escrever o meu primeiro post/i,
    }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    const p2Ideas = STARTER_POST_IDEAS.P2;
    for (const idea of p2Ideas) {
      expect(screen.getByRole("button", { name: new RegExp(idea.label, "i") })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("button", { name: new RegExp(p2Ideas[0]!.label, "i") }));
    const textarea = screen.getByLabelText("Ideia para o primeiro post") as HTMLTextAreaElement;
    expect(textarea.value).toBe(p2Ideas[0]!.prompt);
    expect(submitBtn.disabled).toBe(false);
  });

  it("Voltar regressa ao Passo 1 e 'Ir direto para o Dashboard' conclui e navega", async () => {
    await goToStep2();

    fireEvent.click(screen.getByRole("button", { name: /Voltar/i }));
    expect(useOnboardingStore.getState().step).toBe("identidade");
    expect(screen.getByText("Passo 1 de 2")).toBeTruthy();

    fireEvent.click(continuarBtn());
    await screen.findByRole("heading", { name: /Transforma uma ideia real no teu primeiro post/i });

    fireEvent.click(screen.getByRole("button", { name: /Ir direto para o Dashboard/i }));
    expect(useOnboardingStore.getState().step).toBe("done");
    expect(useAppStore.getState().page).toBe("dashboard");
  });

  it("disclosure NDA arranca colapsado e grava regra com fallback '[confidencial]' válido para CHECK Postgres", async () => {
    const generateSpy = vi.spyOn(generateAi, "generateDraftWithAI");
    await goToStep2();

    const ndaToggle = screen.getByRole("button", {
      name: /Precisas de esconder o nome de uma empresa ou cliente neste post/i,
    });
    expect(ndaToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Termo a esconder")).toBeNull();

    fireEvent.click(ndaToggle);
    expect(ndaToggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.change(screen.getByLabelText("Termo a esconder"), {
      target: { value: "Empresa Secreta SA" },
    });
    // Deixa "Substituir por (opcional)" vazio para validar fallback "[confidencial]"
    fireEvent.change(screen.getByLabelText("Ideia para o primeiro post"), {
      target: {
        value:
          "Na Empresa Secreta SA reorganizámos as entregas semanais e reduzimos os bloqueios operacionais.",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Escrever o meu primeiro post/i }));

    await screen.findByRole("heading", { name: /O teu primeiro rascunho está pronto/i });
    expect(screen.getByText("1.º post gerado")).toBeTruthy();
    expect(generateSpy).toHaveBeenCalledTimes(1);

    const ws = useAppStore.getState().workspace!;
    const rules = await store.listRedactionRules(ws.id);
    expect(rules).toHaveLength(1);
    expect(rules[0]!.forbiddenTerm).toBe("Empresa Secreta SA");
    expect(rules[0]!.substituteTerm).toBe("[confidencial]");
    // Invariante Postgres CHECK: char_length(substitute_term) between 1 and 200
    expect(rules[0]!.substituteTerm.length).toBeGreaterThanOrEqual(1);
    expect(rules[0]!.substituteTerm.length).toBeLessThanOrEqual(200);
    expect(() => RedactionRuleSchema.parse(rules[0])).not.toThrow();

    const stories = await store.listStories(ws.id);
    expect(stories).toHaveLength(1);
    expect(stories[0]!.context).toContain("reorganizámos as entregas semanais");

    const items = await store.listContent(ws.id);
    expect(items).toHaveLength(1);
    expect(useAppStore.getState().draft?.item.id).toBe(items[0]!.id);
  });

  it("ecrã do rascunho exibe pré-visualização, 'Ver critérios de qualidade' colapsável e 2 CTAs (Compositor e Dashboard)", async () => {
    await goToStep2();

    fireEvent.change(screen.getByLabelText("Ideia para o primeiro post"), {
      target: {
        value:
          "Mudámos a forma como fazemos revisões de código e reduzimos o tempo de entrega para metade.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Escrever o meu primeiro post/i }));

    await screen.findByRole("heading", { name: /O teu primeiro rascunho está pronto/i });

    // Cartão de pré-visualização com nome do autor e corpo do rascunho
    const article = screen.getByRole("article");
    expect(within(article).getByText("Diogo Mendes")).toBeTruthy();
    const draftBody = useAppStore.getState().draft?.item.body ?? "";
    expect(article.textContent).toContain(draftBody.slice(0, 40));

    // Critérios de qualidade colapsáveis em <details>
    const summary = within(article).getByText("Ver critérios de qualidade");
    const details = summary.closest("details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getAllByRole("listitem").length).toBeGreaterThan(0);

    // CTA 1: Editar e publicar no Compositor -> composer
    fireEvent.click(screen.getByRole("button", { name: /Editar e publicar no Compositor/i }));
    expect(useAppStore.getState().page).toBe("composer");

    // CTA 2: Ir para o Dashboard -> dashboard
    useAppStore.setState({ page: "onboarding" });
    fireEvent.click(screen.getByRole("button", { name: /Ir para o Dashboard/i }));
    expect(useAppStore.getState().page).toBe("dashboard");
  });
});
