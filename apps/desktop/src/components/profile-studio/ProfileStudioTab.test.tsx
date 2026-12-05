// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile, RedactionRule, Workspace } from "@ghost/domain";
import { ToastProvider } from "../ToastProvider";
import { useAppStore } from "../../lib/appState";
import { MemoryStore } from "../../lib/store";
import ProfileStudioTab from "./ProfileStudioTab";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const NOW = "2026-12-05T10:00:00.000Z";

const WORKSPACE: Workspace = {
  id: WS_ID,
  name: "Luciano Amós",
  persona: "P2",
  voice: {
    tone: "Direto e executivo",
    audience: "Diretores e Fundadores",
    language: "pt-PT",
    volume: "medium",
    preferredHook: null,
    offLimitsTopics: [],
    publishingWindows: [],
  },
  aiQuotaMonthlyTokens: 2_500_000,
  aiQuotaUsedTokens: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const SEED_PROFILE: Profile = {
  id: crypto.randomUUID(),
  workspaceId: WS_ID,
  fullName: "Luciano Amós",
  headline: "Security Operations Manager na EmpresaX | Governação de Risco",
  summary:
    "Lidero equipas de segurança corporativa com foco em continuidade operacional e redução de 45% nos incidentes críticos na EmpresaX. " +
    "A minha abordagem combina auditoria técnica com decisões pragmáticas no terreno para proteger operações críticas. " +
    "Envia mensagem para trocarmos ideias sobre resiliência organizacional.",
  industry: "Segurança Corporativa",
  location: "Luanda, Angola",
  experience: [
    {
      title: "Security Operations Manager",
      company: "EmpresaX",
      startDate: "2023-01",
      isCurrent: true,
      description: "Gestão de risco operacional e continuidade de negócio.",
    },
  ],
  skills: ["Segurança Corporativa", "Gestão de Crise"],
  languages: ["Português"],
  profileDataSource: "csv_import",
  createdAt: NOW,
  updatedAt: NOW,
};

const NDA_RULE: RedactionRule = {
  id: crypto.randomUUID(),
  workspaceId: WS_ID,
  forbiddenTerm: "EmpresaX",
  substituteTerm: "organização do setor",
  isActive: true,
  createdAt: NOW,
  updatedAt: NOW,
};

describe("ProfileStudioTab", () => {
  let store: MemoryStore;

  beforeEach(() => {
    localStorage.clear();
    store = new MemoryStore();
    store.hydrateWorkspace(WORKSPACE);
    useAppStore.setState({
      store,
      workspace: WORKSPACE,
      user: { id: USER_ID, email: "luciano@teste.pt", name: "Luciano Amós", demo: true },
      currentUserRole: "owner",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renderiza 2 níveis com progressive disclosure, alterna Desktop/Mobile, ativa Raio-X NDA e ancora métricas inline", async () => {
    await store.saveProfile(SEED_PROFILE);
    const onOpenDrawer = vi.fn();
    const onEvidenceAnchored = vi.fn();

    render(
      <ToastProvider>
        <ProfileStudioTab
          ws={WORKSPACE}
          canManageSettings
          activeRulesCount={1}
          rules={[NDA_RULE]}
          evidenceList={[]}
          keywordProfile={null}
          onOpenCalibrationDrawer={onOpenDrawer}
          onEvidenceAnchored={onEvidenceAnchored}
        />
      </ToastProvider>,
    );

    // Nível 1 visível; Formação Académica vazia oculta até pedir "+ Adicionar secção"
    expect(await screen.findByTestId("mirror-section-hero")).toBeTruthy();
    expect(screen.getByTestId("mirror-section-about")).toBeTruthy();
    expect(screen.queryByTestId("mirror-section-education")).toBeNull();

    // Progressive disclosure revela Formação Académica
    fireEvent.click(screen.getByTestId("add-profile-section-btn"));
    fireEvent.click(screen.getByRole("button", { name: /\+ Formação Académica/i }));
    expect(screen.getByTestId("mirror-section-education")).toBeTruthy();

    // Toggle Desktop -> Mobile muda corte "...ver mais" (265 -> 210)
    expect(screen.getByText(/Desktop · 265/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mobile" }));
    expect(screen.getByText(/Mobile · 210/i)).toBeTruthy();

    // Toggle Raio-X NDA & Evidências destaca termo NDA
    fireEvent.click(screen.getByTestId("toggle-xray-btn"));
    expect(screen.getByTestId("xray-headline-preview").innerHTML).toContain("EmpresaX");

    // Selecionar Sobre e ancorar métrica 45 detetada sem evidência
    fireEvent.click(screen.getByTestId("mirror-section-about"));
    const anchorBtn = await screen.findByRole("button", { name: /Ancorar 45/i });
    fireEvent.click(anchorBtn);

    await waitFor(() => {
      expect(onEvidenceAnchored).toHaveBeenCalledTimes(1);
    });

    // Botão Calibrar Voz & Identidade abre Drawer no separador correto
    fireEvent.click(screen.getByTestId("open-voice-drawer-btn"));
    expect(onOpenDrawer).toHaveBeenCalledWith("identity");
  });

  it("executa ciclo completo: Auditar secção -> Gerar 3 propostas -> Aplicar & Aprovar -> Copiar -> Marcar no LinkedIn -> Transformar em História", async () => {
    const cleanProfile: Profile = {
      ...SEED_PROFILE,
      headline: "Security Operations Manager | Governação de Risco",
      summary:
        "Lidero equipas de segurança corporativa com foco em continuidade operacional e decisões práticas no terreno.",
      experience: [
        {
          title: "Security Operations Manager",
          company: "Setor Hoteleiro",
          startDate: "2023-01",
          isCurrent: true,
          description: "Coordenação de planos de continuidade operacional.",
        },
      ],
    };
    await store.saveProfile(cleanProfile);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <ToastProvider>
        <ProfileStudioTab
          ws={WORKSPACE}
          canManageSettings
          activeRulesCount={1}
          rules={[NDA_RULE]}
          evidenceList={[]}
          keywordProfile={null}
          onOpenCalibrationDrawer={vi.fn()}
          onEvidenceAnchored={vi.fn()}
        />
      </ToastProvider>,
    );

    await screen.findByTestId("mirror-section-hero");

    // 1. Auditar secção
    fireEvent.click(screen.getByTestId("audit-section-ai-btn"));
    expect(await screen.findByTestId("section-audit-result")).toBeTruthy();

    // 2. Gerar 3 propostas + diff
    fireEvent.click(screen.getByTestId("generate-proposals-btn"));
    expect(await screen.findByTestId("section-proposals-diff")).toBeTruthy();

    // 3. Aplicar e aprovar proposta (RF-05)
    fireEvent.click(screen.getByTestId("apply-approve-proposal-btn"));
    await waitFor(async () => {
      const saved = await store.getProfile(WS_ID);
      expect(saved?.studioData?.sectionStates?.hero?.status).toBe("ai_approved");
    });

    // 4. Copiar para LinkedIn
    fireEvent.click(screen.getByTestId("copy-section-linkedin-btn"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });

    // 5. Marcar como atualizado no LinkedIn
    const appliedCheckbox = screen.getByLabelText(/Marcar como atualizado no LinkedIn/i);
    fireEvent.click(appliedCheckbox);
    await waitFor(async () => {
      const saved = await store.getProfile(WS_ID);
      expect(saved?.studioData?.sectionStates?.hero?.status).toBe("applied_linkedin");
    });

    // 6. Transformar experiência em História no Acervo
    fireEvent.click(screen.getByRole("button", { name: /Transformar em História/i }));
    await waitFor(async () => {
      const stories = await store.listStories(WS_ID);
      expect(stories.length).toBe(1);
      expect(stories[0]?.title).toContain("Security Operations Manager");
    });
  });

  it("prioriza avatar da sessão perante URL expirado do LinkedIn e recua até iniciais sem mostrar imagem partida", async () => {
    const staleLinkedInUrl = "https://media.licdn.com/dms/image/v2/stale/profile.jpg";
    const freshSessionUrl = "https://media.licdn.com/dms/image/v2/fresh/profile.jpg";

    await store.saveProfile({
      ...SEED_PROFILE,
      photoUrl: staleLinkedInUrl,
    });

    useAppStore.setState({
      user: {
        id: USER_ID,
        email: "luciano@teste.pt",
        name: "Luciano Amós",
        avatarUrl: freshSessionUrl,
        demo: false,
      },
    });

    render(
      <ToastProvider>
        <ProfileStudioTab
          ws={WORKSPACE}
          canManageSettings
          activeRulesCount={1}
          rules={[NDA_RULE]}
          evidenceList={[]}
          keywordProfile={null}
          onOpenCalibrationDrawer={vi.fn()}
          onEvidenceAnchored={vi.fn()}
        />
      </ToastProvider>,
    );

    await screen.findByTestId("mirror-section-hero");

    // 1. Deve usar primeiro o avatar fresco da sessão e ter referrerPolicy="no-referrer"
    await waitFor(() => {
      const img = screen.getByRole("img", { name: "Luciano Amós" }) as HTMLImageElement;
      expect(img.getAttribute("src")).toBe(freshSessionUrl);
      expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    });

    // 2. Se o primeiro URL falhar no browser, recua para o photoUrl do perfil
    fireEvent.error(screen.getByRole("img", { name: "Luciano Amós" }));
    await waitFor(() => {
      const img = screen.getByRole("img", { name: "Luciano Amós" }) as HTMLImageElement;
      expect(img.getAttribute("src")).toBe(staleLinkedInUrl);
    });

    // 3. Se todos falharem, remove o <img> e exibe o monograma limpo "LA"
    fireEvent.error(screen.getByRole("img", { name: "Luciano Amós" }));
    await waitFor(() => {
      expect(screen.queryByRole("img", { name: "Luciano Amós" })).toBeNull();
      expect(screen.getByText("LA")).toBeTruthy();
    });
  });
});
