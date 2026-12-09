import type { ModelConfig, SupportedGenAiModel } from "../genAi/types";

export interface GuildEmojisConfig {
  [guildId: string]: {
    /**
     * Emoji symbol to server's custom emoji names
     */
    [emoji: string]: string[];
  };
}

export interface GuildMembersConfigMember {
  username: string;
  name: string;
  gender: string;
}

export interface GuildMembersConfig {
  [guildId: string]: GuildMembersConfigMember[];
}

export interface BotGuildToolsConfig {
  googleSearch?: boolean;
  discord?: boolean;
}

export interface SmartReplyConfig {
  enabled?: boolean;
  mode?: "disabled" | "mentions_and_vocative" | "ambient_intent";
  classifierModel?: ModelConfig;
  chatBotModel?: ModelConfig;
  ambientConfidenceThreshold?: number;
  debounceMs?: number;
  maxDebounceMs?: number;
  sessionTtlSeconds?: number;
  replyStrategy?: "independent" | "coalesced" | "hybrid";
  coalesceWindowMs?: number;
  silenceDurationMinutes?: number;
  ambientRateLimitSeconds?: number;
  ambientSnapshotLimit?: number;
  enableKeywordDismissal?: boolean;
  enableReactionDismissal?: boolean;
  sendTypingBehavior?:
    | "immediate_for_all"
    | "deferred_for_ambient"
    | "disabled";
  threadAutoListen?: boolean;
  optOutTopicTag?: string;
}

export interface RoastFeatureConfig {
  enabled?: boolean;
  defaultLocale?: "vi" | "en-US";
  localeOverride?: "vi" | "en-US";
  maxIntensity?: "mild" | "medium" | "savage";
  allowedChannelIds?: string[];
  ignoredChannelIds?: string[];
  maxPerDay?: number;
  targetShieldCooldownSeconds?: number;
  callerCooldownSeconds?: number;
  allowCounterRoast?: boolean;
}

export interface ModerationCapabilityConfig {
  enabled?: boolean;
}

export interface VoiceBouncerCapabilityConfig {
  enabled?: boolean;
  tagOnlyVoiceChannelIds?: string[];
  tagOnlyCategoryIds?: string[];
  exemptRoleIds?: string[];
  fallbackChannelId?: string;
  action?: "disconnect" | "move";
  warningMessage?: string;
}

export interface MatchmakingCapabilityConfig {
  enabled?: boolean;
  lobbyVoiceChannelId?: string;
  team1VoiceChannelId?: string;
  team2VoiceChannelId?: string;
  matchCategoryId?: string;
  mapPool?: string[];
  defaultKFactor?: number;
  initialElo?: number;
  scoreReportingTimeoutMinutes?: number;
  autoMovePlayers?: boolean;
}

export interface ValorantFeaturesConfig {
  compare?: {
    enabled?: boolean;
  };
  statsSummary?: {
    enabled?: boolean;
    defaultPeriod?: "recent_20" | "current_act" | "all_time";
  };
  autoRecap?: {
    enabled?: boolean;
    channelId?: string;
    minTierAlert?: number;
    sportscasterBanter?: boolean;
  };
  liveScouting?: {
    enabled?: boolean;
    channelId?: string;
    alertOnGameStart?: boolean;
  };
  rankRoleSync?: {
    enabled?: boolean;
    roleMappings?: Record<string, string>;
  };
  tiltProtection?: {
    enabled?: boolean;
    consecutiveLossesThreshold?: number;
    nightOwlHourStart?: number;
    nightOwlHourEnd?: number;
    dmAlert?: boolean;
  };
}

export interface ValorantCapabilityConfig {
  enabled?: boolean;
  features?: ValorantFeaturesConfig;
}

/**
 * Evaluates whether a specific Valorant sub-feature is active for a guild.
 */
export function isValorantFeatureEnabled(
  guildConfig: BotGuildConfig | undefined,
  feature: keyof ValorantFeaturesConfig,
): boolean {
  if (guildConfig?.valorant?.enabled === false) {
    return false;
  }
  const features = guildConfig?.valorant?.features;
  const subFeature = features?.[feature] as { enabled?: boolean } | undefined;
  if (subFeature?.enabled !== undefined) {
    return subFeature.enabled;
  }
  // rankRoleSync is disabled by default; other features are enabled by default
  return feature !== "rankRoleSync";
}

export interface VoiceCompanionCapabilityConfig {
  enabled?: boolean;
  autoJoinChannelId?: string;
  inactivityTimeoutMinutes?: number;
  emptyChannelGraceSeconds?: number;
  modelId?: "gemini-3.8-live";
  voiceName?: "Puck" | "Charon" | "Kore" | "Fenrir" | "Aoede";
  systemInstruction?: string;
  energyThreshold?: number;
  bargeInSensitivity?: "high" | "normal" | "low";
  participationMode?: "ambient" | "addressed_only" | "push_to_talk";
}

