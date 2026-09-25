/**
 * `lib/redactionNotice.ts` — a prova de que a confirmação de proteção é
 * verificada e não prometida.
 *
 * O ramo importante é o primeiro: se o termo proibido sobreviver ao texto
 * gerado, a UI tem de dizer isso. Esse ramo é **inalcançável** pela via do
 * componente (o `content-engine` aplica a redação antes de devolver o rascunho,
 * pelo que `OnboardingPage.test.tsx` só consegue ver o caso de sucesso) — por
 * isso é que a lógica tem de ser função pura testada à parte. Sem este ficheiro,
 * a mensagem de falha seria código nunca exercido.
 */
import { describe, expect, it } from "vitest";
import { buildRedactionNotice, contemTermoProibido } from "./redactionNotice";

const base = {
  forbiddenTerm: "Empresa Confidencial",
  substituteTerm: "uma scale-up europeia de fintech",
  protectedFields: [] as string[],
  generatedText: "Lidero equipas em expansão. Qual foi o vosso caso?",
};

describe("contemTermoProibido", () => {
  it("detecta o termo com maiúsculas/minúsculas indiferentes", () => {
    expect(contemTermoProibido("Trabalhei na empresa confidencial", "Empresa Confidencial")).toBe(true);
  });

  it("trava caracteres de regex vindos do termo escrito pela pessoa", () => {
    // O termo é texto arbitrário do utilizador: `Banco A+B` não pode ser
    // interpretado como quantificador.
    expect(contemTermoProibido("no Banco A+B", "Banco A+B")).toBe(true);
    expect(contemTermoProibido("no Banco AAAB", "Banco A+B")).toBe(false);
  });

  it("termo vazio nunca «aparece» em lado nenhum", () => {
    expect(contemTermoProibido("qualquer texto", "")).toBe(false);
    expect(contemTermoProibido("qualquer texto", "   ")).toBe(false);
  });
});

describe("buildRedactionNotice — o caso em que a proteção falhou", () => {
  it("não anuncia proteção quando o termo sobreviveu ao texto gerado", () => {
    const aviso = buildRedactionNotice({
      ...base,
      generatedText: "Fui diretor na Empresa Confidencial durante 6 anos.",
    });
    expect(aviso?.ok).toBe(false);
    expect(aviso?.message).toMatch(/ainda aparece no rascunho/i);
    expect(aviso?.message).toMatch(/Revista o texto antes de publicar/i);
    // E não contém a frase de sucesso, mesmo parcialmente.
    expect(aviso?.message).not.toMatch(/Proteção verificada/i);
  });

  it("deteta a fuga também quando o termo só aparece no CTA", () => {
    // O `generatedText` é corpo + CTA precisamente porque o CTA é publicado com
    // o corpo: verificar só o corpo daria "protegido" a um post com fuga.
    const aviso = buildRedactionNotice({
      ...base,
      generatedText: "Um texto limpo sobre escala.\n\nPassa pela Empresa Confidencial e diz-me.",
    });
    expect(aviso?.ok).toBe(false);
  });
});

describe("buildRedactionNotice — o caso de sucesso, afirmado com precisão", () => {
  it("confirma por termo, sem importação de CSV (o caminho que antes ficava mudo)", () => {
    const aviso = buildRedactionNotice(base);
    expect(aviso?.ok).toBe(true);
    expect(aviso?.message).toMatch(/Proteção verificada/i);
    expect(aviso?.message).toMatch(/o rascunho não contém «Empresa Confidencial»/);
    expect(aviso?.message).toMatch(/sai como «uma scale-up europeia de fintech»/);
    // Não inventa que mexeu num campo de perfil que não existe.
    expect(aviso?.message).not.toMatch(/ficou no teu perfil/i);
  });

  it("acrescenta os campos do perfil quando a censura atuou E eles ficaram gravados", () => {
    const aviso = buildRedactionNotice({
      ...base,
      protectedFields: ["headline", "summary"],
    });
    expect(aviso?.ok).toBe(true);
    expect(aviso?.message).toMatch(/ficou no teu perfil/i);
    // Chaves técnicas traduzidas — `headline`/`summary` não podem aparecer na UI.
    expect(aviso?.message).toMatch(/título do perfil/i);
    expect(aviso?.message).toMatch(/secção About/i);
    expect(aviso?.message).not.toMatch(/headline|summary/);
  });

  it("não nomeia um campo censurado que não chegou a ser gravado", () => {
    // A lista chega já filtrada pelo chamador (é ele que sabe o que vai para o
    // `patch`). Aqui prova-se que a função não acrescenta nada por conta
    // própria: um campo que não está na lista não aparece na frase.
    const aviso = buildRedactionNotice({ ...base, protectedFields: ["summary"] });
    expect(aviso?.message).toMatch(/secção About/i);
    expect(aviso?.message).not.toMatch(/título do perfil/i);
  });

  it("sem substituto diz que o termo não aparece, sem prometer substituição", () => {
    const aviso = buildRedactionNotice({ ...base, substituteTerm: "" });
    expect(aviso?.message).toMatch(/não contém «Empresa Confidencial»/);
    expect(aviso?.message).not.toMatch(/sai como/);
  });

  it("não emite nenhuma afirmação quando não há nada para afirmar", () => {
    // Sem termo proibido e sem campos alterados, dizer "protegido" seria
    // inventar um acontecimento.
    expect(
      buildRedactionNotice({ ...base, forbiddenTerm: "", substituteTerm: "", protectedFields: [] }),
    ).toBeNull();
  });

  it("uma chave de campo sem tradução conhecida passa sem rebentar", () => {
    // `Profile` pertence ao domínio e pode ganhar campos; o recurso mostra a
    // chave em vez de `undefined`.
    const aviso = buildRedactionNotice({ ...base, protectedFields: ["projects"] });
    expect(aviso?.message).toMatch(/projects/);
  });
});
