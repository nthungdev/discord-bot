import { getAnswer } from "../../utils/wordle";
import { buildRegexFromTerms, findMatchedTerms } from "./detector";

/** Known answers are not fetched again, so most refreshes send no request */
export const WORDLE_REFRESH_INTERVAL_MS = 60 * 60 * 1000;

const WORDLE_TIME_ZONE = "America/New_York";
const DAY_OFFSETS = [-1, 0, 1];
const ISO_DATE_LENGTH = "YYYY-MM-DD".length;

// en-CA returns YYYY-MM-DD format
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: WORDLE_TIME_ZONE,
});

/**
 * Lists yesterday, today and tomorrow in the Wordle time zone as YYYY-MM-DD.
 */
export function getWordleDates(now: Date): string[] {
  const today = dateFormatter.format(now);
  // Shifting the calendar date in UTC avoids the 23 and 25 hour days of time zones with DST
  return DAY_OFFSETS.map((offset) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, ISO_DATE_LENGTH);
  });
}

/**
 * Keeps the current Wordle answers in memory and refreshes them on a timer,
 * so checking a message never waits for the network.
 */
export class WordleAnswerCache {
  private answersByDate = new Map<string, string>();
  private spoilerRegex: RegExp | null = null;
  private refreshTimer: NodeJS.Timeout | null = null;
  private isFailing = false;
  private pendingRefresh: Promise<void> | null = null;

  /** Starts the background refresh. Does nothing if it is already running. */
  start(): void {
    if (this.refreshTimer) return;

    this.refreshTimer = setInterval(
      () => void this.refresh(),
      WORDLE_REFRESH_INTERVAL_MS,
    );
    this.refreshTimer.unref();
    void this.refresh();
  }

  /** Stops the background refresh. Answers already loaded stay available. */
  stop(): void {
    if (!this.refreshTimer) return;

    clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }

  /**
   * Returns the distinct Wordle answers found in a message, as written there.
   */
  findSpoilers(message: string): string[] {
    return this.spoilerRegex
      ? findMatchedTerms(message, this.spoilerRegex)
      : [];
  }

  /**
   * Fetches the answers that are still unknown and drops the expired ones.
   * A day without an answer is tried again on the next refresh. Never rejects.
   * A call made while a refresh is running shares that refresh.
   */
  refresh(): Promise<void> {
    this.pendingRefresh ??= this.loadAnswers().finally(() => {
      this.pendingRefresh = null;
    });
    return this.pendingRefresh;
  }

  private async loadAnswers(): Promise<void> {
    const dates = getWordleDates(new Date());
    const results = await Promise.allSettled(
      dates.map((date) => this.answersByDate.get(date) ?? getAnswer(date)),
    );

    const answersByDate = new Map<string, string>();
    results.forEach((result, index) => {
      if (result.status === "fulfilled" && result.value) {
        answersByDate.set(dates[index], result.value);
      }
    });
    this.answersByDate = answersByDate;

    const answers = [...answersByDate.values()];
    this.spoilerRegex =
      answers.length > 0 ? buildRegexFromTerms(answers) : null;

    this.reportFailure(results.find((result) => result.status === "rejected"));
  }

  /** Logs only the first failure of an outage, not one per date and refresh */
  private reportFailure(failure: PromiseRejectedResult | undefined): void {
    if (failure && !this.isFailing) {
      const { reason } = failure;
      console.warn(
        "[WordleAnswerCache] Failed to fetch answers, retrying in the background:",
        reason instanceof Error ? reason.message : reason,
      );
    }
    this.isFailing = failure !== undefined;
  }
}
