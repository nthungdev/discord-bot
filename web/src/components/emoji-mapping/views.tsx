import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle,
  Dices,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import React from "react";
import type { GuildCustomEmoji } from "../../types";
import {
  type AiDraft,
  type CustomEmojiDisplayItem,
  getCardBorderClass,
  type PreviewSegmentItem,
  QUICK_EMOJIS,
  type UnicodeDialogContext,
} from "./helpers";

export function EmojiCoverageBar({
  mapped,
  total,
  pct,
  standardCount,
  unmapped,
}: {
  mapped: number;
  total: number;
  pct: number;
  standardCount: number;
  unmapped: number;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3.5 items-center p-3.5 rounded-xl bg-discord-darkest/65 border border-white/[0.06]">
      <div>
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="text-discord-text">
            Mapping Coverage ({mapped} of {total} server emojis mapped)
          </span>
          <span className="text-discord-green">{pct}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden mt-1.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-discord-blurple to-discord-green transition-[width] duration-200 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
        <span className="px-2.5 py-1 rounded-lg bg-discord-dark border border-white/[0.07] text-discord-text">
          {standardCount} standard emoji{standardCount === 1 ? "" : "s"}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-discord-dark border border-white/[0.07] text-discord-text">
          {unmapped} unmapped
        </span>
      </div>
    </div>
  );
}

export function EmojiStatusBanners({
  statusMessage,
  actionError,
  orphanNames,
  aiDraftCount,
  aiLoading,
  aiLoadingText,
  canManage,
  onCleanOrphans,
  onAcceptAllAiDrafts,
  onDismissAllAiDrafts,
}: {
  statusMessage: string | null;
  actionError: string | null;
  orphanNames: readonly string[];
  aiDraftCount: number;
  aiLoading: boolean;
  aiLoadingText: string;
  canManage: boolean;
  onCleanOrphans: () => void;
  onAcceptAllAiDrafts: () => void;
  onDismissAllAiDrafts: () => void;
}) {
  return (
    <>
      {statusMessage && (
        <output className="p-3 rounded-xl bg-discord-green/10 border border-discord-green/35 text-xs text-discord-green flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </output>
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-discord-red/10 border border-discord-red/35 text-xs text-discord-red flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {orphanNames.length > 0 && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-discord-yellow/10 border border-discord-yellow/35 text-xs text-discord-yellow flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>
                {orphanNames.length} deleted Discord emoji
                {orphanNames.length > 1 ? "s" : ""}
              </strong>{" "}
              still referenced in mappings (
              <code className="font-mono text-[11px]">
                {orphanNames.join(", ")}
              </code>
              ). At runtime these will be skipped safely.
            </span>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={onCleanOrphans}
              className="px-2.5 py-1 rounded-lg bg-discord-red/15 hover:bg-discord-red/25 border border-discord-red/40 text-red-200 text-[11px] font-semibold transition-colors shrink-0"
            >
              Clean Up Orphaned
            </button>
          )}
        </div>
      )}

      {aiDraftCount > 0 && (
        <div className="p-3 rounded-xl bg-purple-500/15 border border-purple-500/40 text-xs text-purple-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-300 shrink-0" />
            <span>
              <strong>
                AI suggested mappings for {aiDraftCount} emoji
                {aiDraftCount > 1 ? "s" : ""}.
              </strong>{" "}
              Review the draft boxes below, or apply all at once.
            </span>
          </div>
          {canManage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAcceptAllAiDrafts}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-discord-green text-black text-[11px] font-bold hover:brightness-95 transition-all"
              >
                <Check className="w-3.5 h-3.5" />
                Accept All ({aiDraftCount})
              </button>
              <button
                type="button"
                onClick={onDismissAllAiDrafts}
                className="px-2.5 py-1 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-[11px] font-semibold transition-colors"
              >
                Dismiss All
              </button>
            </div>
          )}
        </div>
      )}

      {aiLoading && (
        <output
          aria-live="polite"
          className="block p-3.5 rounded-xl bg-discord-darkest/90 border border-discord-blurple/50 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-bold text-white">
            <span className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
              {aiLoadingText || "Running Gemini Vision analysis..."}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-discord-blurple via-discord-fuchsia to-discord-green animate-pulse" />
          </div>
        </output>
      )}
    </>
  );
}

function CustomEmojiThumbnail({ item }: { item: CustomEmojiDisplayItem }) {
  return (
    <div className="w-11 h-11 rounded-xl bg-discord-dark grid place-items-center shrink-0 relative overflow-hidden">
      {item.deleted ? (
        <span className="text-lg font-black text-red-300">?</span>
      ) : (
        <img
          src={item.url}
          alt={item.name}
          width={36}
          height={36}
          loading="lazy"
          className="w-9 h-9 object-contain"
        />
      )}
      {item.animated && (
        <span className="absolute bottom-0.5 right-0.5 text-[8px] font-extrabold px-1 py-px rounded bg-discord-blurple/90 text-white tracking-wider">
          GIF
        </span>
      )}
    </div>
  );
}

