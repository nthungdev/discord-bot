import axios from "axios";

export const MAX_IMAGE_DOWNLOAD_BYTES = 10 * 1024 * 1024;
export const IMAGE_DOWNLOAD_TIMEOUT_MS = 10_000;

export type ImageDownloadFailure = "too_large" | "timeout" | "unavailable";

const FAILURE_DESCRIPTIONS: Record<ImageDownloadFailure, string> = {
  too_large: `larger than the ${MAX_IMAGE_DOWNLOAD_BYTES / 1024 / 1024} MB limit`,
  timeout: "download timed out",
  unavailable: "download failed",
};

/** Raised when an image cannot be used. Callers are expected to continue without it. */
export class ImageDownloadError extends Error {
  constructor(
    readonly reason: ImageDownloadFailure,
    options?: ErrorOptions,
  ) {
    const cause = options?.cause;
    const detail = cause instanceof Error ? `: ${cause.message}` : "";
    super(`Image ${FAILURE_DESCRIPTIONS[reason]}${detail}`, options);
    this.name = "ImageDownloadError";
  }
}

function classifyFailure(
  error: unknown,
  deadline: AbortSignal,
): ImageDownloadFailure {
  if (deadline.aborted) return "timeout";
  if (!(error instanceof Error)) return "unavailable";

  const code = "code" in error ? error.code : undefined;
  if (code === "ECONNABORTED" || code === "ETIMEDOUT") return "timeout";
  // axios reports an oversized body only through this message.
  if (error.message.startsWith("maxContentLength")) return "too_large";
  return "unavailable";
}

/**
 * Downloads an image, stopping at the size limit or the deadline.
 *
 * @throws {ImageDownloadError} When the image is too large, too slow, or unavailable.
 */
export async function downloadImage(url: string): Promise<Buffer> {
  // axios `timeout` restarts whenever data arrives, so a slow trickle needs a fixed deadline.
  const deadline = AbortSignal.timeout(IMAGE_DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await axios.get<ArrayBuffer>(url, {
      responseType: "arraybuffer",
      timeout: IMAGE_DOWNLOAD_TIMEOUT_MS,
      signal: deadline,
      maxContentLength: MAX_IMAGE_DOWNLOAD_BYTES,
      maxBodyLength: MAX_IMAGE_DOWNLOAD_BYTES,
    });
    return Buffer.from(response.data);
  } catch (error) {
    throw new ImageDownloadError(classifyFailure(error, deadline), {
      cause: error,
    });
  }
}

/**
 * Describes skipped images to the model so it answers the text and can tell the
 * user why an image was ignored. Returns an empty string when none were skipped.
 */
export function describeSkippedImages(
  failures: readonly ImageDownloadError[],
): string {
  if (failures.length === 0) return "";

  const reasons = failures
    .map(({ reason }) => `- ${FAILURE_DESCRIPTIONS[reason]}`)
    .join("\n");
  return `[System note: ${failures.length} attached image(s) could not be loaded and are not visible to you:\n${reasons}\nReply to the message anyway and briefly tell the user.]`;
}
