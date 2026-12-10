import {
  type Client,
  DiscordAPIError,
  type MessageCreateOptions,
  type MessageEditOptions,
  type ModalBuilder,
  PermissionFlagsBits,
  TimestampStyles,
  time,
} from "discord.js";
import { Config } from "../../config";
import {
  type BotGuildConfig,
  isServerAdminScopeEnabled,
  type ResolvedServerAdminConfig,
  resolveServerAdminConfig,
} from "../../config/types";
import { getMetricsService } from "../metrics";
import {
  type AdminGuildLike,
  type AdminMemberLike,
  canCancel,
  canConfirm,
  checkTargetMemberCeiling,
  isAuthorizedOperator,
} from "./authorization";
import {
  buildAuditLogEmbed,
  buildCardForAction,
  buildHighRiskConfirmModal,
  buildPendingCard,
  isModalConfirmationValid,
  SERVER_ADMIN_MODAL_CONFIRM_WORD,
  type ServerAdminCardPayload,
} from "./card-builder";
import {
  PendingAdminActionStore,
  type PendingAdminActionStoreOptions,
  type PendingStoreResult,
} from "./pending-store";
import {
  ADMIN_ACTION_METADATA,
  type MemberTimeoutActionKind,
  type PendingAdminAction,
  type ServerAdminActionSource,
  type ServerAdminDenialCode,
} from "./types";

const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;
/** Discord caps audit log reasons at 512 characters. */
const AUDIT_REASON_MAX = 512;
const STORED_REASON_MAX = 400;
const LOG_PREFIX = "[ServerAdminService]";

/** Denial codes produced by the service on top of the pure authorization checks. */
export type ServerAdminServiceDenialCode =
  | ServerAdminDenialCode
  | "scope_disabled"
  | "voice_source"
  | "invalid_duration"
  | "reason_required"
  | "target_not_found"
  | "target_not_timed_out"
  | "target_is_administrator"
  | "bot_member_unavailable"
  | "bot_missing_permission";

export interface ServerAdminDenial {
  status: "denied";
  code: ServerAdminServiceDenialCode;
  message: string;
}

export interface ServerAdminPendingResult {
  status: "pending_confirmation";
  action: PendingAdminAction;
  card: ServerAdminCardPayload;
}

export type ServerAdminProposeResult =
  | ServerAdminPendingResult
  | ServerAdminDenial;

/** Requester or clicker: a member with authorization data and a printable tag. */
export interface ServerAdminOperatorLike extends AdminMemberLike {
  user: { tag: string };
}

/** Target member that can be timed out. `GuildMember` satisfies this. */
export interface TimeoutTargetMemberLike extends AdminMemberLike {
  displayName: string;
  user: { tag: string };
  communicationDisabledUntilTimestamp: number | null;
  timeout(timeoutMs: number | null, reason?: string): Promise<unknown>;
}

/**
 * Discord I/O the service needs beyond the interaction itself. The default
 * implementation wraps a discord.js `Client`; tests pass fakes.
 */
export interface ServerAdminDiscordGateway {
  fetchMember(
    guildId: string,
    userId: string,
  ): Promise<TimeoutTargetMemberLike | null>;
  fetchBotMember(guildId: string): Promise<AdminMemberLike | null>;
  editMessage(
    channelId: string,
    messageId: string,
    payload: MessageEditOptions,
  ): Promise<void>;
  sendMessage(
    guildId: string,
    channelId: string,
    payload: MessageCreateOptions,
  ): Promise<void>;
}

/**
 * Responses to the button or modal interaction that triggered a confirm or
 * cancel. The capability maps these onto the discord.js interaction.
 */
export interface ServerAdminInteractionResponder {
  replyEphemeral(content: string): Promise<void>;
  showModal(modal: ModalBuilder): Promise<void>;
  /** Acknowledges the click without changing the card yet. */
  deferUpdate(): Promise<void>;
  /** Replaces the card on the message the interaction came from. */
  updateCard(card: ServerAdminCardPayload): Promise<void>;
}

export interface ProposeMemberTimeoutInput {
  guild: AdminGuildLike;
  channelId: string;
  requester: ServerAdminOperatorLike;
  targetUserId: string;
  /** Minutes of timeout, or `null` to clear an active timeout. */
  durationMinutes: number | null;
  reason?: string | null;
  source: ServerAdminActionSource;
}

