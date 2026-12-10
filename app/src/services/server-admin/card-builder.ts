import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  TimestampStyles,
  time,
} from "discord.js";
import type {
  AdminActionPreviewField,
  PendingAdminAction,
  PendingAdminActionStatus,
  ServerAdminRiskTier,
} from "./types";

/** Fixed prefix of every server admin component custom id. */
export const SERVER_ADMIN_CUSTOM_ID_PREFIX = "sadm";
/** Custom id of the text input inside the high-risk confirmation modal. */
export const SERVER_ADMIN_MODAL_INPUT_ID = "sadm_confirm_text";
/** Text a moderator types in the high-risk modal unless a target name is used. */
export const SERVER_ADMIN_MODAL_CONFIRM_WORD = "CONFIRM";

export type ServerAdminCustomIdKind = "confirm" | "cancel" | "modal";

export interface ParsedServerAdminCustomId {
  kind: ServerAdminCustomIdKind;
  actionId: string;
}

const CUSTOM_ID_KINDS: ReadonlySet<string> = new Set<ServerAdminCustomIdKind>([
  "confirm",
  "cancel",
  "modal",
]);
/** Store ids are base64url; allow a bounded length so custom ids stay under 100 chars. */
const ACTION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export const SERVER_ADMIN_COLORS = {
  low: 0x3498db,
  medium: 0xf59e0b,
  high: 0xe74c3c,
  executed: 0x2ecc71,
  failed: 0xe74c3c,
  cancelled: 0x95a5a6,
  expired: 0x95a5a6,
  executing: 0x95a5a6,
} as const;

const RISK_LABELS: Record<Exclude<ServerAdminRiskTier, "read">, string> = {
  low: "Low risk",
  medium: "Medium risk",
  high: "High risk",
};

const STATUS_TITLES: Record<
  Exclude<PendingAdminActionStatus, "pending">,
  string
> = {
  executing: "Executing admin action",
  executed: "Admin action executed",
  failed: "Admin action failed",
  cancelled: "Admin action cancelled",
  expired: "Admin action expired",
};

const EMBED_TITLE_MAX = 256;
const EMBED_DESCRIPTION_MAX = 4096;
const EMBED_FIELD_VALUE_MAX = 1024;
const EMBED_FIELD_NAME_MAX = 256;
const MODAL_TITLE_MAX = 45;
const MODAL_LABEL_MAX = 45;
const MS_PER_SECOND = 1000;

export interface ServerAdminCardPayload {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function buildCustomId(
  kind: ServerAdminCustomIdKind,
  actionId: string,
): string {
  if (!ACTION_ID_PATTERN.test(actionId)) {
    throw new Error("Invalid server admin action id.");
  }
  return `${SERVER_ADMIN_CUSTOM_ID_PREFIX}:${kind}:${actionId}`;
}

export function buildConfirmCustomId(actionId: string): string {
  return buildCustomId("confirm", actionId);
}

export function buildCancelCustomId(actionId: string): string {
  return buildCustomId("cancel", actionId);
}

export function buildModalCustomId(actionId: string): string {
  return buildCustomId("modal", actionId);
}

/** True when a custom id belongs to the server admin capability. */
export function isServerAdminCustomId(customId: string): boolean {
  return customId.startsWith(`${SERVER_ADMIN_CUSTOM_ID_PREFIX}:`);
}

/**
 * Parses `sadm:<kind>:<actionId>`. Returns `null` for anything else, including
 * unknown kinds, extra segments, and ids outside the base64url alphabet.
 */
export function parseServerAdminCustomId(
  customId: string,
): ParsedServerAdminCustomId | null {
  const parts = customId.split(":");
  if (parts.length !== 3) {
    return null;
  }
  const [prefix, kind, actionId] = parts;
  if (prefix !== SERVER_ADMIN_CUSTOM_ID_PREFIX || !CUSTOM_ID_KINDS.has(kind)) {
    return null;
  }
  if (!ACTION_ID_PATTERN.test(actionId)) {
    return null;
  }
  return { kind: kind as ServerAdminCustomIdKind, actionId };
}

function relativeTime(epochMs: number): string {
  return time(
    Math.floor(epochMs / MS_PER_SECOND),
    TimestampStyles.RelativeTime,
  );
}

function formatPreviewValue(field: AdminActionPreviewField): string {
  const value =
    field.before === undefined
      ? field.after
      : `${field.before} → ${field.after}`;
  return truncate(value, EMBED_FIELD_VALUE_MAX);
}

function formatUser(userId: string, tag?: string): string {
  return tag
    ? `<@${userId}> ${tag} (\`${userId}\`)`
    : `<@${userId}> (\`${userId}\`)`;
}

function describeTarget(action: PendingAdminAction): string {
  return formatUser(action.kind.targetUserId);
}

function riskColor(risk: ServerAdminRiskTier): number {
  return risk === "read" ? SERVER_ADMIN_COLORS.low : SERVER_ADMIN_COLORS[risk];
}

function riskLabel(risk: ServerAdminRiskTier): string {
  return risk === "read" ? "Read only" : RISK_LABELS[risk];
}

function baseEmbed(action: PendingAdminAction): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setDescription(truncate(action.summary, EMBED_DESCRIPTION_MAX))
    .addFields({
      name: "Target",
      value: describeTarget(action),
      inline: false,
    });
  for (const field of action.preview) {
    embed.addFields({
      name: truncate(field.label, EMBED_FIELD_NAME_MAX),
      value: formatPreviewValue(field),
      inline: false,
    });
  }
  embed.addFields(
    {
      name: "Reason",
      value: truncate(
        action.kind.reason ?? "No reason given",
        EMBED_FIELD_VALUE_MAX,
      ),
      inline: false,
    },
    {
      name: "Requested by",
      value: formatUser(action.requestedByUserId, action.requestedByTag),
      inline: true,
    },
    { name: "Risk", value: riskLabel(action.risk), inline: true },
  );
  return embed;
}

