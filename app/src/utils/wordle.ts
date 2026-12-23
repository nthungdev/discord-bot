import axios from "axios";
import { setupCache } from "axios-cache-interceptor";

const axiosWithCache = setupCache(axios);

type WordleResponse = {
  id: string;
  solution: string;
  print_date: string;
};

const ANSWER_TTL_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const HTTP_NOT_FOUND = 404;

/**
 * Fetches the Wordle answer of one day.
 *
 * @param date - The date for which to get the Wordle answer in YYYY-MM-DD format.
 * @returns The answer, or null if none is published for that date.
 * @throws When the request fails for any reason other than a missing puzzle.
 */
export async function getAnswer(date: string): Promise<string | null> {
  const url = `https://www.nytimes.com/svc/wordle/v2/${date}.json`;
  try {
    const response = await axiosWithCache.get<WordleResponse>(url, {
      timeout: REQUEST_TIMEOUT_MS,
      cache: { ttl: ANSWER_TTL_MS },
    });
    return response.data.solution || null;
  } catch (error) {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === HTTP_NOT_FOUND
    ) {
      return null;
    }
    throw error;
  }
}
