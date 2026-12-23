import {
  Client,
  Events,
  GatewayIntentBits,
  type GuildMember,
  type Interaction,
  type Message,
  type MessageReaction,
  type PartialMessageReaction,
  Partials,
  type PartialUser,
  type User,
  type VoiceState,
} from "discord.js";
import { Config, ConfigParameter } from "../config";
import {
  isServerAdminEnabled,
  isServerAdminGloballyAllowed,
} from "../config/types";
import { createCacheOptions } from "../discord/client-options";
import { getMetricsService } from "../services/metrics";
import type { BotLifecycleStatus, JoinedGuildDetail } from "../shared";
import { ChatCapability } from "./chat-capability";
import { MatchmakingCapability } from "./matchmaking-capability";
import { ModerationCapability } from "./moderation-capability";
import { RoleCapability } from "./role-capability";
import { ServerAdminCapability } from "./server-admin-capability";
import type { IBotCapability } from "./types";
import { ValorantCapability } from "./valorant-capability";
import { VoiceBouncerCapability } from "./voice-bouncer-capability";
import { VoiceCompanionCapability } from "./voice-companion-capability";

export interface GuildCustomEmojiInfo {
  id: string;
  name: string;
  animated: boolean;
  url: string;
}

/**
 * Unified Discord Bot Engine
 * Coordinates Discord Gateway connection, capability registration, and event pipeline dispatch.
 */
export class DiscordBotEngine {
  private client: Client;
  private capabilities: IBotCapability[] = [];
  private status: BotLifecycleStatus = "STOPPED";
  private startTime = 0;
  private token = "";
  private eventsBound = false;

  constructor(client?: Client) {
    this.client =
      client ??
      new Client({
        ...createCacheOptions(),
        intents: [
          GatewayIntentBits.Guilds,
          GatewayIntentBits.GuildMessages,
          GatewayIntentBits.MessageContent,
          GatewayIntentBits.GuildMembers,
          GatewayIntentBits.GuildVoiceStates,
          GatewayIntentBits.GuildMessageReactions,
        ],
        partials: [
          Partials.Message,
          Partials.Channel,
          Partials.Reaction,
          Partials.User,
        ],
      });

    // Register built-in capabilities in pipeline priority order
    const enablePoliceCapability =
      process.env.ENABLE_POLICE_CAPABILITY === "true";

    if (enablePoliceCapability) {
      this.registerCapability(new ModerationCapability());
    } else {
      console.info(
        "[DiscordBotEngine] Police capabilities (ModerationCapability / Popogon) are turned off.",
      );
    }

    this.registerCapability(new RoleCapability());

    if (isServerAdminGloballyAllowed()) {
      this.registerCapability(new ServerAdminCapability());
    } else {
      console.info(
        "[DiscordBotEngine] Server admin capability is turned off by ENABLE_SERVER_ADMIN_CAPABILITY=false.",
      );
    }

    this.registerCapability(new ChatCapability());
    this.registerCapability(new VoiceBouncerCapability());
    this.registerCapability(new MatchmakingCapability());
    this.registerCapability(new ValorantCapability());
    this.registerCapability(new VoiceCompanionCapability());
  }

  /**
   * Registers a capability module into the engine pipeline.
   */
  public registerCapability(capability: IBotCapability): void {
    this.capabilities.push(capability);
  }

  /**
   * Gets all registered capabilities.
   */
  public getCapabilities(): readonly IBotCapability[] {
    return this.capabilities;
  }

  /**
   * Gets the underlying Discord.js client.
   */
  public getClient(): Client {
    return this.client;
  }

