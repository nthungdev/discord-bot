import { LRUCache } from "lru-cache";
import { Config, ConfigParameter } from "../../config";
import type {
  AiChatMessage,
  ConversationDocument,
  StoredAiChatMessage,
  UserActorInfo,
} from "../../types";
import { FirestoreMemoryStore } from "./firestore-store";
import { LocalFileMemoryStore } from "./local-store";
import type { IMemoryStore, MemoryStoreType } from "./types";

/** Conversations kept in RAM. Evicted ones are reloaded from the persistent store. */
export const MAX_CACHED_CONVERSATIONS = 500;
export const CONVERSATION_IDLE_TTL_MS = 2 * 60 * 60 * 1000;

export function createMemoryStore(
  storeType?: MemoryStoreType,
  customPath?: string,
): IMemoryStore {
  const envType = process.env.MEMORY_STORE_TYPE as MemoryStoreType | undefined;

  let configType: MemoryStoreType | undefined;
  try {
    configType = Config.getInstance().getConfigValue(
      ConfigParameter.memoryStoreType,
    ) as MemoryStoreType;
  } catch {
    console.warn("Remote config might not be initialized yet");
  }

  const selectedType: MemoryStoreType =
    storeType ||
    envType ||
    configType ||
    (process.env.NODE_ENV === "production" ? "firestore" : "local");

  console.info(`[MemoryService] Initializing memory store: ${selectedType}`);

  if (selectedType === "firestore") {
    return new FirestoreMemoryStore();
  }

  return new LocalFileMemoryStore(customPath);
}

export class ConversationMemoryService {
  private store: IMemoryStore;
  private inMemoryCache = new LRUCache<string, StoredAiChatMessage[]>({
    max: MAX_CACHED_CONVERSATIONS,
    ttl: CONVERSATION_IDLE_TTL_MS,
    updateAgeOnGet: true,
    // Looked up per call so fake timers in tests also control expiry.
    perf: { now: () => Date.now() },
  });

  constructor(store?: IMemoryStore) {
    this.store = store || createMemoryStore();
  }

  /**
   * Reinitialize the underlying store if needed (e.g. after remote config load)
   */
  public setStore(store: IMemoryStore) {
    this.store = store;
  }

  private getKey(botId: string, channelId: string): string {
    return `${botId}_${channelId}`;
  }

  /** Number of conversations currently held in RAM. */
  public get cachedConversationCount(): number {
    return this.inMemoryCache.size;
  }

  /**
   * Returns the cached history, loading it from the persistent store on a miss.
   * A failed load rejects and is not cached, so callers never mistake an
   * unreadable conversation for an empty one.
   */
  private async loadHistory(
    botId: string,
    channelId: string,
  ): Promise<StoredAiChatMessage[]> {
    // The cache only drops expired entries when they are read, so idle ones are purged here.
    this.inMemoryCache.purgeStale();

    const key = this.getKey(botId, channelId);
    const cached = this.inMemoryCache.get(key);
    if (cached) {
      return cached;
    }

    const doc = await this.store.get(botId, channelId);

    // A concurrent turn may have filled the cache with newer messages meanwhile.
    const concurrentlyCached = this.inMemoryCache.get(key);
    if (concurrentlyCached) {
      return concurrentlyCached;
    }

    const messages = Array.isArray(doc?.messages) ? doc.messages : [];
    this.inMemoryCache.set(key, messages);
    return messages;
  }

  /**
   * Retrieves conversation history for a channel and bot instance.
   * Checks in-memory cache first, falls back to persistent store on cache miss.
   */
  async getHistory(botId: string, channelId: string): Promise<AiChatMessage[]> {
    try {
      return await this.loadHistory(botId, channelId);
    } catch (error) {
      console.error(
        `[MemoryService] Error loading history for botId=${botId}, channelId=${channelId}`,
        error,
      );
      return [];
    }
  }

  /**
   * Appends a user/bot dialogue turn, applies sliding window pruning,
   * updates in-memory cache, and asynchronously persists to the store.
   * The turn is dropped when stored history cannot be read, because persisting
   * it alone would overwrite the conversation.
   */
  async addTurn(
    botId: string,
    channelId: string,
    userMessage: string,
    botMessage: string,
    actor?: UserActorInfo,
    guildId?: string,
    botType?: string,
  ): Promise<void> {
    const key = this.getKey(botId, channelId);

    let loadedMessages: StoredAiChatMessage[];
    try {
      loadedMessages = await this.loadHistory(botId, channelId);
    } catch (error) {
      console.error(
        `[MemoryService] Skipped turn because history is unreadable for botId=${botId}, channelId=${channelId}`,
        error,
      );
      return;
    }
    // Prefer the cache: a concurrent turn may have updated it after the load resolved.
    const existingMessages = this.inMemoryCache.get(key) ?? loadedMessages;

    const now = Date.now();
    const userTurn: StoredAiChatMessage = {
      author: "user",
      content: userMessage,
      userId: actor?.userId,
      username: actor?.username,
      displayName: actor?.displayName,
      timestamp: now,
    };

    const botTurn: StoredAiChatMessage = {
      author: "bot",
      content: botMessage,
      timestamp: now,
    };

    let updatedMessages: StoredAiChatMessage[] = [
      ...existingMessages,
      userTurn,
      botTurn,
    ];

    // Determine max conversation history limit from Remote Config or fallback
    let maxHistory = 60;
    try {
      maxHistory =
        Config.getInstance().getConfigValue(
          ConfigParameter.aiMaxConversationHistory,
        ) || 60;
    } catch {
      // Use fallback if remote config not ready
    }

    // Sliding window pruning (prune in even turn pairs)
    if (updatedMessages.length > maxHistory) {
      const excess = updatedMessages.length - maxHistory;
      const pruneCount = excess % 2 === 0 ? excess : excess + 1;
      updatedMessages = updatedMessages.slice(pruneCount);
    }

    this.inMemoryCache.set(key, updatedMessages);

    // Persist to store asynchronously
    const doc: ConversationDocument = {
      botId,
      botType,
      channelId,
      guildId,
      messages: updatedMessages,
      updatedAt: now,
    };

    this.store.set(botId, channelId, doc).catch((error) => {
      console.error(
        `[MemoryService] Failed to persist turn for botId=${botId}, channelId=${channelId}`,
        error,
      );
    });
  }

  /**
   * Clears conversation history for a channel or all channels.
   */
  async clearHistory(botId?: string, channelId?: string): Promise<void> {
    if (botId && channelId) {
      const key = this.getKey(botId, channelId);
      this.inMemoryCache.delete(key);
      await this.store.delete(botId, channelId);
    } else if (botId) {
      for (const key of [...this.inMemoryCache.keys()]) {
        if (key.startsWith(`${botId}_`)) {
          this.inMemoryCache.delete(key);
        }
      }
      await this.store.clearAll(botId);
    } else {
      this.inMemoryCache.clear();
      await this.store.clearAll();
    }
  }
}

let _memoryService: ConversationMemoryService | undefined;

/** Returns the shared ConversationMemoryService, creating it on first access.
 *  Must be called after Config has been initialized so that the memory store
 *  type can be resolved correctly from remote config.
 */
export function getMemoryService(): ConversationMemoryService {
  if (!_memoryService) {
    _memoryService = new ConversationMemoryService();
  }
  return _memoryService;
}
export * from "./firestore-store";
export * from "./local-store";
export * from "./types";
