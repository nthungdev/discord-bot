import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ActivityLogEvent } from "../../types";
import { LiveEventStream } from "../LiveEventStream";

describe("LiveEventStream", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders empty placeholder when no events exist", () => {
    render(<LiveEventStream events={[]} />);
    expect(screen.getByText(/Waiting for incoming bot actions/i)).toBeTruthy();
  });

  it("renders error, moderation, status, and message events with distinct styling", () => {
    const events: ActivityLogEvent[] = [
      {
        id: "1",
        timestamp: 1_700_000_000_000,
        type: "error",
        botId: "chatBot",
        summary: "Gateway disconnected",
      },
      {
        id: "2",
        timestamp: 1_700_000_001_000,
        type: "moderation_action",
        botId: "policeBot",
        summary: "Filtered message",
      },
      {
        id: "3",
        timestamp: 1_700_000_002_000,
        type: "bot_status_changed",
        botId: "chatBot",
        summary: "Bot online",
      },
      {
        id: "4",
        timestamp: 1_700_000_003_000,
        type: "message_received",
        botId: "chatBot",
        summary: "User pinged bot",
      },
    ];

    render(<LiveEventStream events={events} />);

    expect(screen.getByText("Gateway disconnected")).toBeTruthy();
    expect(screen.getByText("Filtered message")).toBeTruthy();
    expect(screen.getByText("Bot online")).toBeTruthy();
    expect(screen.getByText("User pinged bot")).toBeTruthy();

    const errorRow = screen
      .getByText("Gateway disconnected")
      .closest("div.p-2\\.5");
    expect(errorRow?.className).toContain("text-discord-red");

    const modRow = screen.getByText("Filtered message").closest("div.p-2\\.5");
    expect(modRow?.className).toContain("text-discord-yellow");

    const statusRow = screen.getByText("Bot online").closest("div.p-2\\.5");
    expect(statusRow?.className).toContain("bg-discord-blurple/10");
  });
});
