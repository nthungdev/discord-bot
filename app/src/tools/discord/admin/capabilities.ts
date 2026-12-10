import type { ServerAuthoritySnapshot } from "../../../services/server-admin/power-snapshot";
import { buildRequesterAuthoritySnapshot } from "../../../services/server-admin/prompt-context";
import type { ToolDefinition, ToolExecutionContext } from "../../types";
import { resolveEnabledAdminConfig, resolveOperatorAccess } from "./access";

export type GetMyCapabilitiesResult =
  | (ServerAuthoritySnapshot & {
      /** True when this requester can stage admin actions from this entry point. */
      canStageAdminActions: boolean;
    })
  | { error: string };

/**
 * Read tool: the bot's live permissions and role ceiling, enabled server admin
 * scopes, and whether the requester is an authorized operator.
 */
export const discordGetMyCapabilitiesTool: ToolDefinition<
  Record<string, never>,
  GetMyCapabilitiesResult
> = {
  name: "discord_get_my_capabilities",
  description:
    "Get the bot's live Discord permissions, highest role, enabled server admin scopes, and whether the current requester is an authorized server admin operator. Use before claiming the bot can or cannot do an admin action.",
  parameters: { type: "OBJECT", properties: {} },
  isAvailable: (ctx: ToolExecutionContext): boolean =>
    resolveEnabledAdminConfig(ctx) !== null,
  execute: async (_args, ctx): Promise<GetMyCapabilitiesResult> => {
    const config = resolveEnabledAdminConfig(ctx);
    if (!(config && ctx.guild)) {
      return { error: "Server admin is not enabled in this server." };
    }
    const snapshot = buildRequesterAuthoritySnapshot(
      ctx.guild,
      config,
      ctx.member,
      {
        id: ctx.author?.id ?? "unknown",
        displayName: ctx.author?.displayName ?? "unknown",
      },
    );
    return {
      ...snapshot,
      canStageAdminActions: resolveOperatorAccess(ctx) !== null,
    };
  },
};
