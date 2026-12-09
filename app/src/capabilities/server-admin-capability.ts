import {
  type ButtonInteraction,
  type Client,
  type GuildMember,
  type Interaction,
  MessageFlags,
  type ModalSubmitInteraction,
} from "discord.js";
import type { Config } from "../config";
import {
  type BotGuildConfig,
  isServerAdminGloballyAllowed,
} from "../config/types";
import {
  isServerAdminCustomId,
  parseServerAdminCustomId,
  SERVER_ADMIN_MODAL_INPUT_ID,
  type ServerAdminCardPayload,
} from "../services/server-admin/card-builder";
import {
  createDiscordServerAdminGateway,
  getServerAdminService,
  type ServerAdminInteractionResponder,
  ServerAdminService,
  setServerAdminService,
} from "../services/server-admin/service";
import type { IBotCapability } from "./types";

const LOG_PREFIX = "[ServerAdminCapability]";
const GENERIC_ERROR = "Something went wrong while handling this admin action.";

type ServerAdminComponentInteraction =
  | ButtonInteraction
  | ModalSubmitInteraction;

function hasResponded(interaction: ServerAdminComponentInteraction): boolean {
  return interaction.deferred || interaction.replied;
}

async function replyEphemeral(
  interaction: ServerAdminComponentInteraction,
  content: string,
): Promise<void> {
  if (hasResponded(interaction)) {
    await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

function createResponder(
  interaction: ServerAdminComponentInteraction,
): ServerAdminInteractionResponder {
  return {
    replyEphemeral: (content) => replyEphemeral(interaction, content),
    async showModal(modal) {
      if (interaction.isButton()) {
        await interaction.showModal(modal);
        return;
      }
      await replyEphemeral(interaction, "Please press Confirm again.");
    },
    async deferUpdate() {
      if (hasResponded(interaction)) return;
      if (interaction.isButton()) {
        await interaction.deferUpdate();
      } else if (interaction.isFromMessage()) {
        await interaction.deferUpdate();
      }
    },
    async updateCard(card: ServerAdminCardPayload) {
      if (hasResponded(interaction)) {
        await interaction.editReply(card);
        return;
      }
      if (interaction.isButton()) {
        await interaction.update(card);
      } else if (interaction.isFromMessage()) {
        await interaction.update(card);
      } else {
        await interaction.reply({ ...card, flags: MessageFlags.Ephemeral });
      }
    },
  };
}

/**
 * Server Admin Capability
 * Routes `sadm:` confirmation buttons and high-risk modal submits to the shared
 * `ServerAdminService`. Errors are logged and answered ephemerally; nothing is thrown.
 */
export class ServerAdminCapability implements IBotCapability {
  readonly id = "server-admin";
  readonly name = "Server Administration";
  private service: ServerAdminService | null;
  private ownsService = false;

  constructor(service?: ServerAdminService) {
    this.service = service ?? null;
  }

  init(client: Client, _config: Config): void {
    if (!this.service) {
      const existing = getServerAdminService();
      if (existing) {
        this.service = existing;
      } else {
        this.service = new ServerAdminService({
          gateway: createDiscordServerAdminGateway(client),
        });
        this.ownsService = true;
      }
    }
    setServerAdminService(this.service);
    console.info(`${LOG_PREFIX} Initialized.`);
  }

  async handleInteraction(
    interaction: Interaction,
    _guildConfig?: BotGuildConfig,
  ): Promise<void> {
    if (!(interaction.isButton() || interaction.isModalSubmit())) return;
    if (!isServerAdminCustomId(interaction.customId)) return;

    try {
      await this.route(interaction);
    } catch (error) {
      console.error(
        `${LOG_PREFIX} Error handling ${interaction.customId}:`,
        error,
      );
      try {
        await replyEphemeral(interaction, GENERIC_ERROR);
      } catch {
        // The interaction may already be acknowledged or expired.
      }
    }
  }

  destroy(): void {
    if (this.ownsService && this.service) {
      this.service.dispose();
      if (getServerAdminService() === this.service) {
        setServerAdminService(null);
      }
    }
    this.service = null;
    this.ownsService = false;
  }

  private async route(
    interaction: ServerAdminComponentInteraction,
  ): Promise<void> {
    const service = this.service ?? getServerAdminService();
    if (!(service && isServerAdminGloballyAllowed())) {
      await replyEphemeral(
        interaction,
        "Server administration is not available right now.",
      );
      return;
    }
    const parsed = parseServerAdminCustomId(interaction.customId);
    if (!parsed) {
      await replyEphemeral(
        interaction,
        "This admin action button is not valid.",
      );
      return;
    }
    if (!interaction.inCachedGuild()) {
      await replyEphemeral(
        interaction,
        "Admin actions can only be confirmed inside a server.",
      );
      return;
    }

    const clicker: GuildMember = interaction.member;
    const responder = createResponder(interaction);
    const base = {
      actionId: parsed.actionId,
      guild: interaction.guild,
      clicker,
    };

    if (interaction.isButton()) {
      if (parsed.kind === "confirm") {
        await service.handleConfirm(base, responder);
      } else if (parsed.kind === "cancel") {
        await service.handleCancel(base, responder);
      } else {
        await replyEphemeral(
          interaction,
          "This admin action button is not valid.",
        );
      }
      return;
    }

    if (parsed.kind !== "modal") {
      await replyEphemeral(interaction, "This admin action form is not valid.");
      return;
    }
    const modalText = interaction.fields.getTextInputValue(
      SERVER_ADMIN_MODAL_INPUT_ID,
    );
    await service.handleConfirm({ ...base, modalText }, responder);
  }
}
