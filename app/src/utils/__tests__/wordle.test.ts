import axios, { AxiosError, type AxiosResponse } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAnswer } from ".././wordle";

vi.mock("axios", async () => {
  const actual = await vi.importActual<typeof import("axios")>("axios");
  return {
    ...actual,
    default: {
      ...actual.default,
      create: vi.fn(),
      get: vi.fn(),
      isAxiosError: actual.default.isAxiosError,
    },
  };
});

vi.mock("axios-cache-interceptor", () => ({
  setupCache: vi.fn((instance) => instance),
}));

describe("wordle utils", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("should fetch wordle solution successfully", async () => {
    vi.spyOn(axios, "get").mockResolvedValueOnce({
      data: {
        id: 123,
        solution: "react",
        print_date: "2026-08-26",
      },
    });

    const answer = await getAnswer("2026-08-26");
    expect(answer).toBe("react");
  });

  it("should return null without logging when no puzzle is published", async () => {
    const consoleError = vi.spyOn(console, "error");
    vi.spyOn(axios, "get").mockRejectedValueOnce(
      new AxiosError("Not found", undefined, undefined, undefined, {
        status: 404,
      } as AxiosResponse),
    );

    await expect(getAnswer("2026-08-26")).resolves.toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("should return null when the response has no solution", async () => {
    vi.spyOn(axios, "get").mockResolvedValueOnce({ data: "<html></html>" });

    await expect(getAnswer("2026-08-26")).resolves.toBeNull();
  });

  it("should reject when the request fails", async () => {
    vi.spyOn(axios, "get").mockRejectedValueOnce(new Error("Network error"));

    await expect(getAnswer("2026-08-26")).rejects.toThrow("Network error");
  });
});
