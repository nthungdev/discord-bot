import {
  type ClientOptions,
  type GuildMember,
  Options,
  type User,
} from "discord.js";

export const MAX_CACHED_MEMBERS_PER_GUILD = 1000;
export const MAX_CACHED_USERS = 10_000;
export const MESSAGE_CACHE_LIFETIME_SECONDS = 2 * 60 * 60;
export const MESSAGE_SWEEP_INTERVAL_SECONDS = 10 * 60;

/**
 * Members that must stay cached: the bot itself, whose permissions are read
 * synchronously, and anyone in voice, because discord.js builds voice channel
 * member lists from this cache.
 */
export function isEssentialMember(member: GuildMember): boolean {
  return (
    member.id === member.client.user?.id ||
    Boolean(member.guild.voiceStates.cache.get(member.id)?.channelId)
  );
}

function isClientUser(user: User): boolean {
  return user.id === user.client.user?.id;
}

/**
 * Limits for the discord.js caches that otherwise grow for as long as the bot runs.
 * Evicted entries are fetched again on demand.
 */
export function createCacheOptions(): Pick<
  ClientOptions,
  "makeCache" | "sweepers"
> {
  return {
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      GuildMemberManager: {
        maxSize: MAX_CACHED_MEMBERS_PER_GUILD,
        keepOverLimit: isEssentialMember,
      },
      UserManager: { maxSize: MAX_CACHED_USERS, keepOverLimit: isClientUser },
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: {
        interval: MESSAGE_SWEEP_INTERVAL_SECONDS,
        lifetime: MESSAGE_CACHE_LIFETIME_SECONDS,
      },
    },
  };
}
