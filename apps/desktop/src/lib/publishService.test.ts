import { describe, expect, it } from "vitest";
import { publishToLinkedIn } from "./publishService";

const item = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  type: "post" as const,
  status: "ready" as const,
  topic: "Liderança",
  body: "Corpo do post para teste.",
  hashtags: [],
  keywordsUsed: [],
  source: "user_written" as const,
  aiRunId: null,
  storyBankItemId: null,
  lastGateResultId: null,
  scheduledFor: null,
  publishedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("publishToLinkedIn (v0.3 — demo simula localmente)", () => {
  it("sem token: simula publicação local, não fabrica chamada à API e devolve id demo", async () => {
    const res = await publishToLinkedIn(item, true);
    expect(res.success).toBe(true);
    expect(res.demo).toBe(true);
    expect(res.id).toBe(`demo-${item.id}`);
    // Nunca apresenta sucesso real de API — fica assinalado como demo.
    expect(res.error).toContain("demonstração");
  });

  it("sem confirmação devolve erro mesmo em demo (RF-05)", async () => {
    const res = await publishToLinkedIn(item, false);
    expect(res.success).toBe(false);
    expect(res.error).toContain("RF-05");
  });
});
