import { PermissionFlagsBits } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canCancel,
  canConfirm,
  checkPermissionBitCeiling,
  checkProtectedChannel,
  checkProtectedRole,
  checkTargetMemberCeiling,
  checkTargetRoleCeiling,
  isAuthorizedOperator,
  resolveOperatorRule,
} from "../authorization";
import {
  fakeGuild,
  fakeMember,
  GUILD_ID,
  OWNER_ID,
  resolvedConfig,
} from "./fixtures";

const guild = fakeGuild(null);
const bot = fakeMember({
  id: "bot",
  highestPosition: 10,
  permissions: [
    PermissionFlagsBits.ModerateMembers,
    PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageMessages,
    PermissionFlagsBits.KickMembers,
  ],
});

describe("isAuthorizedOperator", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("denies everyone when server admin is disabled, even allowlisted users and the owner", () => {
    const config = resolvedConfig({ allowedUserIds: ["u1"] });
    const result = isAuthorizedOperator(
      fakeMember({ id: "u1" }),
      guild,
      config,
    );
    expect(result).toMatchObject({ ok: false, code: "server_admin_disabled" });
    expect(
      isAuthorizedOperator(fakeMember({ id: OWNER_ID }), guild, config).ok,
    ).toBe(false);
  });

  it("denies everyone when the env kill switch is active", () => {
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    const config = resolvedConfig({ enabled: true, allowedUserIds: ["u1"] });
    expect(
      isAuthorizedOperator(fakeMember({ id: "u1" }), guild, config),
    ).toMatchObject({ ok: false, code: "server_admin_disabled" });
  });

  it("allows a user on the user allowlist", () => {
    const config = resolvedConfig({ enabled: true, allowedUserIds: ["u1"] });
    expect(
      isAuthorizedOperator(fakeMember({ id: "u1" }), guild, config),
    ).toEqual({ ok: true });
    expect(resolveOperatorRule(fakeMember({ id: "u1" }), guild, config)).toBe(
      "allowed_user",
    );
  });

  it("allows a member holding an allowlisted role", () => {
    const config = resolvedConfig({ enabled: true, allowedRoleIds: ["mods"] });
    const member = fakeMember({ id: "u2", roleIds: ["other", "mods"] });
    expect(isAuthorizedOperator(member, guild, config)).toEqual({ ok: true });
    expect(resolveOperatorRule(member, guild, config)).toBe("allowed_role");
  });

  it("allows the guild owner by default and denies when allowGuildOwner is false", () => {
    const owner = fakeMember({ id: OWNER_ID });
    expect(
      isAuthorizedOperator(owner, guild, resolvedConfig({ enabled: true })),
    ).toEqual({ ok: true });
    expect(
      isAuthorizedOperator(
        owner,
        guild,
        resolvedConfig({ enabled: true, allowGuildOwner: false }),
      ),
    ).toMatchObject({ ok: false, code: "not_authorized" });
  });

  it("denies Discord Administrators by default and allows them when opted in", () => {
    const admin = fakeMember({
      id: "admin",
      permissions: [PermissionFlagsBits.Administrator],
    });
    expect(
      isAuthorizedOperator(admin, guild, resolvedConfig({ enabled: true })),
    ).toMatchObject({ ok: false, code: "not_authorized" });
    const optedIn = resolvedConfig({
      enabled: true,
      allowDiscordAdministrators: true,
    });
    expect(isAuthorizedOperator(admin, guild, optedIn)).toEqual({ ok: true });
    expect(resolveOperatorRule(admin, guild, optedIn)).toBe(
      "discord_administrator",
    );
  });

  it("denies an ordinary member with no matching rule", () => {
    const config = resolvedConfig({
      enabled: true,
      allowedUserIds: ["u1"],
      allowedRoleIds: ["mods"],
    });
    const member = fakeMember({
      id: "random",
      roleIds: ["members"],
      permissions: [PermissionFlagsBits.ManageMessages],
    });
    expect(isAuthorizedOperator(member, guild, config)).toMatchObject({
      ok: false,
      code: "not_authorized",
    });
  });
});

