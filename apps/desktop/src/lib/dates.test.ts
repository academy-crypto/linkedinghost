import { describe, expect, it } from "vitest";
import { mondayOfWeek, formatWeekKey, formatDate } from "./dates";

describe("mondayOfWeek", () => {
  it("devolve a própria data quando é segunda-feira", () => {
    const monday = new Date("2026-08-31T10:00:00Z"); // segunda
    const got = mondayOfWeek(monday);
    expect(got.getUTCDay()).toBe(1);
    expect(got.toISOString().slice(0, 10)).toBe("2026-08-31");
  });

  it("recua o domingo para a segunda-feira anterior", () => {
    const sunday = new Date("2026-09-06T10:00:00Z"); // domingo
    const got = mondayOfWeek(sunday);
    expect(got.toISOString().slice(0, 10)).toBe("2026-08-31");
  });

  it("recua qualquer dia do meio da semana para a segunda", () => {
    const wed = new Date("2026-09-02T10:00:00Z"); // quarta
    const got = mondayOfWeek(wed);
    expect(got.toISOString().slice(0, 10)).toBe("2026-08-31");
  });

  it("lida com a viragem de mês (segunda em outubro para semana que começa em setembro)", () => {
    const firstOct = new Date("2026-10-01T10:00:00Z"); // quinta
    const got = mondayOfWeek(firstOct);
    expect(got.toISOString().slice(0, 10)).toBe("2026-09-28");
  });

  it("preserva a data de entrada (não a muta)", () => {
    const input = new Date("2026-09-02T10:00:00Z");
    mondayOfWeek(input);
    expect(input.toISOString()).toBe("2026-09-02T10:00:00.000Z");
  });
});

describe("formatWeekKey", () => {
  it("devolve YYYY-MM-DD da segunda-feira", () => {
    expect(formatWeekKey(new Date("2026-09-02T10:00:00Z"))).toBe("2026-08-31");
  });
});

describe("formatDate", () => {
  it("formata ISO para data local legível", () => {
    expect(formatDate("2026-08-31T00:00:00.000Z")).toBe("31/08/2026");
  });

  it("devolve o input intacto quando não é data válida", () => {
    expect(formatDate("não-é-data")).toBe("não-é-data");
  });
});
