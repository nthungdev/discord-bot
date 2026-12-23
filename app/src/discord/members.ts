import type { Guild, GuildMember } from "discord.js";
import type { DiscordUser } from "../types";
import { MAX_CACHED_MEMBERS_PER_GUILD } from "./client-options";

export const MEMBER_LOOKUP_TIMEOUT_MS = 5000;
/** Discord accepts at most 100 user IDs per member request. */
const MAX_MEMBER_IDS_PER_REQUEST = 100;
const MAX_NAME_LOOKUPS_PER_MESSAGE = 5;
const NAME_LOOKUP_RESULT_LIMIT = 10;
const MASS_MENTION_NAMES = new Set(["everyone", "here"]);

/** Matches the first word of `@name`, `<@name>` and `@<name>`, but not `<@123>` or an email address. */
const NAME_MENTION_PATTERN =
  /(?:<@|@<|(?<![\p{L}\p{N}_<])@)(?!!?\d+>)([\p{L}\p{N}_.]+)/gu;

/** Maps a guild member to the shape used for mention translation. */
export function toDiscordUser(member: GuildMember): DiscordUser {
  return {
    id: member.id,
    nickname: member.nickname ?? member.displayName,
    username: member.user?.username ?? member.displayName,
  };
}

/** Maps the currently cached members of a guild, which may not be all of them. */
export function getCachedDiscordUsers(guild?: Guild | null): DiscordUser[] {
  return Array.from(guild?.members?.cache?.values() ?? [], toDiscordUser);
}

/** Returns a guild member, fetching it when uncached, or `null` if it cannot be found. */
export async function resolveGuildMember(
  guild: Guild | null | undefined,
  userId: string,
): Promise<GuildMember | null> {
  if (!guild) return null;
  const cached = guild.members.cache.get(userId);
  if (cached) return cached;
  try {
    return await guild.members.fetch(userId);
  } catch {
    return null;
  }
}

/**
 * Returns the requested members by user ID, fetching only the uncached ones in
 * a single request. Users who are not in the guild are left out, and a failed
 * request leaves out every uncached member instead of rejecting.
 */
export async function resolveGuildMembers(
  guild: Guild | null | undefined,
  userIds: readonly string[],
): Promise<Map<string, GuildMember>> {
  const members = new Map<string, GuildMember>();
  if (!guild) return members;

  const missingIds: string[] = [];
  for (const userId of new Set(userIds)) {
    const cached = guild.members.cache.get(userId);
    if (cached) {
      members.set(userId, cached);
    } else {
      missingIds.push(userId);
    }
  }
  if (missingIds.length === 0) return members;

  try {
    const fetched = await guild.members.fetch({
      user: missingIds.slice(0, MAX_MEMBER_IDS_PER_REQUEST),
      time: MEMBER_LOOKUP_TIMEOUT_MS,
    });
    for (const userId of missingIds) {
      const member = fetched?.get(userId);
      if (member) members.set(userId, member);
    }
  } catch (error) {
    console.warn(
      `[Members] Could not fetch ${missingIds.length} member(s) in guild ${guild.id}`,
      error,
    );
  }
  return members;
}

/**
 * Loads every member of a guild small enough to fit in the member cache.
 * Returns `false` for larger guilds, or when the request fails.
 */
export async function loadAllMembersIfSmall(guild: Guild): Promise<boolean> {
  if (guild.memberCount > MAX_CACHED_MEMBERS_PER_GUILD) return false;
  if (guild.members.cache?.size >= guild.memberCount) return true;
  try {
    await guild.members.fetch();
    return true;
  } catch (error) {
    console.warn(
      `[Members] Could not fetch members of guild ${guild.id}`,
      error,
    );
    return false;
  }
}

function isKnownName(
  name: string,
  content: string,
  users: readonly DiscordUser[],
): boolean {
  return users.some(({ username, nickname }) => {
    const lowerNickname = nickname?.toLowerCase();
    return (
      username.toLowerCase() === name ||
      lowerNickname === name ||
      (lowerNickname?.startsWith(`${name} `) &&
        content.includes(`@${lowerNickname}`))
    );
  });
}

/** Lists the lowercase first words of `@name` mentions that match no known user. */
function findUnknownNames(
  content: string,
  users: readonly DiscordUser[],
): string[] {
  const lowerContent = content.toLowerCase();
  const names = new Set<string>();
  for (const [, rawName] of lowerContent.matchAll(NAME_MENTION_PATTERN)) {
    const name = rawName.replace(/\.+$/, "");
    if (!name || MASS_MENTION_NAMES.has(name)) continue;
    if (!isKnownName(name, lowerContent, users)) names.add(name);
  }
  return [...names].slice(0, MAX_NAME_LOOKUPS_PER_MESSAGE);
}

/**
 * Finds the members that a generated message mentions by name but that are not
 * among `knownUsers`, so their names can still become Discord mentions.
 */
export async function lookUpMentionedUsers(
  guild: Guild,
  content: string,
  knownUsers: readonly DiscordUser[],
): Promise<DiscordUser[]> {
  const lookups = findUnknownNames(content, knownUsers).map((query) =>
    guild.members.fetch({
      query,
      limit: NAME_LOOKUP_RESULT_LIMIT,
      time: MEMBER_LOOKUP_TIMEOUT_MS,
    }),
  );
  const results = await Promise.allSettled(lookups);
  return results.flatMap((result) =>
    result.status === "fulfilled" && result.value
      ? Array.from(result.value.values(), toDiscordUser)
      : [],
  );
}
