import type React from "react";
import { useEffect } from "react";
import type {
  ConfigSource,
  EmojiAiSuggestion,
  EmojiAiSuggestScope,
  GuildCustomEmoji,
} from "../../types";

export type ViewMode = "custom" | "standard";
export type EmojiFilter = "all" | "unmapped" | "mapped" | "ai" | "deleted";
export type UnicodeDialogMode = "single" | "bulk" | "newStandard";

export interface UnicodeDialogContext {
  mode: UnicodeDialogMode;
  targetNames: string[];
}

export interface AiDraft {
  emojis: string[];
  reason: string;
}

export type UnicodeCategoryId =
  | "smileys"
  | "gestures"
  | "hearts"
  | "celebration"
  | "animals"
  | "objects";

export type UnicodeCategoryFilter = "all" | UnicodeCategoryId;

export interface UnicodeEmojiItem {
  e: string;
  k: string;
  c: UnicodeCategoryId;
}

export type CustomEmojiDisplayItem = GuildCustomEmoji & { deleted?: boolean };

interface SegmenterLike {
  segment(input: string): Iterable<{ segment: string }>;
}

export const QUICK_EMOJIS: readonly string[] = [
  "😂",
  "🔥",
  "❤️",
  "❤️‍🔥",
  "💀",
  "👀",
  "🎉",
  "😢",
  "😡",
  "🤡",
  "👍",
];

export const DEFAULT_PREVIEW_TEXT =
  "GG everyone! 😂 That clutch was pure 🔥❤️‍🔥 I'm dead 💀👀";

export const UNICODE_CATEGORIES: readonly {
  id: UnicodeCategoryFilter;
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "smileys", label: "Smileys" },
  { id: "gestures", label: "Gestures" },
  { id: "hearts", label: "Hearts" },
  { id: "celebration", label: "Hype" },
  { id: "animals", label: "Animals" },
  { id: "objects", label: "Objects" },
];

