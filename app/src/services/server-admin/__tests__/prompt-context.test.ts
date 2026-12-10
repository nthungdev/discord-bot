import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotGuildConfig } from "../../../config/types";
import { SERVER_AUTHORITY_CONTEXT_HEADER } from "../power-snapshot";
import {
  buildRequesterAuthoritySnapshot,
  buildServerAdminPromptContext,
} from "../prompt-context";
import { fakeGuild, fakeMember, resolvedConfig } from "./fixtures";

function guildConfig(enabled: boolean): BotGuildConfig {
  return {
    replyChannelIds: [],
    ignoredChannelIds: [],
    respondToMentions: true,
    serverAdmin: { enabled, allowedUserIds: ["mod"] },
  };
}

const bot = fakeMember({ id: "bot", highestPosition: 5, highestName: "Bot" });

describe("buildServerAdminPromptContext", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the authority block when server admin is enabled", () => {
    const text = buildServerAdminPromptContext(
      fakeGuild(bot),
      guildConfig(true),
      fakeMember({ id: "mod", displayName: "Mod" }),
    );
    expect(text).toContain(SERVER_AUTHORITY_CONTEXT_HEADER);
    expect(text).toContain("Authorized Operator: true");
  });

  it("returns null when disabled, missing config, missing guild, or killed by env", () => {
    const member = fakeMember({ id: "mod" });
    expect(
      buildServerAdminPromptContext(fakeGuild(bot), guildConfig(false), member),
    ).toBeNull();
    expect(
      buildServerAdminPromptContext(fakeGuild(bot), undefined, member),
    ).toBeNull();
    expect(
      buildServerAdminPromptContext(null, guildConfig(true), member),
    ).toBeNull();
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    expect(
      buildServerAdminPromptContext(fakeGuild(bot), guildConfig(true), member),
    ).toBeNull();
  });
});

describe("buildRequesterAuthoritySnapshot", () => {
  it("never authorizes a requester without a live member", () => {
    const snapshot = buildRequesterAuthoritySnapshot(
      fakeGuild(bot),
      resolvedConfig({ enabled: true, allowedUserIds: ["mod"] }),
      null,
      { id: "mod", displayName: "Mod" },
    );
    expect(snapshot.requester).toMatchObject({
      id: "mod",
      displayName: "Mod",
      authorized: false,
    });
  });
});
