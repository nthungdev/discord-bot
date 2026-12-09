import type { ServerAdminScope } from "../../config/types";

export type { ServerAdminScope } from "../../config/types";

/** Confirmation friction tier for an admin action. `read` actions never create a pending card. */
export type ServerAdminRiskTier = "read" | "low" | "medium" | "high";

/** Entry point that requested an admin action. */
export type ServerAdminActionSource = "chat" | "slash" | "voice";

/**
 * Lifecycle of a pending admin action:
 * `pending` moves to `executing` (single-use lock), `cancelled`, or `expired`;
 * `executing` moves to `executed` or `failed`.
 */
export type PendingAdminActionStatus =
  | "pending"
  | "executing"
  | "executed"
  | "failed"
  | "cancelled"
  | "expired";

export const TERMINAL_ADMIN_ACTION_STATUSES: ReadonlySet<PendingAdminActionStatus> =
  new Set(["executed", "failed", "cancelled", "expired"]);

/** Times out a member, or clears an active timeout when `durationMs` is `null`. */
export interface MemberTimeoutActionKind {
  type: "member.timeout";
  targetUserId: string;
  durationMs: number | null;
  reason: string | null;
}

/** Discriminated union of every stageable admin action payload. */
export type AdminActionKind = MemberTimeoutActionKind;

export type AdminActionType = AdminActionKind["type"];

export interface AdminActionTypeMetadata {
  scope: ServerAdminScope;
  risk: ServerAdminRiskTier;
  /** When true, `scopes.destructiveActions` must also be enabled. */
  destructive: boolean;
  /** True when the action harms its target, so self-targeting is refused. */
  punitive: boolean;
}

/** Scope, risk tier, and guard flags for each action type. */
export const ADMIN_ACTION_METADATA: Readonly<
  Record<AdminActionType, AdminActionTypeMetadata>
> = {
  "member.timeout": {
    scope: "memberModeration",
    risk: "low",
    destructive: false,
    punitive: true,
  },
};

/** One labelled row of the before/after preview shown on a confirmation card. */
export interface AdminActionPreviewField {
  label: string;
  before?: string;
  after: string;
}

export interface PendingAdminAction {
  /** Cryptographically random, URL-safe id used in button custom ids. */
  id: string;
  guildId: string;
  channelId: string;
  requestedByUserId: string;
  /** Requester's Discord tag at proposal time, for audit reasons and logs. */
  requestedByTag?: string;
  source: ServerAdminActionSource;
  kind: AdminActionKind;
  risk: ServerAdminRiskTier;
  /** One-line human summary, e.g. "Timeout @spammer for 10 minutes". */
  summary: string;
  preview: readonly AdminActionPreviewField[];
  status: PendingAdminActionStatus;
  /** Epoch milliseconds. */
  createdAt: number;
  /** Epoch milliseconds after which the action can no longer be acquired. */
  expiresAt: number;
  /** Message carrying the confirmation card, once posted. */
  cardMessageId?: string;
  /** User who confirmed or cancelled the action. */
  resolvedByUserId?: string;
  /** Epoch milliseconds of the last status change out of `pending`. */
  resolvedAt?: number;
  /** Outcome detail for `executed` or `failed`, safe to show in Discord. */
  resultMessage?: string;
}

/** Fields the caller supplies when staging a new action; the store fills the rest. */
export type NewPendingAdminAction = Omit<
  PendingAdminAction,
  | "id"
  | "status"
  | "createdAt"
  | "expiresAt"
  | "resolvedByUserId"
  | "resolvedAt"
  | "resultMessage"
>;

export type ServerAdminDenialCode =
  | "server_admin_disabled"
  | "guild_mismatch"
  | "not_authorized"
  | "not_requester"
  | "target_is_guild_owner"
  | "target_is_self"
  | "target_is_bot"
  | "target_above_bot"
  | "target_above_caller"
  | "permission_above_caller"
  | "permission_above_bot"
  | "protected_role"
  | "protected_channel";

/** Structured result of an authorization check. */
export type ServerAdminCheckResult =
  | { ok: true }
  | { ok: false; code: ServerAdminDenialCode; message: string };
