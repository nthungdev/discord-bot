import { ChannelType, type Client, Collection, MessageType } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { Config, ConfigParameter } from "../../../../config";
import { DiscordCommand } from "../../../constants";
import {
  countCheckInsInChannel,
  formatCheckInLeaderboard,
  getCurrentMonthStart,
  getPreviousMonthEnd,
  getPreviousMonthStart,
} from ".././checkIn";

describe("checkIn utilities", () => {
  it("should calculate correct date boundaries", () => {
    const prevStart = getPreviousMonthStart();
    const prevEnd = getPreviousMonthEnd();
    const currentStart = getCurrentMonthStart();

    expect(prevStart).toBeInstanceOf(Date);
    expect(prevEnd).toBeInstanceOf(Date);
    expect(currentStart).toBeInstanceOf(Date);
    expect(currentStart.getDate()).toBe(1);
    expect(prevStart.getDate()).toBe(1);
  });

  it("should format empty leaderboard as empty string", () => {
    const result = formatCheckInLeaderboard(new Date(), new Date(), []);
    expect(result).toBe("");
  });

  it("should format populated leaderboard", () => {
    vi.spyOn(Config.prototype, "getConfigValue").mockImplementation((param) => {
      if (param === ConfigParameter.checkInLeaderboard) {
        return "Báo cáo: {longestStreakUser} {totalCheckIns} {streaks} {counts}";
      }
      return "" as never;
    });

    const sampleLeaderboard = [
      [
        "123456",
        {
          count: 5,
          messages: ["did exercise"],
          longestStreak: 3,
          lastCheckIn: new Date(),
          currentStreak: 2,
          username: "alice",
        },
      ],
    ] as Parameters<typeof formatCheckInLeaderboard>[2];

    const result = formatCheckInLeaderboard(
      new Date(2026, 7, 1),
      new Date(2026, 7, 31),
      sampleLeaderboard,
    );

    expect(result).toContain("<@123456>");
    expect(result).toContain("5");
  });

  it("should terminate cleanly when channel history ends before start date", async () => {
    const now = new Date();
    const start = new Date(now.getTime() - 30 * 86400_000);
    const end = new Date(now.getTime() + 1000);
    const msg = {
      id: "m-1",
      type: MessageType.ChatInputCommand,
      interaction: {
        commandName: DiscordCommand.CheckIn,
        user: { id: "u-1", username: "alice" },
      },
      createdAt: now,
      cleanContent: "checked in",
    };

    let fetchCount = 0;
    const mockClient = {
      channels: {
        cache: new Map([
          [
            "ch-1",
            {
              type: ChannelType.GuildText,
              messages: {
                fetch: vi.fn(async (opts: { limit: number }) => {
                  fetchCount += 1;
                  if (opts.limit === 1) {
                    return new Collection([["m-1", msg]]);
                  }
                  return new Collection();
                }),
              },
            },
          ],
        ]),
      },
    } as unknown as Client<true>;

    const leaderboard = await countCheckInsInChannel(
      mockClient,
      "ch-1",
      start,
      end,
    );

    expect(fetchCount).toBe(2);
    expect(leaderboard).toHaveLength(1);
    expect(leaderboard[0][0]).toBe("u-1");
    expect(leaderboard[0][1].count).toBe(1);
  });
});
