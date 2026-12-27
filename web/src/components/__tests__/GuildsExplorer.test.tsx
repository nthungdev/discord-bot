import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { BotGuildConfig, JoinedGuildDetail } from "../../types";
import { GuildsExplorer } from "../GuildsExplorer";

vi.mock("../../lib/api", () => ({
  api: {
    getInviteUrl: vi.fn(),
    getGuildConfig: vi.fn(),
    updateGuildConfig: vi.fn(),
    getGuildEmojis: vi.fn(),
  },
}));

const sampleGuild: JoinedGuildDetail = {
  id: "guild-1",
  name: "Alpha Guild",
  memberCount: 42,
  channels: [
    { id: "c1", name: "general", type: 0, isText: true, isVoice: false },
    { id: "c2", name: "random", type: 0, isText: true, isVoice: false },
    { id: "v1", name: "voice", type: 2, isText: false, isVoice: true },
  ],
};

const sampleConfig: BotGuildConfig = {
  replyChannelIds: ["c1"],
  ignoredChannelIds: [],
  respondToMentions: true,
  systemInstruction: "Be concise.",
  tools: { googleSearch: true, discord: true },
  smartReply: {
    enabled: true,
    mode: "ambient_intent",
    ambientConfidenceThreshold: 0.75,
  },
  roast: {
    enabled: true,
    defaultLocale: "vi",
    maxIntensity: "savage",
    allowedChannelIds: [],
    ignoredChannelIds: [],
    targetShieldCooldownSeconds: 300,
    callerCooldownSeconds: 60,
    allowCounterRoast: true,
  },
};

describe("GuildsExplorer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getInviteUrl).mockResolvedValue({
      ok: true,
      inviteUrl: "https://discord.com/oauth",
    });
    vi.mocked(api.getGuildConfig).mockResolvedValue({
      ok: true,
      guildId: "guild-1",
      config: sampleConfig,
    });
    vi.mocked(api.updateGuildConfig).mockResolvedValue({
      ok: true,
      persistedTo: "directus",
      message: "Saved",
      config: sampleConfig,
    });
    vi.mocked(api.getGuildEmojis).mockResolvedValue({
      ok: true,
      guildId: "guild-1",
      emojis: [],
      mapping: {},
      orphanedEmojis: [],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders empty state with invite link when no guilds exist", async () => {
    render(
      <GuildsExplorer
        guilds={[]}
        botId="chatBot"
        onDeployCommand={vi.fn()}
        onDeployAll={vi.fn()}
        canManage={true}
      />,
    );

    expect(screen.getByText("No Connected Discord Servers Found")).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: /Install Bot to Discord Server/i }),
      ).toBeTruthy();
    });
  });

  it("loads guild config, toggles channels, switches tabs, and saves to Directus", async () => {
    const onDeployCommand = vi.fn().mockResolvedValue(undefined);
    const onDeployAll = vi.fn().mockResolvedValue(undefined);

    render(
      <GuildsExplorer
        guilds={[sampleGuild]}
        botId="chatBot"
        onDeployCommand={onDeployCommand}
        onDeployAll={onDeployAll}
        canManage={true}
      />,
    );

    await waitFor(() => {
      expect(api.getGuildConfig).toHaveBeenCalledWith("guild-1");
    });

    // Toggle channel "random" in reply whitelist
    const randomCheckboxes = screen.getAllByLabelText("random");
    fireEvent.click(randomCheckboxes[0]);

    // Switch to Persona tab and edit system prompt
    fireEvent.click(
      screen.getByRole("button", { name: /AI Persona & Prompts/i }),
    );
    expect(screen.getByDisplayValue("Be concise.")).toBeTruthy();

    // Switch to Smart Reply tab
    fireEvent.click(
      screen.getByRole("button", { name: /Smart Reply & Moderation/i }),
    );
    expect(screen.getByText(/Smart Reply Mode/i)).toBeTruthy();

    // Switch to Roast tab
    fireEvent.click(screen.getByRole("button", { name: /AI Roast \/ Chan/i }));
    expect(screen.getByText(/AI Roast Feature Toggle/i)).toBeTruthy();

    // Save settings
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));
    await waitFor(() => {
      expect(api.updateGuildConfig).toHaveBeenCalledWith(
        "guild-1",
        expect.objectContaining({
          replyChannelIds: ["c1", "c2"],
        }),
      );
    });
    expect(screen.getByText(/persisted to Directus/i)).toBeTruthy();

    // Deploy commands
    fireEvent.click(screen.getByRole("button", { name: "Deploy Commands" }));
    await waitFor(() => {
      expect(onDeployCommand).toHaveBeenCalledWith("bot", "guild-1");
    });
  });
});
