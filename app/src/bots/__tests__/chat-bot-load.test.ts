import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMockChannel,
  createMockMessage,
} from "../../../tests/fixtures/discord";
import { getAddresseeService } from "../../services/addressee";
import {
  getMemoryService,
  MAX_CACHED_CONVERSATIONS,
} from "../../services/memory";
import { chatbotActions, store } from "../../store";
import * as genAiUtils from "../../utils/genAi";
import ChatBot, {
  CHANNEL_ACTIVITY_RETENTION_MS,
  DEFAULT_DEBOUNCE_DELAY_MS,
} from "../chat-bot";

const CHANNELS_PER_WAVE = MAX_CACHED_CONVERSATIONS + 10;
const WAVES = 3;
/** Redux development checks make each dispatch slow. */
const LOAD_TEST_TIMEOUT_MS = 30_000;

describe("ChatBot memory under many channels", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(() => {});
    store.dispatch(chatbotActions.clearAll());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it(
    "should hold no more state after several waves of channels than after one",
    async () => {
      vi.spyOn(getAddresseeService(), "resolveAddressee").mockResolvedValue({
        decision: "respond",
        tier: "tier1_deterministic",
        reason: "explicit_mention",
        confidence: 1,
      } as Awaited<
        ReturnType<ReturnType<typeof getAddresseeService>["resolveAddressee"]>
      >);
      vi.spyOn(genAiUtils, "getGenAi").mockReturnValue({
        init: vi.fn(),
        generate: vi.fn(),
      });
      vi.spyOn(genAiUtils, "generateChatMessageWithGenAi").mockResolvedValue({
        content: "reply",
        data: null,
      });
      const memory = getMemoryService();
      memory.setStore({
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        clearAll: async () => {},
      });
      const bot = new ChatBot({
        id: "chatBot",
        token: "test-token",
        botConfig: { guilds: {} },
      });

      for (let wave = 0; wave < WAVES; wave++) {
        for (let i = 0; i < CHANNELS_PER_WAVE; i++) {
          const channel = createMockChannel({
            id: `channel-${wave}-${i}`,
            isTextBased: () => true,
          });
          await bot.handleNewMessage(createMockMessage({ channel }));
        }
        await vi.advanceTimersByTimeAsync(DEFAULT_DEBOUNCE_DELAY_MS);

        const { activeUserSessions, userMessageBatches } =
          store.getState().chatbot;
        expect(memory.cachedConversationCount).toBe(MAX_CACHED_CONVERSATIONS);
        expect(userMessageBatches).toEqual({});
        expect(Object.keys(activeUserSessions)).toHaveLength(CHANNELS_PER_WAVE);

        vi.advanceTimersByTime(CHANNEL_ACTIVITY_RETENTION_MS + 1000);
      }
    },
    LOAD_TEST_TIMEOUT_MS,
  );
});
