import { describe, expect, it, vi } from "vitest";
import {
  createMockGuild,
  createMockMessage,
} from "../../../../tests/fixtures/discord";
import { getAnswer } from "../../../utils/wordle";
import PoliceBot from ".././index";
import { WordleAnswerCache } from ".././wordle-answer-cache";

vi.mock("discord.js", async () => {
  const actual =
    await vi.importActual<typeof import("discord.js")>("discord.js");
  class MockClient {
    user = { id: "police-123", tag: "PoliceBot#0001" };
    channels = { cache: new Map() };
    guilds = { cache: new Map() };
    listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
    on(event: string, handler: (...args: unknown[]) => void) {
      this.listeners[event] = this.listeners[event] || [];
      this.listeners[event].push(handler);
      return this;
    }
    once(event: string, handler: (...args: unknown[]) => void) {
      this.listeners[event] = this.listeners[event] || [];
      this.listeners[event].push(handler);
      return this;
    }
    login = vi.fn().mockResolvedValue("token");
  }
  return {
    ...actual,
    Client: MockClient,
  };
});

vi.mock("../../../utils/wordle", () => ({ getAnswer: vi.fn() }));
vi.mock("../../../utils/genAi", () => ({
  getGenAi: () => ({ init: vi.fn() }),
  generateChatMessageWithGenAi: vi.fn(),
}));

describe("PoliceBot", () => {
  const botConfig = {
    id: "policeBot",
    token: "test-token",
    botConfig: {
      guilds: {
        "guild-123": {
          replyChannelIds: ["channel-123"],
          ignoredChannelIds: [],
          respondToMentions: true,
        },
      },
    },
  };

  it("should instantiate PoliceBot with given config", () => {
    const policeBot = new PoliceBot(botConfig);
    expect(policeBot.id).toBe("policeBot");
  });

  it("should detect violations in message content via analyzeMessageContent", async () => {
    const policeBot = new PoliceBot(botConfig);
    // Access private method for unit testing
    const violations =
      // @ts-expect-error testing private method
      await policeBot.analyzeMessageContent("stop saying nigger");
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].terms).toContain("nigger");
  });

  it("should return empty violations for innocent message content", async () => {
    const policeBot = new PoliceBot(botConfig);
    const violations =
      // @ts-expect-error testing private method
      await policeBot.analyzeMessageContent("Chào mọi người nhé");
    expect(violations).toEqual([]);
  });

  it("should moderate a violation from an uncached member without fetching members", async () => {
    const policeBot = new PoliceBot(botConfig);
    vi.spyOn(
      policeBot as unknown as {
        generateViolationComment: () => Promise<string>;
      },
      "generateViolationComment",
    ).mockResolvedValue("Behave.");
    const fetch = vi.fn();
    const message = createMockMessage({
      content: "stop saying nigger",
      guild: createMockGuild({ members: { cache: new Map(), fetch } }),
    });

    // @ts-expect-error testing protected method
    await policeBot.handleNewMessage(message);

    expect(message.delete).toHaveBeenCalled();
    expect(message.reply).toHaveBeenCalledWith(
      expect.stringContaining("<@user-123>"),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("should check Wordle spoilers without fetching answers", async () => {
    vi.mocked(getAnswer).mockResolvedValue("crane");
    const wordleAnswers = new WordleAnswerCache();
    await wordleAnswers.refresh();
    vi.mocked(getAnswer).mockClear();
    const policeBot = new PoliceBot(botConfig, wordleAnswers);
    vi.spyOn(
      policeBot as unknown as {
        generateViolationComment: () => Promise<string>;
      },
      "generateViolationComment",
    ).mockResolvedValue("No spoilers.");
    const spoiler = createMockMessage({ content: "today is CRANE lol" });

    // @ts-expect-error testing protected method
    await policeBot.handleNewMessage(spoiler);

    expect(spoiler.delete).toHaveBeenCalled();
    expect(spoiler.reply).toHaveBeenCalledWith(
      expect.stringContaining("today is ▓▓▓▓▓ lol"),
    );
    expect(getAnswer).not.toHaveBeenCalled();
  });

  it("should refresh Wordle answers only between login and destroy", async () => {
    const wordleAnswers = new WordleAnswerCache();
    const start = vi.spyOn(wordleAnswers, "start").mockReturnValue();
    const stop = vi.spyOn(wordleAnswers, "stop");
    const policeBot = new PoliceBot(botConfig, wordleAnswers);
    const client = policeBot.getClient();
    client.destroy = vi.fn();
    expect(start).not.toHaveBeenCalled();

    void policeBot.login();
    expect(start).toHaveBeenCalledOnce();

    await policeBot.destroy();
    expect(stop).toHaveBeenCalledOnce();
    expect(client.destroy).toHaveBeenCalledOnce();
  });
});