export interface ServerAdminClickInput {
  actionId: string;
  guild: AdminGuildLike;
  /** The clicking member with LIVE roles from the interaction payload. */
  clicker: ServerAdminOperatorLike;
  /** Text typed in the high-risk modal; `undefined` for a plain button click. */
  modalText?: string;
}

export interface ActivityEmitter {
  emitActivity(event: {
    type: "moderation_action";
    botId: string;
    guildId?: string;
    channelId?: string;
    userId?: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): unknown;
}

export interface ServerAdminServiceOptions {
  gateway: ServerAdminDiscordGateway;
  /** Returns the LIVE guild config. Defaults to the chatBot config from `Config`. */
  getGuildConfig?: (guildId: string) => BotGuildConfig | undefined;
  /** Store options; `onExpired` is owned by the service. */
  storeOptions?: Omit<PendingAdminActionStoreOptions, "onExpired">;
  metrics?: ActivityEmitter;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

function deny(
  code: ServerAdminServiceDenialCode,
  message: string,
): ServerAdminDenial {
  return { status: "denied", code, message };
}

function defaultGetGuildConfig(guildId: string): BotGuildConfig | undefined {
  try {
    return Config.getInstance().getBotGuildConfig("chatBot", guildId);
  } catch {
    return undefined;
  }
}

function normalizeReason(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.length > STORED_REASON_MAX
    ? `${trimmed.slice(0, STORED_REASON_MAX - 1)}…`
    : trimmed;
}

/** Human duration such as "10 minutes", "2 hours 5 minutes", or "3 days". */
export function formatTimeoutDuration(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (mins) parts.push(`${mins} minute${mins === 1 ? "" : "s"}`);
  return parts.join(" ") || "0 minutes";
}

/** Builds the Discord audit log reason, capped at 512 characters. */
export function buildAuditReason(
  action: PendingAdminAction,
  confirmer: ServerAdminOperatorLike,
): string {
  const requester = `${action.requestedByTag ?? "unknown"} (${action.requestedByUserId})`;
  const confirmedBy =
    confirmer.id === action.requestedByUserId
      ? ""
      : `; confirmed by ${confirmer.user.tag} (${confirmer.id})`;
  const reason = action.kind.reason ?? "No reason given";
  const text = `[Server admin] ${reason} | requested by ${requester}${confirmedBy}`;
  return text.length > AUDIT_REASON_MAX
    ? `${text.slice(0, AUDIT_REASON_MAX - 1)}…`
    : text;
}

const SAFE_DISCORD_ERRORS: Readonly<Record<number, string>> = {
  10007: "The member is no longer in this server.",
  10013: "Unknown user.",
  50001: "The bot lacks access to perform this action.",
  50013: "The bot is missing permissions for this action.",
  50035: "Discord rejected the request as invalid.",
};

function discordErrorCode(error: unknown): number | null {
  if (error instanceof DiscordAPIError) {
    const code =
      typeof error.code === "number" ? error.code : Number(error.code);
    return Number.isFinite(code) ? code : null;
  }
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const code = "code" in error ? error.code : undefined;
  const numericCode =
    typeof code === "number"
      ? code
      : typeof code === "string"
        ? Number(code)
        : null;
  return numericCode !== null && Number.isFinite(numericCode)
    ? numericCode
    : null;
}

function isUnknownMemberDiscordError(error: unknown): boolean {
  return discordErrorCode(error) === 10007;
}

/** Maps an execution error to a message that is safe to show in Discord. */
export function describeExecutionError(error: unknown): string {
  if (error instanceof DiscordAPIError) {
    const code =
      typeof error.code === "number" ? error.code : Number(error.code);
    const safe = SAFE_DISCORD_ERRORS[code] ?? "Discord rejected the request.";
    return `Discord error ${error.code}: ${safe}`;
  }
  return "Unexpected error while executing the action.";
}

function checkTimeoutDuration(
  durationMinutes: number | null,
  config: ResolvedServerAdminConfig,
): ServerAdminDenial | null {
  if (durationMinutes === null) {
    return null;
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1) {
    return deny(
      "invalid_duration",
      "Timeout duration must be a whole number of minutes, at least 1.",
    );
  }
  if (durationMinutes > config.limits.maxTimeoutMinutes) {
    return deny(
      "invalid_duration",
      `Timeout duration exceeds this server's limit of ${config.limits.maxTimeoutMinutes} minutes.`,
    );
  }
  return null;
}

/** Shows the finished card when the store refused a transition, or explains why. */
async function respondToStoreFailure(
  result: Extract<PendingStoreResult, { ok: false }>,
  responder: ServerAdminInteractionResponder,
): Promise<void> {
  if (result.action && result.action.status !== "executing") {
    await responder.updateCard(buildCardForAction(result.action));
    return;
  }
  await responder.replyEphemeral(result.message);
}

function describeActiveTimeout(until: number | null, now: number): string {
  if (until === null || until <= now) {
    return "Not timed out";
  }
  return `Timed out until ${time(Math.floor(until / MS_PER_SECOND), TimestampStyles.LongDateTime)}`;
}

/**
 * Single entry point for server admin actions from chat and `/admin`.
 * Proposals are validated and staged in the pending store; a later Confirm
 * click re-checks authorization against live roles and config, takes the
 * single-use lock, re-checks the target, and executes.
 */
export class ServerAdminService {
  readonly store: PendingAdminActionStore;
  private readonly gateway: ServerAdminDiscordGateway;
  private readonly getGuildConfig: (
    guildId: string,
  ) => BotGuildConfig | undefined;
  private readonly metrics: ActivityEmitter;
  private readonly logger: Pick<Console, "info" | "warn" | "error">;
  private readonly now: () => number;