  /**
   * Initializes capabilities, binds event pipeline, and logs into Discord Gateway.
   */
  public async start(token?: string): Promise<void> {
    const activeToken = token || process.env.DISCORD_TOKEN;
    if (!activeToken) {
      throw new Error(
        "No Discord bot token provided. Please set DISCORD_TOKEN in environment variables.",
      );
    }
    this.token = activeToken;
    this.status = "INITIALIZING";

    const config = Config.getInstance();

    // Initialize all capabilities
    for (const capability of this.capabilities) {
      await capability.init(this.client, config);
    }

    this.bindEvents();

    try {
      await this.client.login(this.token);
      this.status = "ONLINE";
      this.startTime = Date.now();
      console.info(
        `[DiscordBotEngine] Successfully connected as ${this.client.user?.tag}`,
      );

      getMetricsService().emitActivity({
        botId: "bot",
        type: "bot_status_changed",
        summary: `Bot connected as ${this.client.user?.tag}`,
      });
    } catch (error) {
      this.status = "ERROR";
      console.error("[DiscordBotEngine] Gateway connection error:", error);
      throw error;
    }
  }

  /**
   * Restarts the Discord client connection cleanly.
   */
  public async restart(): Promise<void> {
    console.info("[DiscordBotEngine] Restarting Gateway connection...");
    this.status = "RECONNECTING";
    try {
      this.client.destroy();
      await this.start(this.token);
    } catch (error) {
      this.status = "ERROR";
      throw error;
    }
  }

  /**
   * Disconnects the bot and cleans up all capabilities.
   */
  public async destroy(): Promise<void> {
    for (const capability of this.capabilities) {
      if (capability.destroy) {
        await capability.destroy();
      }
    }
    this.unbindEvents();
    this.client.destroy();
    this.status = "STOPPED";
  }

  /**
   * Returns current real-time telemetry metrics.
   */
  public getRuntimeMetrics(): import("../shared").BotRuntimeMetrics {
    const isOnline = this.status === "ONLINE" && this.client.isReady();
    const tokenMasked = this.token
      ? `${this.token.substring(0, 6)}...${this.token.substring(this.token.length - 4)}`
      : "******";
    let totalChannelsCount = 0;
    for (const guild of this.client.guilds.cache.values()) {
      totalChannelsCount += guild.channels.cache.size;
    }

    return {
      id: "bot",
      name: this.client.user?.username ?? "Discord Bot",
      botType: "chatBot",
      status: isOnline ? "ONLINE" : this.status,
      clientId: process.env.DISCORD_CLIENT_ID ?? "",
      autoStart: true,
      userTag: this.client.user?.tag,
      avatarUrl: this.client.user?.displayAvatarURL(),
      gatewayPingMs: this.client.ws.ping >= 0 ? this.client.ws.ping : 0,
      uptimeSeconds:
        this.startTime > 0
          ? Math.floor((Date.now() - this.startTime) / 1000)
          : 0,
      joinedGuildsCount: this.client.guilds.cache.size,
      totalChannelsCount,
      messageCount24h: 0,
      errorCount24h: 0,
      assignedGuildIds: Array.from(this.client.guilds.cache.keys()),
      tokenMasked,
      capabilities: (() => {
        let isVoiceBouncerEnabled = false;
        let isMatchmakingEnabled = false;
        let isValorantEnabled = true;
        let isVoiceCompanionEnabled = false;
        let isServerAdminActive = false;
        try {
          const botsConfig = Config.getInstance().getConfigValue(
            ConfigParameter.bots,
          );
          const guilds = botsConfig?.chatBot?.guilds || {};
          const guildList = Object.values(guilds);
          isVoiceBouncerEnabled = guildList.some(
            (g) => g.voiceBouncer?.enabled === true,
          );
          isMatchmakingEnabled = guildList.some(
            (g) => g.matchmaking?.enabled === true,
          );
          isValorantEnabled = guildList.some(
            (g) => g.valorant?.enabled !== false,
          );
          isVoiceCompanionEnabled = guildList.some(
            (g) => g.voiceCompanion?.enabled === true,
          );
          isServerAdminActive = guildList.some((g) => isServerAdminEnabled(g));
        } catch {
          // Ignore uninitialized config in unit tests
        }

        const enabledById: Record<string, boolean> = {
          "voice-bouncer": isVoiceBouncerEnabled,
          matchmaking: isMatchmakingEnabled,
          moderation: process.env.ENABLE_POLICE_CAPABILITY === "true",
          valorant: isValorantEnabled,
          "voice-companion": isVoiceCompanionEnabled,
          "server-admin": isServerAdminActive,
        };

        return this.capabilities.map((cap) => {
          const isEnabled = enabledById[cap.id] ?? true;
          return {
            id: cap.id,
            name: cap.name,
            enabled: isEnabled,
          };
        });
      })(),
    };
  }

