import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type { ResolvedServerAdminConfig } from "../../config/types";
import type {
  PendingAdminAction,
  ServerAdminCheckResult,
  ServerAdminDenialCode,
} from "./types";

/**
 * Minimal structural views of discord.js objects. `GuildMember` and `Guild`
 * satisfy these, and tests can pass plain objects.
 */
export interface AdminPermissionsLike {
  has(permission: bigint): boolean;
}

export interface AdminMemberLike {
  id: string;
  roles: {
    cache: { has(roleId: string): boolean };
    highest: { position: number };
  };
  permissions: AdminPermissionsLike;
}

export interface AdminGuildLike {
  id: string;
  ownerId: string;
}

/** Which configured rule made a member an authorized operator. */
export type OperatorRule =
  | "allowed_user"
  | "allowed_role"
  | "guild_owner"
  | "discord_administrator";

const OK: ServerAdminCheckResult = { ok: true };

function deny(
  code: ServerAdminDenialCode,
  message: string,
): ServerAdminCheckResult {
  return { ok: false, code, message };
}

function isGuildOwner(member: AdminMemberLike, guild: AdminGuildLike): boolean {
  return member.id === guild.ownerId;
}

function hasAllowedRole(
  member: AdminMemberLike,
  allowedRoleIds: readonly string[],
): boolean {
  return allowedRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

/**
 * Returns the first configured rule that authorizes `member`, or `null`.
 * Rules are checked in order: user allowlist, role allowlist, guild owner,
 * Discord Administrator. Returns `null` whenever server admin is disabled.
 */
export function resolveOperatorRule(
  member: AdminMemberLike,
  guild: AdminGuildLike,
  config: ResolvedServerAdminConfig,
): OperatorRule | null {
  if (!config.enabled) {
    return null;
  }
  if (config.allowedUserIds.includes(member.id)) {
    return "allowed_user";
  }
  if (hasAllowedRole(member, config.allowedRoleIds)) {
    return "allowed_role";
  }
  if (config.allowGuildOwner && isGuildOwner(member, guild)) {
    return "guild_owner";
  }
  if (
    config.allowDiscordAdministrators &&
    member.permissions.has(PermissionFlagsBits.Administrator)
  ) {
    return "discord_administrator";
  }
  return null;
}

/**
 * Checks whether `member` may order server admin actions in `guild`.
 * Fails closed when server admin is disabled or no rule matches.
 */
export function isAuthorizedOperator(
  member: AdminMemberLike,
  guild: AdminGuildLike,
  config: ResolvedServerAdminConfig,
): ServerAdminCheckResult {
  if (!config.enabled) {
    return deny(
      "server_admin_disabled",
      "Server administration is not enabled in this server.",
    );
  }
  if (resolveOperatorRule(member, guild, config) === null) {
    return deny(
      "not_authorized",
      "You are not an authorized server admin operator for this bot.",
    );
  }
  return OK;
}

function checkTargetIdentity(
  caller: AdminMemberLike,
  target: AdminMemberLike,
  botMember: AdminMemberLike,
  guild: AdminGuildLike,
  punitive: boolean,
): ServerAdminCheckResult {
  if (isGuildOwner(target, guild)) {
    return deny(
      "target_is_guild_owner",
      "The server owner cannot be targeted by admin actions.",
    );
  }
  if (punitive && target.id === caller.id) {
    return deny(
      "target_is_self",
      "You cannot target yourself with this action.",
    );
  }
  if (punitive && target.id === botMember.id) {
    return deny("target_is_bot", "The bot cannot target itself.");
  }
  return OK;
}

/**
 * Anti-escalation guard for actions on a member.
 * Refuses the guild owner as a target and, for punitive actions, self or bot
 * targets. The target's highest role must sit strictly below the bot's
 * highest role, and strictly below the caller's unless the caller owns the guild.
 */
export function checkTargetMemberCeiling(
  caller: AdminMemberLike,
  target: AdminMemberLike,
  botMember: AdminMemberLike,
  guild: AdminGuildLike,
  options: { punitive?: boolean } = {},
): ServerAdminCheckResult {
  const { punitive = true } = options;
  const identity = checkTargetIdentity(
    caller,
    target,
    botMember,
    guild,
    punitive,
  );
  if (!identity.ok) {
    return identity;
  }
  const targetPosition = target.roles.highest.position;
  if (targetPosition >= botMember.roles.highest.position) {
    return deny(
      "target_above_bot",
      "The target's highest role is at or above the bot's highest role.",
    );
  }
  if (
    !isGuildOwner(caller, guild) &&
    targetPosition >= caller.roles.highest.position
  ) {
    return deny(
      "target_above_caller",
      "The target's highest role is at or above your highest role.",
    );
  }
  return OK;
}

/**
 * Anti-escalation guard for a role the caller wants to create, edit, assign, or revoke.
 * The role must sit strictly below the bot's highest role, and below the
 * caller's highest role unless the caller owns the guild.
 */
export function checkTargetRoleCeiling(
  caller: AdminMemberLike,
  rolePosition: number,
  botMember: AdminMemberLike,
  guild: AdminGuildLike,
): ServerAdminCheckResult {
  if (rolePosition >= botMember.roles.highest.position) {
    return deny(
      "target_above_bot",
      "That role is at or above the bot's highest role.",
    );
  }
  if (
    !isGuildOwner(caller, guild) &&
    rolePosition >= caller.roles.highest.position
  ) {
    return deny(
      "target_above_caller",
      "That role is at or above your highest role.",
    );
  }
  return OK;
}

function listMissingPermissions(
  holder: AdminPermissionsLike,
  requested: bigint,
): string[] {
  return new PermissionsBitField(requested)
    .toArray()
    .filter((name) => !holder.has(PermissionFlagsBits[name]));
}

/**
 * Permission bit ceiling for role edits and channel overwrites.
 * A non-owner caller cannot grant a permission they do not hold, and nobody
 * can grant a permission the bot lacks.
 */
export function checkPermissionBitCeiling(
  caller: AdminMemberLike,
  requested: bigint,
  botMember: AdminMemberLike,
  guild: AdminGuildLike,
): ServerAdminCheckResult {
  const botMissing = listMissingPermissions(botMember.permissions, requested);
  if (botMissing.length > 0) {
    return deny(
      "permission_above_bot",
      `The bot cannot grant permissions it lacks: ${botMissing.join(", ")}.`,
    );
  }
  if (isGuildOwner(caller, guild)) {
    return OK;
  }
  const callerMissing = listMissingPermissions(caller.permissions, requested);
  if (callerMissing.length > 0) {
    return deny(
      "permission_above_caller",
      `You cannot grant permissions you do not hold: ${callerMissing.join(", ")}.`,
    );
  }
  return OK;
}

/** Refuses any edit, deletion, assignment, or lockout of a protected role. */
export function checkProtectedRole(
  roleId: string,
  config: ResolvedServerAdminConfig,
): ServerAdminCheckResult {
  if (config.protectedRoleIds.includes(roleId)) {
    return deny(
      "protected_role",
      "That role is protected from admin actions in this server.",
    );
  }
  return OK;
}

/** Refuses any edit, deletion, or permission lockout of a protected channel. */
export function checkProtectedChannel(
  channelId: string,
  config: ResolvedServerAdminConfig,
): ServerAdminCheckResult {
  if (config.protectedChannelIds.includes(channelId)) {
    return deny(
      "protected_channel",
      "That channel is protected from admin actions in this server.",
    );
  }
  return OK;
}

/**
 * Decides whether `clicker` may press Confirm on `action`.
 * The clicker must be an authorized operator right now (live roles). By
 * default only the requester may confirm; with
 * `confirmation.allowOtherAuthorizedModToConfirm` any authorized operator may.
 * Executors must still re-run the target ceiling checks with the confirming
 * member as the caller.
 */
export function canConfirm(
  clicker: AdminMemberLike,
  action: Pick<PendingAdminAction, "guildId" | "requestedByUserId">,
  config: ResolvedServerAdminConfig,
  guild: AdminGuildLike,
): ServerAdminCheckResult {
  if (action.guildId !== guild.id) {
    return deny("guild_mismatch", "This action belongs to a different server.");
  }
  const authorized = isAuthorizedOperator(clicker, guild, config);
  if (!authorized.ok) {
    return authorized;
  }
  if (clicker.id === action.requestedByUserId) {
    return OK;
  }
  if (config.confirmation.allowOtherAuthorizedModToConfirm) {
    return OK;
  }
  return deny(
    "not_requester",
    "Only the moderator who requested this action can confirm it.",
  );
}

/**
 * Decides whether `clicker` may press Cancel on `action`.
 * The requester can always cancel their own action. Other members follow the
 * same rule as `canConfirm`.
 */
export function canCancel(
  clicker: AdminMemberLike,
  action: Pick<PendingAdminAction, "guildId" | "requestedByUserId">,
  config: ResolvedServerAdminConfig,
  guild: AdminGuildLike,
): ServerAdminCheckResult {
  if (action.guildId === guild.id && clicker.id === action.requestedByUserId) {
    return OK;
  }
  return canConfirm(clicker, action, config, guild);
}
