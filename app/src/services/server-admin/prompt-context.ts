import {
  type BotGuildConfig,
  type ResolvedServerAdminConfig,
  resolveServerAdminConfig,
} from "../../config/types";
import {
  buildServerAuthoritySnapshot,
  formatServerAuthorityContext,
  type ServerAuthoritySnapshot,
  type SnapshotGuildLike,
  type SnapshotMemberLike,
} from "./power-snapshot";

/** Identity to show for a requester whose live member could not be resolved. */
export interface RequesterIdentity {
  id: string;
  displayName: string;
}

const UNKNOWN_ROLE_NAME = "unknown";
const UNKNOWN_REQUESTER: RequesterIdentity = {
  id: "unknown",
  displayName: "unknown",
};

function placeholderMember(identity: RequesterIdentity): SnapshotMemberLike {
  return {
    id: identity.id,
    displayName: identity.displayName,
    roles: {
      cache: { has: (): boolean => false },
      highest: { name: UNKNOWN_ROLE_NAME, position: 0 },
    },
    permissions: { has: (): boolean => false },
  };
}

/**
 * Builds the authority snapshot for a requester. Without a live member the
 * requester is always reported as not authorized, even when their id is on
 * the allowlist, because an unverified id must never grant authority.
 */
export function buildRequesterAuthoritySnapshot(
  guild: SnapshotGuildLike,
  config: ResolvedServerAdminConfig,
  member: SnapshotMemberLike | null | undefined,
  fallback: RequesterIdentity = UNKNOWN_REQUESTER,
): ServerAuthoritySnapshot {
  if (member) {
    return buildServerAuthoritySnapshot(guild, config, member);
  }
  const snapshot = buildServerAuthoritySnapshot(
    guild,
    config,
    placeholderMember(fallback),
  );
  return {
    ...snapshot,
    requester: { ...snapshot.requester, authorized: false },
  };
}

/**
 * Returns the "Server Authority Context" prompt block for a guild, or `null`
 * when server admin is disabled for it (including by the env kill switch).
 */
export function buildServerAdminPromptContext(
  guild: SnapshotGuildLike | null | undefined,
  guildConfig: BotGuildConfig | undefined,
  member: SnapshotMemberLike | null | undefined,
  fallback?: RequesterIdentity,
): string | null {
  if (!guild) {
    return null;
  }
  const config = resolveServerAdminConfig(guildConfig);
  if (!config.enabled) {
    return null;
  }
  return formatServerAuthorityContext(
    buildRequesterAuthoritySnapshot(guild, config, member, fallback),
  );
}
