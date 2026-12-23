import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnswer } from "../../../utils/wordle";
import {
  getWordleDates,
  WORDLE_REFRESH_INTERVAL_MS,
  WordleAnswerCache,
} from "../wordle-answer-cache";

vi.mock("../../../utils/wordle", () => ({ getAnswer: vi.fn() }));

const YESTERDAY = "2026-03-09";
const TODAY = "2026-03-10";
const TOMORROW = "2026-03-11";
const DAY_AFTER_TOMORROW = "2026-03-12";
const DAY_MS = 24 * 60 * 60 * 1000;

describe("WordleAnswerCache", () => {
  let answers: Record<string, string | Error>;
  let cache: WordleAnswerCache;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T16:00:00Z`) });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    answers = { [YESTERDAY]: "crane", [TODAY]: "slate", [TOMORROW]: "pious" };
    vi.mocked(getAnswer).mockImplementation(async (date) => {
      const answer = answers[date];
      if (answer instanceof Error) throw answer;
      return answer ?? null;
    });
    cache = new WordleAnswerCache();
  });

  afterEach(() => {
    cache.stop();
    vi.useRealTimers();
  });

  it("should list dates in the New York time zone", () => {
    expect(getWordleDates(new Date(`${TODAY}T02:00:00Z`))).toEqual([
      "2026-03-08",
      YESTERDAY,
      TODAY,
    ]);
  });

  it("should not skip or repeat a day when New York changes its clocks", () => {
    // 23:30 on the evening before the 23 hour day
    expect(getWordleDates(new Date("2026-03-08T04:30:00Z"))).toEqual([
      "2026-03-06",
      "2026-03-07",
      "2026-03-08",
    ]);
    // 00:30 on the 25 hour day
    expect(getWordleDates(new Date("2026-11-01T04:30:00Z"))).toEqual([
      "2026-10-31",
      "2026-11-01",
      "2026-11-02",
    ]);
  });

  it("should share a refresh that is already running", async () => {
    await Promise.all([cache.refresh(), cache.refresh()]);
    expect(getAnswer).toHaveBeenCalledTimes(3);

    vi.setSystemTime(Date.now() + DAY_MS);
    await cache.refresh();
    expect(getAnswer).toHaveBeenLastCalledWith(DAY_AFTER_TOMORROW);
  });

  it("should find nothing before the first refresh", () => {
    expect(cache.findSpoilers("crane slate pious")).toEqual([]);
  });

  it("should find answers in messages without fetching", async () => {
    await cache.refresh();
    vi.mocked(getAnswer).mockClear();

    for (let i = 0; i < 3; i++) {
      expect(cache.findSpoilers("CRANE, slate and pious")).toEqual([
        "CRANE",
        "slate",
        "pious",
      ]);
      expect(cache.findSpoilers("nothing here")).toEqual([]);
    }
    expect(getAnswer).not.toHaveBeenCalled();
  });

  it("should keep the other answers and stay silent when a day is unpublished", async () => {
    delete answers[TOMORROW];

    await cache.refresh();

    expect(cache.findSpoilers("crane slate pious")).toEqual(["crane", "slate"]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("should retry only the missing day in the background", async () => {
    delete answers[TOMORROW];
    cache.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(getAnswer).toHaveBeenCalledTimes(3);
    vi.mocked(getAnswer).mockClear();

    answers[TOMORROW] = "pious";
    await vi.advanceTimersByTimeAsync(WORDLE_REFRESH_INTERVAL_MS);

    expect(vi.mocked(getAnswer).mock.calls).toEqual([[TOMORROW]]);
    expect(cache.findSpoilers("pious")).toEqual(["pious"]);
  });

  it("should warn once per outage and keep known answers", async () => {
    answers[TODAY] = new Error("Network error");
    answers[TOMORROW] = new Error("Network error");

    await cache.refresh();
    await cache.refresh();
    expect(console.warn).toHaveBeenCalledOnce();
    expect(cache.findSpoilers("crane slate")).toEqual(["crane"]);

    answers[TODAY] = "slate";
    answers[TOMORROW] = "pious";
    await cache.refresh();
    expect(cache.findSpoilers("slate")).toEqual(["slate"]);

    vi.setSystemTime(Date.now() + DAY_MS);
    answers[DAY_AFTER_TOMORROW] = new Error("Network error");
    await cache.refresh();
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it("should drop answers older than yesterday", async () => {
    await cache.refresh();

    vi.setSystemTime(Date.now() + DAY_MS);
    await cache.refresh();

    expect(cache.findSpoilers("crane slate pious")).toEqual(["slate", "pious"]);
  });

  it("should run one refresh loop until stopped", async () => {
    cache.start();
    cache.start();
    expect(vi.getTimerCount()).toBe(1);

    cache.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
