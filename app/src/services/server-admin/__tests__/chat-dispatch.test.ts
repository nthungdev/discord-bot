import { describe, expect, it, vi } from "vitest";
import { postPendingAdminCards } from "../chat-dispatch";
import type { ServerAdminService } from "../service";
import type { PendingAdminAction } from "../types";

function pendingAction(id: string): PendingAdminAction {
  return {
    id,
    guildId: "guild-1",
    channelId: "channel-1",
    requestedByUserId: "mod",
    requestedByTag: "mod#0001",
    source: "chat",
    kind: {
      type: "member.timeout",
      targetUserId: "target",
      durationMs: 600_000,
      reason: null,
    },
    risk: "low",
    summary: `Timeout target ${id}`,
    preview: [{ label: "Member", after: "target" }],
    status: "pending",
    createdAt: 1_700_000_000_000,
    expiresAt: 1_700_000_090_000,
  } as PendingAdminAction;
}

function fakeService() {
  return {
    attachCardMessage: vi.fn(() => true),
    store: { cancel: vi.fn() },
  };
}

function asService(
  service: ReturnType<typeof fakeService>,
): ServerAdminService {
  return service as unknown as ServerAdminService;
}

describe("postPendingAdminCards", () => {
  it("posts one card per action and attaches each card message", async () => {
    const service = fakeService();
    let nextId = 0;
    const channel = {
      send: vi.fn(async (_payload: unknown) => {
        nextId += 1;
        return { id: `msg-${nextId}` };
      }),
    };

    const posted = await postPendingAdminCards(
      channel,
      [pendingAction("actionAAAAAAAAAA"), pendingAction("actionBBBBBBBBBB")],
      { service: asService(service) },
    );

    expect(posted).toBe(2);
    expect(channel.send).toHaveBeenCalledTimes(2);
    const firstPayload = channel.send.mock.calls[0]?.[0] as {
      embeds: unknown[];
      components: unknown[];
    };
    expect(firstPayload.embeds).toHaveLength(1);
    expect(firstPayload.components).toHaveLength(1);
    expect(service.attachCardMessage).toHaveBeenNthCalledWith(
      1,
      "actionAAAAAAAAAA",
      "msg-1",
    );
    expect(service.attachCardMessage).toHaveBeenNthCalledWith(
      2,
      "actionBBBBBBBBBB",
      "msg-2",
    );
  });

  it("does nothing without actions or without a service", async () => {
    const channel = { send: vi.fn() };
    expect(await postPendingAdminCards(channel, undefined)).toBe(0);
    expect(await postPendingAdminCards(channel, [])).toBe(0);
    expect(
      await postPendingAdminCards(
        channel,
        [pendingAction("actionAAAAAAAAAA")],
        {
          service: null,
        },
      ),
    ).toBe(0);
    expect(channel.send).not.toHaveBeenCalled();
  });

  it("caps cards per turn and cancels the overflow", async () => {
    const service = fakeService();
    const channel = { send: vi.fn(async () => ({ id: "msg" })) };
    const actions = ["A", "B", "C"].map((suffix) =>
      pendingAction(`action${suffix.repeat(10)}`),
    );

    const posted = await postPendingAdminCards(channel, actions, {
      service: asService(service),
      maxCards: 2,
    });

    expect(posted).toBe(2);
    expect(service.store.cancel).toHaveBeenCalledWith("actionCCCCCCCCCC");
  });

  it("cancels an action whose card could not be posted", async () => {
    const service = fakeService();
    const logger = { warn: vi.fn() };
    const channel = {
      send: vi.fn(async () => {
        throw new Error("Missing Permissions");
      }),
    };

    const posted = await postPendingAdminCards(
      channel,
      [pendingAction("actionAAAAAAAAAA")],
      { service: asService(service), logger },
    );

    expect(posted).toBe(0);
    expect(service.attachCardMessage).not.toHaveBeenCalled();
    expect(service.store.cancel).toHaveBeenCalledWith("actionAAAAAAAAAA");
    expect(logger.warn).toHaveBeenCalled();
  });
});
