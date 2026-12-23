import type { Guild, GuildMember } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadAllMembersIfSmall,
  lookUpMentionedUsers,
  resolveGuildMember,
  resolveGuildMembers,
} from "../members";

const memberOf = (id: string, username = id, nickname: string | null = null) =>
  ({
    id,
    nickname,
    displayName: nickname ?? username,
    user: { username },
  }) as unknown as GuildMember;

const guildOf = (
  cached: GuildMember[],
  fetch: ReturnType<typeof vi.fn>,
  memberCount = 10,
) =>
  ({
    id: "guild-1",
    memberCount,
    members: { cache: new Map(cached.map((m) => [m.id, m])), fetch },
  }) as unknown as Guild;

describe("guild member lookups", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should fetch only the uncached members, in one request", async () => {
    const fetch = vi.fn().mockResolvedValue(new Map([["2", memberOf("2")]]));
    const guild = guildOf([memberOf("1")], fetch);

    const members = await resolveGuildMembers(guild, ["1", "2", "2", "left"]);

    expect([...members.keys()]).toEqual(["1", "2"]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ user: ["2", "left"] }),
    );
  });

  it("should not send a request when every member is cached", async () => {
    const fetch = vi.fn();
    const guild = guildOf([memberOf("1")], fetch);

    expect((await resolveGuildMembers(guild, ["1"])).size).toBe(1);
    expect((await resolveGuildMember(guild, "1"))?.id).toBe("1");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("should keep cached members when the request fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn().mockRejectedValue(new Error("timeout"));
    const guild = guildOf([memberOf("1")], fetch);

    const members = await resolveGuildMembers(guild, ["1", "2"]);

    expect([...members.keys()]).toEqual(["1"]);
    expect(await resolveGuildMember(guild, "2")).toBeNull();
  });

  it("should load all members only when the guild fits in the cache", async () => {
    const fetch = vi.fn().mockResolvedValue(new Map());

    expect(await loadAllMembersIfSmall(guildOf([], fetch, 1001))).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await loadAllMembersIfSmall(guildOf([], fetch, 1000))).toBe(true);
    expect(fetch).toHaveBeenCalledExactlyOnceWith();
  });

  it("should look up unknown names, including names with spaces and accents", async () => {
    const fetch = vi.fn(async ({ query }: { query: string }) =>
      query === "đức"
        ? new Map([["9", memberOf("9", "duc", "Đức Anh")]])
        : new Map(),
    );
    const known = [
      { id: "1", username: "alice", nickname: "Alice" },
      { id: "2", username: "bob", nickname: "Bob Ross" },
    ];

    const users = await lookUpMentionedUsers(
      guildOf([], fetch),
      "Hi @alice, @Bob Ross, @Đức Anh, <@123>, @everyone, me@mail.com, <@carol>.",
      known,
    );

    expect(users).toEqual([{ id: "9", username: "duc", nickname: "Đức Anh" }]);
    expect(fetch.mock.calls.map(([options]) => options.query)).toEqual([
      "đức",
      "carol",
    ]);
  });

  it("should limit lookups per message", async () => {
    const fetch = vi.fn().mockResolvedValue(new Map());
    const content = Array.from({ length: 50 }, (_, i) => `@name${i}`).join(" ");

    await lookUpMentionedUsers(guildOf([], fetch), content, []);

    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
