import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationDocument } from "../../../types";
import { LocalFileMemoryStore } from ".././local-store";

describe("LocalFileMemoryStore", () => {
  let tempDir: string;
  let tempFilePath: string;
  let store: LocalFileMemoryStore;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "local-store-test-"));
    tempFilePath = path.join(tempDir, "conversations.json");
    store = new LocalFileMemoryStore(tempFilePath);
  });

  afterEach(() => {
    try {
      if (fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup errors
    }
  });

  it("should return null for non-existent conversation", async () => {
    const doc = await store.get("bot1", "channel1");
    expect(doc).toBeNull();
  });

  it("should store and retrieve conversation document", async () => {
    const sampleDoc: ConversationDocument = {
      botId: "bot1",
      channelId: "channel1",
      messages: [{ author: "user", content: "Hello", timestamp: Date.now() }],
      updatedAt: 123456789,
    };

    await store.set("bot1", "channel1", sampleDoc);
    const retrieved = await store.get("bot1", "channel1");

    expect(retrieved).toEqual(sampleDoc);
  });

  it("should delete a conversation document", async () => {
    const sampleDoc: ConversationDocument = {
      botId: "bot1",
      channelId: "channel1",
      messages: [{ author: "user", content: "Hello", timestamp: Date.now() }],
      updatedAt: 123456789,
    };

    await store.set("bot1", "channel1", sampleDoc);
    await store.delete("bot1", "channel1");
    const retrieved = await store.get("bot1", "channel1");

    expect(retrieved).toBeNull();
  });

  it("should clear all conversation documents", async () => {
    await store.set("bot1", "channel1", {
      botId: "bot1",
      channelId: "channel1",
      messages: [],
      updatedAt: 1,
    });
    await store.set("bot2", "channel2", {
      botId: "bot2",
      channelId: "channel2",
      messages: [],
      updatedAt: 2,
    });

    await store.clearAll();

    expect(await store.get("bot1", "channel1")).toBeNull();
    expect(await store.get("bot2", "channel2")).toBeNull();
  });

  describe("released entries", () => {
    const heldEntries = () =>
      (store as unknown as { entries: Map<string, unknown> | null }).entries;
    const docFor = (channelId: string): ConversationDocument => ({
      botId: "bot1",
      channelId,
      messages: [{ author: "user", content: channelId, timestamp: 1 }],
      updatedAt: 1,
    });

    it("should hold nothing in RAM once writes settle and still read every channel", async () => {
      for (let i = 0; i < 1000; i++) {
        await store.set("bot1", `channel${i}`, docFor(`channel${i}`));
      }
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      expect(await store.get("bot1", "channel0")).toEqual(docFor("channel0"));
      expect(await store.get("bot1", "channel999")).toEqual(
        docFor("channel999"),
      );
      await vi.waitFor(() => expect(heldEntries()).toBeNull());
    });

    it("should not lose changes made while a write is in progress", async () => {
      const originalWriteFile = fs.promises.writeFile;
      let releaseWrite = () => {};
      const blocked = new Promise<void>((resolve) => {
        releaseWrite = resolve;
      });
      const writeSpy = vi
        .spyOn(fs.promises, "writeFile")
        .mockImplementationOnce(async (target, data) => {
          await blocked;
          await originalWriteFile(target, data);
        });

      await store.set("bot1", "first", docFor("first"));
      await vi.waitFor(() => expect(writeSpy).toHaveBeenCalledTimes(1));
      await store.set("bot1", "second", docFor("second"));
      // Let the second flush queue behind the blocked write.
      await new Promise((resolve) => setTimeout(resolve, 150));
      releaseWrite();
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      const reopened = new LocalFileMemoryStore(tempFilePath);
      expect(await reopened.get("bot1", "first")).not.toBeNull();
      expect(await reopened.get("bot1", "second")).not.toBeNull();
      writeSpy.mockRestore();
    });

    it("should not release entries under an operation that is about to change them", async () => {
      await store.set("bot1", "first", docFor("first"));
      await vi.waitFor(() => expect(heldEntries()).toBeNull());
      await store.get("bot1", "first");

      const pendingSet = store.set("bot1", "second", docFor("second"));
      await (store as unknown as { flush: () => Promise<void> }).flush();
      await pendingSet;
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      expect(await store.get("bot1", "second")).toEqual(docFor("second"));
    });

    it("should keep both changes when they share a reload", async () => {
      await store.set("bot1", "first", docFor("first"));
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      await Promise.all([
        store.set("bot1", "second", docFor("second")),
        store.set("bot1", "third", docFor("third")),
      ]);
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      for (const channelId of ["first", "second", "third"]) {
        expect(await store.get("bot1", channelId)).toEqual(docFor(channelId));
      }
    });

    it("should leave an unparseable file untouched when only reading", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      fs.writeFileSync(tempFilePath, "{broken");

      expect(await store.get("bot1", "channel1")).toBeNull();
      await vi.waitFor(() => expect(heldEntries()).toBeNull());

      expect(fs.readFileSync(tempFilePath, "utf-8")).toBe("{broken");
      errorSpy.mockRestore();
    });
  });
});
