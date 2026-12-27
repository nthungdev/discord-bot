import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { api, subscribeToEvents } from "../lib/api";
import type { BotRuntimeMetrics, DashboardStats, UserSession } from "../types";

vi.mock("../lib/api", () => ({
  api: {
    getMe: vi.fn(),
    getLoginUrl: vi.fn(),
    logout: vi.fn(),
    getStats: vi.fn(),
    getConfig: vi.fn(),
    reloadConfig: vi.fn(),
    getGuilds: vi.fn(),
    getInviteUrl: vi.fn(),
    getGuildConfig: vi.fn(),
    getBots: vi.fn(),
    startBot: vi.fn(),
    stopBot: vi.fn(),
    restartBot: vi.fn(),
    unregisterBot: vi.fn(),
    registerBot: vi.fn(),
    deployGuildCommands: vi.fn(),
    deployAllCommands: vi.fn(),
    getChannelHistory: vi.fn(),
    clearChannelHistory: vi.fn(),
    clearAllHistory: vi.fn(),
  },
  subscribeToEvents: vi.fn(() => vi.fn()),
}));

const mockSession: UserSession = {
  user: {
    id: "1",
    username: "admin",
    discriminator: "0",
    globalName: "Admin User",
    avatar: null,
  },
  role: "SUPER_ADMIN",
  guilds: [],
  expiresAt: Date.now() + 60_000,
};

const mockBot: BotRuntimeMetrics = {
  id: "chatBot",
  name: "Chat AI",
  botType: "chatBot",
  status: "ONLINE",
  clientId: "111",
  autoStart: true,
  gatewayPingMs: 35,
  uptimeSeconds: 180,
  joinedGuildsCount: 2,
  totalChannelsCount: 8,
  messageCount24h: 10,
  errorCount24h: 0,
  assignedGuildIds: ["g1"],
  tokenMasked: "tok...***",
};

const mockStats: DashboardStats = {
  totalBots: 1,
  onlineBots: 1,
  totalGuilds: 2,
  totalMessagesToday: 10,
  avgGatewayPingMs: 35,
  process: {
    rssBytes: 100 * 1024 * 1024,
    heapUsedBytes: 50 * 1024 * 1024,
    heapTotalBytes: 80 * 1024 * 1024,
    uptimeSeconds: 180,
    nodeVersion: "v22.0.0",
    platform: "darwin",
  },
  bots: [mockBot],
};

describe("App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getMe).mockResolvedValue({ ok: true, session: mockSession });
    vi.mocked(api.getStats).mockResolvedValue({ ok: true, stats: mockStats });
    vi.mocked(api.getConfig).mockResolvedValue({
      ok: true,
      config: { aiModelId: "gemini-4-hydrogen" },
      source: "directus",
      lastFetchedAt: 1_700_000_000_000,
      directusUrl: "http://localhost:8055",
    });
    vi.mocked(api.getGuilds).mockResolvedValue({
      ok: true,
      guilds: [],
      inviteUrl: "https://discord.com/invite",
    });
    vi.mocked(api.getInviteUrl).mockResolvedValue({
      ok: true,
      inviteUrl: "https://discord.com/invite",
    });
    vi.mocked(api.getBots).mockResolvedValue({ ok: true, bots: [mockBot] });
    vi.mocked(api.registerBot).mockResolvedValue({ ok: true, bot: mockBot });
    vi.mocked(api.getChannelHistory).mockResolvedValue({
      ok: true,
      history: [
        { author: "bot", content: "Hi!", timestamp: 1_700_000_000_000 },
      ],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("loads initial telemetry, subscribes to SSE, and renders dashboard stats", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("System Overview")).toBeTruthy();
    });

    expect(subscribeToEvents).toHaveBeenCalledTimes(1);
    expect(screen.getByText("1 / 1")).toBeTruthy();
    expect(screen.getByText("35ms")).toBeTruthy();
    expect(screen.getByText("50 MB")).toBeTruthy();
    expect(screen.getByText("Chat AI")).toBeTruthy();
  });

  it("submits BotRegistrationModal form and refreshes bots", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("System Overview")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Register Bot" }));
    expect(screen.getByText("Register Bot Instance")).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText("e.g. chatBot-secondary"), {
      target: { value: "bot-2" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. Chat AI 2"), {
      target: { value: "Second Bot" },
    });
    fireEvent.change(screen.getByPlaceholderText("18-19 digit Snowflake ID"), {
      target: { value: "999888777" },
    });
    fireEvent.change(
      screen.getByPlaceholderText(
        "Paste bot token from Discord Developer Portal",
      ),
      { target: { value: "secret-token" } },
    );

    const modalSubmit = screen
      .getAllByRole("button", { name: "Register Bot" })
      .find((btn) => btn.getAttribute("type") === "submit");
    expect(modalSubmit).toBeTruthy();
    if (modalSubmit) {
      fireEvent.click(modalSubmit);
    }

    await waitFor(() => {
      expect(api.registerBot).toHaveBeenCalledWith({
        id: "bot-2",
        name: "Second Bot",
        botType: "chatBot",
        clientId: "999888777",
        token: "secret-token",
        autoStart: true,
      });
    });
  });

  it("switches between tabs and submits MemoryInspector search form", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("System Overview")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Config Editor" }));
    expect(screen.getByText("Configuration Management")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Memory Inspector" }));
    expect(screen.getByText("Conversation Memory Inspector")).toBeTruthy();

    fireEvent.change(
      screen.getByPlaceholderText(/Enter Discord Channel Snowflake ID/i),
      { target: { value: "123456" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Inspect Turns" }));

    await waitFor(() => {
      expect(api.getChannelHistory).toHaveBeenCalledWith("chatBot", "123456");
    });
    expect(screen.getByText("Hi!")).toBeTruthy();
  });
});
