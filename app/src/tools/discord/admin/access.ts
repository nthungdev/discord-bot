import type { GuildMember } from "discord.js";
import {
  type ResolvedServerAdminConfig,
  resolveServerAdminConfig,
} from "../../../config/types";
import { resolveOperatorRule } from "../../../services/server-admin/authorization";
import type { ToolExecutionContext, ToolRequestSource } from "../../types";

/** Most admin actions a single chat turn may stage, one confirmation card each. */
export const MAX_PENDING_ADMIN_ACTIONS_PER_TURN = 3;

/** Entry points that can show confirmation buttons. Voice cannot. */
const ADMIN_ACTION_SOURCES: ReadonlySet<ToolRequestSource> = new Set([
  "chat",
  "slash",
]);

export interface OperatorAccess {
  config: ResolvedServerAdminConfig;
  member: GuildMember;
}

/** Resolved config when server admin is enabled for the context's guild, else `null`. */
export function resolveEnabledAdminConfig(
  ctx: ToolExecutionContext,
): ResolvedServerAdminConfig | null {
  if (!(ctx.guild && ctx.guildConfig)) {
    return null;
  }
  const config = resolveServerAdminConfig(ctx.guildConfig);
  return config.enabled ? config : null;
}

/** True only for a known source that can render confirmation buttons. */
export function isAdminActionSource(ctx: ToolExecutionContext): boolean {
  return ctx.source !== undefined && ADMIN_ACTION_SOURCES.has(ctx.source);
}

/** True when the context's live member is an authorized operator of the context's guild. */
export function isRequesterAuthorized(
  ctx: ToolExecutionContext,
  config: ResolvedServerAdminConfig,
): boolean {
  const { guild, member } = ctx;
  if (!(guild && member) || member.guild?.id !== guild.id) {
    return false;
  }
  return resolveOperatorRule(member, guild, config) !== null;
}

/**
 * Returns the operator's access when server admin is enabled, the source can
 * show buttons, and the live member is authorized. Any missing field denies.
 */
export function resolveOperatorAccess(
  ctx: ToolExecutionContext,
): OperatorAccess | null {
  const config = resolveEnabledAdminConfig(ctx);
  if (!(config && isAdminActionSource(ctx) && ctx.member)) {
    return null;
  }
  return isRequesterAuthorized(ctx, config)
    ? { config, member: ctx.member }
    : null;
}

const SNOWFLAKE_PATTERN = /^\d{17,20}$/;
const USER_MENTION_PATTERN = /^<@!?(\d{17,20})>$/;

/** Accepts a raw snowflake or a `<@id>` mention and returns the id, or `null`. */
export function normalizeUserId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (SNOWFLAKE_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return USER_MENTION_PATTERN.exec(trimmed)?.[1] ?? null;
}
