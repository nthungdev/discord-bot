import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationDocument } from "../../../types";
import {
  CONVERSATION_IDLE_TTL_MS,
  ConversationMemoryService,
  createMemoryStore,
  MAX_CACHED_CONVERSATIONS,
} from ".././index";
import { LocalFileMemoryStore } from ".././local-store";
import type { IMemoryStore } from ".././types";

class MockMemoryStore implements IMemoryStore {
  data: Map<string, ConversationDocument> = new Map();

  async get(botId: string, channelId: string) {
    return this.data.get(`${botId}_${channelId}`) ?? null;
  }
  async set(botId: string, channelId: string, doc: ConversationDocument) {
    this.data.set(`${botId}_${channelId}`, doc);
  }
  async delete(botId: string, channelId: string) {
    this.data.delete(`${botId}_${channelId}`);
  }
  async clearAll() {
    this.data.clear();
  }
}

describe("ConversationMemoryService", () => {
  let mockStore: MockMemoryStore;
  let memoryService: ConversationMemoryService;

  beforeEach(() => {
    mockStore = new MockMemoryStore();
    memoryService = new ConversationMemoryService(mockStore);
  });

  it("should return empty history when store has no record", async () => {
    const history = await memoryService.getHistory("bot1", "channel1");
    expect(history).toEqual([]);
  });

  it("should add turns, update in-memory cache and persist to underlying store", async () => {
    await memoryService.addTurn(
      "bot1",
      "channel1",
      "User message",
      "Bot message",
      { username: "alice", userId: "u1" },
    );

    const history = await memoryService.getHistory("bot1", "channel1");
    expect(history).toHaveLength(2);
    expect(history[0]?.content).toBe("User message");
    expect(history[1]?.content).toBe("Bot message");
  });

  it("should clear history for a specific bot and channel", async () => {
    await memoryService.addTurn("bot1", "channel1", "hi", "hello");
    await memoryService.clearHistory("bot1", "channel1");

    const history = await memoryService.getHistory("bot1", "channel1");
    expect(history).toEqual([]);
  });

  it("should instantiate LocalFileMemoryStore by default with createMemoryStore", () => {
    const store = createMemoryStore("local");
    expect(store).toBeInstanceOf(LocalFileMemoryStore);
  });

  describe("bounded cache", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("should stay at the entry limit under many channels", async () => {
      const sizes: number[] = [];
      for (let i = 0; i < MAX_CACHED_CONVERSATIONS * 10; i++) {
        await memoryService.addTurn("bot1", `channel${i}`, "hi", "hello");
        sizes.push(memoryService.cachedConversationCount);
      }

      expect(MAX_CACHED_CONVERSATIONS).toBe(500);
      expect(Math.max(...sizes)).toBe(MAX_CACHED_CONVERSATIONS);
    });

    it("should evict the least recently used channel and reload it from the store", async () => {
      await memoryService.addTurn("bot1", "oldest", "remember", "ok");
      await memoryService.addTurn("bot1", "active", "hi", "hello");
      for (let i = 0; i < MAX_CACHED_CONVERSATIONS - 1; i++) {
        await memoryService.getHistory("bot1", "active");
        await memoryService.addTurn("bot1", `channel${i}`, "hi", "hello");
      }
      const getSpy = vi.spyOn(mockStore, "get");

      await memoryService.getHistory("bot1", "active");
      expect(getSpy).not.toHaveBeenCalled();

      await memoryService.addTurn("bot1", "oldest", "still there?", "yes");
      expect(getSpy).toHaveBeenCalledWith("bot1", "oldest");
      const history = await memoryService.getHistory("bot1", "oldest");
      expect(history.map((m) => m.content)).toEqual([
        "remember",
        "ok",
        "still there?",
        "yes",
      ]);
    });

    it("should evict entries idle for two hours and keep ones read since", async () => {
      vi.useFakeTimers();
      await memoryService.addTurn("bot1", "idle", "hi", "hello");
      await memoryService.addTurn("bot1", "active", "hi", "hello");

      vi.advanceTimersByTime(CONVERSATION_IDLE_TTL_MS / 2);
      await memoryService.getHistory("bot1", "active");
      vi.advanceTimersByTime(CONVERSATION_IDLE_TTL_MS / 2 + 1000);

      const getSpy = vi.spyOn(mockStore, "get");
      await memoryService.getHistory("bot1", "active");

      expect(CONVERSATION_IDLE_TTL_MS).toBe(7_200_000);
      expect(getSpy).not.toHaveBeenCalled();
      expect(memoryService.cachedConversationCount).toBe(1);
    });

    it("should not overwrite stored history when it cannot be read", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await memoryService.addTurn("bot1", "channel1", "remember", "ok");
      const restarted = new ConversationMemoryService(mockStore);
      vi.spyOn(mockStore, "get").mockRejectedValueOnce(new Error("offline"));

      await restarted.addTurn("bot1", "channel1", "lost", "lost");
      await restarted.addTurn("bot1", "channel1", "next", "ok");

      const stored = mockStore.data.get("bot1_channel1")?.messages ?? [];
      expect(stored.map((m) => m.content)).toEqual([
        "remember",
        "ok",
        "next",
        "ok",
      ]);
    });

    it("should keep both turns when they race on an uncached channel", async () => {
      await Promise.all([
        memoryService.addTurn("bot1", "channel1", "a", "a"),
        memoryService.addTurn("bot1", "channel1", "b", "b"),
      ]);
      expect(await memoryService.getHistory("bot1", "channel1")).toHaveLength(
        4,
      );
    });
  });
});