  constructor(options: ServerAdminServiceOptions) {
    this.gateway = options.gateway;
    this.getGuildConfig = options.getGuildConfig ?? defaultGetGuildConfig;
    this.metrics = options.metrics ?? getMetricsService();
    this.logger = options.logger ?? console;
    this.now = options.storeOptions?.now ?? Date.now;
    this.store = new PendingAdminActionStore({
      ...options.storeOptions,
      onExpired: (action) => {
        void this.renderExpired(action);
      },
      onExecutingTimedOut: (action) => {
        void this.renderExpired(action);
      },
    });
  }

  /** Resolved config for a guild, read live on every call. */
  resolveConfig(guildId: string): ResolvedServerAdminConfig {
    return resolveServerAdminConfig(this.getGuildConfig(guildId));
  }

  /** Records the message carrying the card so expiry can edit it. */
  attachCardMessage(actionId: string, messageId: string): boolean {
    const attached = this.store.attachCardMessage(actionId, messageId);
    if (!attached.ok) {
      return false;
    }
    if (attached.action.status === "expired") {
      void this.renderExpired(attached.action);
    }
    return true;
  }

  /** Validates and stages a member timeout (or clear timeout when `durationMinutes` is `null`). */
  async proposeMemberTimeout(
    input: ProposeMemberTimeoutInput,
  ): Promise<ServerAdminProposeResult> {
    const { guild, requester, targetUserId } = input;
    const validated = this.validateTimeoutRequest(input);
    if ("status" in validated) {
      return validated;
    }
    const { config, reason } = validated;

    const botMember = await this.gateway.fetchBotMember(guild.id);
    if (!botMember) {
      return deny(
        "bot_member_unavailable",
        "Could not resolve the bot's own member in this server.",
      );
    }
    const target = await this.gateway.fetchMember(guild.id, targetUserId);
    if (!target) {
      return deny(
        "target_not_found",
        "That user is not a member of this server.",
      );
    }
    const targetCheck = this.checkTimeoutTarget(
      requester,
      target,
      botMember,
      guild,
      input.durationMinutes,
    );
    if (targetCheck) {
      return targetCheck;
    }

    const action = this.stageTimeout(input, target, reason, config);
    return {
      status: "pending_confirmation",
      action,
      card: buildPendingCard(action),
    };
  }

  /** Handles a Confirm click or a high-risk modal submit. Never throws for expected denials. */
  async handleConfirm(
    input: ServerAdminClickInput,
    responder: ServerAdminInteractionResponder,
  ): Promise<void> {
    const { actionId, guild, clicker } = input;
    const gate = await this.checkConfirmGate(input, responder);
    if (!gate) {
      return;
    }
    const { action, config } = gate;
    if (!(await this.passesHighRiskGate(action, config, input, responder))) {
      return;
    }

    const acquired = this.store.acquire(actionId, clicker.id);
    if (!acquired.ok) {
      await respondToStoreFailure(acquired, responder);
      return;
    }

    try {
      await responder.deferUpdate();
    } catch (error) {
      this.logger.warn(
        `${LOG_PREFIX} Could not acknowledge confirm for action ${actionId}:`,
        error,
      );
    }
    const finished = await this.execute(acquired.action, clicker, guild);
    await this.updateCardSafely(responder, finished);
    await this.postAuditLog(finished, config);
    this.emitMetrics(finished);
  }

