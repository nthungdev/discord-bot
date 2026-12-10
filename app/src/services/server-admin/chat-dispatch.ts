import type { MessageCreateOptions } from "discord.js";
import { MAX_PENDING_ADMIN_ACTIONS_PER_TURN } from "../../tools/discord/admin/access";
import { buildCardForAction } from "./card-builder";
import { getServerAdminService, type ServerAdminService } from "./service";
import type { PendingAdminAction } from "./types";

const LOG_PREFIX = "[ServerAdmin:ChatDispatch]";

/** Channel that can post a card and return the created message id. */
export interface AdminCardChannel {
  send(payload: MessageCreateOptions): Promise<{ id: string }>;
}

export interface PostPendingAdminCardsOptions {
  service?: ServerAdminService | null;
  logger?: Pick<Console, "warn">;
  maxCards?: number;
}

async function postCard(
  channel: AdminCardChannel,
  action: PendingAdminAction,
  service: ServerAdminService,
  logger: Pick<Console, "warn">,
): Promise<boolean> {
  try {
    const message = await channel.send(buildCardForAction(action));
    service.attachCardMessage(action.id, message.id);
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.warn(
      `${LOG_PREFIX} Could not post card for action ${action.id}: ${reason}`,
    );
    // Without a card nobody can confirm it, so drop it now instead of waiting for expiry.
    service.store.cancel(action.id);
    return false;
  }
}

/**
 * Posts one confirmation card per action staged during a chat turn and
 * attaches each card message so expiry can edit it. Actions beyond `maxCards`
 * are cancelled. Returns the number of cards posted.
 */
export async function postPendingAdminCards(
  channel: AdminCardChannel,
  actions: readonly PendingAdminAction[] | undefined,
  {
    service = getServerAdminService(),
    logger = console,
    maxCards = MAX_PENDING_ADMIN_ACTIONS_PER_TURN,
  }: PostPendingAdminCardsOptions = {},
): Promise<number> {
  if (!(actions && actions.length > 0 && service)) {
    return 0;
  }
  let posted = 0;
  for (const action of actions.slice(0, maxCards)) {
    if (await postCard(channel, action, service, logger)) {
      posted += 1;
    }
  }
  for (const action of actions.slice(maxCards)) {
    service.store.cancel(action.id);
  }
  return posted;
}
