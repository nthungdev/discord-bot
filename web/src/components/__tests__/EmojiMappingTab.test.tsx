import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { GuildEmojisResponse, JoinedGuildDetail } from "../../types";
import { EmojiMappingTab } from "../EmojiMappingTab";
import { closeTopLayer } from "../emoji-mapping/helpers";

vi.mock("../../lib/api", () => ({
  api: {
    getGuildEmojis: vi.fn(),
    updateGuildEmojis: vi.fn(),
    suggestGuildEmojis: vi.fn(),
  },
}));

const sampleGuild: JoinedGuildDetail = {
  id: "guild-1",
  name: "Alpha Guild",
  memberCount: 42,
  channels: [],
};

const sampleEmojiResponse: GuildEmojisResponse = {
  ok: true,
  guildId: "guild-1",
  emojis: [
    {
      id: "e1",
      name: "pepe_laugh",
      animated: false,
      url: "https://cdn.example.com/e1.png",
    },
    {
      id: "e2",
      name: "cat_fire",
      animated: true,
      url: "https://cdn.example.com/e2.gif",
    },
  ],
  mapping: {
    "😂": ["pepe_laugh", "deleted_old"],
  },
  orphanedEmojis: ["deleted_old"],
};

function getCardNames(): string[] {
  return screen.queryAllByRole("article").map((card) => card.textContent ?? "");
}