export const UNICODE_EMOJIS: readonly UnicodeEmojiItem[] = [
  // Smileys & reactions
  { e: "😀", k: "grin smile happy", c: "smileys" },
  { e: "😃", k: "smiley happy grin", c: "smileys" },
  { e: "😄", k: "smile happy laugh", c: "smileys" },
  { e: "😁", k: "beam grin teeth happy", c: "smileys" },
  { e: "😆", k: "laugh squint xd haha", c: "smileys" },
  { e: "😅", k: "sweat smile awkward nervous", c: "smileys" },
  { e: "😂", k: "laugh joy tears lol kekw", c: "smileys" },
  { e: "🤣", k: "rofl laugh floor lol", c: "smileys" },
  { e: "😊", k: "blush smile warm wholesome", c: "smileys" },
  { e: "😇", k: "angel innocent halo", c: "smileys" },
  { e: "🙂", k: "slight smile fine ok", c: "smileys" },
  { e: "🙃", k: "upside down sarcasm", c: "smileys" },
  { e: "😉", k: "wink flirt", c: "smileys" },
  { e: "😍", k: "heart eyes love crush", c: "smileys" },
  { e: "🥰", k: "smiling hearts adore cute", c: "smileys" },
  { e: "😘", k: "kiss love", c: "smileys" },
  { e: "😋", k: "yum delicious tongue", c: "smileys" },
  { e: "😜", k: "wink tongue silly playful", c: "smileys" },
  { e: "🤪", k: "zany crazy goofy", c: "smileys" },
  { e: "🤨", k: "raised eyebrow sus skeptical", c: "smileys" },
  { e: "🧐", k: "monocle inspect detective", c: "smileys" },
  { e: "🤓", k: "nerd glasses um actually", c: "smileys" },
  { e: "😎", k: "cool sunglasses vibe", c: "smileys" },
  { e: "🤩", k: "star struck amazed hype", c: "smileys" },
  { e: "🥳", k: "party celebrate birthday", c: "smileys" },
  { e: "😏", k: "smirk smug", c: "smileys" },
  { e: "😒", k: "unamused annoyed side eye", c: "smileys" },
  { e: "😞", k: "disappointed sad", c: "smileys" },
  { e: "😔", k: "pensive sadge down", c: "smileys" },
  { e: "😟", k: "worried concerned", c: "smileys" },
  { e: "😕", k: "confused unsure", c: "smileys" },
  { e: "🥺", k: "pleading puppy eyes sad cute", c: "smileys" },
  { e: "😢", k: "cry sad tear sadge", c: "smileys" },
  { e: "😭", k: "sob cry loud bawling", c: "smileys" },
  { e: "😤", k: "huff steam triumph mad", c: "smileys" },
  { e: "😠", k: "angry mad", c: "smileys" },
  { e: "😡", k: "rage angry red mad", c: "smileys" },
  { e: "🤬", k: "swear curse angry rage", c: "smileys" },
  { e: "🤯", k: "mind blown shock explode", c: "smileys" },
  { e: "😳", k: "flushed blush shock", c: "smileys" },
  { e: "🥵", k: "hot sweat spicy", c: "smileys" },
  { e: "🥶", k: "cold freezing chill", c: "smileys" },
  { e: "😱", k: "scream shock fear", c: "smileys" },
  { e: "😨", k: "fearful scared", c: "smileys" },
  { e: "😰", k: "anxious sweat", c: "smileys" },
  { e: "🤗", k: "hug warm", c: "smileys" },
  { e: "🤔", k: "think hmm wonder", c: "smileys" },
  { e: "🤭", k: "giggle oops", c: "smileys" },
  { e: "🤫", k: "shush quiet secret", c: "smileys" },
  { e: "🤥", k: "lying cap pinocchio", c: "smileys" },
  { e: "😶", k: "speechless blank", c: "smileys" },
  { e: "😐", k: "neutral deadpan bruh", c: "smileys" },
  { e: "😑", k: "expressionless done", c: "smileys" },
  { e: "😬", k: "grimace cringe yikes", c: "smileys" },
  { e: "🙄", k: "eye roll whatever", c: "smileys" },
  { e: "😴", k: "sleep bored zzz", c: "smileys" },
  { e: "🤤", k: "drool hungry", c: "smileys" },
  { e: "🤮", k: "vomit gross sick", c: "smileys" },
  { e: "🤧", k: "sneeze sick", c: "smileys" },
  { e: "😵", k: "dizzy knocked out", c: "smileys" },
  { e: "🫠", k: "melt copium awkward fine", c: "smileys" },
  { e: "🫡", k: "salute respect o7", c: "smileys" },
  { e: "🫣", k: "peek shy nervous", c: "smileys" },
  { e: "🥹", k: "holding back tears touched", c: "smileys" },
  { e: "💀", k: "skull dead bruh", c: "smileys" },
  { e: "☠️", k: "skull crossbones dead", c: "smileys" },
  { e: "🤡", k: "clown fool self own", c: "smileys" },
  { e: "👻", k: "ghost spooky boo", c: "smileys" },
  { e: "👽", k: "alien space", c: "smileys" },
  { e: "🤖", k: "robot bot ai", c: "smileys" },
  { e: "😈", k: "devil mischief evil", c: "smileys" },
  { e: "💩", k: "poop trash", c: "smileys" },

  // Gestures & people
  { e: "👀", k: "eyes sus look watch", c: "gestures" },
  { e: "👁️", k: "eye watch stare", c: "gestures" },
  { e: "👍", k: "thumbs up ok yes approve", c: "gestures" },
  { e: "👍🏽", k: "thumbs up medium skin ok", c: "gestures" },
  { e: "👎", k: "thumbs down no disapprove", c: "gestures" },
  { e: "👏", k: "clap gg applause bravo", c: "gestures" },
  { e: "🙌", k: "raising hands praise yay", c: "gestures" },
  { e: "🤝", k: "handshake deal agree", c: "gestures" },
  { e: "🙏", k: "pray please thanks hope", c: "gestures" },
  { e: "✌️", k: "peace victory", c: "gestures" },
  { e: "🤞", k: "crossed fingers luck", c: "gestures" },
  { e: "👌", k: "ok hand chef kiss", c: "gestures" },
  { e: "🤌", k: "pinched fingers italian chef", c: "gestures" },
  { e: "🤘", k: "rock on metal", c: "gestures" },
  { e: "🤙", k: "call me shaka chill", c: "gestures" },
  { e: "👋", k: "wave hi hello bye", c: "gestures" },
  { e: "💪", k: "muscle strong flex", c: "gestures" },
  { e: "🫶", k: "heart hands love", c: "gestures" },
  { e: "🫵", k: "pointing at you", c: "gestures" },
  { e: "🤦", k: "facepalm fail", c: "gestures" },
  { e: "🤷", k: "shrug idk dunno", c: "gestures" },
  { e: "🕺", k: "dance vibe party", c: "gestures" },
  { e: "💃", k: "dance party vibe", c: "gestures" },

  // Hearts & symbols
  { e: "❤️", k: "heart love red", c: "hearts" },
  { e: "❤️‍🔥", k: "heart on fire passion hype", c: "hearts" },
  { e: "🧡", k: "orange heart", c: "hearts" },
  { e: "💛", k: "yellow heart", c: "hearts" },
  { e: "💚", k: "green heart", c: "hearts" },
  { e: "💙", k: "blue heart", c: "hearts" },
  { e: "💜", k: "purple heart", c: "hearts" },
  { e: "🖤", k: "black heart", c: "hearts" },
  { e: "🤍", k: "white heart", c: "hearts" },
  { e: "💖", k: "sparkling heart love", c: "hearts" },
  { e: "💘", k: "cupid heart arrow", c: "hearts" },
  { e: "💔", k: "broken heart sad", c: "hearts" },
  { e: "💯", k: "100 percent real facts", c: "hearts" },
  { e: "💢", k: "anger comic mad", c: "hearts" },
  { e: "💥", k: "boom explosion bang", c: "hearts" },
  { e: "💫", k: "dizzy star sparkle", c: "hearts" },
  { e: "❓", k: "question mark what", c: "hearts" },
  { e: "❗", k: "exclamation alert", c: "hearts" },
  { e: "✅", k: "check yes done", c: "hearts" },
  { e: "❌", k: "cross no wrong", c: "hearts" },

  // Celebration & hype
  { e: "🔥", k: "fire lit hype flame", c: "celebration" },
  { e: "✨", k: "sparkles magic ai shine", c: "celebration" },
  { e: "🎉", k: "party popper celebrate hype", c: "celebration" },
  { e: "🎊", k: "confetti celebrate", c: "celebration" },
  { e: "🏆", k: "trophy win gg champion", c: "celebration" },
  { e: "🥇", k: "gold medal first win", c: "celebration" },
  { e: "👑", k: "crown king queen goat", c: "celebration" },
  { e: "⚡", k: "zap lightning fast hype", c: "celebration" },
  { e: "🌟", k: "star glow", c: "celebration" },
  { e: "🚀", k: "rocket launch moon", c: "celebration" },
  { e: "🎯", k: "bullseye target accurate", c: "celebration" },
  { e: "💎", k: "gem diamond rare", c: "celebration" },
  { e: "🎵", k: "music note vibe", c: "celebration" },
  { e: "🎶", k: "music notes vibe", c: "celebration" },

  // Animals & nature
  { e: "🐱", k: "cat kitty meow", c: "animals" },
  { e: "🐶", k: "dog doge puppy", c: "animals" },
  { e: "🐸", k: "frog pepe", c: "animals" },
  { e: "🦊", k: "fox", c: "animals" },
  { e: "🐻", k: "bear", c: "animals" },
  { e: "🐼", k: "panda", c: "animals" },
  { e: "🐵", k: "monkey ape", c: "animals" },
  { e: "🐔", k: "chicken", c: "animals" },
  { e: "🦆", k: "duck", c: "animals" },
  { e: "🦉", k: "owl", c: "animals" },
  { e: "🐺", k: "wolf", c: "animals" },
  { e: "🐉", k: "dragon", c: "animals" },
  { e: "🐐", k: "goat greatest", c: "animals" },
  { e: "🌈", k: "rainbow", c: "animals" },
  { e: "☀️", k: "sun sunny", c: "animals" },
  { e: "🌙", k: "moon night", c: "animals" },

  // Objects & food
  { e: "🔨", k: "hammer bonk ban", c: "objects" },
  { e: "⚔️", k: "swords fight battle", c: "objects" },
  { e: "🛡️", k: "shield defend tank", c: "objects" },
  { e: "🎮", k: "controller gaming play", c: "objects" },
  { e: "🎲", k: "dice random rng", c: "objects" },
  { e: "💣", k: "bomb explode", c: "objects" },
  { e: "💡", k: "lightbulb idea smart", c: "objects" },
  { e: "📌", k: "pin note", c: "objects" },
  { e: "🔔", k: "bell ping alert", c: "objects" },
  { e: "📢", k: "megaphone announce", c: "objects" },
  { e: "☕", k: "coffee tea sip", c: "objects" },
  { e: "🍺", k: "beer cheers", c: "objects" },
  { e: "🍕", k: "pizza food", c: "objects" },
  { e: "🍿", k: "popcorn drama watch", c: "objects" },
  { e: "🧂", k: "salt salty", c: "objects" },
  { e: "🧠", k: "brain big brain smart", c: "objects" },
  { e: "💸", k: "money flying broke", c: "objects" },
  { e: "📈", k: "chart up stonks", c: "objects" },
  { e: "📉", k: "chart down crash", c: "objects" },
];