function buildButtons(
  action: PendingAdminAction,
  disabled: boolean,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildConfirmCustomId(action.id))
      .setLabel("Confirm")
      .setStyle(
        action.risk === "high" ? ButtonStyle.Danger : ButtonStyle.Success,
      )
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCancelCustomId(action.id))
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

/** Confirmation card for a `pending` action: risk-tier color, preview, expiry, and live buttons. */
export function buildPendingCard(
  action: PendingAdminAction,
): ServerAdminCardPayload {
  const embed = baseEmbed(action)
    .setTitle(
      truncate(
        `Confirm admin action: ${riskLabel(action.risk)}`,
        EMBED_TITLE_MAX,
      ),
    )
    .setColor(riskColor(action.risk))
    .addFields({
      name: "Expires",
      value: relativeTime(action.expiresAt),
      inline: true,
    })
    .setFooter({ text: `Action ${action.id}` });
  return { embeds: [embed], components: [buildButtons(action, false)] };
}

function describeResolution(action: PendingAdminAction): string {
  const at = action.resolvedAt ? ` ${relativeTime(action.resolvedAt)}` : "";
  const by = action.resolvedByUserId ? ` by <@${action.resolvedByUserId}>` : "";
  switch (action.status) {
    case "executed":
      return `Executed${by}${at}.`;
    case "failed":
      return `Failed${at}: ${action.resultMessage ?? "Unknown error."}`;
    case "cancelled":
      return `Cancelled${by}${at}.`;
    case "expired":
      return `Expired${at} before anyone confirmed it.`;
    default:
      return `In progress${by}.`;
  }
}

/**
 * Card for an action that left `pending`: executed (green), failed (red with
 * the stored safe error message), cancelled or expired (grey). Buttons are disabled.
 */
export function buildResolvedCard(
  action: PendingAdminAction,
): ServerAdminCardPayload {
  if (action.status === "pending") {
    return buildPendingCard(action);
  }
  const embed = baseEmbed(action)
    .setTitle(STATUS_TITLES[action.status])
    .setColor(SERVER_ADMIN_COLORS[action.status])
    .addFields({
      name: "Outcome",
      value: truncate(describeResolution(action), EMBED_FIELD_VALUE_MAX),
      inline: false,
    })
    .setFooter({ text: `Action ${action.id}` });
  if (action.status === "executed" && action.resultMessage) {
    embed.addFields({
      name: "Result",
      value: truncate(action.resultMessage, EMBED_FIELD_VALUE_MAX),
      inline: false,
    });
  }
  return { embeds: [embed], components: [buildButtons(action, true)] };
}

/** Renders the right card for the action's current status. */
export function buildCardForAction(
  action: PendingAdminAction,
): ServerAdminCardPayload {
  return action.status === "pending"
    ? buildPendingCard(action)
    : buildResolvedCard(action);
}

/** Structured audit channel entry for a finished action. */
export function buildAuditLogEmbed(action: PendingAdminAction): EmbedBuilder {
  const color =
    action.status === "executed"
      ? SERVER_ADMIN_COLORS.executed
      : action.status === "failed"
        ? SERVER_ADMIN_COLORS.failed
        : SERVER_ADMIN_COLORS.cancelled;
  return baseEmbed(action)
    .setTitle(
      truncate(
        `Server admin: ${action.kind.type} ${action.status}`,
        EMBED_TITLE_MAX,
      ),
    )
    .setColor(color)
    .addFields(
      { name: "Source", value: action.source, inline: true },
      {
        name: "Outcome",
        value: truncate(describeResolution(action), EMBED_FIELD_VALUE_MAX),
        inline: false,
      },
    )
    .setFooter({ text: `Action ${action.id} in channel ${action.channelId}` })
    .setTimestamp(action.resolvedAt ?? action.createdAt);
}

export interface HighRiskModalOptions {
  /** Text the moderator must type. Defaults to `CONFIRM`; pass a target name to require it instead. */
  expectedText?: string;
}

/** Modal that asks the moderator to type `CONFIRM` or the target name before a high-risk action runs. */
export function buildHighRiskConfirmModal(
  action: PendingAdminAction,
  options: HighRiskModalOptions = {},
): ModalBuilder {
  const expected = options.expectedText ?? SERVER_ADMIN_MODAL_CONFIRM_WORD;
  const input = new TextInputBuilder()
    .setCustomId(SERVER_ADMIN_MODAL_INPUT_ID)
    .setLabel(truncate(`Type ${expected} to proceed`, MODAL_LABEL_MAX))
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(100)
    .setPlaceholder(truncate(expected, 100));
  return new ModalBuilder()
    .setCustomId(buildModalCustomId(action.id))
    .setTitle(truncate(`High risk: ${action.summary}`, MODAL_TITLE_MAX))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(input),
    );
}

/** Checks the typed modal text. Surrounding whitespace is ignored; the match is case sensitive. */
export function isModalConfirmationValid(
  typed: string,
  expectedText: string = SERVER_ADMIN_MODAL_CONFIRM_WORD,
): boolean {
  return typed.trim() === expectedText.trim();
}
