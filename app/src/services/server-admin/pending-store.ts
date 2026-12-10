import { randomBytes } from "node:crypto";
import {
  type NewPendingAdminAction,
  type PendingAdminAction,
  type PendingAdminActionStatus,
  TERMINAL_ADMIN_ACTION_STATUSES,
} from "./types";

/** Bytes of entropy per action id; 16 bytes gives a 22 character base64url id. */
export const PENDING_ACTION_ID_BYTES = 16;
export const DEFAULT_SWEEP_INTERVAL_MS = 15_000;
/** How long finished actions stay readable so late clicks get a clear answer. */
export const DEFAULT_TERMINAL_RETENTION_MS = 10 * 60_000;
/** How long an action may remain in the `executing` state before it is failed. */
export const DEFAULT_EXECUTING_TIMEOUT_MS = 60_000;
const MS_PER_SECOND = 1000;

export type PendingStoreFailureCode =
  | "not_found"
  | "expired"
  | "cancelled"
  | "already_taken"
  | "not_executing";

export type PendingStoreResult =
  | { ok: true; action: PendingAdminAction }
  | {
      ok: false;
      code: PendingStoreFailureCode;
      message: string;
      action?: PendingAdminAction;
    };

export interface PendingAdminActionStoreOptions {
  /** Clock returning epoch milliseconds. Defaults to `Date.now`. */
  now?: () => number;
  /** Id generator. Defaults to crypto-random base64url ids. */
  generateId?: () => string;
  /** Periodic sweep interval. `0` disables the timer (call `sweep()` manually). */
  sweepIntervalMs?: number;
  terminalRetentionMs?: number;
  executingTimeoutMs?: number;
  /** Called once for each pending action that moves to `expired`, by sweep or lazily on access. */
  onExpired?: (action: PendingAdminAction) => void;
  /** Called once when a stuck executing action moves to `failed`. */
  onExecutingTimedOut?: (action: PendingAdminAction) => void;
}

export interface MarkResultInput {
  status: Extract<PendingAdminActionStatus, "executed" | "failed">;
  message?: string;
}

/** Creates a crypto-random, URL-safe action id. */
export function generatePendingActionId(): string {
  return randomBytes(PENDING_ACTION_ID_BYTES).toString("base64url");
}

function snapshot(action: PendingAdminAction): PendingAdminAction {
  return Object.freeze({
    ...action,
    kind: { ...action.kind },
    preview: action.preview.map((field) => ({ ...field })),
  });
}

function describeUnavailable(
  action: PendingAdminAction,
): Exclude<PendingStoreResult, { ok: true }> {
  if (action.status === "cancelled") {
    return {
      ok: false,
      code: "cancelled",
      message: "This action was cancelled.",
      action: snapshot(action),
    };
  }
  if (action.status === "expired") {
    return {
      ok: false,
      code: "expired",
      message: "This action expired before it was confirmed.",
      action: snapshot(action),
    };
  }
  return {
    ok: false,
    code: "already_taken",
    message: "This action was already confirmed.",
    action: snapshot(action),
  };
}

const NOT_FOUND: PendingStoreResult = {
  ok: false,
  code: "not_found",
  message: "This action no longer exists.",
};

/**
 * In-memory store of staged admin actions with single-use confirmation locks.
 * Node runs each method to completion, so `acquire` is atomic: two clicks on
 * the same action can never both receive `ok: true`.
 */
export class PendingAdminActionStore {
  private readonly actions = new Map<string, PendingAdminAction>();
  private readonly now: () => number;
  private readonly generateId: () => string;
  private readonly terminalRetentionMs: number;
  private readonly executingTimeoutMs: number;
  private readonly onExpired?: (action: PendingAdminAction) => void;
  private readonly onExecutingTimedOut?: (action: PendingAdminAction) => void;
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(options: PendingAdminActionStoreOptions = {}) {
    const {
      now = Date.now,
      generateId = generatePendingActionId,
      sweepIntervalMs = DEFAULT_SWEEP_INTERVAL_MS,
      terminalRetentionMs = DEFAULT_TERMINAL_RETENTION_MS,
      executingTimeoutMs = DEFAULT_EXECUTING_TIMEOUT_MS,
      onExpired,
      onExecutingTimedOut,
    } = options;
    this.now = now;
    this.generateId = generateId;
    this.terminalRetentionMs = terminalRetentionMs;
    this.executingTimeoutMs = executingTimeoutMs;
    this.onExpired = onExpired;
    this.onExecutingTimedOut = onExecutingTimedOut;
    if (sweepIntervalMs > 0) {
      this.sweepTimer = setInterval(() => this.sweep(), sweepIntervalMs);
      this.sweepTimer.unref();
    }
  }