function createGraphemeSegmenter(): SegmenterLike | null {
  const intlWithSegmenter = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      options: { granularity: "grapheme" },
    ) => SegmenterLike;
  };
  if (typeof intlWithSegmenter.Segmenter === "function") {
    return new intlWithSegmenter.Segmenter("en", { granularity: "grapheme" });
  }
  return null;
}

const GRAPHEME_SEGMENTER = createGraphemeSegmenter();

export function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  if (GRAPHEME_SEGMENTER) {
    const out: string[] = [];
    for (const { segment } of GRAPHEME_SEGMENTER.segment(text)) {
      out.push(segment);
    }
    return out;
  }
  return Array.from(text);
}

export function stripVs16(value: string): string {
  return value.replace(/\uFE0F/g, "");
}

// Top-layer exit fallback detection (animate-to-from-top-layer)
let supportsDisplayTransitionCache: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) {
    return supportsDisplayTransitionCache;
  }
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  try {
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransitionCache =
      getComputedStyle(probe).display === "block";
    return supportsDisplayTransitionCache;
  } finally {
    probe.remove();
  }
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.CSS?.supports?.("overlay", "auto")) &&
    canTransitionDisplay()
  );
}

export async function closeTopLayer(
  dialogEl: HTMLDialogElement | null,
): Promise<void> {
  if (!dialogEl?.open) return;
  if (!supportsTopLayerExit()) {
    dialogEl.setAttribute("data-closing", "");
    const animations = dialogEl.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
    if (!dialogEl.hasAttribute("data-closing")) return;
    dialogEl.removeAttribute("data-closing");
  }
  dialogEl.close();
}

