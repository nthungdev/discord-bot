import { isServerAdminScopeEnabled } from "../../../config/types";
import {
  getServerAdminService,
  type ServerAdminService,
} from "../../../services/server-admin/service";
import type { PendingAdminAction } from "../../../services/server-admin/types";
import type { ToolDefinition, ToolExecutionContext } from "../../types";
import {
  MAX_PENDING_ADMIN_ACTIONS_PER_TURN,
  normalizeUserId,
  type OperatorAccess,
  resolveOperatorAccess,
} from "./access";

export const MEMBER_MANAGE_ACTIONS = ["timeout", "clear_timeout"] as const;
export type MemberManageAction = (typeof MEMBER_MANAGE_ACTIONS)[number];

export interface AdminMemberManageArgs {
  action?: string;
  user_id?: string;
  duration_minutes?: number;
  reason?: string;
}

export interface MemberManagePendingResult {
  status: "pending_confirmation";
  actionId: string;
  summary: string;
  expiresAt: string;
  note: string;
}

export interface MemberManageDeniedResult {
  status: "denied";
  code: string;
  message: string;
}

export type AdminMemberManageResult =
  | MemberManagePendingResult
  | MemberManageDeniedResult;

const PENDING_NOTE =
  "The action is staged, not done. A confirmation card will be posted with your reply; the requester must click Confirm before anything changes.";

function denied(code: string, message: string): MemberManageDeniedResult {
  return { status: "denied", code, message };
}

interface MemberManageGate {
  service: ServerAdminService;
  access: OperatorAccess;
  collector: PendingAdminAction[];
  channelId: string;
}

function isMemberModerationEnabled(ctx: ToolExecutionContext): boolean {
  return isServerAdminScopeEnabled(ctx.guildConfig, "memberModeration");
}

/** Visibility gate: service ready, scope on, non-voice source, authorized live member, collector present. */
function isMemberManageAvailable(ctx: ToolExecutionContext): boolean {
  return (
    getServerAdminService() !== null &&
    Array.isArray(ctx.pendingAdminActions) &&
    ctx.channel != null &&
    isMemberModerationEnabled(ctx) &&
    resolveOperatorAccess(ctx) !== null
  );
}

function openGate(
  ctx: ToolExecutionContext,
): MemberManageGate | MemberManageDeniedResult {
  const service = getServerAdminService();
  const access = resolveOperatorAccess(ctx);
  const collector = ctx.pendingAdminActions;
  if (!(service && access && collector && ctx.channel)) {
    return denied(
      "not_authorized",
      "You are not authorized to request server admin actions here.",
    );
  }
  if (!isMemberModerationEnabled(ctx)) {
    return denied(
      "scope_disabled",
      "Member moderation is not enabled for server admin in this server.",
    );
  }
  if (collector.length >= MAX_PENDING_ADMIN_ACTIONS_PER_TURN) {
    return denied(
      "turn_limit",
      `At most ${MAX_PENDING_ADMIN_ACTIONS_PER_TURN} admin actions can be staged per message.`,
    );
  }
  return { service, access, collector, channelId: ctx.channel.id };
}

interface ParsedMemberManageArgs {
  targetUserId: string;
  durationMinutes: number | null;
  reason: string | null;
}

function parseDuration(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
}

function parseArgs(
  args: AdminMemberManageArgs,
): ParsedMemberManageArgs | MemberManageDeniedResult {
  const { action, user_id, duration_minutes, reason } = args;
  if (!MEMBER_MANAGE_ACTIONS.includes(action as MemberManageAction)) {
    return denied("invalid_action", "action must be timeout or clear_timeout.");
  }
  const targetUserId = normalizeUserId(user_id);
  if (!targetUserId) {
    return denied("invalid_user", "user_id must be a Discord user id.");
  }
  if (action === "clear_timeout") {
    return { targetUserId, durationMinutes: null, reason: reason ?? null };
  }
  const durationMinutes = parseDuration(duration_minutes);
  if (durationMinutes === null) {
    return denied(
      "invalid_duration",
      "duration_minutes must be a positive whole number for a timeout.",
    );
  }
  return { targetUserId, durationMinutes, reason: reason ?? null };
}

/**
 * Propose tool: validates and stages a member timeout or clear-timeout through
 * `ServerAdminService`, then pushes the pending action into the request's
 * collector so the entry point posts a confirmation card. Never mutates Discord.
 */
export const discordAdminMemberManageTool: ToolDefinition<
  AdminMemberManageArgs,
  AdminMemberManageResult
> = {
  name: "discord_admin_member_manage",
  description:
    "Propose a member moderation action (timeout or clear_timeout). This only stages the action and posts a confirmation card; nothing changes until the requester clicks Confirm. Resolve the exact user id with member search tools first.",
  parameters: {
    type: "OBJECT",
    properties: {
      action: {
        type: "STRING",
        description: "Moderation action to stage.",
        enum: [...MEMBER_MANAGE_ACTIONS],
      },
      user_id: {
        type: "STRING",
        description: "Discord user id of the target member.",
      },
      duration_minutes: {
        type: "INTEGER",
        description: "Timeout length in minutes. Required for timeout.",
      },
      reason: {
        type: "STRING",
        description: "Reason recorded in the Discord audit log.",
      },
    },
    required: ["action", "user_id"],
  },
  isAvailable: isMemberManageAvailable,
  execute: async (args, ctx): Promise<AdminMemberManageResult> => {
    const gate = openGate(ctx);
    if ("status" in gate) {
      return gate;
    }
    const parsed = parseArgs(args ?? {});
    if ("status" in parsed) {
      return parsed;
    }
    const { service, access, collector, channelId } = gate;
    const result = await service.proposeMemberTimeout({
      guild: access.member.guild,
      channelId,
      requester: access.member,
      targetUserId: parsed.targetUserId,
      durationMinutes: parsed.durationMinutes,
      reason: parsed.reason,
      source: ctx.source === "slash" ? "slash" : "chat",
    });
    if (result.status === "denied") {
      return denied(result.code, result.message);
    }
    collector.push(result.action);
    return {
      status: "pending_confirmation",
      actionId: result.action.id,
      summary: result.action.summary,
      expiresAt: new Date(result.action.expiresAt).toISOString(),
      note: PENDING_NOTE,
    };
  },
};
