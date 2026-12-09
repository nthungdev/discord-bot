/**
 * Server admin slash command.
 * Subcommands: /admin timeout, untimeout, capabilities.
 * Authorization lives in `ServerAdminService`, shared with chat admin tools,
 * so default member permissions stay unset and configured roles can see it.
 */

import {
  type ChatInputCommandInteraction,
  type GuildMember,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { SERVER_ADMIN_DEFAULT_MAX_TIMEOUT_MINUTES } from "../../../config/types";
import { formatServerAuthorityContext } from "../../../services/server-admin/power-snapshot";
import { buildRequesterAuthoritySnapshot } from "../../../services/server-admin/prompt-context";
import {
  getServerAdminService,
  type ServerAdminService,
} from "../../../services/server-admin/service";
import { DiscordCommand } from "../../constants";

export const ADMIN_SUBCOMMANDS = {
  timeout: "timeout",
  untimeout: "untimeout",
  capabilities: "capabilities",
} as const;

const REASON_MAX_LENGTH = 400;

export const data = new SlashCommandBuilder()
  .setName(DiscordCommand.Admin)
  .setDescription("Server admin actions with confirmation cards.")
  .addSubcommand((sub) =>
    sub
      .setName(ADMIN_SUBCOMMANDS.timeout)
      .setDescription("Propose timing out a member.")
      .addUserOption((opt) =>
        opt
          .setName("user")
          .setDescription("Member to time out.")
          .setRequired(true),
      )
      .addIntegerOption((opt) =>
        opt
          .setName("minutes")
          .setDescription("Timeout length in minutes.")
          .setMinValue(1)
          .setMaxValue(SERVER_ADMIN_DEFAULT_MAX_TIMEOUT_MINUTES)
          .setRequired(true),
      )
      .addStringOption((opt) =>
        opt
          .setName("reason")
          .setDescription("Reason recorded in the audit log.")
          .setMaxLength(REASON_MAX_LENGTH)
          .setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName(ADMIN_SUBCOMMANDS.untimeout)
      .setDescription("Propose clearing a member's timeout.")
      .addUserOption((opt) =>
        opt
          .setName("user")
          .setDescription("Member whose timeout to clear.")
          .setRequired(true),
      )
      .addStringOption((opt) =>
        opt
          .setName("reason")
          .setDescription("Reason recorded in the audit log.")
          .setMaxLength(REASON_MAX_LENGTH)
          .setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName(ADMIN_SUBCOMMANDS.capabilities)
      .setDescription(
        "Show what the bot can do here and whether you can use it.",
      ),
  );

async function replyEphemeral(
  interaction: ChatInputCommandInteraction,
  content: string,
): Promise<void> {
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

async function handleCapabilities(
  interaction: ChatInputCommandInteraction<"cached">,
  service: ServerAdminService,
): Promise<void> {
  const config = service.resolveConfig(interaction.guild.id);
  const snapshot = buildRequesterAuthoritySnapshot(
    interaction.guild,
    config,
    interaction.member,
  );
  await replyEphemeral(
    interaction,
    `\`\`\`\n${formatServerAuthorityContext(snapshot)}\n\`\`\``,
  );
}

async function handleTimeoutProposal(
  interaction: ChatInputCommandInteraction<"cached">,
  service: ServerAdminService,
  durationMinutes: number | null,
): Promise<void> {
  const requester: GuildMember = interaction.member;
  const result = await service.proposeMemberTimeout({
    guild: interaction.guild,
    channelId: interaction.channelId,
    requester,
    targetUserId: interaction.options.getUser("user", true).id,
    durationMinutes,
    reason: interaction.options.getString("reason"),
    source: "slash",
  });
  if (result.status === "denied") {
    await replyEphemeral(interaction, result.message);
    return;
  }
  // Non-ephemeral so the card, its outcome, and the audit trail stay visible to the channel.
  await interaction.reply(result.card);
  const reply = await interaction.fetchReply();
  service.attachCardMessage(result.action.id, reply.id);
}

/**
 * Executes /admin subcommands. Denials reply ephemerally; proposals post a
 * public confirmation card that only `ServerAdminService` can resolve.
 */
export async function execute(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (!interaction.inCachedGuild()) {
    await replyEphemeral(
      interaction,
      "This command can only be used within a server.",
    );
    return;
  }
  const service = getServerAdminService();
  if (!service?.resolveConfig(interaction.guild.id).enabled) {
    await replyEphemeral(
      interaction,
      "Server admin is not enabled on this server.",
    );
    return;
  }

  switch (interaction.options.getSubcommand()) {
    case ADMIN_SUBCOMMANDS.capabilities:
      await handleCapabilities(interaction, service);
      return;
    case ADMIN_SUBCOMMANDS.timeout:
      await handleTimeoutProposal(
        interaction,
        service,
        interaction.options.getInteger("minutes", true),
      );
      return;
    case ADMIN_SUBCOMMANDS.untimeout:
      await handleTimeoutProposal(interaction, service, null);
      return;
    default:
      await replyEphemeral(interaction, "Unknown admin subcommand.");
  }
}