describe("checkTargetMemberCeiling", () => {
  const caller = fakeMember({ id: "mod", highestPosition: 8 });

  it("allows a target strictly below both the bot and the caller", () => {
    const target = fakeMember({ id: "t", highestPosition: 5 });
    expect(checkTargetMemberCeiling(caller, target, bot, guild)).toEqual({
      ok: true,
    });
  });

  it("refuses a target at the caller's highest role position", () => {
    const target = fakeMember({ id: "t", highestPosition: 8 });
    expect(checkTargetMemberCeiling(caller, target, bot, guild)).toMatchObject({
      ok: false,
      code: "target_above_caller",
    });
  });

  it("refuses a target above the caller but below the bot", () => {
    const target = fakeMember({ id: "t", highestPosition: 9 });
    expect(checkTargetMemberCeiling(caller, target, bot, guild)).toMatchObject({
      ok: false,
      code: "target_above_caller",
    });
  });

  it("refuses a target at the bot's highest role position, even for the owner", () => {
    const target = fakeMember({ id: "t", highestPosition: 10 });
    const owner = fakeMember({ id: OWNER_ID, highestPosition: 20 });
    expect(checkTargetMemberCeiling(caller, target, bot, guild)).toMatchObject({
      ok: false,
      code: "target_above_bot",
    });
    expect(checkTargetMemberCeiling(owner, target, bot, guild)).toMatchObject({
      ok: false,
      code: "target_above_bot",
    });
  });

  it("lets the guild owner bypass the caller ceiling", () => {
    const owner = fakeMember({ id: OWNER_ID, highestPosition: 0 });
    const target = fakeMember({ id: "t", highestPosition: 7 });
    expect(checkTargetMemberCeiling(owner, target, bot, guild)).toEqual({
      ok: true,
    });
  });

  it("refuses the guild owner as a target", () => {
    const target = fakeMember({ id: OWNER_ID, highestPosition: 0 });
    expect(checkTargetMemberCeiling(caller, target, bot, guild)).toMatchObject({
      ok: false,
      code: "target_is_guild_owner",
    });
  });

  it("refuses self-targeting and bot-targeting for punitive actions", () => {
    const self = fakeMember({ id: "mod", highestPosition: 8 });
    expect(checkTargetMemberCeiling(caller, self, bot, guild)).toMatchObject({
      ok: false,
      code: "target_is_self",
    });
    expect(checkTargetMemberCeiling(caller, bot, bot, guild)).toMatchObject({
      ok: false,
      code: "target_is_bot",
    });
  });

  it("skips the self-target check for non-punitive actions but keeps the role ceiling", () => {
    const owner = fakeMember({ id: OWNER_ID, highestPosition: 20 });
    const lowCaller = fakeMember({ id: "mod", highestPosition: 3 });
    const lowTarget = fakeMember({ id: "mod", highestPosition: 2 });
    // Role position equal to own highest: the caller ceiling still applies.
    expect(
      checkTargetMemberCeiling(lowCaller, lowCaller, bot, guild, {
        punitive: false,
      }),
    ).toMatchObject({ ok: false, code: "target_above_caller" });
    // Same id but a lower snapshot position passes once the identity check is skipped.
    expect(
      checkTargetMemberCeiling(lowCaller, lowTarget, bot, guild, {
        punitive: false,
      }),
    ).toEqual({ ok: true });
    expect(
      checkTargetMemberCeiling(owner, owner, bot, guild, { punitive: false }),
    ).toMatchObject({ ok: false, code: "target_is_guild_owner" });
  });
});

describe("checkTargetRoleCeiling", () => {
  const caller = fakeMember({ id: "mod", highestPosition: 8 });

  it("allows roles strictly below both ceilings and refuses roles at either", () => {
    expect(checkTargetRoleCeiling(caller, 7, bot, guild)).toEqual({ ok: true });
    expect(checkTargetRoleCeiling(caller, 8, bot, guild)).toMatchObject({
      code: "target_above_caller",
    });
    expect(checkTargetRoleCeiling(caller, 10, bot, guild)).toMatchObject({
      code: "target_above_bot",
    });
  });

  it("lets the owner manage roles above their own position but not above the bot", () => {
    const owner = fakeMember({ id: OWNER_ID, highestPosition: 0 });
    expect(checkTargetRoleCeiling(owner, 9, bot, guild)).toEqual({ ok: true });
    expect(checkTargetRoleCeiling(owner, 10, bot, guild).ok).toBe(false);
  });
});

