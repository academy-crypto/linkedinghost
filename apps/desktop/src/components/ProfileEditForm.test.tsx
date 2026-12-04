// @vitest-environment jsdom
/**
 * ProfileEditForm — o formulário de edição manual do perfil.
 *
 * O que estes testes procuram:
 *  - os campos pré-carregam a partir do perfil gravado (não arrancam vazios
 *    sobre dados que já existem);
 *  - gravar NÃO apaga o que o formulário não mostra — a identidade e a
 *    proveniência de um import têm de sobreviver a uma edição pontual;
 *  - experience/skills/languages chegam à store (antes destes três campos
 *    não tinham UI nenhuma em lado nenhum).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "./ToastProvider";
import { useAppStore } from "../lib/appState";
import ProfileEditForm from "./ProfileEditForm";
import type { Profile } from "@ghost/domain";

type Store = ReturnType<typeof useAppStore.getState>["store"];

/**
 * Cada teste cria o seu workspace (id novo) — a store é um singleton que
 * sobrevive entre testes e um id fixo faria os perfis vazarem de um teste
 * para o outro.
 */
async function seedWorkspace() {
  const store = useAppStore.getState().store;
  const ws = await store.createWorkspace({ name: "Teresa Costa", persona: "P3" });
  act(() => {
    useAppStore.setState({
      workspace: ws,
      user: {
        id: crypto.randomUUID(),
        email: "teresa@teste.pt",
        demo: true,
        name: "Teresa Costa",
        avatarUrl: "https://exemplo.com/f.jpg",
      },
    });
  });
  return { store, ws };
}

async function seedProfile(store: Store, workspaceId: string, over: Partial<Profile> = {}) {
  const now = new Date().toISOString();
  const profile: Profile = {
    id: crypto.randomUUID(),
    workspaceId,
    fullName: "Teresa Costa",
    photoUrl: "https://exemplo.com/f.jpg",
    headline: "Headline antiga",
    summary: "About antigo",
    industry: "Computer Software",
    location: "Lisbon, Portugal",
    experience: [],
    skills: ["B2B"],
    languages: ["Português"],
    profileDataSource: "csv_import",
    profileImportedAt: "2026-09-01T09:00:00.000Z",
    createdAt: now,
    updatedAt: now,
    ...over,
  };
  await store.saveProfile(profile);
  return profile;
}

type ProfileEditFormProps = React.ComponentProps<typeof ProfileEditForm>;

