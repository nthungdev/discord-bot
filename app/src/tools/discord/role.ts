import type { Guild } from "discord.js";
import type { ToolDefinition } from "../types";

/** Counts members per role on Discord's side, because the member cache is partial. */
async function fetchRoleMemberCounts(
  guild: Guild,
): Promise<ReadonlyMap<string, number> | null> {
  try {
    return await guild.roles.fetchMemberCounts();
  } catch (error) {
    console.warn("[ListRoles] Could not fetch role member counts", error);
    return null;
  }
}

export const discordListRolesTool: ToolDefinition<
  Record<string, never>,
  {
    roles: {
      id: string;
      name: string;
      color: string;
      position: number;
      memberCount: number;
      mentionable: boolean;
    }[];
  }
> = {
  name: "discord_list_roles",
  description:
    "Lists all roles defined in the current Discord server, including role names, IDs, hex colors, and member counts.",
  parameters: {
    type: "OBJECT",
    properties: {},
  },
  isAvailable: (ctx) => Boolean(ctx.guild),
  execute: async (_args, ctx) => {
    if (!ctx.guild) {
      throw new Error("No Discord guild context available.");
    }

    const roles = await ctx.guild.roles.fetch();
    const memberCounts = await fetchRoleMemberCounts(ctx.guild);
    return {
      roles: roles
        .filter((r) => r.name !== "@everyone")
        .map((r) => ({
          id: r.id,
          name: r.name,
          color: r.hexColor,
          position: r.position,
          memberCount: memberCounts?.get(r.id) ?? r.members.size,
          mentionable: r.mentionable,
        }))
        .sort((a, b) => b.position - a.position),
    };
  },
};
