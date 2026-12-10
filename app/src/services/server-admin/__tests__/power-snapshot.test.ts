import { type Guild, type GuildMember, PermissionFlagsBits } from "discord.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  buildServerAuthorityContext,
  buildServerAuthoritySnapshot,
  type SnapshotGuildLike,
  type SnapshotMemberLike,
} from "../power-snapshot";
import { fakeGuild, fakeMember, resolvedConfig } from "./fixtures";

const bot = fakeMember({
  id: "bot",
  highestName: "ModBot",
  highestPosition: 14,
  permissions: [
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels,
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.ManageMessages,
  ],
});

const requester = fakeMember({
  id: "987654321",
  displayName: "hung",
  roleIds: ["mods"],
  highestPosition: 18,
});

const config = resolvedConfig({
  enabled: true,
  allowedRoleIds: ["mods"],
  protectedChannelIds: ["c1", "c2"],
  protectedRoleIds: ["r1", "r2", "r3"],
  scopes: {
    memberModeration: true,
    messageModeration: true,
    voiceModeration: true,
    roleManagement: true,
  },
});

describe("power snapshot", () => {
  it("accepts discord.js Guild and GuildMember objects", () => {
    expectTypeOf<Guild>().toExtend<SnapshotGuildLike>();
    expectTypeOf<GuildMember>().toExtend<SnapshotMemberLike>();
  });

  it("renders the Server Authority Context block in the design format", () => {
    const guild = fakeGuild(bot, { id: "123456789" });
    const { text } = buildServerAuthorityContext(guild, config, requester);
    expect(text).toBe(
      [
        "--- Server Authority Context ---",
        "Guild: Bluegon Land (ID: 123456789)",
        "Bot Highest Role: @ModBot (position 14)",
        "Bot Granted Permissions: ManageRoles, ManageChannels, ModerateMembers, KickMembers, BanMembers, ManageMessages",
        "Missing Notable Permissions: Administrator, ManageGuild, ManageThreads, ManageNicknames, MuteMembers, DeafenMembers, MoveMembers, ManageEvents, ManageGuildExpressions, ManageWebhooks, ViewAuditLog",
        "Enabled Admin Scopes: memberModeration, voiceModeration, messageModeration, roleManagement",
        "Disabled Admin Scopes: channelManagement, serverSettings, automodAndEvents, destructiveActions",
        "Protected Channels Count: 2 | Protected Roles Count: 3",
        "Current Requester: @hung (ID: 987654321) | Authorized Operator: true | Requester Highest Role Position: 18",
        "--- End Server Authority Context ---",
      ].join("\n"),
    );
  });

  it("marks unauthorized requesters", () => {
    const guild = fakeGuild(bot);
    const chatter = fakeMember({ id: "chatter", highestPosition: 1 });
    const snapshot = buildServerAuthoritySnapshot(guild, config, chatter);
    expect(snapshot.requester).toEqual({
      id: "chatter",
      displayName: "chatter",
      authorized: false,
      highestRolePosition: 1,
    });
  });

  it("lists every scope as disabled when server admin is off", () => {
    const off = resolvedConfig({
      enabled: false,
      scopes: { memberModeration: true },
    });
    const snapshot = buildServerAuthoritySnapshot(
      fakeGuild(bot),
      off,
      requester,
    );
    expect(snapshot.enabledScopes).toEqual([]);
    expect(snapshot.disabledScopes).toHaveLength(8);
    expect(snapshot.requester.authorized).toBe(false);
  });

  it("reports Administrator bots as holding every notable permission", () => {
    const adminBot = fakeMember({
      id: "bot",
      highestName: "Boss",
      highestPosition: 30,
      permissions: [PermissionFlagsBits.Administrator],
    });
    const snapshot = buildServerAuthoritySnapshot(
      fakeGuild(adminBot),
      config,
      requester,
    );
    expect(snapshot.bot?.missingPermissions).toEqual([]);
    expect(snapshot.bot?.grantedPermissions).toContain("Administrator");
  });

  it("degrades gracefully when the bot member is not cached", () => {
    const { snapshot, text } = buildServerAuthorityContext(
      fakeGuild(null),
      config,
      requester,
    );
    expect(snapshot.bot).toBeNull();
    expect(text).toContain("Bot Highest Role: unknown (bot member not cached)");
    expect(text).toContain("Missing Notable Permissions: unknown");
  });
});
