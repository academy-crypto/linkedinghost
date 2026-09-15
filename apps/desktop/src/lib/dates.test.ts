import { describe, expect, it } from "vitest";
import { mondayOfWeek, formatWeekKey, formatDate, computeScheduledSlot } from "./dates";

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

describe("invariant weekKey ↔ scheduledFor (auditoria 09/15, ponto 10)", () => {
  // O bug: entradas criadas num sábado levavam weekKey da semana em curso
  // mas scheduledFor na semana seguinte → desapareciam da vista Semana
  // correta (store.ts filtra por igualdade de weekKey). A correção é uma
  // só fonte: weekKey = formatWeekKey(scheduledFor), o mesmo cálculo que a
  // vista usa para filtrar (write == read).

  it("sábado 2026-09-19 +2 dias cai na segunda 2026-09-21 e a semana é a de 21", () => {
    const sabado = new Date(2026, 8, 19, 11, 0); // sábado de manhã, hora local
    const slot = computeScheduledSlot(sabado);
    const alvo = new Date(slot.scheduledFor);
    expect(alvo.getDay()).toBe(1); // segunda-feira
    expect([alvo.getFullYear(), alvo.getMonth(), alvo.getDate()]).toEqual([2026, 8, 21]);
    // Invariant canónico (write == read): a chave é exatamente a que o leitor
    // (CalendarPage via formatWeekKey) vai calcular para este agendamento.
    expect(slot.weekKey).toBe(formatWeekKey(alvo));
    // Estrutural, determinístico em QUALQUER fuso: weekKey é sempre uma
    // segunda-feira (UTC) da semana que contém o agendamento (UTC).
    const wk = new Date(`${slot.weekKey}T00:00:00Z`);
    expect(wk.getUTCDay()).toBe(1);
    const diffDays = Math.floor((alvo.getTime() - wk.getTime()) / 86_400_000);
    expect(diffDays).toBeGreaterThanOrEqual(0);
    expect(diffDays).toBeLessThan(7);
    // O literal documentado só vale até ao limite em que dias locais e UTC
    // coincidem (UTC-11 … UTC+10); fora disso, a chave UTC pode pertencer à
    // segunda anterior — daí a guarda, não uma omissão.
    if (Math.abs(alvo.getTimezoneOffset()) < 11 * 60) {
      expect(slot.weekKey).toBe("2026-09-21");
      expect(slot.weekKey).not.toBe(formatWeekKey(sabado));
    }
  });

  it("terça-feira +2 dias mantém-se na mesma semana (sem regressão fora do fim de semana)", () => {
    const terca = new Date(2026, 8, 15, 10, 0); // terça
    const slot = computeScheduledSlot(terca);
    const alvo = new Date(slot.scheduledFor);
    expect([alvo.getFullYear(), alvo.getMonth(), alvo.getDate()]).toEqual([2026, 8, 17]); // quinta
    expect(slot.weekKey).toBe(formatWeekKey(alvo));
    const wk = new Date(`${slot.weekKey}T00:00:00Z`);
    expect(wk.getUTCDay()).toBe(1);
    expect(alvo.getTime() - wk.getTime()).toBeGreaterThanOrEqual(0);
    expect(alvo.getTime() - wk.getTime()).toBeLessThan(7 * 86_400_000);
    if (Math.abs(alvo.getTimezoneOffset()) < 11 * 60) {
      expect(slot.weekKey).toBe("2026-09-14");
    }
  });

  it("a hora do slot é 09:30 local, como sempre foi", () => {
    const slot = computeScheduledSlot(new Date(2026, 8, 17, 22, 45));
    const alvo = new Date(slot.scheduledFor);
    expect(alvo.getHours()).toBe(9);
    expect(alvo.getMinutes()).toBe(30);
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
