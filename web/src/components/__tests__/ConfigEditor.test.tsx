import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigEditor } from "../ConfigEditor";

describe("ConfigEditor", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders visual summary, source badge, and safe Directus link", () => {
    render(
      <ConfigEditor
        config={{
          aiProvider: "google-genai",
          aiModelId: "gemini-4-hydrogen",
          aiMaxOutputTokens: 2048,
          aiMaxConversationHistory: 40,
          memoryStoreType: "firestore",
          bots: { chatBot: {} },
          guildEmojis: { g1: {}, g2: {} },
        }}
        source="directus"
        lastFetchedAt={1_700_000_000_000}
        directusUrl="https://directus.example.com"
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText("Directus")).toBeTruthy();
    expect(screen.getByText("gemini-4-hydrogen")).toBeTruthy();
    expect(screen.getByText("1 bots")).toBeTruthy();
    expect(screen.getByText("2 guilds")).toBeTruthy();

    const link = screen.getByRole("link", { name: /Directus Admin UI/i });
    expect(link.getAttribute("href")).toBe("https://directus.example.com");
  });

  it("hides unsafe Directus URLs containing credentials or non-http protocols", () => {
    const { rerender } = render(
      <ConfigEditor
        config={{}}
        source="local"
        directusUrl="javascript:alert(1)"
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.queryByRole("link", { name: /Directus Admin UI/i }),
    ).toBeNull();
    expect(screen.getByText(/Not synced yet/i)).toBeTruthy();

    rerender(
      <ConfigEditor
        config={{}}
        source="remote-config"
        directusUrl="https://user:pass@directus.example.com"
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.queryByRole("link", { name: /Directus Admin UI/i }),
    ).toBeNull();
  });

  it("toggles Raw JSON mode and triggers reload callback", async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    render(
      <ConfigEditor
        config={{ aiModelId: "gemini-test" }}
        source="remote-config"
        onReload={onReload}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Raw JSON/i }));
    expect(screen.getByText("Active Parameters Payload")).toBeTruthy();
    expect(screen.getByText(/"aiModelId": "gemini-test"/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Reload Config/i }));
    await waitFor(() => {
      expect(onReload).toHaveBeenCalledTimes(1);
    });
  });
});