/**
 * Evaluates whether Voice Companion capability is active for a guild.
 */
export function isVoiceCompanionEnabled(
  guildConfig: BotGuildConfig | undefined,
): boolean {
  return guildConfig?.voiceCompanion?.enabled === true;
}

/**
 * Per-domain opt-in switches for server administration. Every scope defaults to `false`.
 */
export interface ServerAdminScopesConfig {
  memberModeration?: boolean;
  voiceModeration?: boolean;
  messageModeration?: boolean;
  roleManagement?: boolean;
  channelManagement?: boolean;
  serverSettings?: boolean;
  automodAndEvents?: boolean;
  /** Extra switch required, together with the domain scope, for high-risk destructive operations. */
  destructiveActions?: boolean;
}

/** Name of one server administration scope switch. */
export type ServerAdminScope = keyof ServerAdminScopesConfig;

export interface ServerAdminConfirmationConfig {
  timeoutSeconds?: number;
  requireReason?: boolean;
  requireModalForHighRisk?: boolean;
  allowOtherAuthorizedModToConfirm?: boolean;
}

export interface ServerAdminLimitsConfig {
  maxTimeoutMinutes?: number;
  maxBulkDeleteCount?: number;
  maxPlanSteps?: number;
}

export interface ServerAdminCapabilityConfig {
  enabled?: boolean;
  allowedUserIds?: string[];
  allowedRoleIds?: string[];
  allowGuildOwner?: boolean;
  allowDiscordAdministrators?: boolean;
  protectedRoleIds?: string[];
  protectedChannelIds?: string[];
  auditLogChannelId?: string;
  scopes?: ServerAdminScopesConfig;
  confirmation?: ServerAdminConfirmationConfig;
  limits?: ServerAdminLimitsConfig;
}

/** Fully defaulted server administration config used by domain services. */
export interface ResolvedServerAdminConfig {
  enabled: boolean;
  allowedUserIds: readonly string[];
  allowedRoleIds: readonly string[];
  allowGuildOwner: boolean;
  allowDiscordAdministrators: boolean;
  protectedRoleIds: readonly string[];
  protectedChannelIds: readonly string[];
  auditLogChannelId: string | null;
  scopes: Readonly<Required<ServerAdminScopesConfig>>;
  confirmation: Readonly<Required<ServerAdminConfirmationConfig>>;
  limits: Readonly<Required<ServerAdminLimitsConfig>>;
}

export const SERVER_ADMIN_KILL_SWITCH_ENV = "ENABLE_SERVER_ADMIN_CAPABILITY";
export const SERVER_ADMIN_DEFAULT_TIMEOUT_SECONDS = 90;
/** Discord caps member timeouts at 28 days. */
export const SERVER_ADMIN_DEFAULT_MAX_TIMEOUT_MINUTES = 40_320;
export const SERVER_ADMIN_DEFAULT_MAX_BULK_DELETE_COUNT = 50;
export const SERVER_ADMIN_DEFAULT_MAX_PLAN_STEPS = 10;

export const SERVER_ADMIN_SCOPE_NAMES: readonly ServerAdminScope[] = [
  "memberModeration",
  "voiceModeration",
  "messageModeration",
  "roleManagement",
  "channelManagement",
  "serverSettings",
  "automodAndEvents",
  "destructiveActions",
];

function isServerAdminKillSwitchActive(): boolean {
  return process.env[SERVER_ADMIN_KILL_SWITCH_ENV] === "false";
}

/**
 * Process-wide gate for server administration. Returns `false` while the
 * `ENABLE_SERVER_ADMIN_CAPABILITY=false` kill switch is set. Guilds still need
 * their own `serverAdmin.enabled` opt-in.
 */
export function isServerAdminGloballyAllowed(): boolean {
  return !isServerAdminKillSwitchActive();
}

function pickPositiveOrDefault(
  value: number | undefined,
  fallback: number,
): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function resolveServerAdminScopes(
  scopes: ServerAdminScopesConfig | undefined,
): Required<ServerAdminScopesConfig> {
  const resolved = {} as Required<ServerAdminScopesConfig>;
  for (const scope of SERVER_ADMIN_SCOPE_NAMES) {
    resolved[scope] = scopes?.[scope] === true;
  }
  return resolved;
}

/**
 * Applies owner-decided defaults to a guild's `serverAdmin` config.
 * `enabled` is forced to `false` while the env kill switch is active.
 * Booleans that grant access only become `true` when explicitly set, except
 * `allowGuildOwner` and `requireModalForHighRisk` which default to `true`.
 */
