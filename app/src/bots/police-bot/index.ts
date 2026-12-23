import { isAxiosError } from "axios";
import {
  Client,
  GatewayIntentBits,
  type Guild,
  type Interaction,
  type Message,
  MessageType,
  userMention,
} from "discord.js";
import type { BotGuildConfig } from "../../config/types";
import { createCacheOptions } from "../../discord/client-options";
import {
  getCachedDiscordUsers,
  resolveGuildMembers,
} from "../../discord/members";
import { resolveGuildSystemInstruction } from "../../genAi/helpers";
import { getMemoryService } from "../../services/memory";
import { policeBotActions, store } from "../../store";
import { getToolRegistry } from "../../tools/registry";
import type { ToolDefinition, ToolExecutionContext } from "../../tools/types";
import type { AiPrompt, DiscordMessage, UserActorInfo } from "../../types";
import { splitEndingEmojis } from "../../utils/emoji";
import { generateChatMessageWithGenAi, getGenAi } from "../../utils/genAi";
import BaseBot, { type BaseBotConfig } from "./../base-bot";
import { getGuildBotIdentity } from "./../bot-identity";
import { detectRacistViolations } from "./detector";
import type { Violation } from "./types";
import { censorMessage, getRandomPoliceGif } from "./utils";
import { WordleAnswerCache } from "./wordle-answer-cache";

const DEFAULT_BOT_REPLY_DELAY = 5000; // 5s default

// not recommended to store non-serialized objects in redux store,
// hence this is what we have
/** Keyed by `${channelId}:${userId}`, matching how pending batches are stored */
const messageTimeouts = new Map<string, NodeJS.Timeout>();

/**
 * Restarts the debounce timer of one user in one channel.
 */
function scheduleMessageTimeout(
  channelId: string,
  userId: string,
  delay: number,
  onTimeout: () => void,
): void {
  const key = `${channelId}:${userId}`;
  clearTimeout(messageTimeouts.get(key));
  messageTimeouts.set(
    key,
    setTimeout(() => {
      messageTimeouts.delete(key);
      onTimeout();
    }, delay),
  );
}

/**
 * Assembles prompt text from user messages and resolves mentions.
 */
function buildPolicePromptText(messages: DiscordMessage[]): string {
  const text = messages
    .map((msg) => {
      const authorQuote = `${msg.authorUsername} says ${msg.cleanContent}`;
      if (msg.reference) {
        return `In reply to @${msg.reference.authorUsername} saying "${msg.reference.cleanContent}", ${authorQuote}`;
      }
      return authorQuote;
    })
    .join("\n");

  const messageMentions = messages.flatMap((m) => m.mentions);
  return messageMentions.reduce((acc, mention) => {
    return acc.replaceAll(`@${mention.nickname}`, mention.nickname);
  }, text);
}

/**
 * Assembles the prompt, tools, and context for PoliceBot conversational turns.
 */
async function buildPolicePromptAndTools(
  message: Message<boolean>,
  messages: DiscordMessage[],
  botId: string,
  guildConfig?: BotGuildConfig,
): Promise<{
  prompt: AiPrompt;
  textWithUsername: string;
  lastMessage: DiscordMessage;
}> {
  const lastMessage = messages[messages.length - 1];
  const textWithUsername = buildPolicePromptText(messages);

  const files = [
    ...messages.flatMap((m) => m.attachments),
    ...messages.flatMap((m) => m.reference?.attachments ?? []),
  ];

  const history = await getMemoryService().getHistory(botId, message.channelId);

  const enableDiscordTools = Boolean(guildConfig?.tools?.discord);
  const enableGoogleSearch = Boolean(guildConfig?.tools?.googleSearch);

  let tools: ToolDefinition[] | undefined;
  let toolContext: ToolExecutionContext | undefined;

  if (enableDiscordTools) {
    toolContext = {
      botId,
      client: message.client,
      guild: message.guild,
      channel: message.channel,
      messageId: message.id,
      author: {
        id: lastMessage.authorId,
        username: lastMessage.authorUsername,
        displayName: lastMessage.authorDisplayName,
      },
    };
    tools = await getToolRegistry().getAvailableTools(toolContext);
  }

  const prompt = {
    text: textWithUsername,
    files,
    history,
    tools,
    toolContext,
    enableGoogleSearch,
  } as AiPrompt;

  return { prompt, textWithUsername, lastMessage };
}

/**
 * Executes GenAI response generation for PoliceBot conversational turns.
 */
