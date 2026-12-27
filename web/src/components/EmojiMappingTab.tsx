import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
} from "lucide-react";
import type React from "react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../lib/api";
import type {
  EmojiAiSuggestion,
  EmojiAiSuggestScope,
  GuildCustomEmoji,
  JoinedGuildDetail,
} from "../types";
import {
  CustomPickerDialog,
  UnicodePickerDialog,
} from "./emoji-mapping/dialogs";
import {
  type AiDraft,
  addMappingEntries,
  buildPreviewSegments,
  type CustomEmojiDisplayItem,
  closeTopLayer,
  computeNextSelection,
  DEFAULT_PREVIEW_TEXT,
  type EmojiFilter,
  formatEmojiCount,
  formatSaveStatusMessage,
  getEmptyAiTargetMessage,
  getOrphanNames,
  getTagsForCustom,
  isEditableTarget,
  matchesCustomEmojiFilter,
  mergeAiSuggestions,
  parseDirectUnicodeInput,
  removeCustomNamesFromAll,
  removeMappingEntry,
  resolveAiTargets,
  stripEmptyMappings,
  UNICODE_EMOJIS,
  type UnicodeCategoryFilter,
  type UnicodeDialogContext,
  useModernDialog,
  type ViewMode,
} from "./emoji-mapping/helpers";
import {
  CustomEmojiCard,
  EmojiBulkActionBar,
  EmojiCoverageBar,
  EmojiLivePreview,
  EmojiStandardView,
  EmojiStatusBanners,
} from "./emoji-mapping/views";

interface EmojiMappingTabProps {
  guild: JoinedGuildDetail;
  canManage: boolean;
}

const FILTER_OPTIONS: readonly { id: EmojiFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unmapped", label: "Unmapped" },
  { id: "mapped", label: "Mapped" },
  { id: "ai", label: "AI Suggested" },
  { id: "deleted", label: "Deleted" },
];

