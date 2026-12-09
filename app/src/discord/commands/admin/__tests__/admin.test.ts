import { MessageFlags } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolvedConfig } from "../../../../services/server-admin/__tests__/fixtures";
import {
  type ServerAdminService,
  setServerAdminService,
} from "../../../../services/server-admin/service";
import { data, execute } from "../admin";

const GUILD_ID = "guild-1";

function fakeGuild() {
  return {
    id: GUILD_ID,
    ownerId: "owner",
    name: "Test Guild",
    members: { me: null },
  };
}

function fakeRequester() {
  return {
    id: "mod",
    displayName: "Mod",
    user: { tag: "mod#0001" },
    roles: {
      cache: { has: () => true },
      highest: { name: "Mod", position: 5 },
    },
    permissions: { has: () => false },
  };
}

function fakeInteraction(subcommand: string, inGuild = true) {
  const options = {
    getSubcommand: vi.fn(() => subcommand),
    getUser: vi.fn(() => ({ id: "target" })),
    getInteger: vi.fn(() => 15),
    getString: vi.fn(() => "spam"),
  };
  return {
    inCachedGuild: vi.fn(() => inGuild),
    guild: fakeGuild(),
    member: fakeRequester(),
    channelId: "channel-1",
    options,
    reply: vi.fn(async () => undefined),
    fetchReply: vi.fn(async () => ({ id: "card-message" })),
  };
}

type FakeInteraction = ReturnType<typeof fakeInteraction>;

const pendingCard = { embeds: ["embed"], components: ["row"] };

function fakeService(enabled = true) {
  return {
    resolveConfig: vi.fn(() =>
      resolvedConfig({
        enabled,
        allowedRoleIds: ["mod-role"],
        scopes: { memberModeration: true },
      }),
    ),
    proposeMemberTimeout: vi.fn(async () => ({
      status: "pending_confirmation" as const,
      action: { id: "action-1" },
      card: pendingCard,
    })),
    attachCardMessage: vi.fn(() => true),
  };
}

let service: ReturnType<typeof fakeService>;

async function run(interaction: FakeInteraction): Promise<void> {
  await execute(interaction as unknown as Parameters<typeof execute>[0]);
}

beforeEach(() => {
  service = fakeService();
  setServerAdminService(service as unknown as ServerAdminService);
});

afterEach(() => {
  setServerAdminService(null);
});

describe("/admin command definition", () => {
  it("defines timeout, untimeout, and capabilities without default permissions", () => {
    const json = data.toJSON();
    expect(json.name).toBe("admin");
    expect(json.default_member_permissions).toBeUndefined();
    expect(json.options?.map((option) => option.name)).toEqual([
      "timeout",
      "untimeout",
      "capabilities",
    ]);
  });
});

describe("/admin execute", () => {
  it("routes timeout to the service, posts a public card, and attaches it", async () => {
    const interaction = fakeInteraction("timeout");
    await run(interaction);

    expect(service.proposeMemberTimeout).toHaveBeenCalledWith(
      expect.objectContaining({
        guild: interaction.guild,
        channelId: "channel-1",
        requester: interaction.member,
        targetUserId: "target",
        durationMinutes: 15,
        reason: "spam",
        source: "slash",
      }),
    );
    expect(interaction.reply).toHaveBeenCalledWith(pendingCard);
    expect(service.attachCardMessage).toHaveBeenCalledWith(
      "action-1",
      "card-message",
    );
  });

  it("routes untimeout with a null duration", async () => {
    const interaction = fakeInteraction("untimeout");
    await run(interaction);
    expect(service.proposeMemberTimeout).toHaveBeenCalledWith(
      expect.objectContaining({ durationMinutes: null, source: "slash" }),
    );
  });

  it("replies ephemerally with the denial and posts no card", async () => {
    service.proposeMemberTimeout.mockResolvedValueOnce({
      status: "denied",
      code: "not_authorized",
      message: "You are not an authorized server admin operator.",
    } as never);
    const interaction = fakeInteraction("timeout");
    await run(interaction);

    expect(interaction.reply).toHaveBeenCalledWith({
      content: "You are not an authorized server admin operator.",
      flags: MessageFlags.Ephemeral,
    });
    expect(interaction.fetchReply).not.toHaveBeenCalled();
    expect(service.attachCardMessage).not.toHaveBeenCalled();
  });

  it("shows the power snapshot ephemerally for capabilities", async () => {
    const interaction = fakeInteraction("capabilities");
    await run(interaction);

    const [payload] = interaction.reply.mock.calls[0] as unknown as [
      { content: string; flags: number },
    ];
    expect(payload.flags).toBe(MessageFlags.Ephemeral);
    expect(payload.content).toContain("--- Server Authority Context ---");
    expect(payload.content).toContain("Authorized Operator: true");
    expect(service.proposeMemberTimeout).not.toHaveBeenCalled();
  });

  it("refuses when server admin is disabled or unavailable", async () => {
    setServerAdminService(fakeService(false) as unknown as ServerAdminService);
    const disabled = fakeInteraction("timeout");
    await run(disabled);
    expect(disabled.reply).toHaveBeenCalledWith({
      content: "Server admin is not enabled on this server.",
      flags: MessageFlags.Ephemeral,
    });

    setServerAdminService(null);
    const missing = fakeInteraction("timeout");
    await run(missing);
    expect(missing.reply).toHaveBeenCalledWith({
      content: "Server admin is not enabled on this server.",
      flags: MessageFlags.Ephemeral,
    });
  });

  it("refuses outside a cached guild", async () => {
    const interaction = fakeInteraction("timeout", false);
    await run(interaction);
    expect(interaction.reply).toHaveBeenCalledWith({
      content: "This command can only be used within a server.",
      flags: MessageFlags.Ephemeral,
    });
    expect(service.proposeMemberTimeout).not.toHaveBeenCalled();
  });
});
