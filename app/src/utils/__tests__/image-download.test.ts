import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { imageToBase64 } from "..";
import {
  describeSkippedImages,
  downloadImage,
  IMAGE_DOWNLOAD_TIMEOUT_MS,
  ImageDownloadError,
  MAX_IMAGE_DOWNLOAD_BYTES,
} from "../image-download";

const TEST_TIMEOUT_MS = 200;

describe("downloadImage", () => {
  let server: http.Server;
  let respond: http.RequestListener;
  let url: string;

  beforeEach(async () => {
    server = http.createServer((req, res) => respond(req, res));
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    url = `http://127.0.0.1:${port}/image.png`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  /** Shortens the overall deadline while recording the requested duration. */
  const shortenDeadline = () => {
    const original = AbortSignal.timeout.bind(AbortSignal);
    return vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => original(TEST_TIMEOUT_MS));
  };

  it("should accept a file of exactly 10 MB", async () => {
    respond = (_req, res) => res.end(Buffer.alloc(MAX_IMAGE_DOWNLOAD_BYTES));

    expect(MAX_IMAGE_DOWNLOAD_BYTES).toBe(10_485_760);
    expect((await downloadImage(url)).length).toBe(MAX_IMAGE_DOWNLOAD_BYTES);
  });

  it("should reject a file one byte over 10 MB", async () => {
    respond = (_req, res) =>
      res.end(Buffer.alloc(MAX_IMAGE_DOWNLOAD_BYTES + 1));

    await expect(imageToBase64(url)).rejects.toMatchObject({
      name: "ImageDownloadError",
      reason: "too_large",
    });
  });

  it("should reject a small compressed body that expands past 10 MB", async () => {
    const bomb = gzipSync(Buffer.alloc(MAX_IMAGE_DOWNLOAD_BYTES * 2));
    respond = (_req, res) => {
      res.setHeader("Content-Encoding", "gzip");
      res.end(bomb);
    };

    await expect(downloadImage(url)).rejects.toMatchObject({
      reason: "too_large",
    });
  });

  it("should time out when the server never responds", async () => {
    respond = () => {};
    const timeoutSpy = shortenDeadline();

    await expect(downloadImage(url)).rejects.toMatchObject({
      reason: "timeout",
    });
    expect(IMAGE_DOWNLOAD_TIMEOUT_MS).toBe(10_000);
    expect(timeoutSpy).toHaveBeenCalledWith(IMAGE_DOWNLOAD_TIMEOUT_MS);
  });

  it("should time out on a body that trickles without pausing", async () => {
    let trickle: NodeJS.Timeout | undefined;
    respond = (_req, res) => {
      trickle = setInterval(() => res.write("x"), 20);
      res.on("close", () => clearInterval(trickle));
    };
    shortenDeadline();

    await expect(downloadImage(url)).rejects.toMatchObject({
      reason: "timeout",
    });
  });

  it("should report other failures as unavailable", async () => {
    respond = (_req, res) => {
      res.statusCode = 404;
      res.end();
    };

    await expect(downloadImage(url)).rejects.toMatchObject({
      reason: "unavailable",
    });
  });
});

describe("describeSkippedImages", () => {
  it("should explain each skipped image, or return nothing", () => {
    expect(describeSkippedImages([])).toBe("");
    const note = describeSkippedImages([
      new ImageDownloadError("too_large"),
      new ImageDownloadError("timeout"),
    ]);
    expect(note).toContain("2 attached image(s)");
    expect(note).toContain("larger than the 10 MB limit");
    expect(note).toContain("download timed out");
  });
});
