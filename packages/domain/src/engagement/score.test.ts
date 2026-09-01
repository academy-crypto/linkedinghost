import { describe, expect, it } from "vitest";
import { WEIGHTS, SCORE_FORMULA, weightedScore } from "./score.js";
import type { WeightedScoreInput } from "./score.js";

const empty: WeightedScoreInput = {
  likes: 0,
  comments: 0,
  shares: 0,
  saves: 0,
  longComments: 0,
  repliedWithin90min: false,
};

describe("weightedScore (RF-3.1 — score ponderado por post)", () => {
  it("1 curtida vale 1 (peso base)", () => {
    expect(weightedScore({ ...empty, likes: 1 })).toBe(1);
  });

  it("um save vale 5× uma curtida (WEIGHTS.save)", () => {
    expect(weightedScore({ ...empty, saves: 1 })).toBe(WEIGHTS.save);
    expect(WEIGHTS.save).toBe(5);
  });

  it("um comentário longo (15+ palavras) vale 15× (WEIGHTS.longComment)", () => {
    expect(weightedScore({ ...empty, longComments: 1 })).toBe(WEIGHTS.longComment);
    expect(WEIGHTS.longComment).toBe(15);
  });

  it("repliedWithin90min multiplica o total por 2.3 (WEIGHTS.reply90minMultiplier)", () => {
    const total = weightedScore({ ...empty, likes: 1, repliedWithin90min: true });
    expect(total).toBeCloseTo(2.3, 2);
    expect(WEIGHTS.reply90minMultiplier).toBe(2.3);
  });

  it("comentários regulares (comments − longComments) valem 1× cada", () => {
    // 2 regulares (3−1) ×1 + 1 longo ×15 = 17
    expect(weightedScore({ ...empty, comments: 3, longComments: 1 })).toBe(17);
  });

  it("post vazio (sem interações) vale 0", () => {
    expect(weightedScore(empty)).toBe(0);
  });

  it("exporta SCORE_FORMULA para a UI mostrar", () => {
    expect(typeof SCORE_FORMULA).toBe("string");
    expect(SCORE_FORMULA.length).toBeGreaterThan(0);
    expect(SCORE_FORMULA).toContain("15");
    expect(SCORE_FORMULA).toContain("2.3");
  });
});