  /** Handles a Cancel click. */
  async handleCancel(
    input: ServerAdminClickInput,
    responder: ServerAdminInteractionResponder,
  ): Promise<void> {
    const { actionId, guild, clicker } = input;
    const action = this.store.get(actionId);
    if (!action) {
      await responder.replyEphemeral("This admin action no longer exists.");
      return;
    }
    const config = this.resolveConfig(guild.id);
    const allowed = canCancel(clicker, action, config, guild);
    if (!allowed.ok) {
      await responder.replyEphemeral(allowed.message);
      return;
    }
    const cancelled = this.store.cancel(actionId, clicker.id);
    if (!cancelled.ok) {
      await respondToStoreFailure(cancelled, responder);
      return;
    }
    await responder.updateCard(buildCardForAction(cancelled.action));
  }

  /** Stops the store sweep timer and drops staged actions. */
  dispose(): void {
    this.store.dispose();
  }

  private validateTimeoutRequest(
    input: ProposeMemberTimeoutInput,
  ):
    | ServerAdminDenial
    | { config: ResolvedServerAdminConfig; reason: string | null } {
    const { guild, requester, source, durationMinutes } = input;
    const guildConfig = this.getGuildConfig(guild.id);
    const meta = ADMIN_ACTION_METADATA["member.timeout"];
    if (
      !isServerAdminScopeEnabled(guildConfig, meta.scope, {
        destructive: meta.destructive,
      })
    ) {
      return deny(
        "scope_disabled",
        "Member moderation is not enabled for server admin in this server.",
      );
    }
    if (source === "voice") {
      return deny(
        "voice_source",
        "Server admin actions cannot be requested from voice.",
      );
    }
    const config = resolveServerAdminConfig(guildConfig);
    const authorized = isAuthorizedOperator(requester, guild, config);
    if (!authorized.ok) {
      return deny(authorized.code, authorized.message);
    }
    const durationDenial = checkTimeoutDuration(durationMinutes, config);
    if (durationDenial) {
      return durationDenial;
    }
    const reason = normalizeReason(input.reason);
    if (config.confirmation.requireReason && reason === null) {
      return deny(
        "reason_required",
        "A reason is required for admin actions in this server.",
      );
    }
    return { config, reason };
  }

  private stageTimeout(
    input: ProposeMemberTimeoutInput,
    target: TimeoutTargetMemberLike,
    reason: string | null,
    config: ResolvedServerAdminConfig,
  ): PendingAdminAction {
    const { durationMinutes, requester } = input;
    const kind: MemberTimeoutActionKind = {
      type: "member.timeout",
      targetUserId: target.id,
      durationMs:
        durationMinutes === null ? null : durationMinutes * MS_PER_MINUTE,
      reason,
    };
    const targetName = `${target.displayName} (${target.user.tag})`;
    const durationText =
      durationMinutes === null ? null : formatTimeoutDuration(durationMinutes);
    return this.store.create(
      {
        guildId: input.guild.id,
        channelId: input.channelId,
        requestedByUserId: requester.id,
        requestedByTag: requester.user.tag,
        source: input.source,
        kind,
        risk: ADMIN_ACTION_METADATA["member.timeout"].risk,
        summary:
          durationText === null
            ? `Clear timeout for ${targetName}`
            : `Timeout ${targetName} for ${durationText}`,
        preview: [
          { label: "Member", after: targetName },
          {
            label: "Timeout",
            before: describeActiveTimeout(
              target.communicationDisabledUntilTimestamp,
              this.now(),
            ),
            after:
              durationText === null
                ? "Not timed out"
                : `Timed out for ${durationText}`,
          },
        ],
      },
      config.confirmation.timeoutSeconds,
    );
  }

