import type { Client, Guild, GuildMember, TextBasedChannel } from "discord.js";
import type { BotGuildConfig } from "../config/types";
import type { PendingAdminAction } from "../services/server-admin/types";

/** Entry point that produced a tool request. */
export type ToolRequestSource = "chat" | "slash" | "voice";

/**
 * Request-scoped data handed to every tool. Authority-related fields are
 * optional and fail closed: a missing `member`, `guildConfig`, `source`, or
 * `pendingAdminActions` means the request is not authorized for admin tools.
 */
export interface ToolExecutionContext {
  botId: string;
  client?: Client;
  guild?: Guild | null;
  channel?: TextBasedChannel | null;
  messageId?: string;
  author?: {
    id: string;
    username: string;
    displayName: string;
  };
  /** Live guild member of the requester, with current roles. */
  member?: GuildMember | null;
  /** Live guild config for the bot handling the request. */
  guildConfig?: BotGuildConfig;
  source?: ToolRequestSource;
  /**
   * Collector for admin actions staged during this request. Propose tools push
   * into it; the entry point posts one confirmation card per action afterwards.
   */
  pendingAdminActions?: PendingAdminAction[];
  /** User IDs returned by audit logs during this request, for reply formatting. */
  auditLogUserIds?: Set<string>;
}

export type ToolParameterType =
  | "STRING"
  | "NUMBER"
  | "INTEGER"
  | "BOOLEAN"
  | "ARRAY"
  | "OBJECT";

export interface ToolParameterProperty {
  type: ToolParameterType;
  description: string;
  enum?: string[];
  items?: ToolParameterProperty;
  properties?: Record<string, ToolParameterProperty>;
  required?: string[];
}

export interface ToolParameterSchema {
  type: "OBJECT";
  properties: Record<string, ToolParameterProperty>;
  required?: string[];
}

export interface ToolDefinition<
  TArgs = Record<string, unknown>,
  TResult = unknown,
> {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
  /** Optional filter to check if the tool is usable in the given context */
  isAvailable?: (context: ToolExecutionContext) => boolean | Promise<boolean>;
  /** Execution logic for the tool */
  execute: (args: TArgs, context: ToolExecutionContext) => Promise<TResult>;
}
