import { describe, expect, it, vi } from "vitest";
import { getResendApiKey, notifyPublishCycle, sendNotification, setResendApiKey } from "./notifications";

describe("notifications — email transacional (Resend)", () => {
  it("sem chave configurada, opera em modo demo (console, sent=false)", async () => {
    setResendApiKey(null);
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const result = await sendNotification({
      type: "publish_success",
      entryId: "entry-1",
      topic: "Post de teste",
      contentId: "content-1",
    });
    expect(result.sent).toBe(false);
    expect(result.channel).toBe("console");
    expect(infoSpy).toHaveBeenCalled();
    infoSpy.mockRestore();
  });

  it("falha de publicação loga warning no modo demo", async () => {
    setResendApiKey(null);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await sendNotification({
      type: "publish_failure",
      entryId: "entry-1",
      topic: "Post com erro",
      error: "API error",
    });
    expect(result.channel).toBe("console");
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("com chave configurada, tenta enviar via Resend API", async () => {
    setResendApiKey("re_test_123");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 200 }),
    );
    const result = await sendNotification({
      type: "publish_success",
      entryId: "entry-1",
      topic: "Post",
      contentId: "content-1",
    });
    expect(result.sent).toBe(true);
    expect(result.channel).toBe("resend");
    expect(fetchSpy).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({ method: "POST" }));
    fetchSpy.mockRestore();
    setResendApiKey(null);
  });

  it("erro da API Resend é devolvido", async () => {
    setResendApiKey("re_test_123");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 401 }),
    );
    const result = await sendNotification({
      type: "publish_failure",
      entryId: "entry-1",
      topic: "Post",
      error: "x",
    });
    expect(result.sent).toBe(false);
    expect(result.error).toContain("401");
    fetchSpy.mockRestore();
    setResendApiKey(null);
  });

  it("getResendApiKey devolve a chave configurada", () => {
    setResendApiKey("re_abc");
    expect(getResendApiKey()).toBe("re_abc");
    setResendApiKey(null);
    expect(getResendApiKey()).toBeNull();
  });

  it("notifyPublishCycle dispara evento por cada item", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    notifyPublishCycle(
      { published: 1, errors: 1 },
      [
        { type: "publish_success", entryId: "e1", topic: "A", contentId: "c1" },
        { type: "publish_failure", entryId: "e2", topic: "B", error: "x" },
      ],
    );
    expect(infoSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    infoSpy.mockRestore();
    warnSpy.mockRestore();
  });
});