  /**
   * Re-checks the clicker against live roles and config and the action's
   * state. Responds and returns `null` when the click must stop here.
   */
  private async checkConfirmGate(
    input: ServerAdminClickInput,
    responder: ServerAdminInteractionResponder,
  ): Promise<{
    action: PendingAdminAction;
    config: ResolvedServerAdminConfig;
  } | null> {
    const { actionId, guild, clicker } = input;
    const action = this.store.get(actionId);
    if (!action) {
      await responder.replyEphemeral("This admin action no longer exists.");
      return null;
    }
    const guildConfig = this.getGuildConfig(guild.id);
    const config = resolveServerAdminConfig(guildConfig);
    const allowed = canConfirm(clicker, action, config, guild);
    if (!allowed.ok) {
      await responder.replyEphemeral(allowed.message);
      return null;
    }
    const meta = ADMIN_ACTION_METADATA[action.kind.type];
    if (
      !isServerAdminScopeEnabled(guildConfig, meta.scope, {
        destructive: meta.destructive,
      })
    ) {
      await responder.replyEphemeral(
        "This kind of admin action is no longer enabled in this server.",
      );
      return null;
    }
    if (action.status === "executing") {
      await responder.replyEphemeral(
        "This admin action is already being executed.",
      );
      return null;
    }
    if (action.status !== "pending") {
      await responder.updateCard(buildCardForAction(action));
      return null;
    }
    return { action, config };
  }

  /** For high-risk actions, shows the modal or validates its typed text. */
  private async passesHighRiskGate(
    action: PendingAdminAction,
    config: ResolvedServerAdminConfig,
    input: ServerAdminClickInput,
    responder: ServerAdminInteractionResponder,
  ): Promise<boolean> {
    if (
      action.risk !== "high" ||
      !config.confirmation.requireModalForHighRisk
    ) {
      return true;
    }
    if (input.modalText === undefined) {
      await responder.showModal(buildHighRiskConfirmModal(action));
      return false;
    }
    if (
      !isModalConfirmationValid(
        input.modalText,
        SERVER_ADMIN_MODAL_CONFIRM_WORD,
      )
    ) {
      await responder.replyEphemeral(
        `Confirmation text did not match. Type ${SERVER_ADMIN_MODAL_CONFIRM_WORD} exactly to proceed.`,
      );
      return false;
    }
    return true;
  }

  private checkTimeoutTarget(
    caller: AdminMemberLike,
    target: TimeoutTargetMemberLike,
    botMember: AdminMemberLike,
    guild: AdminGuildLike,
    durationMinutes: number | null,
  ): ServerAdminDenial | null {
    const ceiling = checkTargetMemberCeiling(caller, target, botMember, guild, {
      punitive: ADMIN_ACTION_METADATA["member.timeout"].punitive,
    });
    if (!ceiling.ok) {
      return deny(ceiling.code, ceiling.message);
    }
    if (target.permissions.has(PermissionFlagsBits.Administrator)) {
      return deny(
        "target_is_administrator",
        "Discord does not allow timing out members with Administrator.",
      );
    }
    if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
      return deny(
        "bot_missing_permission",
        "The bot is missing the Moderate Members (Timeout Members) permission.",
      );
    }
    if (durationMinutes === null) {
      const until = target.communicationDisabledUntilTimestamp;
      if (until === null || until <= this.now()) {
        return deny(
          "target_not_timed_out",
          "That member is not currently timed out.",
        );
      }
    }
    return null;
  }

  private async execute(
    action: PendingAdminAction,
    confirmer: ServerAdminOperatorLike,
    guild: AdminGuildLike,
  ): Promise<PendingAdminAction> {
    let status: "executed" | "failed";
    let message: string;
    try {
      const outcome = await this.executeMemberTimeout(action, confirmer, guild);
      status = outcome.ok ? "executed" : "failed";
      message = outcome.message;
    } catch (error) {
      this.logger.error(`${LOG_PREFIX} Action ${action.id} failed:`, error);
      status = "failed";
      message = describeExecutionError(error);
    }
    const marked = this.store.markResult(action.id, { status, message });
    if (marked.ok) {
      return marked.action;
    }
    return {
      ...action,
      status,
      resultMessage: message,
      resolvedAt: this.now(),
    };
  }

  private async executeMemberTimeout(
    action: PendingAdminAction,
    confirmer: ServerAdminOperatorLike,
    guild: AdminGuildLike,
  ): Promise<{ ok: boolean; message: string }> {
    const { kind } = action;
    const botMember = await this.gateway.fetchBotMember(guild.id);
    if (!botMember) {
      return {
        ok: false,
        message: "Could not resolve the bot's own member in this server.",
      };
    }
    const target = await this.gateway.fetchMember(guild.id, kind.targetUserId);
    if (!target) {
      return { ok: false, message: "The member is no longer in this server." };
    }
    const durationMinutes =
      kind.durationMs === null ? null : kind.durationMs / MS_PER_MINUTE;
    const recheck = this.checkTimeoutTarget(
      confirmer,
      target,
      botMember,
      guild,
      durationMinutes,
    );
    if (recheck) {
      return { ok: false, message: recheck.message };
    }
    await target.timeout(kind.durationMs, buildAuditReason(action, confirmer));
    return {
      ok: true,
      message:
        kind.durationMs === null
          ? `Cleared the timeout for ${target.user.tag}.`
          : `Timed out ${target.user.tag} for ${formatTimeoutDuration(kind.durationMs / MS_PER_MINUTE)}.`,
    };
  }

