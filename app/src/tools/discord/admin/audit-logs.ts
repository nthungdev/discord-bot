import {
  AuditLogEvent,
  type Guild,
  type GuildAuditLogsEntry,
  PermissionFlagsBits,
} from "discord.js";
import type { ToolDefinition, ToolExecutionContext } from "../../types";
import { normalizeUserId, resolveOperatorAccess } from "./access";

export const AUDIT_LOG_DEFAULT_LIMIT = 10;
export const AUDIT_LOG_MAX_LIMIT = 25;
const DISCORD_WEBHOOK_URL =
  /https?:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+/gi;

/** Audit log event names the model may filter by. */
export const AUDIT_LOG_TYPE_NAMES = [
  "MemberKick",
  "MemberPrune",
  "MemberBanAdd",
  "MemberBanRemove",
  "MemberUpdate",
  "MemberRoleUpdate",
  "MemberMove",
  "MemberDisconnect",
  "ChannelCreate",
  "ChannelUpdate",
  "ChannelDelete",
  "ChannelOverwriteCreate",
  "ChannelOverwriteUpdate",
  "ChannelOverwriteDelete",
  "RoleCreate",
  "RoleUpdate",
  "RoleDelete",
  "MessageDelete",
  "MessageBulkDelete",
  "MessagePin",
  "MessageUnpin",
  "GuildUpdate",
  "InviteCreate",
  "InviteDelete",
  "WebhookCreate",
  "WebhookUpdate",
  "WebhookDelete",
  "ThreadCreate",
  "ThreadUpdate",
  "ThreadDelete",
  "AutoModerationRuleCreate",
  "AutoModerationRuleUpdate",
  "AutoModerationRuleDelete",
  "AutoModerationBlockMessage",
] as const satisfies readonly (keyof typeof AuditLogEvent)[];

export type AuditLogTypeName = (typeof AUDIT_LOG_TYPE_NAMES)[number];

export interface GetAuditLogsArgs {
  type?: string;
  user_id?: string;
  limit?: number;
}

/**
 * Compact audit entry. Deliberately omits `target` objects and `changes`,
 * which can carry webhook tokens or other secrets.
 */
export interface CompactAuditLogEntry {
  action: string;
  executorId: string | null;
  executorTag: string | null;
  targetId: string | null;
  targetType: string;
  reason: string | null;
  createdAt: string;
}

export type GetAuditLogsResult =
  | { entries: CompactAuditLogEntry[] }
  | { error: string };

function botCanViewAuditLog(guild: Guild | null | undefined): boolean {
  return (
    guild?.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog) ===
    true
  );
}

function isAuditLogTypeName(value: string): value is AuditLogTypeName {
  return (AUDIT_LOG_TYPE_NAMES as readonly string[]).includes(value);
}

function clampLimit(limit: unknown): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return AUDIT_LOG_DEFAULT_LIMIT;
  }
  return Math.min(Math.max(Math.trunc(limit), 1), AUDIT_LOG_MAX_LIMIT);
}

/** Maps a discord.js audit entry to the compact, secret-free shape. */
export function toCompactAuditLogEntry(
  entry: GuildAuditLogsEntry,
): CompactAuditLogEntry {
  return {
    action: AuditLogEvent[entry.action] ?? String(entry.action),
    executorId: entry.executorId ?? null,
    executorTag: entry.executor?.tag ?? null,
    targetId: entry.targetId ?? null,
    targetType: String(entry.targetType),
    reason:
      entry.reason?.replace(DISCORD_WEBHOOK_URL, "[webhook URL removed]") ??
      null,
    createdAt: entry.createdAt.toISOString(),
  };
}

interface AuditLogQuery {
  type?: AuditLogEvent;
  user?: string;
  limit: number;
}

function parseAuditLogArgs(args: GetAuditLogsArgs): AuditLogQuery | string {
  const query: AuditLogQuery = { limit: clampLimit(args.limit) };
  if (args.type) {
    if (!isAuditLogTypeName(args.type)) {
      return `Unsupported audit log type "${args.type}".`;
    }
    query.type = AuditLogEvent[args.type];
  }
  if (args.user_id) {
    const userId = normalizeUserId(args.user_id);
    if (!userId) {
      return "user_id must be a Discord user id.";
    }
    query.user = userId;
  }
  return query;
}

function isAuditLogToolAvailable(ctx: ToolExecutionContext): boolean {
  const access = resolveOperatorAccess(ctx);
  return Boolean(
    access?.config.auditLogChannelId &&
      access.config.auditLogChannelId === ctx.channel?.id &&
      botCanViewAuditLog(ctx.guild),
  );
}

/**
 * Read tool for authorized operators: recent guild audit log entries with
 * optional event type and executor filters. Replies stay in the configured
 * audit channel. Requires the bot's `ViewAuditLog`.
 */
export const discordGetAuditLogsTool: ToolDefinition<
  GetAuditLogsArgs,
  GetAuditLogsResult
> = {
  name: "discord_get_audit_logs",
  description:
    "Fetch recent server audit log entries (action, executor, target id, reason, time). Use to verify recent moderation or server changes before proposing an action.",
  parameters: {
    type: "OBJECT",
    properties: {
      type: {
        type: "STRING",
        description: "Optional audit log event type to filter by.",
        enum: [...AUDIT_LOG_TYPE_NAMES],
      },
      user_id: {
        type: "STRING",
        description:
          "Optional Discord user id of the executor who performed the actions.",
      },
      limit: {
        type: "INTEGER",
        description: `Number of entries to return (1 to ${AUDIT_LOG_MAX_LIMIT}, default ${AUDIT_LOG_DEFAULT_LIMIT}).`,
      },
    },
  },
  isAvailable: isAuditLogToolAvailable,
  execute: async (args, ctx): Promise<GetAuditLogsResult> => {
    if (!(isAuditLogToolAvailable(ctx) && ctx.guild)) {
      return {
        error:
          "Audit logs are only available to authorized operators in the configured audit channel when the bot has View Audit Log.",
      };
    }
    const query = parseAuditLogArgs(args ?? {});
    if (typeof query === "string") {
      return { error: query };
    }
    try {
      const logs = await ctx.guild.fetchAuditLogs(query);
      const entries = logs.entries.map(toCompactAuditLogEntry);
      if (!ctx.auditLogUserIds) {
        ctx.auditLogUserIds = new Set();
      }
      for (const entry of entries) {
        if (entry.executorId) {
          ctx.auditLogUserIds.add(entry.executorId);
        }
        if (entry.targetType === "User" && entry.targetId) {
          ctx.auditLogUserIds.add(entry.targetId);
        }
      }
      return { entries };
    } catch {
      return { error: "Failed to fetch audit logs from Discord." };
    }
  },
};