function EmojiCustomViewSection({
  emojisCount,
  orphanCount,
  filteredCustomItems,
  visibleSelectableNames,
  mapping,
  aiDrafts,
  selectedNames,
  activeFilter,
  filterCounts,
  searchQuery,
  canManage,
  onFilterChange,
  onSearchChange,
  onSelectVisible,
  onSelectUnmapped,
  onToggleSelect,
  onRemoveTag,
  onOpenUnicodePicker,
  onAcceptAiDraft,
  onDismissAiDraft,
}: {
  emojisCount: number;
  orphanCount: number;
  filteredCustomItems: readonly CustomEmojiDisplayItem[];
  visibleSelectableNames: readonly string[];
  mapping: Record<string, string[]>;
  aiDrafts: Record<string, AiDraft>;
  selectedNames: ReadonlySet<string>;
  activeFilter: EmojiFilter;
  filterCounts: Record<EmojiFilter, number>;
  searchQuery: string;
  canManage: boolean;
  onFilterChange: (filter: EmojiFilter) => void;
  onSearchChange: (value: string) => void;
  onSelectVisible: () => void;
  onSelectUnmapped: () => void;
  onToggleSelect: (name: string, idx: number, shiftKey: boolean) => void;
  onRemoveTag: (stdEmoji: string, customName: string) => void;
  onOpenUnicodePicker: (ctx: UnicodeDialogContext) => void;
  onAcceptAiDraft: (customName: string) => void;
  onDismissAiDraft: (customName: string) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <fieldset
            className="flex flex-wrap gap-1.5 border-0 p-0 m-0"
            aria-label="Filter emojis"
          >
            {FILTER_OPTIONS.map((f) => {
              const isActive = activeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onFilterChange(f.id)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                    isActive
                      ? "bg-discord-blurple/25 border-discord-blurple text-white"
                      : "bg-discord-darkest border-white/10 text-discord-muted hover:text-white hover:border-white/25"
                  }`}
                >
                  {f.label}
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-white/10 text-[10px]">
                    {filterCounts[f.id]}
                  </span>
                </button>
              );
            })}
          </fieldset>

          {canManage && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onSelectVisible}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold text-discord-muted hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                Select Visible
              </button>
              <button
                type="button"
                onClick={onSelectUnmapped}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold text-discord-muted hover:text-white hover:bg-white/[0.06] transition-colors"
              >
                Select Unmapped
              </button>
            </div>
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-discord-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="custom-emoji-search" className="sr-only">
            Search custom emojis
          </label>
          <input
            id="custom-emoji-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search custom emoji or tag..."
            className="w-56 bg-discord-darkest border border-white/15 hover:border-white/25 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-discord-muted"
          />
        </div>
      </div>

      {emojisCount === 0 && orphanCount === 0 ? (
        <div className="p-8 rounded-xl bg-discord-darkest/50 border border-white/[0.06] text-center text-xs text-discord-muted">
          This Discord server does not have any custom emojis yet.
        </div>
      ) : filteredCustomItems.length === 0 ? (
        <div className="p-8 rounded-xl bg-discord-darkest/50 border border-white/[0.06] text-center text-xs text-discord-muted">
          No emojis match the current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredCustomItems.map((item) => (
            <CustomEmojiCard
              key={item.deleted ? `orphan-${item.name}` : item.id}
              item={item}
              tags={getTagsForCustom(mapping, item.name)}
              draft={aiDrafts[item.name]}
              isSelected={selectedNames.has(item.name)}
              selIdx={visibleSelectableNames.indexOf(item.name)}
              canManage={canManage}
              onToggleSelect={onToggleSelect}
              onRemoveTag={onRemoveTag}
              onOpenUnicodePicker={onOpenUnicodePicker}
              onAcceptAiDraft={onAcceptAiDraft}
              onDismissAiDraft={onDismissAiDraft}
            />
          ))}
        </div>
      )}
    </>
  );
}

function EmojiMappingToolbar({
  viewMode,
  aiScope,
  aiLoading,
  selectedCount,
  emojisCount,
  canManage,
  onViewModeChange,
  onAiScopeChange,
  onRunAiAutoMap,
}: {
  viewMode: ViewMode;
  aiScope: EmojiAiSuggestScope;
  aiLoading: boolean;
  selectedCount: number;
  emojisCount: number;
  canManage: boolean;
  onViewModeChange: (mode: ViewMode) => void;
  onAiScopeChange: (scope: EmojiAiSuggestScope) => void;
  onRunAiAutoMap: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div
        role="tablist"
        aria-label="Emoji mapping view mode"
        className="inline-flex bg-discord-darkest p-1 rounded-xl border border-white/[0.08]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "custom"}
          onClick={() => onViewModeChange("custom")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            viewMode === "custom"
              ? "bg-discord-blurple text-white"
              : "text-discord-muted hover:text-white"
          }`}
        >
          By Custom Emoji
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "standard"}
          onClick={() => onViewModeChange("standard")}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            viewMode === "standard"
              ? "bg-discord-blurple text-white"
              : "text-discord-muted hover:text-white"
          }`}
        >
          By Standard Emoji
        </button>
      </div>

      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="ai-scope-select" className="sr-only">
            AI Auto-Map scope
          </label>
          <select
            id="ai-scope-select"
            value={aiScope}
            onChange={(e) =>
              onAiScopeChange(e.target.value as EmojiAiSuggestScope)
            }
            className="bg-discord-darkest border border-white/15 hover:border-white/25 text-white rounded-lg px-2.5 py-1.5 text-xs"
          >
            <option value="unmapped">Scope: Unmapped only</option>
            <option value="selected">Scope: Selected ({selectedCount})</option>
            <option value="all">Scope: All server emojis</option>
          </select>
          <button
            type="button"
            disabled={aiLoading || emojisCount === 0}
            onClick={onRunAiAutoMap}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-br from-discord-blurple to-purple-600 border border-white/20 text-white text-xs font-bold shadow-md shadow-purple-600/30 hover:brightness-110 transition-all disabled:opacity-45"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Auto-Map with AI
          </button>
        </div>
      )}
    </div>
  );
}

interface EmojiViewFilterState {
  viewMode: ViewMode;
  activeFilter: EmojiFilter;
  searchQuery: string;
  lastClickedIndex: number | null;
}

function useEmojiViewFilters() {
  const [state, setState] = useState<EmojiViewFilterState>({
    viewMode: "custom",
    activeFilter: "all",
    searchQuery: "",
    lastClickedIndex: null,
  });

  const setViewMode = useCallback((viewMode: ViewMode) => {
    setState((prev) => ({ ...prev, viewMode, lastClickedIndex: null }));
  }, []);

  const setActiveFilter = useCallback((activeFilter: EmojiFilter) => {
    setState((prev) => ({ ...prev, activeFilter, lastClickedIndex: null }));
  }, []);

  const setSearchQuery = useCallback((searchQuery: string) => {
    setState((prev) => ({ ...prev, searchQuery, lastClickedIndex: null }));
  }, []);

  const setLastClickedIndex = useCallback((lastClickedIndex: number | null) => {
    setState((prev) => ({ ...prev, lastClickedIndex }));
  }, []);

  const resetFilters = useCallback(() => {
    setState((prev) => ({
      ...prev,
      activeFilter: "all",
      searchQuery: "",
      lastClickedIndex: null,
    }));
  }, []);

  return {
    ...state,
    setViewMode,
    setActiveFilter,
    setSearchQuery,
    setLastClickedIndex,
    resetFilters,
  };
}

export const EmojiMappingTab: React.FC<EmojiMappingTabProps> = ({
  guild,
  canManage,
}) => {
  const unicodeDialogId = useId();
  const customDialogId = useId();
  const previewHeadingId = useId();

  const unicodeDialogRef = useRef<HTMLDialogElement>(null);
  const customDialogRef = useRef<HTMLDialogElement>(null);
  const unicodeSearchRef = useRef<HTMLInputElement>(null);
  const customSearchRef = useRef<HTMLInputElement>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useModernDialog(unicodeDialogRef);
  useModernDialog(customDialogRef);

  const [emojis, setEmojis] = useState<GuildCustomEmoji[]>([]);
  const [mapping, setMapping] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [hasUnsaved, setHasUnsaved] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const {
    viewMode,
    activeFilter,
    searchQuery,
    lastClickedIndex,
    setViewMode: handleSetViewMode,
    setActiveFilter: handleSetActiveFilter,
    setSearchQuery: handleSetSearchQuery,
    setLastClickedIndex,
    resetFilters,
  } = useEmojiViewFilters();

  const [selectedNames, setSelectedNames] = useState<Set<string>>(new Set());

  const [aiScope, setAiScope] = useState<EmojiAiSuggestScope>("unmapped");
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiLoadingText, setAiLoadingText] = useState<string>("");
  const [aiDrafts, setAiDrafts] = useState<Record<string, AiDraft>>({});

  const [previewText, setPreviewText] = useState<string>(DEFAULT_PREVIEW_TEXT);
  const [rerollSeed, setRerollSeed] = useState<number>(0);

  const [unicodeCtx, setUnicodeCtx] = useState<UnicodeDialogContext | null>(
    null,
  );
  const [unicodePicked, setUnicodePicked] = useState<Set<string>>(new Set());
  const [unicodeSearch, setUnicodeSearch] = useState<string>("");
  const [unicodeCategory, setUnicodeCategory] =
    useState<UnicodeCategoryFilter>("all");
  const [unicodeDirectInput, setUnicodeDirectInput] = useState<string>("");

  const [customDialogStd, setCustomDialogStd] = useState<string | null>(null);
  const [customPicked, setCustomPicked] = useState<Set<string>>(new Set());
  const [customSearch, setCustomSearch] = useState<string>("");

  const announce = useCallback((message: string) => {
    const docWithAriaNotify = document as Document & {
      ariaNotify?: (msg: string) => void;
    };
    if (typeof docWithAriaNotify.ariaNotify === "function") {
      docWithAriaNotify.ariaNotify(message);
    } else {
      setLiveAnnouncement("");
      requestAnimationFrame(() => {
        setLiveAnnouncement(message);
      });
    }
  }, []);

  const showStatus = useCallback(
    (msg: string) => {
      setActionError(null);
      setStatusMessage(msg);
      announce(msg);
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
      statusTimerRef.current = setTimeout(() => {
        setStatusMessage(null);
      }, 4500);
    },
    [announce],
  );

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const fetchGuildEmojis = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setStatusMessage(null);
    setSelectedNames(new Set());
    setAiDrafts({});
    setHasUnsaved(false);
    resetFilters();

    try {
      const res = await api.getGuildEmojis(guild.id);
      setEmojis(res.emojis || []);
      setMapping(res.mapping || {});
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to load guild emojis and mappings.";
      setLoadError(msg);
      setEmojis([]);
      setMapping({});
    } finally {
      setLoading(false);
    }
  }, [guild.id, resetFilters]);

  useEffect(() => {
    void fetchGuildEmojis();
  }, [fetchGuildEmojis]);

  const emojiByName = useMemo(
    () => new Map(emojis.map((e) => [e.name, e])),
    [emojis],
  );

  const orphanNames = useMemo(
    () => getOrphanNames(mapping, emojiByName),
    [mapping, emojiByName],
  );

  const stats = useMemo(() => {
    const total = emojis.length;
    const mapped = emojis.filter(
      (e) => getTagsForCustom(mapping, e.name).length > 0,
    ).length;
    const unmapped = total - mapped;
    const pct = total > 0 ? Math.round((mapped / total) * 100) : 0;
    const standardCount = Object.keys(mapping).length;
    return { total, mapped, unmapped, pct, standardCount };
  }, [emojis, mapping]);

  const filterCounts = useMemo(
    () => ({
      all: emojis.length + orphanNames.length,
      unmapped: stats.unmapped,
      mapped: stats.mapped,
      ai: Object.keys(aiDrafts).length,
      deleted: orphanNames.length,
    }),
    [emojis.length, orphanNames.length, stats.unmapped, stats.mapped, aiDrafts],
  );

  const filteredCustomItems = useMemo(() => {
    const orphanItems: CustomEmojiDisplayItem[] = orphanNames.map((name) => ({
      id: "deleted",
      name,
      animated: false,
      url: "",
      deleted: true,
    }));
    const combined: CustomEmojiDisplayItem[] = [...emojis, ...orphanItems];
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return combined.filter((item) =>
      matchesCustomEmojiFilter(
        item,
        getTagsForCustom(mapping, item.name),
        Boolean(aiDrafts[item.name]),
        activeFilter,
        normalizedQuery,
      ),
    );
  }, [emojis, orphanNames, mapping, aiDrafts, activeFilter, searchQuery]);

  const visibleSelectableNames = useMemo(
    () => filteredCustomItems.filter((i) => !i.deleted).map((i) => i.name),
    [filteredCustomItems],
  );

  useEffect(() => {
    const visibleSet = new Set(visibleSelectableNames);
    setSelectedNames((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const name of prev) {
        if (visibleSet.has(name)) {
          next.add(name);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [visibleSelectableNames]);

  const selectAllVisible = useCallback(() => {
    setSelectedNames((prev) => {
      const next = new Set(prev);
      for (const name of visibleSelectableNames) next.add(name);
      return next;
    });
  }, [visibleSelectableNames]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const anyDialogOpen = Boolean(
        unicodeDialogRef.current?.open || customDialogRef.current?.open,
      );
      if (anyDialogOpen || isEditableTarget(e.target)) return;

      if (e.key === "Escape" && selectedNames.size > 0) {
        setSelectedNames(new Set());
        setLastClickedIndex(null);
        return;
      }

      const isSelectAll =
        (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a";
      if (canManage && isSelectAll && viewMode === "custom") {
        e.preventDefault();
        selectAllVisible();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    canManage,
    selectedNames.size,
    viewMode,
    selectAllVisible,
    setLastClickedIndex,
  ]);

  const toggleCardSelection = (
    name: string,
    idx: number,
    shiftKey: boolean,
  ) => {
    if (!canManage) return;
    setSelectedNames((prev) =>
      computeNextSelection(
        prev,
        name,
        idx,
        lastClickedIndex,
        visibleSelectableNames,
        shiftKey,
      ),
    );
    setLastClickedIndex(idx);
  };

  const handleRemoveTag = (stdEmoji: string, customName: string) => {
    if (!canManage) return;
    setMapping((prev) => removeMappingEntry(prev, stdEmoji, customName));
    setHasUnsaved(true);
  };

  const handleCleanOrphans = () => {
    if (!canManage || orphanNames.length === 0) return;
    setMapping((prev) => removeCustomNamesFromAll(prev, new Set(orphanNames)));
    setHasUnsaved(true);
    showStatus(
      `Cleaned up ${orphanNames.length} deleted emoji reference${orphanNames.length > 1 ? "s" : ""}.`,
    );
  };

  const handleQuickTag = (stdEmoji: string) => {
    if (!canManage || selectedNames.size === 0) return;
    const { next, addedCount } = addMappingEntries(
      mapping,
      [stdEmoji],
      Array.from(selectedNames),
    );
    if (addedCount > 0) {
      setMapping(next);
      setHasUnsaved(true);
      showStatus(
        `Tagged ${addedCount} selected emoji${addedCount > 1 ? "s" : ""} with ${stdEmoji}.`,
      );
    } else {
      showStatus(
        `All ${selectedNames.size} selected emojis already replace ${stdEmoji}.`,
      );
    }
  };

  const handleBulkClearTags = () => {
    if (!canManage || selectedNames.size === 0) return;
    const count = selectedNames.size;
    setMapping((prev) => removeCustomNamesFromAll(prev, selectedNames));
    setHasUnsaved(true);
    showStatus(
      `Cleared all standard emoji tags from ${count} selected emoji${count > 1 ? "s" : ""}.`,
    );
  };

  const openUnicodePicker = (ctx: UnicodeDialogContext) => {
    if (!canManage) return;
    setUnicodeCtx(ctx);
    setUnicodePicked(new Set());
    setUnicodeSearch("");
    setUnicodeCategory("all");
    setUnicodeDirectInput("");
    unicodeDialogRef.current?.showModal();
    requestAnimationFrame(() => unicodeSearchRef.current?.focus());
  };

  const openCustomPicker = (stdEmoji: string) => {
    if (!canManage) return;
    setCustomDialogStd(stdEmoji);
    const currentValid = (mapping[stdEmoji] || []).filter((n) =>
      emojiByName.has(n),
    );
    setCustomPicked(new Set(currentValid));
    setCustomSearch("");
    customDialogRef.current?.showModal();
    requestAnimationFrame(() => customSearchRef.current?.focus());
  };

  const handleQueueDirectUnicode = () => {
    const raw = unicodeDirectInput.trim();
    if (!raw) return;
    const segments = parseDirectUnicodeInput(raw, mapping);
    if (segments.length === 0) {
      showStatus("Paste or enter a valid Unicode emoji (e.g. 😂, 🔥, ❤️‍🔥).");
      return;
    }
    setUnicodePicked((prev) => {
      const next = new Set(prev);
      for (const seg of segments) next.add(seg);
      return next;
    });
    setUnicodeDirectInput("");
  };

  const handleApplyUnicodePicker = async () => {
    if (!unicodeCtx || unicodePicked.size === 0) return;
    const tags = Array.from(unicodePicked);

    if (unicodeCtx.mode === "newStandard") {
      const firstNew = tags[0];
      setMapping((prev) => {
        const next = { ...prev };
        for (const std of tags) {
          if (!next[std]) next[std] = [];
        }
        return next;
      });
      setHasUnsaved(true);
      await closeTopLayer(unicodeDialogRef.current);
      if (firstNew) openCustomPicker(firstNew);
      return;
    }

    const { next } = addMappingEntries(mapping, tags, unicodeCtx.targetNames);
    setMapping(next);
    setHasUnsaved(true);
    await closeTopLayer(unicodeDialogRef.current);
    showStatus(
      `Mapped ${tags.join(" ")} -> ${unicodeCtx.targetNames.length} server emoji${unicodeCtx.targetNames.length > 1 ? "s" : ""}.`,
    );
  };

  const handleApplyCustomPicker = async () => {
    if (!customDialogStd) return;
    const stdKey = customDialogStd;
    const existingOrphans = (mapping[stdKey] || []).filter(
      (n) => !emojiByName.has(n),
    );
    const combined = [...Array.from(customPicked), ...existingOrphans];

    setMapping((prev) => {
      const next = { ...prev };
      if (combined.length === 0) {
        delete next[stdKey];
      } else {
        next[stdKey] = combined;
      }
      return next;
    });
    setHasUnsaved(true);
    await closeTopLayer(customDialogRef.current);
    showStatus(`Updated server emojis assigned to ${stdKey}.`);
  };

  const applyAiSuggestions = (suggestions: EmojiAiSuggestion[]) => {
    if (suggestions.length === 0) {
      showStatus("AI returned no new suggestions for the selected scope.");
      return;
    }
    setAiDrafts((prev) => mergeAiSuggestions(prev, suggestions));
    handleSetViewMode("custom");
    handleSetActiveFilter("ai");
    showStatus(
      `AI generated suggestions for ${formatEmojiCount(suggestions.length)}. Review and accept below.`,
    );
  };

  const runAiAutoMap = async (forcedScope?: EmojiAiSuggestScope) => {
    if (!canManage) return;
    const scope = forcedScope || aiScope;
    const { requestScope, targetNames, targetCount } = resolveAiTargets(
      scope,
      emojis,
      mapping,
      visibleSelectableNames,
      selectedNames,
    );

    if (targetCount === 0) {
      showStatus(getEmptyAiTargetMessage(scope));
      return;
    }

    setAiLoading(true);
    setActionError(null);
    setAiLoadingText(
      `Analyzing ${targetCount} server emoji${targetCount > 1 ? "s" : ""} with Gemini Vision...`,
    );

    try {
      const res = await api.suggestGuildEmojis(
        guild.id,
        requestScope,
        targetNames,
      );
      applyAiSuggestions(res.suggestions || []);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "AI auto-mapping request failed.",
      );
    } finally {
      setAiLoading(false);
      setAiLoadingText("");
    }
  };

  const handleAcceptAiDraft = (customName: string) => {
    if (!canManage) return;
    const draft = aiDrafts[customName];
    if (!draft) return;
    const { next } = addMappingEntries(mapping, draft.emojis, [customName]);
    setMapping(next);
    setAiDrafts((prev) => {
      const copy = { ...prev };
      delete copy[customName];
      return copy;
    });
    setHasUnsaved(true);
    showStatus(`Applied AI tags to :${customName}:`);
  };

  const handleDismissAiDraft = (customName: string) => {
    setAiDrafts((prev) => {
      const copy = { ...prev };
      delete copy[customName];
      return copy;
    });
  };

  const handleAcceptAllAiDrafts = () => {
    if (!canManage) return;
    const entries = Object.entries(aiDrafts);
    if (entries.length === 0) return;

    let current = mapping;
    for (const [customName, draft] of entries) {
      current = addMappingEntries(current, draft.emojis, [customName]).next;
    }
    setMapping(current);
    setAiDrafts({});
    setHasUnsaved(true);
    showStatus(`Accepted AI suggestions for ${entries.length} emojis.`);
  };

  const handleSaveMappings = async () => {
    if (!canManage) return;
    setSaving(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const cleanedMapping = stripEmptyMappings(mapping);
      const res = await api.updateGuildEmojis(guild.id, cleanedMapping);
      setMapping(res.mapping ?? cleanedMapping);
      setHasUnsaved(false);
      showStatus(formatSaveStatusMessage(guild.name, res.persistedTo));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to save emoji mappings.",
      );
    } finally {
      setSaving(false);
    }
  };

  const filteredUnicodeEmojis = useMemo(() => {
    const q = unicodeSearch.trim().toLowerCase();
    return UNICODE_EMOJIS.filter((item) => {
      if (unicodeCategory !== "all" && item.c !== unicodeCategory) {
        return false;
      }
      if (!q) return true;
      return item.k.includes(q) || item.e.includes(q);
    });
  }, [unicodeSearch, unicodeCategory]);

  const filteredCustomPickerEmojis = useMemo(() => {
    const q = customSearch.trim().toLowerCase();
    return emojis.filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [emojis, customSearch]);

  const previewSegments = useMemo(
    () => buildPreviewSegments(previewText, mapping, emojiByName, rerollSeed),
    [previewText, mapping, emojiByName, rerollSeed],
  );

  const aiDraftCount = Object.keys(aiDrafts).length;
  const standardEntries = useMemo(() => Object.entries(mapping), [mapping]);

  if (loading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-3 text-discord-muted">
        <Loader2 className="w-6 h-6 animate-spin text-discord-blurple" />
        <p className="text-xs">Loading server emojis for {guild.name}...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="p-4 rounded-xl bg-discord-red/10 border border-discord-red/30 text-xs text-discord-red flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
        <button
          type="button"
          onClick={() => void fetchGuildEmojis()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-white text-xs font-semibold transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-16">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-xs font-bold text-white uppercase tracking-wider">
            Server Custom Emoji Mapping
          </h4>
          <p className="text-[11px] text-discord-muted">
            Standard Unicode emojis in AI replies are replaced with mapped
            custom server emojis.
            {!canManage && " (Read-only mode)"}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {hasUnsaved && (
            <span className="text-[11px] font-bold text-discord-yellow">
              ● Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchGuildEmojis()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-discord-dark hover:bg-discord-light border border-white/10 text-discord-text text-xs font-semibold transition-colors disabled:opacity-45"
            title="Reload emojis from server"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveMappings()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-discord-green text-black text-xs font-bold hover:brightness-95 transition-all disabled:opacity-45 shadow-md shadow-discord-green/20"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving ? "Saving..." : "Save Emoji Mappings"}
            </button>
          )}
        </div>
      </div>

      <EmojiCoverageBar
        mapped={stats.mapped}
        total={stats.total}
        pct={stats.pct}
        standardCount={stats.standardCount}
        unmapped={stats.unmapped}
      />

      <EmojiStatusBanners
        statusMessage={statusMessage}
        actionError={actionError}
        orphanNames={orphanNames}
        aiDraftCount={aiDraftCount}
        aiLoading={aiLoading}
        aiLoadingText={aiLoadingText}
        canManage={canManage}
        onCleanOrphans={handleCleanOrphans}
        onAcceptAllAiDrafts={handleAcceptAllAiDrafts}
        onDismissAllAiDrafts={() => setAiDrafts({})}
      />

      <EmojiMappingToolbar
        viewMode={viewMode}
        aiScope={aiScope}
        aiLoading={aiLoading}
        selectedCount={selectedNames.size}
        emojisCount={emojis.length}
        canManage={canManage}
        onViewModeChange={handleSetViewMode}
        onAiScopeChange={setAiScope}
        onRunAiAutoMap={() => void runAiAutoMap()}
      />

      {viewMode === "custom" ? (
        <EmojiCustomViewSection
          emojisCount={emojis.length}
          orphanCount={orphanNames.length}
          filteredCustomItems={filteredCustomItems}
          visibleSelectableNames={visibleSelectableNames}
          mapping={mapping}
          aiDrafts={aiDrafts}
          selectedNames={selectedNames}
          activeFilter={activeFilter}
          filterCounts={filterCounts}
          searchQuery={searchQuery}
          canManage={canManage}
          onFilterChange={handleSetActiveFilter}
          onSearchChange={handleSetSearchQuery}
          onSelectVisible={() => {
            selectAllVisible();
            announce(
              `Selected ${visibleSelectableNames.length} visible emojis.`,
            );
          }}
          onSelectUnmapped={() => {
            const unmapped = emojis
              .filter((e) => getTagsForCustom(mapping, e.name).length === 0)
              .map((e) => e.name);
            setSelectedNames(new Set(unmapped));
            announce(`Selected ${unmapped.length} unmapped emojis.`);
          }}
          onToggleSelect={toggleCardSelection}
          onRemoveTag={handleRemoveTag}
          onOpenUnicodePicker={openUnicodePicker}
          onAcceptAiDraft={handleAcceptAiDraft}
          onDismissAiDraft={handleDismissAiDraft}
        />
      ) : (
        <EmojiStandardView
          standardEntries={standardEntries}
          emojiByName={emojiByName}
          canManage={canManage}
          onOpenNewStandard={() =>
            openUnicodePicker({ mode: "newStandard", targetNames: [] })
          }
          onRemoveTag={handleRemoveTag}
          onOpenCustomPicker={openCustomPicker}
        />
      )}

      <EmojiLivePreview
        headingId={previewHeadingId}
        previewText={previewText}
        previewSegments={previewSegments}
        onPreviewTextChange={setPreviewText}
        onReroll={() => setRerollSeed((s) => s + 1)}
      />

      {canManage && viewMode === "custom" && selectedNames.size > 0 && (
        <EmojiBulkActionBar
          selectedCount={selectedNames.size}
          aiLoading={aiLoading}
          onClearSelection={() => {
            setSelectedNames(new Set());
            setLastClickedIndex(null);
          }}
          onQuickTag={handleQuickTag}
          onOpenBulkPicker={() =>
            openUnicodePicker({
              mode: "bulk",
              targetNames: Array.from(selectedNames),
            })
          }
          onRunAiSelected={() => void runAiAutoMap("selected")}
          onBulkClearTags={handleBulkClearTags}
        />
      )}

      <UnicodePickerDialog
        dialogRef={unicodeDialogRef}
        searchRef={unicodeSearchRef}
        dialogId={unicodeDialogId}
        unicodeCtx={unicodeCtx}
        unicodePicked={unicodePicked}
        unicodeSearch={unicodeSearch}
        unicodeCategory={unicodeCategory}
        unicodeDirectInput={unicodeDirectInput}
        filteredUnicodeEmojis={filteredUnicodeEmojis}
        onClose={() => void closeTopLayer(unicodeDialogRef.current)}
        onSearchChange={setUnicodeSearch}
        onCategoryChange={setUnicodeCategory}
        onDirectInputChange={setUnicodeDirectInput}
        onTogglePick={(emoji) =>
          setUnicodePicked((prev) => {
            const next = new Set(prev);
            if (next.has(emoji)) next.delete(emoji);
            else next.add(emoji);
            return next;
          })
        }
        onRemovePick={(emoji) =>
          setUnicodePicked((prev) => {
            const next = new Set(prev);
            next.delete(emoji);
            return next;
          })
        }
        onQueueDirectUnicode={handleQueueDirectUnicode}
        onApply={() => void handleApplyUnicodePicker()}
      />

      <CustomPickerDialog
        dialogRef={customDialogRef}
        searchRef={customSearchRef}
        dialogId={customDialogId}
        customDialogStd={customDialogStd}
        customPicked={customPicked}
        customSearch={customSearch}
        filteredCustomPickerEmojis={filteredCustomPickerEmojis}
        onClose={() => void closeTopLayer(customDialogRef.current)}
        onSearchChange={setCustomSearch}
        onTogglePick={(name) =>
          setCustomPicked((prev) => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
          })
        }
        onApply={() => void handleApplyCustomPicker()}
      />
    </div>
  );
};