  /** Edits the card through the interaction, falling back to a direct message edit. */
  private async updateCardSafely(
    responder: ServerAdminInteractionResponder,
    action: PendingAdminAction,
  ): Promise<void> {
    const card = buildCardForAction(action);
    try {
      await responder.updateCard(card);
      return;
    } catch (error) {
      this.logger.warn(
        `${LOG_PREFIX} Could not update card via interaction for action ${action.id}:`,
        error,
      );
    }
    if (!action.cardMessageId) {
      return;
    }
    try {
      await this.gateway.editMessage(
        action.channelId,
        action.cardMessageId,
        card,
      );
    } catch (error) {
      this.logger.warn(
        `${LOG_PREFIX} Could not edit card message for action ${action.id}:`,
        error,
      );
    }
  }

  private async postAuditLog(
    action: PendingAdminAction,
    config: ResolvedServerAdminConfig,
  ): Promise<void> {
    if (!config.auditLogChannelId) {
      return;
    }
    try {
      await this.gateway.sendMessage(action.guildId, config.auditLogChannelId, {
        embeds: [buildAuditLogEmbed(action)],
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      this.logger.warn(
        `${LOG_PREFIX} Could not post audit log for action ${action.id}:`,
        error,
      );
    }
  }

  private emitMetrics(action: PendingAdminAction): void {
    try {
      this.metrics.emitActivity({
        type: "moderation_action",
        botId: "bot",
        guildId: action.guildId,
        channelId: action.channelId,
        userId: action.resolvedByUserId ?? action.requestedByUserId,
        summary: `Server admin ${action.kind.type} ${action.status}: ${action.summary}`,
        metadata: {
          actionId: action.id,
          source: action.source,
          risk: action.risk,
          status: action.status,
        },
      });
    } catch (error) {
      this.logger.warn(`${LOG_PREFIX} Could not emit metrics:`, error);
    }
  }

  private async renderExpired(action: PendingAdminAction): Promise<void> {
    if (!action.cardMessageId) {
      return;
    }
    try {
      await this.gateway.editMessage(
        action.channelId,
        action.cardMessageId,
        buildCardForAction(action),
      );
    } catch (error) {
      this.logger.warn(
        `${LOG_PREFIX} Could not update expired card for action ${action.id}:`,
        error,
      );
    }
  }
}

/** Default gateway backed by a discord.js client. */
export function createDiscordServerAdminGateway(
  client: Client,
): ServerAdminDiscordGateway {
  async function resolveGuild(guildId: string) {
    return (
      client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId))
    );
  }
  return {
    async fetchMember(guildId, userId) {
      try {
        const guild = await resolveGuild(guildId);
        return await guild.members.fetch(userId);
      } catch (error) {
        if (isUnknownMemberDiscordError(error)) {
          return null;
        }
        throw error;
      }
    },
    async fetchBotMember(guildId) {
      try {
        const guild = await resolveGuild(guildId);
        return guild.members.me ?? (await guild.members.fetchMe());
      } catch (error) {
        if (isUnknownMemberDiscordError(error)) {
          return null;
        }
        throw error;
      }
    },
    async editMessage(channelId, messageId, payload) {
      const channel = await client.channels.fetch(channelId);
      if (channel?.isTextBased()) {
        await channel.messages.edit(messageId, payload);
      }
    },
    async sendMessage(guildId, channelId, payload) {
      const guild = await resolveGuild(guildId);
      const channel = await guild.channels.fetch(channelId);
      if (channel?.isSendable()) {
        await channel.send(payload);
      }
    },
  };
}

let serverAdminServiceInstance: ServerAdminService | null = null;

/** Shared service used by the capability, admin tools, and `/admin`. `null` until the capability initializes it. */
export function getServerAdminService(): ServerAdminService | null {
  return serverAdminServiceInstance;
}

export function setServerAdminService(
  service: ServerAdminService | null,
): void {
  serverAdminServiceInstance = service;
}
