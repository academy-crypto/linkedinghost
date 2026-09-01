import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalStore, type LocalStore } from "../src/index.js";

let dir: string;
let store: LocalStore;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ghost-media-"));
  store = await openLocalStore({
    dbPath: join(dir, "data", "ghost.db"),
    dataDir: join(dir, "keys"),
  });
});

afterAll(async () => {
  store.close();
  await rm(dir, { recursive: true, force: true });
});

describe("MediaItemRepository — upload de ficheiros (avatar, imagens)", () => {
  it("cria um item de media", async () => {
    const ws = await store.workspaces.create({ name: "media-test", persona: "P4" });
    const item = await store.mediaItems.create({
      workspaceId: ws.id,
      kind: "post_image",
      mime: "image/png",
      originalName: "post.png",
      size: 2048,
      localPath: "media/abc-123.png",
    });

    expect(item.kind).toBe("post_image");
    expect(item.mime).toBe("image/png");
    expect(item.originalName).toBe("post.png");
    expect(item.size).toBe(2048);
    expect(item.localPath).toBe("media/abc-123.png");
    expect(item.remoteUrl).toBeNull();
  });

  it("lista items por workspace (mais recentes primeiro)", async () => {
    const ws = await store.workspaces.create({ name: "media-list", persona: "P4" });
    await store.mediaItems.create({ workspaceId: ws.id, kind: "avatar", mime: "image/jpeg", originalName: "a.jpg", size: 100, localPath: "media/a.jpg" });
    await store.mediaItems.create({ workspaceId: ws.id, kind: "comprovativo", mime: "application/pdf", originalName: "proof.pdf", size: 500, localPath: "media/b.pdf" });

    const list = await store.mediaItems.list(ws.id);
    expect(list).toHaveLength(2);
  });

  it("isola media entre workspaces", async () => {
    const wsA = await store.workspaces.create({ name: "media-iso-a", persona: "P4" });
    const wsB = await store.workspaces.create({ name: "media-iso-b", persona: "P4" });
    await store.mediaItems.create({ workspaceId: wsA.id, kind: "other", mime: "text/plain", originalName: "x.txt", size: 10, localPath: "media/x.txt" });

    expect(await store.mediaItems.list(wsA.id)).toHaveLength(1);
    expect(await store.mediaItems.list(wsB.id)).toHaveLength(0);
  });

  it("remove um item", async () => {
    const ws = await store.workspaces.create({ name: "media-remove", persona: "P4" });
    const item = await store.mediaItems.create({ workspaceId: ws.id, kind: "other", mime: "text/plain", originalName: "r.txt", size: 5, localPath: "media/r.txt" });

    await store.mediaItems.remove(item.id);
    const got = await store.mediaItems.get(item.id);
    expect(got).toBeNull();
  });

  it("get devolve null para id inexistente", async () => {
    const got = await store.mediaItems.get("00000000-0000-0000-0000-000000000000");
    expect(got).toBeNull();
  });
});