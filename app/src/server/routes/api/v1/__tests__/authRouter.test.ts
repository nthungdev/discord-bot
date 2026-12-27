import axios from "axios";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authRouter from "../authRouter";

vi.mock("axios", () => ({
  default: {
    post: vi.fn(),
    get: vi.fn(),
  },
}));

describe("authRouter OAuth callback", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DISCORD_CLIENT_ID = "client-123";
    process.env.DISCORD_CLIENT_SECRET = "secret-456";
    process.env.JWT_SECRET = "test-jwt-secret";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("sets timeouts on all Discord OAuth requests and fetches user and guilds in parallel", async () => {
    const app = express();
    app.use("/auth", authRouter);

    let releaseUser!: () => void;
    const userGate = new Promise<void>((resolve) => {
      releaseUser = resolve;
    });
    const order: string[] = [];

    vi.mocked(axios.post).mockResolvedValueOnce({
      data: { access_token: "oauth-token" },
    });

    vi.mocked(axios.get).mockImplementation(async (url: string) => {
      if (url.endsWith("/users/@me")) {
        order.push("start:user");
        await userGate;
        order.push("end:user");
        return {
          data: { id: "u-1", username: "alice", avatar: null },
        };
      }
      order.push("start:guilds");
      releaseUser();
      order.push("end:guilds");
      return {
        data: [{ id: "g-1", name: "Guild", owner: true, permissions: "8" }],
      };
    });

    const res = await request(app).get("/auth/discord/callback?code=valid");

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(order.slice(0, 2)).toEqual(["start:user", "start:guilds"]);
    expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining("/oauth2/token"),
      expect.any(String),
      expect.objectContaining({ timeout: 10_000 }),
    );
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining("/users/@me"),
      expect.objectContaining({ timeout: 10_000 }),
    );
    expect(axios.get).toHaveBeenCalledWith(
      expect.stringContaining("/users/@me/guilds"),
      expect.objectContaining({ timeout: 10_000 }),
    );
  });
});
