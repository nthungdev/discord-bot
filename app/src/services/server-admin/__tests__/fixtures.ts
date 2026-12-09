import { PermissionFlagsBits } from "discord.js";
import {
  type ResolvedServerAdminConfig,
  resolveServerAdminConfig,
  type ServerAdminCapabilityConfig,
} from "../../../config/types";
import type { SnapshotGuildLike, SnapshotMemberLike } from "../power-snapshot";

export const GUILD_ID = "guild-1";
export const OWNER_ID = "owner";

export interface FakeMemberInput {
  id: string;
  roleIds?: string[];
  highestPosition?: number;
  highestName?: string;
  permissions?: bigint[];
  displayName?: string;
}

/**
 * Builds a plain object matching the structural member type. Mirrors
 * discord.js: holding Administrator implies every permission.
 */
export function fakeMember({
  id,
  roleIds = [],
  highestPosition = 0,
  highestName = "everyone",
  permissions = [],
  displayName = id,
}: FakeMemberInput): SnapshotMemberLike {
  const granted = new Set(permissions);
  const isAdmin = granted.has(PermissionFlagsBits.Administrator);
  const roleSet = new Set(roleIds);
  return {
    id,
    displayName,
    roles: {
      cache: { has: (roleId: string): boolean => roleSet.has(roleId) },
      highest: { name: highestName, position: highestPosition },
    },
    permissions: {
      has: (permission: bigint): boolean => isAdmin || granted.has(permission),
    },
  };
}

export function fakeGuild(
  me: SnapshotMemberLike | null,
  overrides: Partial<Omit<SnapshotGuildLike, "members">> = {},
): SnapshotGuildLike {
  return {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    name: "Bluegon Land",
    members: { me },
    ...overrides,
  };
}

export function resolvedConfig(
  serverAdmin: ServerAdminCapabilityConfig,
): ResolvedServerAdminConfig {
  return resolveServerAdminConfig({
    replyChannelIds: [],
    ignoredChannelIds: [],
    respondToMentions: false,
    serverAdmin,
  });
}