export function useModernDialog(
  dialogRef: React.RefObject<HTMLDialogElement>,
): void {
  useEffect(() => {
    const dialogEl = dialogRef.current;
    if (!dialogEl) return;

    const handleCancel = (event: Event) => {
      event.preventDefault();
      void closeTopLayer(dialogEl);
    };
    dialogEl.addEventListener("cancel", handleCancel);

    const needsLightDismissFallback =
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype);

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialogEl) return;
      const rect = dialogEl.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        void closeTopLayer(dialogEl);
      }
    };

    if (needsLightDismissFallback) {
      dialogEl.addEventListener("click", handleBackdropClick);
    }

    return () => {
      dialogEl.removeEventListener("cancel", handleCancel);
      if (needsLightDismissFallback) {
        dialogEl.removeEventListener("click", handleBackdropClick);
      }
    };
  }, [dialogRef]);
}

export function getTagsForCustom(
  mapping: Record<string, string[]>,
  customName: string,
): string[] {
  const tags: string[] = [];
  for (const [std, names] of Object.entries(mapping)) {
    if (names.includes(customName)) {
      tags.push(std);
    }
  }
  return tags;
}

export function getOrphanNames(
  mapping: Record<string, string[]>,
  emojiByName: Map<string, GuildCustomEmoji>,
): string[] {
  const orphans = new Set<string>();
  for (const names of Object.values(mapping)) {
    for (const name of names) {
      if (!emojiByName.has(name)) {
        orphans.add(name);
      }
    }
  }
  return Array.from(orphans);
}

export function addMappingEntries(
  prev: Record<string, string[]>,
  stdEmojis: readonly string[],
  customNames: readonly string[],
): { next: Record<string, string[]>; addedCount: number } {
  const next: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(prev)) {
    next[k] = [...v];
  }
  let addedCount = 0;
  for (const rawStd of stdEmojis) {
    const clean = rawStd.trim();
    if (!clean) continue;
    if (!next[clean]) {
      next[clean] = [];
    }
    for (const customName of customNames) {
      if (!next[clean].includes(customName)) {
        next[clean].push(customName);
        addedCount += 1;
      }
    }
  }
  return { next, addedCount };
}