  /**
   * Inspects detailed guild channel topologies and permissions for connected servers.
   */
  public getJoinedGuildDetails(): JoinedGuildDetail[] {
    return this.client.guilds.cache.map((guild) => {
      const channels = guild.channels.cache
        .filter((ch) => ch.isTextBased() || ch.isVoiceBased())
        .map((ch) => ({
          id: ch.id,
          name: ch.name,
          type: ch.type,
          isVoice: ch.isVoiceBased(),
          isText: ch.isTextBased(),
          parentId: ch.parentId,
        }));

      return {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL(),
        memberCount: guild.memberCount,
        ownerId: guild.ownerId,
        joinedAt: guild.joinedTimestamp,
        channels,
      };
    });
  }

  /**
   * Returns live custom emojis cached for a Discord guild, sorted alphabetically by name.
   */
  public getGuildEmojis(guildId: string): GuildCustomEmojiInfo[] {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) {
      return [];
    }

    const emojis: GuildCustomEmojiInfo[] = [];
    for (const emoji of guild.emojis.cache.values()) {
      if (!emoji.name) {
        continue;
      }
      emojis.push({
        id: emoji.id,
        name: emoji.name,
        animated: Boolean(emoji.animated),
        url: emoji.imageURL(),
      });
    }

    return emojis.sort((a, b) => a.name.localeCompare(b.name));
  }

  private handleClientReady = (readyClient: Client<true>): void => {
    console.info(`[DiscordBotEngine] Client ready: @${readyClient.user.tag}`);
  };

  private handleMessageCreate = (message: Message): void => {
    this.dispatchMessagePipeline(message).catch((error) => {
      console.error(
        "[DiscordBotEngine] Uncaught error in message pipeline:",
        error,
      );
    });
  };

  private handleInteractionCreate = (interaction: Interaction): void => {
    console.info(
      `[DiscordBotEngine] Interaction received: id=${interaction.id}, type=${interaction.type}, isCommand=${interaction.isCommand()}, isButton=${interaction.isButton()}`,
    );
    this.dispatchInteractionPipeline(interaction).catch((error) => {
      console.error(
        "[DiscordBotEngine] Uncaught error in interaction pipeline:",
        error,
      );
    });
  };

  private handleVoiceStateUpdate = (
    oldState: VoiceState,
    newState: VoiceState,
  ): void => {
    this.dispatchVoiceStatePipeline(oldState, newState).catch((error) => {
      console.error(
        "[DiscordBotEngine] Uncaught error in voice state pipeline:",
        error,
      );
    });
  };

  private handleGuildMemberAdd = (member: GuildMember): void => {
    this.dispatchGuildMemberAddPipeline(member).catch((error) => {
      console.error(
        "[DiscordBotEngine] Uncaught error in GuildMemberAdd pipeline:",
        error,
      );
    });
  };

  private handleMessageReactionAdd = async (
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ): Promise<void> => {
    try {
      await this.dispatchReactionAddPipeline(reaction, user);
    } catch (error) {
      console.error(
        "[DiscordBotEngine] Uncaught error in MessageReactionAdd pipeline:",
        error,
      );
    }
  };

  private handleMessageReactionRemove = async (
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ): Promise<void> => {
    try {
      await this.dispatchReactionRemovePipeline(reaction, user);
    } catch (error) {
      console.error(
        "[DiscordBotEngine] Uncaught error in MessageReactionRemove pipeline:",
        error,
      );
    }
  };

  private bindEvents(): void {
    if (this.eventsBound) return;
    this.eventsBound = true;

    this.client.once(Events.ClientReady, this.handleClientReady);
    this.client.on(Events.MessageCreate, this.handleMessageCreate);
    this.client.on(Events.InteractionCreate, this.handleInteractionCreate);
    this.client.on(Events.VoiceStateUpdate, this.handleVoiceStateUpdate);
    this.client.on(Events.GuildMemberAdd, this.handleGuildMemberAdd);
    this.client.on(Events.MessageReactionAdd, this.handleMessageReactionAdd);
    this.client.on(
      Events.MessageReactionRemove,
      this.handleMessageReactionRemove,
    );
  }

  private unbindEvents(): void {
    if (!this.eventsBound) return;
    this.eventsBound = false;

    const off = this.client.off ?? this.client.removeListener;
    if (typeof off === "function") {
      off.call(this.client, Events.ClientReady, this.handleClientReady);
      off.call(this.client, Events.MessageCreate, this.handleMessageCreate);
      off.call(
        this.client,
        Events.InteractionCreate,
        this.handleInteractionCreate,
      );
      off.call(
        this.client,
        Events.VoiceStateUpdate,
        this.handleVoiceStateUpdate,
      );
      off.call(this.client, Events.GuildMemberAdd, this.handleGuildMemberAdd);
      off.call(
        this.client,
        Events.MessageReactionAdd,
        this.handleMessageReactionAdd,
      );
      off.call(
        this.client,
        Events.MessageReactionRemove,
        this.handleMessageReactionRemove,
      );
    }
  }

  private async dispatchGuildMemberAddPipeline(
    member: GuildMember,
  ): Promise<void> {
    for (const capability of this.capabilities) {
      if (!capability.handleGuildMemberAdd) continue;
      try {
        await capability.handleGuildMemberAdd(member);
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleGuildMemberAdd:`,
          error,
        );
      }
    }
  }

  private async dispatchReactionAddPipeline(
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ): Promise<void> {
    for (const capability of this.capabilities) {
      if (!capability.handleReactionAdd) continue;
      try {
        await capability.handleReactionAdd(reaction, user);
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleReactionAdd:`,
          error,
        );
      }
    }
  }

  private async dispatchReactionRemovePipeline(
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ): Promise<void> {
    for (const capability of this.capabilities) {
      if (!capability.handleReactionRemove) continue;
      try {
        await capability.handleReactionRemove(reaction, user);
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleReactionRemove:`,
          error,
        );
      }
    }
  }

  private async dispatchMessagePipeline(message: Message): Promise<void> {
    if (message.author.bot) return;

    const guildConfig = message.guildId
      ? Config.getInstance().getBotGuildConfig("chatBot", message.guildId)
      : undefined;

    for (const capability of this.capabilities) {
      if (!capability.handleMessage) continue;
      try {
        const intercepted = await capability.handleMessage(
          message,
          guildConfig,
        );
        if (intercepted === true) {
          break;
        }
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleMessage:`,
          error,
        );
      }
    }
  }

  private async dispatchInteractionPipeline(
    interaction: Interaction,
  ): Promise<void> {
    const guildConfig = interaction.guildId
      ? Config.getInstance().getBotGuildConfig("chatBot", interaction.guildId)
      : undefined;

    for (const capability of this.capabilities) {
      if (!capability.handleInteraction) continue;
      try {
        await capability.handleInteraction(interaction, guildConfig);
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleInteraction:`,
          error,
        );
      }
    }
  }

  private async dispatchVoiceStatePipeline(
    oldState: VoiceState,
    newState: VoiceState,
  ): Promise<void> {
    const guildId = newState.guild.id || oldState.guild.id;
    const guildConfig = guildId
      ? Config.getInstance().getBotGuildConfig("chatBot", guildId)
      : undefined;

    for (const capability of this.capabilities) {
      if (!capability.handleVoiceStateUpdate) continue;
      try {
        await capability.handleVoiceStateUpdate(
          oldState,
          newState,
          guildConfig,
        );
      } catch (error) {
        console.error(
          `[DiscordBotEngine] Error in capability '${capability.name}' handleVoiceStateUpdate:`,
          error,
        );
      }
    }
  }
}

// Global Singleton Instance
let botEngineInstance: DiscordBotEngine | null = null;

export const getBotEngine = (): DiscordBotEngine => {
  if (!botEngineInstance) {
    botEngineInstance = new DiscordBotEngine();
  }
  return botEngineInstance;
};
