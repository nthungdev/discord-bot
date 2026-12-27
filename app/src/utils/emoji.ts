import { formatEmoji, type Guild } from "discord.js";
import { Config, ConfigParameter } from "../config";

export type ResolvedCustomEmoji = {
  id: string;
  name?: string;
  animated: boolean;
};

export type EmojiMapEntry = string | ResolvedCustomEmoji;
export type EmojiMap = Record<string, readonly EmojiMapEntry[]>;

const GRAPHEME_SEGMENTER = new Intl.Segmenter("en", {
  granularity: "grapheme",
});

const ENDING_CUSTOM_EMOJIS_PATTERN =
  /((?:<a?:[a-zA-Z0-9_]+:\d+>)+)[\s\n\t]*[.!?]?[\s\n\t]*(\\n)?$/;

const TRAILING_PUNCTUATION_PATTERN = /[.!?]/;

/**
 * Builds a single-pass name-to-emoji index for a guild's cached custom emojis.
 * Returns null if the cache mock does not expose an iterable `.values()` method.
 */
function buildGuildEmojiIndex(
  guild: Guild,
): Map<string, ResolvedCustomEmoji> | null {
  if (typeof guild.emojis.cache.values !== "function") {
    return null;
  }
  const index = new Map<string, ResolvedCustomEmoji>();
  for (const emoji of guild.emojis.cache.values()) {
    if (!emoji.name || index.has(emoji.name)) {
      continue;
    }
    index.set(emoji.name, {
      id: emoji.id,
      name: emoji.name,
      animated: Boolean(emoji.animated),
    });
  }
  return index;
}

function resolveGuildEmojiFallback(
  guild: Guild,
  name: string,
): ResolvedCustomEmoji | null {
  const found = guild.emojis.cache.find((emoji) => emoji.name === name);
  if (!found) {
    return null;
  }
  return {
    id: found.id,
    name: found.name ?? undefined,
    animated: Boolean(found.animated),
  };
}

/**
 * Formats a custom emoji map entry (raw ID string or resolved metadata) into a Discord emoji tag.
 */
function formatCustomEmojiEntry(entry: EmojiMapEntry): string {
  if (typeof entry === "string") {
    return formatEmoji(entry);
  }

  if (entry.name) {
    return formatEmoji({
      id: entry.id,
      name: entry.name,
      animated: entry.animated,
    });
  }

  return formatEmoji({
    id: entry.id,
    animated: entry.animated,
  });
}

/**
 * Builds a mapping from standard Unicode emojis to resolved guild custom emojis.
 * Unresolved or deleted custom emoji names are skipped.
 */
export const getEmojiMap = (
  guild: Guild,
): Record<string, ResolvedCustomEmoji[]> => {
  const emojis = Config.getInstance().getConfigValue(
    ConfigParameter.guildEmojis,
  )[guild.id];
  if (!emojis) {
    return {};
  }

  const entries = Object.entries(emojis);
  if (entries.length === 0) {
    return {};
  }

  const emojiByName = buildGuildEmojiIndex(guild);
  const resolvedMap: Record<string, ResolvedCustomEmoji[]> = {};
  for (const [standardEmoji, names] of entries) {
    const resolved: ResolvedCustomEmoji[] = [];
    for (const name of names) {
      const entry = emojiByName
        ? (emojiByName.get(name) ?? null)
        : resolveGuildEmojiFallback(guild, name);
      if (entry) {
        resolved.push(entry);
      }
    }

    if (resolved.length > 0) {
      resolvedMap[standardEmoji] = resolved;
    }
  }

  return resolvedMap;
};

const VARIATION_SELECTOR_16 = "\uFE0F";
const VARIATION_SELECTOR_16_PATTERN = /\uFE0F/g;

/**
 * Strips Unicode Variation Selector-16 (U+FE0F) so emojis with and without
 * explicit emoji presentation (e.g. `❤` vs `❤️`) resolve consistently.
 */
function stripVariationSelector16(value: string): string {
  if (!value.includes(VARIATION_SELECTOR_16)) {
    return value;
  }
  return value.replace(VARIATION_SELECTOR_16_PATTERN, "");
}

function buildNormalizedEmojiLookup(
  mapEntries: readonly [string, readonly EmojiMapEntry[]][],
): Map<string, readonly EmojiMapEntry[]> {
  const normalizedMap = new Map<string, readonly EmojiMapEntry[]>();
  for (const [key, entries] of mapEntries) {
    const normalizedKey = stripVariationSelector16(key);
    if (!normalizedMap.has(normalizedKey)) {
      normalizedMap.set(normalizedKey, entries);
    }
  }
  return normalizedMap;
}

function lookupEmojiCandidates(
  segment: string,
  emojiMap: EmojiMap,
  normalizedMap: ReadonlyMap<string, readonly EmojiMapEntry[]>,
): readonly EmojiMapEntry[] | undefined {
  const direct = emojiMap[segment];
  if (direct) {
    return direct;
  }
  const normalized = stripVariationSelector16(segment);
  return normalizedMap.get(normalized);
}

/**
 * Replaces standard Unicode emojis in text with the server's custom emojis.
 * Uses grapheme cluster segmentation so multi-codepoint emojis are matched accurately,
 * and falls back to Variation Selector-16 normalization (`❤` <-> `❤️`).
 */
export const replaceEmojis = (text: string, emojiMap: EmojiMap): string => {
  if (!text) {
    return text;
  }

  const mapEntries = Object.entries(emojiMap);
  if (mapEntries.length === 0) {
    return text;
  }

  const normalizedMap = buildNormalizedEmojiLookup(mapEntries);

  let newText = "";
  for (const { segment } of GRAPHEME_SEGMENTER.segment(text)) {
    const candidates = lookupEmojiCandidates(segment, emojiMap, normalizedMap);
    if (candidates && candidates.length > 0) {
      const randomIndex = Math.floor(Math.random() * candidates.length);
      newText += formatCustomEmojiEntry(candidates[randomIndex]);
    } else {
      newText += segment;
    }
  }
  return newText;
};

/**
 * Splits trailing custom Discord emojis (static or animated) from the end of a message.
 * Returns a single-element array containing the original text if no trailing custom emoji is found.
 */
export const splitEndingEmojis = (text: string): string[] => {
  const trimmed = text.trimEnd();
  const endingEmojis = trimmed.match(ENDING_CUSTOM_EMOJIS_PATTERN);
  if (endingEmojis === null || endingEmojis.index === undefined) {
    return [text];
  }

  const emojis = endingEmojis[1];
  const ending = trimmed.at(-1)?.match(TRAILING_PUNCTUATION_PATTERN)?.[0] || "";
  return [trimmed.slice(0, endingEmojis.index) + ending, emojis];
};
