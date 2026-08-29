import { describe, expect, it } from "vitest";
import { PERSONA_PRESETS, getPersonaPreset } from "../src/personas.js";
import { PersonaTypeSchema } from "../src/index.js";
import { isGateApproved, buildGateResult } from "../src/entities/gate.js";
import { GATE_VERSION } from "../src/gate/gate.js";

describe("Persona presets", () => {
  it("tem presets para todas as personas P1..P5", () => {
    const personas = PersonaTypeSchema.options;
    expect(Object.keys(PERSONA_PRESETS).sort()).toEqual([...personas].sort());
  });

  it("cada preset tem voz, keywords e sensibilidade coerentes", () => {
    for (const preset of Object.values(PERSONA_PRESETS)) {
      expect(preset.voice.tone.length).toBeGreaterThan(0);
      expect(preset.voice.audience.length).toBeGreaterThan(0);
      expect(preset.priorityKeywords.length).toBeGreaterThan(0);
      expect(preset.differentiationKeywords.length).toBeGreaterThan(0);
      expect(["standard", "high", "critical"]).toContain(preset.sensitivity);
      expect(["per_post", "bulk"]).toContain(preset.deliveryMode);
      expect(preset.preferredStoryCategories.length).toBeGreaterThan(0);
    }
  });

  it("P1 tem sensibilidade alta e P4/P5 têm sensibilidade crítica", () => {
    expect(getPersonaPreset("P1").sensitivity).toBe("high");
    expect(getPersonaPreset("P4").sensitivity).toBe("critical");
    expect(getPersonaPreset("P5").sensitivity).toBe("critical");
  });

  it("P4 e P5 usam entrega em bloco (modo concierge)", () => {
    expect(getPersonaPreset("P4").deliveryMode).toBe("bulk");
    expect(getPersonaPreset("P5").deliveryMode).toBe("bulk");
  });
});

describe("isGateApproved / buildGateResult", () => {
  it("aprova só quando todos os checks passam", () => {
    const ok = [
      { key: "hook_present" as const, passed: true, message: "ok" },
      { key: "three_acts" as const, passed: true, message: "ok" },
    ];
    const nok = [
      { key: "hook_present" as const, passed: true, message: "ok" },
      { key: "three_acts" as const, passed: false, message: "falhou" },
    ];
    expect(isGateApproved(ok)).toBe(true);
    expect(isGateApproved(nok)).toBe(false);
    expect(isGateApproved([])).toBe(false);
  });

  it("buildGateResult produz status e motivos corretos", () => {
    const result = buildGateResult(
      "content-id",
      [{ key: "three_acts", passed: false, message: "sem desenvolvimento" }],
      GATE_VERSION,
    );
    expect(result.status).toBe("failed");
    expect(result.failedReasons).toEqual(["sem desenvolvimento"]);
    expect(result.gateVersion).toBe(GATE_VERSION);
  });
});