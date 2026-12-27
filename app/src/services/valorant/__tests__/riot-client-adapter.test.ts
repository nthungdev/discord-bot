import { describe, expect, it, vi } from "vitest";
import {
  MAX_RIOT_CACHE_ENTRIES,
  RiotClientAdapter,
} from "../riot-client-adapter";

describe("RiotClientAdapter", () => {
  it("should return realistic mock account when no API key is provided", async () => {
    const adapter = new RiotClientAdapter("");
    const account = await adapter.getAccount("Hung", "VN1");

    expect(account.name).toBe("Hung");
    expect(account.tag).toBe("VN1");
    expect(account.puuid).toContain("hung-vn1");
    expect(account.account_level).toBeGreaterThan(0);
  });

  it("should return realistic mock MMR when no API key is provided", async () => {
    const adapter = new RiotClientAdapter("");
    const mmr = await adapter.getMmr("ap", "test-puuid");

    expect(mmr.current_data.currenttierpatched).toBe("Ascendant 3");
    expect(mmr.current_data.ranking_in_tier).toBe(68);
  });

  it("should return realistic mock matches when no API key is provided", async () => {
    const adapter = new RiotClientAdapter("");
    const matches = await adapter.getMatches("ap", "test-puuid", 5);

    expect(matches).toHaveLength(5);
    expect(matches[0].players.all_players[0].puuid).toBe("test-puuid");
    expect(matches[0].metadata.mode).toBe("Competitive");
  });

  it("should return mock live match when in mock mode", async () => {
    const adapter = new RiotClientAdapter("");
    const live = await adapter.getLiveMatch("ap", "test-puuid");

    expect(live).not.toBeNull();
    expect(live?.map_name).toBe("Ascent");
    expect(live?.players.length).toBeGreaterThan(0);
  });

  it("should cache account responses within TTL", async () => {
    const adapter = new RiotClientAdapter("");
    const account1 = await adapter.getAccount("Dung", "VN2");
    const account2 = await adapter.getAccount("Dung", "VN2");

    expect(account1).toBe(account2); // Exact reference from in-memory cache
  });

  it("should clear cache when clearCache is called", async () => {
    const adapter = new RiotClientAdapter("");
    const account1 = await adapter.getAccount("Dung", "VN2");
    adapter.clearCache();
    const account2 = await adapter.getAccount("Dung", "VN2");

    expect(account1).not.toBe(account2); // New object generated
    expect(account1.puuid).toBe(account2.puuid);
  });

  it("should bound cache entries to MAX_RIOT_CACHE_ENTRIES", async () => {
    const adapter = new RiotClientAdapter("");
    for (let i = 0; i < MAX_RIOT_CACHE_ENTRIES + 100; i++) {
      await adapter.getAccount(`Player${i}`, `T${i}`);
    }

    const internalCache = (adapter as unknown as { cache: { size: number } })
      .cache;
    expect(internalCache.size).toBeLessThanOrEqual(MAX_RIOT_CACHE_ENTRIES);
  });

  it("should deduplicate concurrent in-flight requests for the same key", async () => {
    const adapter = new RiotClientAdapter("fake-key");
    const httpGetSpy = vi
      .spyOn(
        (adapter as unknown as { httpClient: { get: () => Promise<unknown> } })
          .httpClient,
        "get",
      )
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(
              () =>
                resolve({
                  status: 200,
                  data: {
                    status: 200,
                    data: {
                      puuid: "p-1",
                      region: "ap",
                      account_level: 50,
                      name: "TenZ",
                      tag: "NA1",
                    },
                  },
                }),
              10,
            );
          }),
      );

    const [a, b] = await Promise.all([
      adapter.getAccount("TenZ", "NA1"),
      adapter.getAccount("TenZ", "NA1"),
    ]);

    expect(a).toBe(b);
    expect(httpGetSpy).toHaveBeenCalledTimes(1);
  });
});