export function removeMappingEntry(
  prev: Record<string, string[]>,
  stdEmoji: string,
  customName: string,
): Record<string, string[]> {
  const list = prev[stdEmoji];
  if (!list) return prev;
  const filtered = list.filter((n) => n !== customName);
  const next: Record<string, string[]> = { ...prev };
  if (filtered.length === 0) {
    delete next[stdEmoji];
  } else {
    next[stdEmoji] = filtered;
  }
  return next;
}

export function removeCustomNamesFromAll(
  prev: Record<string, string[]>,
  customNamesToRemove: ReadonlySet<string>,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [std, names] of Object.entries(prev)) {
    const filtered = names.filter((n) => !customNamesToRemove.has(n));
    if (filtered.length > 0) {
      next[std] = filtered;
    }
  }
  return next;
}

function matchesFilterTab(
  item: CustomEmojiDisplayItem,
  tags: readonly string[],
  hasAi: boolean,
  activeFilter: EmojiFilter,
): boolean {
  if (activeFilter === "unmapped") return !item.deleted && tags.length === 0;
  if (activeFilter === "mapped") return !item.deleted && tags.length > 0;
  if (activeFilter === "ai") return hasAi;
  if (activeFilter === "deleted") return Boolean(item.deleted);
  return true;
}

export function matchesCustomEmojiFilter(
  item: CustomEmojiDisplayItem,
  tags: readonly string[],
  hasAi: boolean,
  activeFilter: EmojiFilter,
  normalizedQuery: string,
): boolean {
  if (!matchesFilterTab(item, tags, hasAi, activeFilter)) {
    return false;
  }
  if (!normalizedQuery) {
    return true;
  }
  const matchesName = item.name.toLowerCase().includes(normalizedQuery);
  const matchesTag = tags.some((t) => t.includes(normalizedQuery));
  return matchesName || matchesTag;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(
    element?.matches?.("input, textarea, select, [contenteditable='true']"),
  );
}

export function computeNextSelection(
  prev: ReadonlySet<string>,
  name: string,
  idx: number,
  lastClickedIndex: number | null,
  visibleSelectableNames: readonly string[],
  shiftKey: boolean,
): Set<string> {
  const next = new Set(prev);
  if (
    shiftKey &&
    lastClickedIndex !== null &&
    visibleSelectableNames.length > 0
  ) {
    const start = Math.min(lastClickedIndex, idx);
    const end = Math.max(lastClickedIndex, idx);
    for (let i = start; i <= end; i += 1) {
      const item = visibleSelectableNames[i];
      if (item) next.add(item);
    }
    return next;
  }
  if (next.has(name)) {
    next.delete(name);
  } else {
    next.add(name);
  }
  return next;
}

export function parseDirectUnicodeInput(
  raw: string,
  mapping: Record<string, string[]>,
): string[] {
  const existingByBase = new Map<string, string>();
  for (const key of Object.keys(mapping)) {
    const base = stripVs16(key);
    if (!existingByBase.has(base)) existingByBase.set(base, key);
  }
  const pickerByBase = new Map<string, string>();
  for (const item of UNICODE_EMOJIS) {
    const base = stripVs16(item.e);
    if (!pickerByBase.has(base)) pickerByBase.set(base, item.e);
  }

  return segmentGraphemes(raw)
    .map((s) => s.trim())
    .filter((s) => /\p{Extended_Pictographic}/u.test(s))
    .map((s) => {
      const base = stripVs16(s);
      return existingByBase.get(base) ?? pickerByBase.get(base) ?? s;
    });
}

