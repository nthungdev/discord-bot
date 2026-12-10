import { PermissionFlagsBits } from "discord.js";
import {
  type ResolvedServerAdminConfig,
  SERVER_ADMIN_SCOPE_NAMES,
  type ServerAdminScope,
} from "../../config/types";
import {
  type AdminGuildLike,
  type AdminMemberLike,
  resolveOperatorRule,
} from "./authorization";

export type NotablePermissionName = keyof typeof PermissionFlagsBits;

/** Permissions that matter for server administration, in display order. */
export const NOTABLE_ADMIN_PERMISSIONS: readonly NotablePermissionName[] = [
  "Administrator",
  "ManageGuild",
  "ManageRoles",
  "ManageChannels",
  "ModerateMembers",
  "KickMembers",
  "BanMembers",
  "ManageMessages",
  "ManageThreads",
  "ManageNicknames",
  "MuteMembers",
  "DeafenMembers",
  "MoveMembers",
  "ManageEvents",
  "ManageGuildExpressions",
  "ManageWebhooks",
  "ViewAuditLog",
];

export const SERVER_AUTHORITY_CONTEXT_HEADER =
  "--- Server Authority Context ---";
export const SERVER_AUTHORITY_CONTEXT_FOOTER =
  "--- End Server Authority Context ---";
const EMPTY_LIST_LABEL = "none";

export interface SnapshotMemberLike extends AdminMemberLike {
  displayName: string;
  roles: AdminMemberLike["roles"] & {
    highest: { name: string; position: number };
  };
}

export interface SnapshotGuildLike extends AdminGuildLike {
  name: string;
  members: { me: SnapshotMemberLike | null };
}

export interface BotAuthoritySnapshot {
  highestRoleName: string;
  highestRolePosition: number;
  grantedPermissions: NotablePermissionName[];
  missingPermissions: NotablePermissionName[];
}

export interface RequesterAuthoritySnapshot {
  id: string;
  displayName: string;
  authorized: boolean;
  highestRolePosition: number;
}

/** Structured view of what the bot can do and who is asking. */
export interface ServerAuthoritySnapshot {
  guildId: string;
  guildName: string;
  /** `null` when `guild.members.me` is not cached. */
  bot: BotAuthoritySnapshot | null;
  enabledScopes: ServerAdminScope[];
  disabledScopes: ServerAdminScope[];
  protectedChannelCount: number;
  protectedRoleCount: number;
  requester: RequesterAuthoritySnapshot;
}

function buildBotSnapshot(
  me: SnapshotMemberLike | null,
): BotAuthoritySnapshot | null {
  if (!me) {
    return null;
  }
  const granted: NotablePermissionName[] = [];
  const missing: NotablePermissionName[] = [];
  for (const name of NOTABLE_ADMIN_PERMISSIONS) {
    const bucket = me.permissions.has(PermissionFlagsBits[name])
      ? granted
      : missing;
    bucket.push(name);
  }
  return {
    highestRoleName: me.roles.highest.name,
    highestRolePosition: me.roles.highest.position,
    grantedPermissions: granted,
    missingPermissions: missing,
  };
}

function isScopeActive(
  config: ResolvedServerAdminConfig,
  scope: ServerAdminScope,
): boolean {
  return config.enabled && config.scopes[scope];
}

/**
 * Builds the structured authority snapshot from `guild.members.me`, the
 * resolved server admin config, and the requesting member.
 */
export function buildServerAuthoritySnapshot(
  guild: SnapshotGuildLike,
  config: ResolvedServerAdminConfig,
  requester: SnapshotMemberLike,
): ServerAuthoritySnapshot {
  return {
    guildId: guild.id,
    guildName: guild.name,
    bot: buildBotSnapshot(guild.members.me),
    enabledScopes: SERVER_ADMIN_SCOPE_NAMES.filter((scope) =>
      isScopeActive(config, scope),
    ),
    disabledScopes: SERVER_ADMIN_SCOPE_NAMES.filter(
      (scope) => !isScopeActive(config, scope),
    ),
    protectedChannelCount: config.protectedChannelIds.length,
    protectedRoleCount: config.protectedRoleIds.length,
    requester: {
      id: requester.id,
      displayName: requester.displayName,
      authorized: resolveOperatorRule(requester, guild, config) !== null,
      highestRolePosition: requester.roles.highest.position,
    },
  };
}

function joinOrNone(values: readonly string[]): string {
  return values.length > 0 ? values.join(", ") : EMPTY_LIST_LABEL;
}

function formatBotLines(bot: BotAuthoritySnapshot | null): string[] {
  if (!bot) {
    return [
      "Bot Highest Role: unknown (bot member not cached)",
      "Bot Granted Permissions: unknown",
      "Missing Notable Permissions: unknown",
    ];
  }
  return [
    `Bot Highest Role: @${bot.highestRoleName} (position ${bot.highestRolePosition})`,
    `Bot Granted Permissions: ${joinOrNone(bot.grantedPermissions)}`,
    `Missing Notable Permissions: ${joinOrNone(bot.missingPermissions)}`,
  ];
}

/** Renders the "Server Authority Context" prompt block for a snapshot. */
export function formatServerAuthorityContext(
  snapshot: ServerAuthoritySnapshot,
): string {
  const { requester } = snapshot;
  return [
    SERVER_AUTHORITY_CONTEXT_HEADER,
    `Guild: ${snapshot.guildName} (ID: ${snapshot.guildId})`,
    ...formatBotLines(snapshot.bot),
    `Enabled Admin Scopes: ${joinOrNone(snapshot.enabledScopes)}`,
    `Disabled Admin Scopes: ${joinOrNone(snapshot.disabledScopes)}`,
    `Protected Channels Count: ${snapshot.protectedChannelCount} | Protected Roles Count: ${snapshot.protectedRoleCount}`,
    `Current Requester: @${requester.displayName} (ID: ${requester.id}) | Authorized Operator: ${requester.authorized} | Requester Highest Role Position: ${requester.highestRolePosition}`,
    SERVER_AUTHORITY_CONTEXT_FOOTER,
  ].join("\n");
}

/** Builds both the structured snapshot and its prompt text. */
export function buildServerAuthorityContext(
  guild: SnapshotGuildLike,
  config: ResolvedServerAdminConfig,
  requester: SnapshotMemberLike,
): { snapshot: ServerAuthoritySnapshot; text: string } {
  const snapshot = buildServerAuthoritySnapshot(guild, config, requester);
  return { snapshot, text: formatServerAuthorityContext(snapshot) };
}