  /** Stages a new `pending` action that expires after `ttlSeconds`. */
  create(input: NewPendingAdminAction, ttlSeconds: number): PendingAdminAction {
    const createdAt = this.now();
    const id = this.uniqueId();
    const action: PendingAdminAction = {
      ...input,
      kind: { ...input.kind },
      preview: input.preview.map((field) => ({ ...field })),
      id,
      status: "pending",
      createdAt,
      expiresAt: createdAt + ttlSeconds * MS_PER_SECOND,
    };
    this.actions.set(id, action);
    return snapshot(action);
  }

  /** Returns a read-only copy, expiring it first if its deadline passed. */
  get(id: string): PendingAdminAction | undefined {
    const action = this.actions.get(id);
    if (!action) {
      return undefined;
    }
    this.expireIfDue(action);
    return snapshot(action);
  }

  /** Records the id of the message that carries the confirmation card. */
  attachCardMessage(id: string, messageId: string): PendingStoreResult {
    const action = this.actions.get(id);
    if (!action) {
      return NOT_FOUND;
    }
    action.cardMessageId = messageId;
    return { ok: true, action: snapshot(action) };
  }

  /**
   * Single-use lock: moves a `pending`, unexpired action to `executing`.
   * Rejects missing, expired, cancelled, or already acquired actions.
   */
  acquire(id: string, byUserId?: string): PendingStoreResult {
    const action = this.actions.get(id);
    if (!action) {
      return NOT_FOUND;
    }
    this.expireIfDue(action);
    if (action.status !== "pending") {
      return describeUnavailable(action);
    }
    this.transition(action, "executing", byUserId);
    return { ok: true, action: snapshot(action) };
  }

  /** Cancels a `pending` action. */
  cancel(id: string, byUserId?: string): PendingStoreResult {
    const action = this.actions.get(id);
    if (!action) {
      return NOT_FOUND;
    }
    this.expireIfDue(action);
    if (action.status !== "pending") {
      return describeUnavailable(action);
    }
    this.transition(action, "cancelled", byUserId);
    return { ok: true, action: snapshot(action) };
  }

  /** Records the outcome of an `executing` action. */
  markResult(id: string, result: MarkResultInput): PendingStoreResult {
    const action = this.actions.get(id);
    if (!action) {
      return NOT_FOUND;
    }
    if (action.status !== "executing") {
      return {
        ok: false,
        code: "not_executing",
        message: `Cannot record a result for an action in status "${action.status}".`,
        action: snapshot(action),
      };
    }
    action.status = result.status;
    action.resolvedAt = this.now();
    if (result.message !== undefined) {
      action.resultMessage = result.message;
    }
    return { ok: true, action: snapshot(action) };
  }

  /**
   * Expires overdue `pending` actions and deletes finished actions older than
   * the retention window. Returns how many actions it expired.
   */
  sweep(): number {
    let expiredCount = 0;
    const now = this.now();
    for (const [id, action] of this.actions) {
      if (this.expireIfDue(action)) {
        expiredCount += 1;
        continue;
      }
      if (
        action.status === "executing" &&
        action.resolvedAt !== undefined &&
        now - action.resolvedAt >= this.executingTimeoutMs
      ) {
        action.status = "failed";
        action.resolvedAt = now;
        action.resultMessage = "Admin action execution timed out.";
        this.onExecutingTimedOut?.(snapshot(action));
        continue;
      }
      if (this.isPastRetention(action, now)) {
        this.actions.delete(id);
      }
    }
    return expiredCount;
  }

  /** Number of stored actions in any status. */
  get size(): number {
    return this.actions.size;
  }

  /** Stops the sweep timer and drops every stored action. */
  dispose(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    this.actions.clear();
  }

  private uniqueId(): string {
    let id = this.generateId();
    while (this.actions.has(id)) {
      id = this.generateId();
    }
    return id;
  }

  private transition(
    action: PendingAdminAction,
    status: PendingAdminActionStatus,
    byUserId: string | undefined,
  ): void {
    action.status = status;
    action.resolvedAt = this.now();
    if (byUserId !== undefined) {
      action.resolvedByUserId = byUserId;
    }
  }

  private expireIfDue(action: PendingAdminAction): boolean {
    if (action.status !== "pending" || this.now() < action.expiresAt) {
      return false;
    }
    this.transition(action, "expired", undefined);
    this.onExpired?.(snapshot(action));
    return true;
  }

  private isPastRetention(action: PendingAdminAction, now: number): boolean {
    if (!TERMINAL_ADMIN_ACTION_STATUSES.has(action.status)) {
      return false;
    }
    const finishedAt = action.resolvedAt ?? action.createdAt;
    return now - finishedAt >= this.terminalRetentionMs;
  }
}