export function resolveAiTargets(
  scope: EmojiAiSuggestScope,
  emojis: readonly GuildCustomEmoji[],
  mapping: Record<string, string[]>,
  visibleSelectableNames: readonly string[],
  selectedNames: ReadonlySet<string>,
): {
  requestScope: EmojiAiSuggestScope;
  targetNames: string[] | undefined;
  targetCount: number;
} {
  if (scope === "unmapped") {
    const unmappedNames = emojis
      .filter((e) => getTagsForCustom(mapping, e.name).length === 0)
      .map((e) => e.name);
    // Send exact unmapped list from local state so unsaved edits match what the server analyzes
    return {
      requestScope: "selected",
      targetNames: unmappedNames,
      targetCount: unmappedNames.length,
    };
  }
  if (scope === "selected") {
    const selected = visibleSelectableNames.filter((name) =>
      selectedNames.has(name),
    );
    return {
      requestScope: "selected",
      targetNames: selected,
      targetCount: selected.length,
    };
  }
  return {
    requestScope: scope,
    targetNames: undefined,
    targetCount: emojis.length,
  };
}

export function formatEmojiCount(count: number): string {
  return `${count} emoji${count === 1 ? "" : "s"}`;
}

export function getEmptyAiTargetMessage(scope: EmojiAiSuggestScope): string {
  return scope === "selected"
    ? "Select at least one custom emoji card first, or switch scope to Unmapped or All."
    : "All server emojis are already mapped. Switch scope to 'All server emojis' to re-analyze.";
}

export function mergeAiSuggestions(
  prev: Record<string, AiDraft>,
  suggestions: readonly EmojiAiSuggestion[],
): Record<string, AiDraft> {
  const next = { ...prev };
  for (const s of suggestions) {
    if (s.standardEmojis.length > 0) {
      next[s.customEmojiName] = {
        emojis: [...s.standardEmojis],
        reason: s.reason,
      };
    }
  }
  return next;
}

export function stripEmptyMappings(
  mapping: Record<string, string[]>,
): Record<string, string[]> {
  const cleaned: Record<string, string[]> = {};
  for (const [std, names] of Object.entries(mapping)) {
    if (names.length > 0) {
      cleaned[std] = names;
    }
  }
  return cleaned;
}

export function formatSaveStatusMessage(
  guildName: string,
  persistedTo: ConfigSource | undefined,
): string {
  if (persistedTo === "directus") {
    return `Emoji mappings for '${guildName}' persisted to Directus and live-reloaded.`;
  }
  const modeLabel = persistedTo === "remote-config" ? "remote-config" : "local";
  return `Emoji mappings for '${guildName}' updated in memory (${modeLabel} mode, not persisted to Directus).`;
}

export function getCardBorderClass(
  deleted: boolean | undefined,
  isSelected: boolean,
  hasDraft: boolean,
): string {
  if (deleted) {
    return "border-discord-red/50 bg-discord-red/[0.08]";
  }
  if (isSelected) {
    return "border-discord-blurple bg-discord-blurple/[0.13] ring-1 ring-discord-blurple/45 shadow-lg shadow-discord-blurple/15";
  }
  if (hasDraft) {
    return "border-purple-500/65 bg-discord-darkest/75";
  }
  return "border-white/[0.07] bg-discord-darkest/75";
}

export interface PreviewSegmentItem {
  key: string;
  segment: string;
  replacement: GuildCustomEmoji | null;
}

export function buildPreviewSegments(
  previewText: string,
  mapping: Record<string, string[]>,
  emojiByName: Map<string, GuildCustomEmoji>,
  rerollSeed: number,
): PreviewSegmentItem[] {
  const normalizedMapping = new Map<string, string[]>();
  for (const [key, names] of Object.entries(mapping)) {
    const base = stripVs16(key);
    if (!normalizedMapping.has(base)) {
      normalizedMapping.set(base, names);
    }
  }

  const segments = segmentGraphemes(previewText);
  let replaceIdx = 0;
  let charOffset = 0;

  return segments.map((segment) => {
    const currentOffset = charOffset;
    charOffset += segment.length;
    const rawCandidates =
      mapping[segment] ?? normalizedMapping.get(stripVs16(segment)) ?? [];
    const candidates = rawCandidates.filter((n) => emojiByName.has(n));
    if (candidates.length > 0) {
      const pickName =
        candidates[(rerollSeed + replaceIdx) % candidates.length];
      const info = emojiByName.get(pickName) ?? null;
      replaceIdx += 1;
      if (info) {
        return {
          key: `emoji-${currentOffset}-${info.id}`,
          segment,
          replacement: info,
        };
      }
    }
    return {
      key: `seg-${currentOffset}`,
      segment,
      replacement: null,
    };
  });
}
