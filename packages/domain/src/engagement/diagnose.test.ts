import { describe, expect, it } from "vitest";
import {
  diagnosePost,
  IMPRESSIONS_HIGH,
  COMMENTS_LOW,
  COMMENTS_HIGH,
  IMPRESSIONS_LOW,
  SAVES_HIGH,
  type PostDiagnosis,
} from "./diagnose.js";

function badges(input: Parameters<typeof diagnosePost>[0]): string[] {
  return diagnosePost(input).map((d: PostDiagnosis) => d.badge);
}

describe("diagnosePost (RF-3.2 — matriz de diagnóstico)", () => {
  it("padrão 1: impressões altas + poucos comentários → hook funcionou, CTA fraco", () => {
    const b = badges({ likes: 10, comments: 1, shares: 0, impressions: IMPRESSIONS_HIGH + 100, saves: 0 });
    expect(b).toContain("hook funcionou, CTA fraco");
  });

  it("padrão 2: comentários altos + impressões baixas → hook fraco nas 2 primeiras linhas", () => {
    const b = badges({ likes: 5, comments: COMMENTS_HIGH + 1, shares: 1, impressions: IMPRESSIONS_LOW - 50, saves: 0 });
    expect(b).toContain("hook fraco nas 2 primeiras linhas");
  });

  it("padrão 3: saves altos → conteúdo save-worthy", () => {
    const b = badges({ likes: 5, comments: 4, shares: 1, impressions: 300, saves: SAVES_HIGH + 1 });
    expect(b).toContain("conteúdo save-worthy");
  });

  it("padrão 4: alcance alto sem engagement → posicionamento legível, distribuição fraca", () => {
    const b = badges({ likes: 3, comments: 3, shares: 0, impressions: IMPRESSIONS_HIGH + 200, saves: 0 });
    expect(b).toContain("posicionamento legível, distribuição fraca");
  });

  it("post equilibrado não gera nenhum diagnóstico", () => {
    const b = badges({ likes: 20, comments: 4, shares: 2, impressions: 300, saves: 2 });
    expect(b).toEqual([]);
  });

  it("define e documenta os limiares exportados", () => {
    expect(IMPRESSIONS_HIGH).toBe(500);
    expect(COMMENTS_LOW).toBe(3);
    expect(COMMENTS_HIGH).toBeGreaterThan(COMMENTS_LOW);
    expect(IMPRESSIONS_LOW).toBeLessThan(IMPRESSIONS_HIGH);
    expect(SAVES_HIGH).toBe(5);
  });
});