async function executePoliceGeneration(
  message: Message<boolean>,
  prompt: AiPrompt,
  guildConfig?: BotGuildConfig,
): Promise<{ content: string; data?: unknown }> {
  const identity = getGuildBotIdentity(message.guild, guildConfig);
  const systemInstruction = resolveGuildSystemInstruction(
    "policeBot",
    guildConfig,
    { botName: identity.name, aliases: identity.aliases },
  );

  const genAi = getGenAi({
    apiKey: process.env.GEMINI_API_KEY || process.env.AI_API_KEY,
    guildId: message.guildId,
    systemInstruction,
  });
  await genAi.init();

  return await generateChatMessageWithGenAi(
    genAi,
    prompt,
    getCachedDiscordUsers(message.guild),
    message.guild,
  );
}

const handleMessageTimeout = async (
  message: Message<boolean>,
  botId: string,
  guildConfig?: BotGuildConfig,
) => {
  console.log(`---handleMessageTimeout---`);

  try {
    if (!message.channel.isSendable()) {
      return;
    }

    await message.channel.sendTyping();

    const channelId = message.channelId;
    const userId = message.author.id;
    const channelBatches =
      store.getState().policeBot.userMessageBatches[channelId];
    const userBatch = channelBatches?.[userId];

    if (!userBatch || userBatch.messages.length === 0) {
      console.log("No message in user message buffer");
      return;
    }

    const { prompt, textWithUsername, lastMessage } =
      await buildPolicePromptAndTools(
        message,
        userBatch.messages,
        botId,
        guildConfig,
      );

    try {
      const { content, data } = await executePoliceGeneration(
        message,
        prompt,
        guildConfig,
      );

      store.dispatch(policeBotActions.clearUserBatch({ channelId, userId }));

      if (content === "") {
        console.log({ data: JSON.stringify(data) });
      }

      const [finalMessage, endingEmoji] = splitEndingEmojis(content);

      await message.channel.send(finalMessage || "?");
      if (endingEmoji) {
        await message.channel.sendTyping();
        await message.channel.send(endingEmoji);
      }

      const actor: UserActorInfo = {
        userId: lastMessage.authorId,
        username: lastMessage.authorUsername,
        displayName: lastMessage.authorDisplayName,
      };

      await getMemoryService().addTurn(
        botId,
        channelId,
        textWithUsername,
        content || "?",
        actor,
        message.guildId ?? undefined,
        "policeBot",
      );

      // debug
      console.log(`history updated for botId: ${botId}, channel: ${channelId}`);
    } catch (error) {
      console.error("Error generateContent");
      if (isAxiosError(error)) {
        console.error({
          name: error.name,
          message: error.message,
          error: error.toJSON(),
        });
      } else {
        console.error({ error });
      }
    }
  } catch (error: unknown) {
    console.error("Error handleMessageTimeout", error);
  }
};

export default class PoliceBot extends BaseBot {
  protected client: Client<true>;

  constructor(
    config: BaseBotConfig,
    private readonly wordleAnswers = new WordleAnswerCache(),
  ) {
    super(config);
    this.client = new Client({
      ...createCacheOptions(),
      intents: [
        // TODO make sure to only use the intents needed
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessages,
      ],
    });
    this.handleNewMessage = this.handleNewMessage.bind(this);
  }

  override login(): Promise<void> {
    this.wordleAnswers.start();
    return super.login();
  }

  override async destroy(): Promise<void> {
    this.wordleAnswers.stop();
    await super.destroy();
  }

  protected handleNewInteraction(interaction: Interaction): Promise<void> {
    console.log(interaction.applicationId);
    throw new Error("Method not implemented.");
  }

  protected async handleNewMessage(message: Message<boolean>) {
    try {
      if (message.author.bot) return;

      if (!this.shouldHandleMessage(message)) return;

      if (!message.channel.isSendable()) {
        console.log("Channel is not sendable, skipping message handling");
        return;
      }

      // not a supported message type
      if (![MessageType.Default, MessageType.Reply].includes(message.type))
        return;

      // has attachment (haven't supported yet)
      // message.attachments.size !== 0 ||
      // has sticker (handling stickers not supported)
      if (message.stickers.size !== 0) return;

      const violations = this.analyzeMessageContent(message.content);

      if (violations.length > 0) {
        await this.handleViolatedMessage(message, violations);
        return;
      }

      if (this.shouldReplyToMessage(message)) {
        await this.replyToMessage(message);
      }
    } catch (error) {
      console.log("Error handling new message in PoliceBot", error);
    }
  }