function renderForm(props?: ProfileEditFormProps) {
  return render(
    <ToastProvider>
      <ProfileEditForm {...props} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe("ProfileEditForm", () => {
  it("pré-carrega os campos do perfil gravado", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderForm();

    expect(await screen.findByDisplayValue("Headline antiga")).toBeTruthy();
    expect(screen.getByDisplayValue("About antigo")).toBeTruthy();
    expect(screen.getByDisplayValue("Computer Software")).toBeTruthy();
    expect(screen.getByDisplayValue("Lisbon, Portugal")).toBeTruthy();
    expect(screen.getByText("B2B")).toBeTruthy();
    expect(screen.getByText("Português")).toBeTruthy();
  });

  it("sem perfil gravado, arranca vazio sem partir", async () => {
    const { ws } = await seedWorkspace();

    renderForm();

    expect(await screen.findByRole("button", { name: "Guardar Alterações" })).toBeTruthy();
    expect(screen.queryByDisplayValue("Headline antiga")).toBeNull();
    expect(ws.id).toBeDefined();
  });

  it("guarda headline/About editados", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderForm();
    fireEvent.change(await screen.findByDisplayValue("Headline antiga"), {
      target: { value: "Nova headline" },
    });
    fireEvent.change(screen.getByDisplayValue("About antigo"), { target: { value: "Novo about" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar Alterações" }));

    await waitFor(async () => {
      const saved = await store.getProfile(ws.id);
      expect(saved?.headline).toBe("Nova headline");
      expect(saved?.summary).toBe("Novo about");
    });
  });

  it("gravar uma edição NÃO apaga a identidade nem a proveniência do import", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id);

    renderForm();
    fireEvent.change(await screen.findByDisplayValue("Headline antiga"), {
      target: { value: "Headline corrigida" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar Alterações" }));

    await waitFor(async () => {
      const saved = await store.getProfile(ws.id);
      expect(saved?.headline).toBe("Headline corrigida");
      // Identidade preservada (não editável no formulário).
      expect(saved?.fullName).toBe("Teresa Costa");
      expect(saved?.photoUrl).toBe("https://exemplo.com/f.jpg");
      // Proveniência do import mantida — é a regra central deste plano.
      expect(saved?.profileDataSource).toBe("csv_import");
      expect(saved?.profileImportedAt).toBe("2026-09-01T09:00:00.000Z");
    });
  });

  it("adiciona skill por Enter e grava a lista", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id, { profileDataSource: "manual", profileImportedAt: undefined });

    renderForm();
    const input = await screen.findByLabelText("Adicionar competência");
    fireEvent.change(input, { target: { value: "Growth" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Guardar Alterações" }));

    await waitFor(async () => {
      const saved = await store.getProfile(ws.id);
      expect(saved?.skills).toEqual(["B2B", "Growth"]);
    });
  });

  it("adiciona idioma e experiência novos e grava", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id, { experience: [], languages: [], profileDataSource: "manual" });

    renderForm();
    fireEvent.click(await screen.findByText("Adicionar experiência"));

    const titleInput = screen.getByLabelText("Título da experiência 1");
    const companyInput = screen.getByLabelText("Empresa da experiência 1");
    fireEvent.change(titleInput, { target: { value: "VP of Sales" } });
    fireEvent.change(companyInput, { target: { value: "Acme" } });

    const langInput = screen.getByLabelText("Adicionar idioma");
    fireEvent.change(langInput, { target: { value: "Inglês" } });
    fireEvent.keyDown(langInput, { key: "Enter" });

    fireEvent.click(screen.getByRole("button", { name: "Guardar Alterações" }));

    await waitFor(async () => {
      const saved = await store.getProfile(ws.id);
      expect(saved?.experience).toEqual([
        expect.objectContaining({ title: "VP of Sales", company: "Acme" }),
      ]);
      expect(saved?.languages).toEqual(["Inglês"]);
    });
  });

  it("experiências em branco são descartadas no save", async () => {
    const { store, ws } = await seedWorkspace();
    await seedProfile(store, ws.id, { experience: [], profileDataSource: "manual" });

    renderForm();
    fireEvent.click(await screen.findByText("Adicionar experiência"));
    // Linha deixada totalmente em branco.
    fireEvent.click(screen.getByRole("button", { name: "Guardar Alterações" }));

    await waitFor(async () => {
      const saved = await store.getProfile(ws.id);
      expect(saved?.experience).toEqual([]);
    });
  });

  it("mostra o import de Profile.csv (deixa de ser só do onboarding)", async () => {
    await seedWorkspace();

    renderForm();

    expect(await screen.findByText("Importar do LinkedIn")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Importar Profile.csv" })).toBeTruthy();
  });

  it("exibe erro e botão Tentar novamente quando getProfile falha e recupera ao tentar de novo", async () => {
    const { store, ws } = await seedWorkspace();
    const origGetProfile = store.getProfile.bind(store);
    const spy = vi
      .spyOn(store, "getProfile")
      .mockRejectedValueOnce(new Error("timeout"))
      .mockImplementation((id) => origGetProfile(id));

    renderForm();

    expect(await screen.findByRole("alert")).toBeTruthy();
    const retryBtn = screen.getByRole("button", { name: "Tentar novamente" });
    fireEvent.click(retryBtn);

    expect(await screen.findByRole("button", { name: "Guardar Alterações" })).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(ws.id).toBeDefined();
  });

  it("aguarda onImported assíncrono e mostra erro quando gravação pós-CSV falha", async () => {
    const { store } = await seedWorkspace();
    vi.spyOn(store, "listRedactionRules").mockRejectedValueOnce(new Error("500 internal server error"));

    renderForm();
    await screen.findByRole("button", { name: "Guardar Alterações" });

    const fileInput = screen.getByLabelText("Importar Profile.csv do LinkedIn") as HTMLInputElement;
    const csv = new File(
      ["First Name,Last Name,Headline,Summary,Industry,Geo Location\nTeresa,Costa,CEO,Resumo,Tech,Lisboa\n"],
      "Profile.csv",
      { type: "text/csv" },
    );
    fireEvent.change(fileInput, { target: { files: [csv] } });

    await waitFor(
      () => {
        expect(screen.queryByText(/Perfil importado: Headline/i)).toBeNull();
        expect(screen.getByText(/não foi possível guardar o perfil importado/i)).toBeTruthy();
      },
      { timeout: 5000 },
    );
  });
});
