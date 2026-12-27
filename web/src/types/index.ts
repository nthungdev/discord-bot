export type UserRole = "SUPER_ADMIN" | "GUILD_ADMIN" | "VIEWER";

export interface DiscordUserProfile {
  id: string;
  username: string;
  discriminator: string;
  globalName?: string | null;
  avatar?: string | null;
}

export interface GuildPermissionSummary {
  id: string;
  name: string;
  icon?: string | null;
  owner: boolean;
  permissions: string;
  canManage: boolean;
}

export interface UserSession {
  user: DiscordUserProfile;
  role: UserRole;
  guilds: GuildPermissionSummary[];
  expiresAt: number;
}

export type BotType = "chatBot" | "policeBot" | "custom";
export type BotLifecycleStatus =
  | "STOPPED"
  | "INITIALIZING"
  | "ONLINE"
  | "RECONNECTING"
  | "ERROR";

export interface BotCapabilitySummary {
  id: string;
  name: string;
  enabled: boolean;
  description?: string;
}

export interface BotRuntimeMetrics {
  id: string;
  name: string;
  botType: BotType;
  status: BotLifecycleStatus;
  clientId: string;
  autoStart: boolean;
  userTag?: string;
  avatarUrl?: string;
  gatewayPingMs: number;
  uptimeSeconds: number;
  joinedGuildsCount: number;
  totalChannelsCount: number;
  messageCount24h: number;
  errorCount24h: number;
  lastError?: string;
  lastStartedAt?: number;
  assignedGuildIds: string[];
  tokenMasked: string;
  capabilities?: BotCapabilitySummary[];
}

export interface ProcessTelemetry {
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  uptimeSeconds: number;
  nodeVersion: string;
  platform: string;
}

export interface DashboardStats {
  totalBots: number;
  onlineBots: number;
  totalGuilds: number;
  totalMessagesToday: number;
  avgGatewayPingMs: number;
  process: ProcessTelemetry;
  bots: BotRuntimeMetrics[];
}

export interface ActivityLogEvent {
  id: string;
  timestamp: number;
  type:
    | "message_received"
    | "bot_replied"
    | "moderation_action"
    | "command_executed"
    | "bot_status_changed"
    | "error";
  botId: string;
  guildId?: string;
  channelId?: string;
  userId?: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface GuildChannelSummary {
  id: string;
  name: string;
  type: number;
  parentId?: string | null;
  isText: boolean;
  isVoice: boolean;
}

export interface BotGuildConfig {
  botName?: string;
  lockName?: boolean;
  personalization?: string;
  personalizationMode?: "overwrite_identity" | "extend" | "overwrite_all";
  replyChannelIds: string[];
  ignoredChannelIds: string[];
  respondToMentions: boolean;
  systemInstruction?: string;
  replyDelay?: number;
  tools?: {
    googleSearch?: boolean;
    discord?: boolean;
  };
  smartReply?: {
    enabled?: boolean;
    mode?: "disabled" | "mentions_and_vocative" | "ambient_intent";
    ambientConfidenceThreshold?: number;
    debounceMs?: number;
    maxDebounceMs?: number;
    replyStrategy?: "independent" | "coalesced" | "hybrid";
    silenceDurationMinutes?: number;
    enableKeywordDismissal?: boolean;
  };
  roast?: {
    enabled?: boolean;
    defaultLocale?: "vi" | "en-US";
    maxIntensity?: "mild" | "medium" | "savage";
    allowedChannelIds?: string[];
    ignoredChannelIds?: string[];
    targetShieldCooldownSeconds?: number;
    callerCooldownSeconds?: number;
    allowCounterRoast?: boolean;
  };
}

export interface JoinedGuildDetail {
  id: string;
  name: string;
  icon?: string | null;
  memberCount: number;
  channels: GuildChannelSummary[];
  botConfig?: BotGuildConfig;
}

export type ConfigSource = "directus" | "remote-config" | "local";

export interface ConfigResponse {
  ok: boolean;
  config: Record<string, unknown>;
  source: ConfigSource;
  lastFetchedAt: number;
  directusUrl: string | null;
}

export interface ConfigReloadResponse {
  ok: boolean;
  message: string;
  source: ConfigSource;
  lastFetchedAt: number;
}

export interface StoredChatMessage {
  author: "bot" | "user";
  content: string;
  userId?: string;
  username?: string;
  displayName?: string;
  timestamp: number;
}

export interface GuildCustomEmoji {
  id: string;
  name: string;
  animated: boolean;
  url: string;
}

export interface EmojiAiSuggestion {
  customEmojiName: string;
  standardEmojis: string[];
  reason: string;
}

export type EmojiAiSuggestScope = "unmapped" | "selected" | "all";

export interface GuildEmojisResponse {
  ok: boolean;
  guildId: string;
  emojis: GuildCustomEmoji[];
  mapping: Record<string, string[]>;
  orphanedEmojis: string[];
}

export interface UpdateGuildEmojisResponse {
  ok: boolean;
  guildId: string;
  persistedTo: ConfigSource;
  mapping: Record<string, string[]>;
  message: string;
}

export interface AiEmojiSuggestResponse {
  ok: boolean;
  guildId: string;
  suggestions: EmojiAiSuggestion[];
  analyzedCount: number;
}