describe("checkPermissionBitCeiling", () => {
  const caller = fakeMember({
    id: "mod",
    permissions: [PermissionFlagsBits.ManageMessages],
  });

  it("allows granting bits both the caller and the bot hold", () => {
    expect(
      checkPermissionBitCeiling(
        caller,
        PermissionFlagsBits.ManageMessages,
        bot,
        guild,
      ),
    ).toEqual({ ok: true });
  });

  it("refuses bits the caller lacks and names them", () => {
    const result = checkPermissionBitCeiling(
      caller,
      PermissionFlagsBits.ManageMessages | PermissionFlagsBits.KickMembers,
      bot,
      guild,
    );
    expect(result).toMatchObject({
      ok: false,
      code: "permission_above_caller",
    });
    expect(result.ok === false && result.message).toContain("KickMembers");
  });

  it("refuses bits the bot lacks, even for the owner", () => {
    const owner = fakeMember({ id: OWNER_ID });
    expect(
      checkPermissionBitCeiling(
        owner,
        PermissionFlagsBits.BanMembers,
        bot,
        guild,
      ),
    ).toMatchObject({ ok: false, code: "permission_above_bot" });
  });

  it("lets the owner grant bits they do not personally hold when the bot has them", () => {
    const owner = fakeMember({ id: OWNER_ID });
    expect(
      checkPermissionBitCeiling(
        owner,
        PermissionFlagsBits.KickMembers,
        bot,
        guild,
      ),
    ).toEqual({ ok: true });
  });

  it("allows an empty permission set", () => {
    expect(checkPermissionBitCeiling(caller, 0n, bot, guild)).toEqual({
      ok: true,
    });
  });
});

describe("protected resource checks", () => {
  const config = resolvedConfig({
    enabled: true,
    protectedRoleIds: ["staff"],
    protectedChannelIds: ["rules"],
  });

  it("refuses protected roles and channels and allows others", () => {
    expect(checkProtectedRole("staff", config)).toMatchObject({
      ok: false,
      code: "protected_role",
    });
    expect(checkProtectedRole("members", config)).toEqual({ ok: true });
    expect(checkProtectedChannel("rules", config)).toMatchObject({
      ok: false,
      code: "protected_channel",
    });
    expect(checkProtectedChannel("general", config)).toEqual({ ok: true });
  });
});

describe("canConfirm and canCancel", () => {
  const action = { guildId: GUILD_ID, requestedByUserId: "requester" };
  const requester = fakeMember({ id: "requester", roleIds: ["mods"] });
  const otherMod = fakeMember({ id: "other", roleIds: ["mods"] });
  const outsider = fakeMember({ id: "outsider" });
  const defaults = resolvedConfig({ enabled: true, allowedRoleIds: ["mods"] });
  const optIn = resolvedConfig({
    enabled: true,
    allowedRoleIds: ["mods"],
    confirmation: { allowOtherAuthorizedModToConfirm: true },
  });

  it("lets the requester confirm by default", () => {
    expect(canConfirm(requester, action, defaults, guild)).toEqual({
      ok: true,
    });
  });

  it("refuses other authorized operators by default", () => {
    expect(canConfirm(otherMod, action, defaults, guild)).toMatchObject({
      ok: false,
      code: "not_requester",
    });
  });

  it("lets other authorized operators confirm when opted in", () => {
    expect(canConfirm(otherMod, action, optIn, guild)).toEqual({ ok: true });
  });

  it("refuses unauthorized clickers even when opted in", () => {
    expect(canConfirm(outsider, action, optIn, guild)).toMatchObject({
      ok: false,
      code: "not_authorized",
    });
  });

  it("refuses the requester after they lose their authorizing role", () => {
    const demoted = fakeMember({ id: "requester" });
    expect(canConfirm(demoted, action, defaults, guild)).toMatchObject({
      ok: false,
      code: "not_authorized",
    });
  });

  it("refuses everyone once server admin is disabled", () => {
    const disabled = resolvedConfig({
      enabled: false,
      allowedRoleIds: ["mods"],
    });
    expect(canConfirm(requester, action, disabled, guild)).toMatchObject({
      ok: false,
      code: "server_admin_disabled",
    });
  });

  it("refuses actions from another guild", () => {
    const foreignGuild = fakeGuild(null, { id: "guild-2" });
    expect(canConfirm(requester, action, defaults, foreignGuild)).toMatchObject(
      { ok: false, code: "guild_mismatch" },
    );
  });

  it("lets the requester cancel even after losing authorization", () => {
    const demoted = fakeMember({ id: "requester" });
    expect(canCancel(demoted, action, defaults, guild)).toEqual({ ok: true });
  });

  it("applies the confirm rule to cancel clicks from other members", () => {
    expect(canCancel(otherMod, action, defaults, guild).ok).toBe(false);
    expect(canCancel(otherMod, action, optIn, guild).ok).toBe(true);
    expect(canCancel(outsider, action, optIn, guild).ok).toBe(false);
  });
});