describe("EmojiMappingTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (
      this: HTMLDialogElement,
    ) {
      this.open = false;
    });

    vi.mocked(api.getGuildEmojis).mockResolvedValue(sampleEmojiResponse);
    vi.mocked(api.updateGuildEmojis).mockImplementation(
      async (_guildId, mapping) => ({
        ok: true,
        guildId: "guild-1",
        persistedTo: "directus",
        mapping,
        message: "Saved",
      }),
    );
    vi.mocked(api.suggestGuildEmojis).mockResolvedValue({
      ok: true,
      guildId: "guild-1",
      suggestions: [
        {
          customEmojiName: "cat_fire",
          standardEmojis: ["🔥"],
          reason: "Fiery cat reaction",
        },
      ],
      analyzedCount: 1,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("filters emojis by status and search query, and cleans up orphans", async () => {
    render(<EmojiMappingTab guild={sampleGuild} canManage={true} />);

    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(3);
    });

    expect(getCardNames().some((t) => t.includes(":pepe_laugh:"))).toBe(true);
    expect(getCardNames().some((t) => t.includes(":cat_fire:"))).toBe(true);
    expect(getCardNames().some((t) => t.includes(":deleted_old:"))).toBe(true);

    // Filter to unmapped
    fireEvent.click(screen.getByRole("button", { name: /Unmapped\s*1/i }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(getCardNames()[0]).toContain(":cat_fire:");

    // Filter to deleted
    fireEvent.click(screen.getByRole("button", { name: /Deleted\s*1/i }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(getCardNames()[0]).toContain(":deleted_old:");

    // Clean up orphans
    fireEvent.click(screen.getByRole("button", { name: "Clean Up Orphaned" }));
    expect(screen.queryAllByRole("article")).toHaveLength(0);

    // Back to all and search by name
    fireEvent.click(screen.getByRole("button", { name: /^All\s*2/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/Search custom emoji or tag/i),
      { target: { value: "cat" } },
    );
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(getCardNames()[0]).toContain(":cat_fire:");
  });

  it("supports shift-click range selection, keyboard shortcuts, and quick tagging", async () => {
    render(<EmojiMappingTab guild={sampleGuild} canManage={true} />);

    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(3);
    });

    const firstCheckbox = screen.getByLabelText("Select pepe_laugh");
    const secondCheckbox = screen.getByLabelText("Select cat_fire");

    fireEvent.click(firstCheckbox);
    fireEvent.click(secondCheckbox, { shiftKey: true });

    const bulkBar = screen.getByLabelText("Bulk emoji mapping actions");
    expect(within(bulkBar).getByText("2")).toBeTruthy();

    // Quick tag both selected emojis with 🔥
    fireEvent.click(
      screen.getByRole("button", { name: "Tag all selected emojis with 🔥" }),
    );
    expect(screen.getByText(/Tagged 2 selected emojis with 🔥/)).toBeTruthy();

    // Escape clears selection without calling preventDefault (matching main)
    const escEvent = createEvent.keyDown(document, {
      key: "Escape",
      cancelable: true,
    });
    fireEvent(document, escEvent);
    expect(escEvent.defaultPrevented).toBe(false);
    expect(screen.queryByText("Clear Tags")).toBeNull();

    // Ctrl+A selects visible and calls preventDefault
    const selectAllEvent = createEvent.keyDown(document, {
      key: "a",
      ctrlKey: true,
      cancelable: true,
    });
    fireEvent(document, selectAllEvent);
    expect(selectAllEvent.defaultPrevented).toBe(true);
    expect(screen.getByText("Clear Tags")).toBeTruthy();
  });

  it("resets the shift-click range anchor when filter, search, or view mode changes", async () => {
    vi.mocked(api.getGuildEmojis).mockResolvedValue({
      ok: true,
      guildId: "guild-1",
      emojis: [
        {
          id: "e1",
          name: "alpha_emoji",
          animated: false,
          url: "https://cdn.example.com/e1.png",
        },
        {
          id: "e2",
          name: "beta_emoji",
          animated: false,
          url: "https://cdn.example.com/e2.png",
        },
        {
          id: "e3",
          name: "gamma_emoji",
          animated: false,
          url: "https://cdn.example.com/e3.png",
        },
      ],
      mapping: {
        "😂": ["alpha_emoji"],
      },
      orphanedEmojis: [],
    });

    render(<EmojiMappingTab guild={sampleGuild} canManage={true} />);

    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(3);
    });

    // Anchor at index 0 (alpha_emoji)
    fireEvent.click(screen.getByLabelText("Select alpha_emoji"));

    // Change filter away and back to All; anchor must be reset
    fireEvent.click(screen.getByRole("button", { name: /Mapped\s*1/i }));
    fireEvent.click(screen.getByRole("button", { name: /^All\s*3/i }));

    // Shift-clicking gamma_emoji (index 2) should toggle only gamma_emoji, not beta_emoji
    fireEvent.click(screen.getByLabelText("Select gamma_emoji"), {
      shiftKey: true,
    });
    expect(
      (screen.getByLabelText("Select alpha_emoji") as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Select beta_emoji") as HTMLInputElement).checked,
    ).toBe(false);
    expect(
      (screen.getByLabelText("Select gamma_emoji") as HTMLInputElement).checked,
    ).toBe(true);

    // Search change also resets anchor (gamma_emoji was just clicked at index 2)
    const searchInput = screen.getByPlaceholderText(
      /Search custom emoji or tag/i,
    );
    fireEvent.change(searchInput, { target: { value: "emoji" } });
    fireEvent.change(searchInput, { target: { value: "" } });

    // Shift-clicking alpha_emoji (index 0) should only toggle alpha_emoji off, not select beta_emoji
    fireEvent.click(screen.getByLabelText("Select alpha_emoji"), {
      shiftKey: true,
    });
    expect(
      (screen.getByLabelText("Select alpha_emoji") as HTMLInputElement).checked,
    ).toBe(false);
    expect(
      (screen.getByLabelText("Select beta_emoji") as HTMLInputElement).checked,
    ).toBe(false);

    // View mode switch also resets anchor (alpha_emoji was just clicked at index 0)
    fireEvent.click(screen.getByRole("tab", { name: "By Standard Emoji" }));
    fireEvent.click(screen.getByRole("tab", { name: "By Custom Emoji" }));

    fireEvent.click(screen.getByLabelText("Select gamma_emoji"), {
      shiftKey: true,
    });
    expect(
      (screen.getByLabelText("Select beta_emoji") as HTMLInputElement).checked,
    ).toBe(false);
    expect(
      (screen.getByLabelText("Select gamma_emoji") as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("removes the display-transition probe element if getComputedStyle throws", async () => {
    const dialog = document.createElement("dialog");
    dialog.open = true;
    dialog.close = vi.fn(() => {
      dialog.open = false;
    });
    document.body.appendChild(dialog);

    const originalCss = window.CSS;
    const mockSupports = vi.fn().mockReturnValue(true);
    Object.defineProperty(window, "CSS", {
      configurable: true,
      value: { supports: mockSupports },
    });
    const computedSpy = vi
      .spyOn(window, "getComputedStyle")
      .mockImplementation(() => {
        throw new Error("probe failure");
      });

    const beforeDivCount = document.body.querySelectorAll("div").length;
    try {
      await expect(closeTopLayer(dialog)).rejects.toThrow("probe failure");
      expect(document.body.querySelectorAll("div").length).toBe(beforeDivCount);
    } finally {
      computedSpy.mockRestore();
      Object.defineProperty(window, "CSS", {
        configurable: true,
        value: originalCss,
      });
      dialog.remove();
    }
  });

  it("runs AI Auto-Map, accepts suggestions, and saves mappings", async () => {
    render(<EmojiMappingTab guild={sampleGuild} canManage={true} />);

    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(3);
    });

    fireEvent.click(screen.getByRole("button", { name: /Auto-Map with AI/i }));
    await waitFor(() => {
      expect(api.suggestGuildEmojis).toHaveBeenCalledWith(
        "guild-1",
        "selected",
        ["cat_fire"],
      );
    });

    expect(screen.getByText("Fiery cat reaction")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    fireEvent.click(
      screen.getByRole("button", { name: /Save Emoji Mappings/i }),
    );
    await waitFor(() => {
      expect(api.updateGuildEmojis).toHaveBeenCalledWith("guild-1", {
        "😂": ["pepe_laugh", "deleted_old"],
        "🔥": ["cat_fire"],
      });
    });
    expect(
      screen.getAllByText(/persisted to Directus/i).length,
    ).toBeGreaterThan(0);
  });

  it("switches to Standard view and renders live preview replacements", async () => {
    render(<EmojiMappingTab guild={sampleGuild} canManage={true} />);

    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(3);
    });

    // Live preview replaces 😂 with :pepe_laugh:
    expect(screen.getByAltText(":pepe_laugh:")).toBeTruthy();

    // Switch to Standard view
    fireEvent.click(screen.getByRole("tab", { name: "By Standard Emoji" }));
    expect(screen.getByText("Add Standard Emoji")).toBeTruthy();
    expect(screen.getByText(":deleted_old: (deleted)")).toBeTruthy();
  });
});
