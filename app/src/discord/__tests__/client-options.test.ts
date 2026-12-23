import {
  ChannelType,
  Client,
  type Guild,
  type VoiceBasedChannel,
} from "discord.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createCacheOptions,
  MAX_CACHED_MEMBERS_PER_GUILD,
  MAX_CACHED_USERS,
} from "../client-options";

/** Internal `_add` methods that discord.js calls for every gateway payload. */
interface PayloadCache<T> {
  _add(data: unknown): T;
}

describe("createCacheOptions", () => {
  let client: Client;
  const add = <T>(manager: unknown, data: unknown): T =>
    (manager as PayloadCache<T>)._add(data);

  const addGuild = (id: string): Guild =>
    add(client.guilds, {
      id,
      name: id,
      channels: [{ id: `${id}0`, type: ChannelType.GuildVoice, name: "voice" }],
      roles: [{ id, name: "@everyone", permissions: "0" }],
    });
  const addMember = (guild: Guild, id: string) =>
    add(guild.members, { user: { id, username: `u${id}` }, roles: [] });

  beforeEach(() => {
    client = new Client({ ...createCacheOptions(), intents: [] });
    client.user = add(client.users, { id: "1", username: "bot" });
  });

  afterEach(async () => {
    await client.destroy();
  });

  it("should cap members per guild but keep the bot and voice members", () => {
    const guild = addGuild("100");
    addMember(guild, "1");
    addMember(guild, "2");
    add(guild.voiceStates, {
      user_id: "2",
      channel_id: "1000",
      session_id: "s",
    });

    for (let i = 0; i < MAX_CACHED_MEMBERS_PER_GUILD * 5; i++) {
      addMember(guild, String(10_000 + i));
    }

    expect(guild.members.cache.size).toBe(MAX_CACHED_MEMBERS_PER_GUILD);
    expect(guild.members.me?.id).toBe("1");
    const voice = guild.channels.cache.get("1000") as VoiceBasedChannel;
    expect([...voice.members.keys()]).toEqual(["2"]);
  });

  it("should cap users across guilds but keep the bot user", () => {
    for (let i = 0; i < MAX_CACHED_USERS + 500; i++) {
      add(client.users, { id: String(10_000 + i), username: "u" });
    }

    expect(client.users.cache.size).toBe(MAX_CACHED_USERS);
    expect(client.users.cache.has("1")).toBe(true);
  });
});