  private async replyToMessage(message: Message<boolean>) {
    if (!message.inGuild()) {
      return;
    }

    let refMessage: Message<boolean> | null = null;
    if (message.reference !== null) {
      refMessage = await message.channel.messages.fetch(
        message.reference.messageId!,
      );
    }

    const members = await resolveGuildMembers(message.guild, [
      message.author.id,
      ...message.mentions.users.toJSON().map((user) => user.id),
    ]);
    const guildMember = members.get(message.author.id);
    const discordMessage: DiscordMessage = {
      authorId: message.author.id,
      content: message.content,
      authorUsername: message.author.username,
      authorDisplayName: guildMember?.nickname ?? message.author.displayName,
      cleanContent: message.cleanContent,
      reference: !refMessage
        ? undefined
        : {
            authorUsername: refMessage.author.username,
            content: refMessage.content,
            cleanContent: refMessage.cleanContent,
            attachments: refMessage.attachments
              .toJSON()
              .filter((a) => a.contentType !== null)
              .map((a) => ({
                uri: a.url,
                mimeType: a.contentType!,
              })),
          },
      mentions: message.mentions.users.toJSON().map((u) => ({
        id: u.id,
        nickname: members.get(u.id)?.nickname ?? u.displayName,
        username: u.username,
      })),
      attachments: message.attachments
        .toJSON()
        .filter((a) => a.contentType !== null)
        .map((a) => ({
          uri: a.url,
          mimeType: a.contentType!,
        })),
    };

    store.dispatch(
      policeBotActions.appendUserMessage({
        channelId: message.channelId,
        userId: message.author.id,
        authorUsername: message.author.username,
        authorDisplayName: guildMember?.nickname ?? message.author.displayName,
        message: discordMessage,
      }),
    );

    const guildConfig = this.getGuildConfig(message.guildId);
    const replyDelay = guildConfig?.replyDelay ?? DEFAULT_BOT_REPLY_DELAY;

    scheduleMessageTimeout(
      message.channelId,
      message.author.id,
      replyDelay,
      () => handleMessageTimeout(message, this.id, guildConfig),
    );
  }

  private async handleViolatedMessage(
    message: Message<boolean>,
    violations: Violation[],
  ) {
    if (!message.inGuild()) {
      return;
    }

    const censoredMessage = censorMessage(message.content, violations);

    await message.channel.sendTyping();

    const comment = await this.generateViolationComment(
      message.guild,
      violations.map((v) => v.reason),
      message.content,
    );

    // The bot might quote the original message, so we need to censor it as well
    const censoredComment = censorMessage(comment, violations);

    const quotedContent = `${userMention(message.author.id)} said:
${censoredMessage
  .split("\n")
  .map((line) => `> ${line}`)
  .join("\n")}`;
    console.log({ censoredMessage, quotedContent, violations });
    await message.reply(quotedContent);
    await Promise.all([
      await message.delete(),
      await message.channel.send(censoredComment),
    ]);
    await message.channel.send(getRandomPoliceGif());
  }

  private analyzeMessageContent(message: string): Violation[] {
    const violations: Violation[] = [...detectRacistViolations(message)];

    // Future ban categories preserved for reference:
    // {
    //   reason: `dùng từ cấm`,
    //   terms: ["3 que"],
    // },
    // {
    //   reason: `dùng từ bậy`,
    //   terms: [
    //     /s+h+(i|j)+t+/,
    //     /b+(i|j)+t+c+h+(e+s+)*/,
    //     /f+u+c*k+/,
    //     /a+s+\s*h+(o|0)+l+e+s*/,
    //     "faggot",
    //     "dit me",
    //     "địt mẹ",
    //     "du me",
    //     "đụ mẹ",
    //     "ditme",
    //     "đĩ",
    //     "điếm",
    //     "dit con me",
    //     "địt con mẹ",
    //     "địt con đĩ",
    //     "địt con điếm",
    //     "du ma",
    //     "đụ má",
    //     "chó đẻ",
    //     "chó đái",
    //     "chó chết",
    //     "lồn",
    //     /l+(o|0)+z+/,
    //     "cai lon",
    //     "lon tao",
    //     "cặc",
    //     "con cac",
    //   ],
    // },

    const spoiledAnswers = this.wordleAnswers.findSpoilers(message);
    if (spoiledAnswers.length > 0) {
      violations.push({
        reason: "spoil wordle answer",
        terms: spoiledAnswers,
      });
    }

    return violations;
  }

  private async generateViolationComment(
    guild: Guild,
    violations: string[],
    originalMessage: string,
  ) {
    const violationString = violations.join(", ");
    const promptText = `What would you say to a user who violated: ${violationString}? They said: ${originalMessage}`;

    console.log(promptText);

    const guildConfig = this.getGuildConfig(guild.id);
    const identity = getGuildBotIdentity(guild, guildConfig);
    const systemInstruction = resolveGuildSystemInstruction(
      "policeBot",
      guildConfig,
      { botName: identity.name, aliases: identity.aliases },
    );

    const genAi = getGenAi({
      apiKey: process.env.GEMINI_API_KEY || process.env.AI_API_KEY,
      guildId: guild.id,
      systemInstruction,
      membersInstruction: " ",
    });
    await genAi.init();
    const { content } = await generateChatMessageWithGenAi(
      genAi,
      { text: promptText },
      [],
      guild,
    );
    return content;
  }
}