function CustomEmojiMeta({ item }: { item: CustomEmojiDisplayItem }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="font-mono text-xs font-bold text-white break-all">
        :{item.name}:
      </div>
      {item.deleted ? (
        <span className="inline-block mt-0.5 text-[10px] font-bold px-1.5 py-px rounded bg-discord-red/20 text-red-200 border border-discord-red/40">
          Deleted on Discord
        </span>
      ) : (
        <div className="text-[10px] text-discord-muted">
          {item.animated ? "Animated" : "Static"} · #{item.id}
        </div>
      )}
    </div>
  );
}

function AiDraftBox({
  customName,
  draft,
  canManage,
  onAccept,
  onDismiss,
}: {
  customName: string;
  draft: AiDraft;
  canManage: boolean;
  onAccept: (name: string) => void;
  onDismiss: (name: string) => void;
}) {
  return (
    <div className="rounded-lg bg-purple-500/15 border border-dashed border-purple-500/55 p-2 flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[10px] font-bold text-purple-200 uppercase tracking-wider">
        <span className="inline-flex items-center gap-1">
          <Sparkles className="w-3 h-3" />
          AI Suggestion
        </span>
        <span className="text-sm normal-case tracking-normal">
          {draft.emojis.join(" ")}
        </span>
      </div>
      <p className="text-[11px] text-purple-100/90 leading-snug">
        {draft.reason}
      </p>
      {canManage && (
        <div className="flex items-center gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => onAccept(customName)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-discord-green text-black text-[11px] font-bold hover:brightness-95 transition-all"
          >
            <Check className="w-3 h-3" />
            Accept
          </button>
          <button
            type="button"
            onClick={() => onDismiss(customName)}
            className="px-2 py-1 rounded-md bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-[11px] font-semibold transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

export function CustomEmojiCard({
  item,
  tags,
  draft,
  isSelected,
  selIdx,
  canManage,
  onToggleSelect,
  onRemoveTag,
  onOpenUnicodePicker,
  onAcceptAiDraft,
  onDismissAiDraft,
}: {
  item: CustomEmojiDisplayItem;
  tags: readonly string[];
  draft: AiDraft | undefined;
  isSelected: boolean;
  selIdx: number;
  canManage: boolean;
  onToggleSelect: (name: string, idx: number, shiftKey: boolean) => void;
  onRemoveTag: (stdEmoji: string, customName: string) => void;
  onOpenUnicodePicker: (ctx: UnicodeDialogContext) => void;
  onAcceptAiDraft: (customName: string) => void;
  onDismissAiDraft: (customName: string) => void;
}) {
  const cardBorderClass = getCardBorderClass(
    item.deleted,
    isSelected,
    Boolean(draft),
  );
  const canSelect = !item.deleted && canManage;

  return (
    <article
      className={`rounded-xl border-[1.5px] p-3 flex flex-col gap-2.5 transition-colors hover:border-white/20 ${cardBorderClass}`}
    >
      <div className="flex items-center gap-2.5 select-none">
        {canSelect && (
          <input
            type="checkbox"
            checked={isSelected}
            aria-label={`Select ${item.name}`}
            onChange={() => {}}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(item.name, selIdx, e.shiftKey);
            }}
            className="w-4 h-4 accent-discord-blurple cursor-pointer shrink-0"
          />
        )}

        {canSelect ? (
          <button
            type="button"
            onClick={(e) => onToggleSelect(item.name, selIdx, e.shiftKey)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <CustomEmojiThumbnail item={item} />
            <CustomEmojiMeta item={item} />
          </button>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0 flex-1 cursor-default">
            <CustomEmojiThumbnail item={item} />
            <CustomEmojiMeta item={item} />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
        <span className="text-[10px] text-discord-muted font-semibold mr-0.5">
          Replaces:
        </span>
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-discord-dark border border-white/10 text-sm"
          >
            <span>{tag}</span>
            {canManage && (
              <button
                type="button"
                onClick={() => onRemoveTag(tag, item.name)}
                aria-label={`Remove ${tag} from ${item.name}`}
                className="text-discord-muted hover:text-red-300 hover:bg-discord-red/15 rounded px-0.5 text-xs leading-none"
              >
                ×
              </button>
            )}
          </span>
        ))}
        {canSelect && (
          <button
            type="button"
            onClick={() =>
              onOpenUnicodePicker({
                mode: "single",
                targetNames: [item.name],
              })
            }
            className="px-2 py-0.5 rounded-lg border border-dashed border-white/25 text-discord-muted hover:text-white hover:border-discord-blurple hover:bg-discord-blurple/15 text-[11px] font-semibold transition-colors"
          >
            + Standard
          </button>
        )}
      </div>

      {draft && (
        <AiDraftBox
          customName={item.name}
          draft={draft}
          canManage={canManage}
          onAccept={onAcceptAiDraft}
          onDismiss={onDismissAiDraft}
        />
      )}
    </article>
  );
}

export function EmojiStandardView({
  standardEntries,
  emojiByName,
  canManage,
  onOpenNewStandard,
  onRemoveTag,
  onOpenCustomPicker,
}: {
  standardEntries: readonly [string, string[]][];
  emojiByName: Map<string, GuildCustomEmoji>;
  canManage: boolean;
  onOpenNewStandard: () => void;
  onRemoveTag: (stdEmoji: string, customName: string) => void;
  onOpenCustomPicker: (stdEmoji: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <p className="text-xs text-discord-muted">
          When the bot outputs a standard Unicode emoji, it randomly picks one
          of the mapped custom server emojis.
        </p>
        {canManage && (
          <button
            type="button"
            onClick={onOpenNewStandard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-discord-blurple hover:bg-discord-blurple-hover text-white text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Standard Emoji
          </button>
        )}
      </div>

      {standardEntries.length === 0 ? (
        <div className="p-8 rounded-xl bg-discord-darkest/50 border border-white/[0.06] text-center text-xs text-discord-muted">
          No standard emojis mapped yet. Click &quot;+ Add Standard Emoji&quot;
          or run Auto-Map with AI.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {standardEntries.map(([std, customNames]) => (
            <div
              key={std}
              className="flex flex-wrap items-center gap-3.5 p-3 rounded-xl bg-discord-darkest/75 border border-white/[0.08]"
            >
              <div
                role="img"
                className="w-11 h-11 rounded-xl bg-discord-dark grid place-items-center text-2xl shrink-0"
                aria-label={`Standard emoji ${std}`}
              >
                {std}
              </div>
              <span
                aria-hidden="true"
                className="text-discord-muted font-bold text-sm"
              >
                →
              </span>
              <div className="flex-1 flex flex-wrap items-center gap-2 min-w-[200px]">
                {customNames.map((name) => {
                  const info = emojiByName.get(name);
                  if (!info) {
                    return (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-discord-red/15 border border-discord-red/50 text-red-200 text-xs font-mono"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>:{name}: (deleted)</span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => onRemoveTag(std, name)}
                            aria-label={`Remove deleted ${name}`}
                            className="text-red-200 hover:text-white ml-0.5"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  }

                  return (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-discord-dark border border-white/10 text-discord-text text-xs font-mono"
                    >
                      <img
                        src={info.url}
                        alt={name}
                        width={20}
                        height={20}
                        className="w-5 h-5 object-contain"
                      />
                      <span>:{name}:</span>
                      {info.animated && (
                        <span className="text-[10px] font-bold text-discord-blurple">
                          GIF
                        </span>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => onRemoveTag(std, name)}
                          aria-label={`Remove ${name} from ${std}`}
                          className="text-discord-muted hover:text-red-300 ml-0.5"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}

                {canManage && (
                  <button
                    type="button"
                    onClick={() => onOpenCustomPicker(std)}
                    className="px-2.5 py-1 rounded-lg border border-dashed border-white/25 text-discord-muted hover:text-white hover:border-discord-blurple hover:bg-discord-blurple/15 text-[11px] font-semibold transition-colors"
                  >
                    + Assign Server Emojis
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EmojiLivePreview({
  headingId,
  previewText,
  previewSegments,
  onPreviewTextChange,
  onReroll,
}: {
  headingId: string;
  previewText: string;
  previewSegments: readonly PreviewSegmentItem[];
  onPreviewTextChange: (value: string) => void;
  onReroll: () => void;
}) {
  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl bg-discord-darkest/80 border border-white/[0.08] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={headingId}
          className="text-xs font-bold uppercase tracking-wider text-discord-muted"
        >
          Live Bot Message Preview
        </h3>
        <button
          type="button"
          onClick={onReroll}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-[11px] font-semibold transition-colors"
        >
          <Dices className="w-3.5 h-3.5" />
          Re-roll Random
        </button>
      </div>

      <label htmlFor="emoji-preview-input" className="sr-only">
        Sample message to test emoji replacement
      </label>
      <input
        id="emoji-preview-input"
        type="text"
        value={previewText}
        onChange={(e) => onPreviewTextChange(e.target.value)}
        placeholder="Type a message with standard emojis to test replacement..."
        className="w-full bg-discord-darkest border border-white/15 hover:border-white/25 rounded-lg px-3 py-2 text-xs text-white placeholder:text-discord-muted"
      />

      <div className="p-3 rounded-xl bg-discord-dark flex items-start gap-3">
        <div
          aria-hidden="true"
          className="w-9 h-9 rounded-full bg-discord-blurple grid place-items-center font-extrabold text-xs text-white shrink-0"
        >
          AI
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-1">
            <span className="text-xs font-bold text-white">ChatBot</span>
            <span className="text-[9px] font-extrabold px-1.5 py-px rounded bg-discord-blurple text-white">
              APP
            </span>
            <span className="text-[11px] text-discord-muted">Today</span>
          </div>
          <div className="text-sm text-discord-text leading-relaxed break-words">
            {previewText ? (
              previewSegments.map((item) => {
                const info = item.replacement;
                if (!info) {
                  return (
                    <React.Fragment key={item.key}>
                      {item.segment}
                    </React.Fragment>
                  );
                }
                const formatStr = info.animated
                  ? `<a:${info.name}:${info.id}>`
                  : `<:${info.name}:${info.id}>`;
                return (
                  <span
                    key={item.key}
                    className="inline-flex items-center align-middle mx-0.5"
                    title={`Replaced ${item.segment} -> ${formatStr}`}
                  >
                    <img
                      src={info.url}
                      alt={`:${info.name}:`}
                      width={24}
                      height={24}
                      className="w-6 h-6 object-contain inline-block align-middle"
                    />
                  </span>
                );
              })
            ) : (
              <span className="text-discord-muted text-xs">
                Type above to preview...
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function EmojiBulkActionBar({
  selectedCount,
  aiLoading,
  onClearSelection,
  onQuickTag,
  onOpenBulkPicker,
  onRunAiSelected,
  onBulkClearTags,
}: {
  selectedCount: number;
  aiLoading: boolean;
  onClearSelection: () => void;
  onQuickTag: (stdEmoji: string) => void;
  onOpenBulkPicker: () => void;
  onRunAiSelected: () => void;
  onBulkClearTags: () => void;
}) {
  return (
    <section
      aria-label="Bulk emoji mapping actions"
      className="fixed left-1/2 bottom-5 -translate-x-1/2 z-40 w-[min(940px,calc(100vw-32px))] px-3.5 py-2.5 rounded-2xl bg-discord-darkest/95 backdrop-blur-md border border-discord-blurple/55 shadow-2xl flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2.5">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-white">
          <span className="px-2 py-0.5 rounded-full bg-discord-blurple text-white text-[11px] font-extrabold">
            {selectedCount}
          </span>
          <span>selected</span>
        </div>
        <button
          type="button"
          onClick={onClearSelection}
          className="px-2 py-1 rounded-lg text-[11px] font-semibold text-discord-muted hover:text-white hover:bg-white/[0.06] transition-colors"
        >
          Clear
        </button>
      </div>

      <div className="flex items-center gap-1.5 min-w-0 max-w-full overflow-hidden">
        <span className="text-[11px] text-discord-muted whitespace-nowrap">
          Replaces:
        </span>
        <fieldset
          className="flex items-center gap-1 overflow-x-auto scroller py-0.5 border-0 p-0 m-0"
          aria-label="One-click map standard emoji to selected server emojis"
        >
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onQuickTag(emoji)}
              title={`Tag all selected with ${emoji}`}
              aria-label={`Tag all selected emojis with ${emoji}`}
              className="px-1.5 py-1 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 hover:border-discord-blurple text-base leading-none shrink-0 transition-colors"
            >
              {emoji}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenBulkPicker}
          className="px-2.5 py-1.5 rounded-lg bg-discord-blurple hover:bg-discord-blurple-hover text-white text-[11px] font-semibold transition-colors"
        >
          + Pick Emojis...
        </button>
        <button
          type="button"
          disabled={aiLoading}
          onClick={onRunAiSelected}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-br from-discord-blurple to-purple-600 text-white text-[11px] font-bold hover:brightness-110 transition-all disabled:opacity-45"
        >
          <Sparkles className="w-3 h-3" />
          AI Map
        </button>
        <button
          type="button"
          onClick={onBulkClearTags}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-discord-red/15 hover:bg-discord-red/25 border border-discord-red/40 text-red-200 text-[11px] font-semibold transition-colors"
        >
          <Trash2 className="w-3 h-3" />
          Clear Tags
        </button>
      </div>
    </section>
  );
}
