import { X } from "lucide-react";
import type React from "react";
import type { GuildCustomEmoji } from "../../types";
import {
  UNICODE_CATEGORIES,
  type UnicodeCategoryFilter,
  type UnicodeDialogContext,
  type UnicodeEmojiItem,
} from "./helpers";

function getUnicodeDialogCopy(unicodeCtx: UnicodeDialogContext | null): {
  title: string;
  description: string;
  submitLabel: string;
} {
  if (unicodeCtx?.mode === "bulk") {
    return {
      title: `Bulk Tag ${unicodeCtx.targetNames.length} Selected Emojis`,
      description:
        "Select one or more standard Unicode emojis to tag onto all selected server emojis.",
      submitLabel: `Apply to ${unicodeCtx.targetNames.length} Emojis`,
    };
  }
  if (unicodeCtx?.mode === "single") {
    return {
      title: `Tag :${unicodeCtx.targetNames[0]}:`,
      description:
        "Click one or more standard emojis below to add them at once.",
      submitLabel: "Apply Tags",
    };
  }
  return {
    title: "Add Standard Emoji Group",
    description:
      "Pick one or more standard Unicode emojis to add to your mapping list.",
    submitLabel: "Add Selected",
  };
}

export function UnicodePickerDialog({
  dialogRef,
  searchRef,
  dialogId,
  unicodeCtx,
  unicodePicked,
  unicodeSearch,
  unicodeCategory,
  unicodeDirectInput,
  filteredUnicodeEmojis,
  onClose,
  onSearchChange,
  onCategoryChange,
  onDirectInputChange,
  onTogglePick,
  onRemovePick,
  onQueueDirectUnicode,
  onApply,
}: {
  dialogRef: React.RefObject<HTMLDialogElement>;
  searchRef: React.RefObject<HTMLInputElement>;
  dialogId: string;
  unicodeCtx: UnicodeDialogContext | null;
  unicodePicked: ReadonlySet<string>;
  unicodeSearch: string;
  unicodeCategory: UnicodeCategoryFilter;
  unicodeDirectInput: string;
  filteredUnicodeEmojis: readonly UnicodeEmojiItem[];
  onClose: () => void;
  onSearchChange: (value: string) => void;
  onCategoryChange: (cat: UnicodeCategoryFilter) => void;
  onDirectInputChange: (value: string) => void;
  onTogglePick: (emoji: string) => void;
  onRemovePick: (emoji: string) => void;
  onQueueDirectUnicode: () => void;
  onApply: () => void;
}) {
  const copy = getUnicodeDialogCopy(unicodeCtx);

  return (
    <dialog
      ref={dialogRef}
      className="emoji-dialog"
      aria-labelledby={dialogId}
      {...({ closedby: "any" } as React.HTMLAttributes<HTMLDialogElement>)}
    >
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2.5">
          <div>
            <h2 id={dialogId} className="text-sm font-bold text-white">
              {copy.title}
            </h2>
            <p className="text-[11px] text-discord-muted mt-0.5">
              {copy.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-discord-muted hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-h-[34px] p-2 rounded-xl bg-discord-blurple/10 border border-discord-blurple/30 text-xs">
          {unicodePicked.size === 0 ? (
            <span className="text-[11px] text-discord-muted">
              Click emojis below or paste one to queue multiple tags...
            </span>
          ) : (
            Array.from(unicodePicked).map((e) => (
              <span
                key={e}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-discord-dark border border-white/10 text-sm"
              >
                <span>{e}</span>
                <button
                  type="button"
                  aria-label={`Remove ${e}`}
                  onClick={() => onRemovePick(e)}
                  className="text-discord-muted hover:text-red-300 text-xs leading-none"
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="unicode-picker-search" className="sr-only">
            Search standard emojis
          </label>
          <input
            ref={searchRef}
            id="unicode-picker-search"
            type="search"
            value={unicodeSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search (e.g. laugh, fire, heart, skull, sus)..."
            className="w-full bg-discord-darkest border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-discord-muted"
          />
          <div className="flex flex-wrap gap-1">
            {UNICODE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange(cat.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                  unicodeCategory === cat.id
                    ? "bg-discord-blurple text-white"
                    : "bg-discord-darkest text-discord-muted hover:text-white"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <fieldset
          aria-label="Unicode emoji choices"
          className="grid grid-cols-8 gap-1 max-h-56 overflow-y-auto scroller p-1.5 bg-discord-darkest rounded-xl border border-white/[0.06] m-0"
        >
          {filteredUnicodeEmojis.map((item) => {
            const picked = unicodePicked.has(item.e);
            return (
              <button
                key={item.e}
                type="button"
                title={item.k}
                aria-pressed={picked}
                onClick={() => onTogglePick(item.e)}
                className={`text-xl p-1.5 rounded-lg border-[1.5px] transition-colors ${
                  picked
                    ? "bg-discord-blurple/30 border-discord-blurple"
                    : "border-transparent hover:bg-discord-light"
                }`}
              >
                {item.e}
              </button>
            );
          })}
          {filteredUnicodeEmojis.length === 0 && (
            <div className="col-span-8 py-6 text-center text-xs text-discord-muted">
              No matching emojis. Paste any Unicode emoji below.
            </div>
          )}
        </fieldset>

        <div className="flex items-center gap-2">
          <label htmlFor="unicode-direct-input" className="sr-only">
            Paste or type any Unicode emoji
          </label>
          <input
            id="unicode-direct-input"
            type="text"
            value={unicodeDirectInput}
            onChange={(e) => onDirectInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onQueueDirectUnicode();
              }
            }}
            placeholder="Or paste/type any Unicode emoji (e.g. ❤️‍🔥)"
            className="flex-1 bg-discord-darkest border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-discord-muted"
          />
          <button
            type="button"
            onClick={onQueueDirectUnicode}
            className="px-2.5 py-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-xs font-semibold transition-colors"
          >
            + Queue
          </button>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-xs font-semibold transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={unicodePicked.size === 0}
            onClick={onApply}
            className="px-3 py-1.5 rounded-lg bg-discord-blurple hover:bg-discord-blurple-hover text-white text-xs font-semibold transition-colors disabled:opacity-45"
          >
            {copy.submitLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function CustomPickerDialog({
  dialogRef,
  searchRef,
  dialogId,
  customDialogStd,
  customPicked,
  customSearch,
  filteredCustomPickerEmojis,
  onClose,
  onSearchChange,
  onTogglePick,
  onApply,
}: {
  dialogRef: React.RefObject<HTMLDialogElement>;
  searchRef: React.RefObject<HTMLInputElement>;
  dialogId: string;
  customDialogStd: string | null;
  customPicked: ReadonlySet<string>;
  customSearch: string;
  filteredCustomPickerEmojis: readonly GuildCustomEmoji[];
  onClose: () => void;
  onSearchChange: (value: string) => void;
  onTogglePick: (name: string) => void;
  onApply: () => void;
}) {
  return (
    <dialog
      ref={dialogRef}
      className="emoji-dialog"
      aria-labelledby={dialogId}
      {...({ closedby: "any" } as React.HTMLAttributes<HTMLDialogElement>)}
    >
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2.5">
          <div>
            <h2 id={dialogId} className="text-sm font-bold text-white">
              Assign Server Emojis
              {customDialogStd ? ` for ${customDialogStd}` : ""}
            </h2>
            <p className="text-[11px] text-discord-muted mt-0.5">
              Click multiple server emojis to toggle them in this mapping pool.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-discord-muted hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <label htmlFor="custom-picker-search" className="sr-only">
          Filter server emojis
        </label>
        <input
          ref={searchRef}
          id="custom-picker-search"
          type="search"
          value={customSearch}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Filter server emojis by name..."
          className="w-full bg-discord-darkest border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-discord-muted"
        />

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto scroller p-1.5 bg-discord-darkest rounded-xl border border-white/[0.06]">
          {filteredCustomPickerEmojis.map((e) => {
            const picked = customPicked.has(e.name);
            return (
              <button
                key={e.id}
                type="button"
                aria-pressed={picked}
                onClick={() => onTogglePick(e.name)}
                className={`flex items-center gap-2 p-2 rounded-lg border-[1.5px] text-left font-mono text-[11px] transition-colors ${
                  picked
                    ? "border-discord-blurple bg-discord-blurple/25 text-white"
                    : "border-white/[0.08] bg-discord-dark text-discord-text hover:border-white/25"
                }`}
              >
                <img
                  src={e.url}
                  alt={e.name}
                  width={24}
                  height={24}
                  className="w-6 h-6 object-contain shrink-0"
                />
                <span className="truncate">:{e.name}:</span>
              </button>
            );
          })}
          {filteredCustomPickerEmojis.length === 0 && (
            <div className="col-span-full py-6 text-center text-xs text-discord-muted">
              No server emojis match your search.
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-xs font-semibold transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onApply}
            className="px-3 py-1.5 rounded-lg bg-discord-blurple hover:bg-discord-blurple-hover text-white text-xs font-semibold transition-colors"
          >
            Save Assignments
          </button>
        </div>
      </div>
    </dialog>
  );
}