export function resolveServerAdminConfig(
  guildConfig: BotGuildConfig | undefined,
): ResolvedServerAdminConfig {
  const {
    enabled,
    allowedUserIds = [],
    allowedRoleIds = [],
    allowGuildOwner,
    allowDiscordAdministrators,
    protectedRoleIds = [],
    protectedChannelIds = [],
    auditLogChannelId,
    scopes,
    confirmation = {},
    limits = {},
  } = guildConfig?.serverAdmin ?? {};

  return {
    enabled: enabled === true && !isServerAdminKillSwitchActive(),
    allowedUserIds: [...allowedUserIds],
    allowedRoleIds: [...allowedRoleIds],
    allowGuildOwner: allowGuildOwner !== false,
    allowDiscordAdministrators: allowDiscordAdministrators === true,
    protectedRoleIds: [...protectedRoleIds],
    protectedChannelIds: [...protectedChannelIds],
    auditLogChannelId: auditLogChannelId || null,
    scopes: resolveServerAdminScopes(scopes),
    confirmation: {
      timeoutSeconds: pickPositiveOrDefault(
        confirmation.timeoutSeconds,
        SERVER_ADMIN_DEFAULT_TIMEOUT_SECONDS,
      ),
      requireReason: confirmation.requireReason === true,
      requireModalForHighRisk: confirmation.requireModalForHighRisk !== false,
      allowOtherAuthorizedModToConfirm:
        confirmation.allowOtherAuthorizedModToConfirm === true,
    },
    limits: {
      maxTimeoutMinutes: Math.min(
        pickPositiveOrDefault(
          limits.maxTimeoutMinutes,
          SERVER_ADMIN_DEFAULT_MAX_TIMEOUT_MINUTES,
        ),
        SERVER_ADMIN_DEFAULT_MAX_TIMEOUT_MINUTES,
      ),
      maxBulkDeleteCount: pickPositiveOrDefault(
        limits.maxBulkDeleteCount,
        SERVER_ADMIN_DEFAULT_MAX_BULK_DELETE_COUNT,
      ),
      maxPlanSteps: pickPositiveOrDefault(
        limits.maxPlanSteps,
        SERVER_ADMIN_DEFAULT_MAX_PLAN_STEPS,
      ),
    },
  };
}

/**
 * Evaluates whether server administration is switched on for a guild at all.
 * Fails closed: requires `serverAdmin.enabled === true` and no env kill switch.
 */
export function isServerAdminEnabled(
  guildConfig: BotGuildConfig | undefined,
): boolean {
  if (isServerAdminKillSwitchActive()) {
    return false;
  }
  return guildConfig?.serverAdmin?.enabled === true;
}

/**
 * Evaluates whether a server administration scope is active for a guild.
 * Fails closed: the env kill switch, a missing opt-in, or a scope not set to
 * exactly `true` all return `false`. Destructive operations also require
 * `scopes.destructiveActions === true`.
 */
export function isServerAdminScopeEnabled(
  guildConfig: BotGuildConfig | undefined,
  scope: ServerAdminScope,
  options: { destructive?: boolean } = {},
): boolean {
  const { destructive = false } = options;
  if (!isServerAdminEnabled(guildConfig)) {
    return false;
  }
  const scopes = guildConfig?.serverAdmin?.scopes;
  if (scopes?.[scope] !== true) {
    return false;
  }
  return !destructive || scopes.destructiveActions === true;
}

export interface BotGuildConfig {
  botName?: string;
  /** When true, `botName` stays the primary name and the live guild nickname becomes an alias. */
  lockName?: boolean;
  personalization?: string;
  personalizationMode?: "overwrite_identity" | "extend" | "overwrite_all";
  chatBotModel?: ModelConfig;
  replyChannelIds: string[];
  ignoredChannelIds: string[];
  respondToMentions: boolean;
  systemInstruction?: string;
  replyDelay?: number;
  localeOverride?: "vi" | "en-US";
  tools?: BotGuildToolsConfig;
  smartReply?: SmartReplyConfig;
  roast?: RoastFeatureConfig;
  moderation?: ModerationCapabilityConfig;
  voiceBouncer?: VoiceBouncerCapabilityConfig;
  matchmaking?: MatchmakingCapabilityConfig;
  valorant?: ValorantCapabilityConfig;
  voiceCompanion?: VoiceCompanionCapabilityConfig;
  serverAdmin?: ServerAdminCapabilityConfig;
}

export interface BotGuildsConfig {
  [guildId: string]: BotGuildConfig;
}

export interface BotConfig {
  guilds: BotGuildsConfig;
}

export interface BotsConfig {
  chatBot: BotConfig;
  policeBot: BotConfig;
  [botId: string]: BotConfig;
}

export interface AiSafetySettingsConfig {
  safetySettings: {
    category: string;
    threshold: string;
  }[];
}

export type CheckInLeaderboardConfig = string;
export type AiApiEndpointConfig = string;
export type AiProjectIdConfig = string;
export type AiModelIdConfig = SupportedGenAiModel;
export type AiLocationIdConfig = string;
export type AiProviderConfig = "google-genai" | "vertex" | "antigravity";

export type AiMaxOutputTokens = number;
export type AiMaxConversationHistoryConfig = number;
export type MemoryStoreTypeConfig = "directus" | "local" | "firestore";
