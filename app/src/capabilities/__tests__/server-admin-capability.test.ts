import type { Client, Interaction } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../../config";
import {
  getServerAdminService,
  type ServerAdminService,
  setServerAdminService,
} from "../../services/server-admin/service";
import { ServerAdminCapability } from "../server-admin-capability";

const ACTION_ID = "action-000001";

type Handler = (input: unknown, responder: unknown) => Promise<void>;

function fakeService() {
  return {
    handleConfirm: vi.fn<Handler>(async () => undefined),
    handleCancel: vi.fn<Handler>(async () => undefined),
    dispose: vi.fn(),
  };
}

function buttonInteraction(
  customId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    customId,
    deferred: false,
    replied: false,
    guild: { id: "guild-1", ownerId: "owner" },
    member: { id: "mod" },
    isButton: () => true,
    isModalSubmit: () => false,
    isFromMessage: () => true,
    inCachedGuild: () => true,
    reply: vi.fn(async () => undefined),
    followUp: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
    deferUpdate: vi.fn(async () => undefined),
    editReply: vi.fn(async () => undefined),
    showModal: vi.fn(async () => undefined),
    ...overrides,
  };
}

function modalInteraction(customId: string, typed: string) {
  return {
    ...buttonInteraction(customId),
    isButton: () => false,
    isModalSubmit: () => true,
    fields: { getTextInputValue: vi.fn(() => typed) },
  };
}

function asInteraction(value: unknown): Interaction {
  return value as Interaction;
}

describe("ServerAdminCapability", () => {
  afterEach(() => {
    setServerAdminService(null);
    vi.unstubAllEnvs();
  });

  it("routes Confirm buttons to the service", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:confirm:${ACTION_ID}`);
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).toHaveBeenCalledWith(
      {
        actionId: ACTION_ID,
        guild: interaction.guild,
        clicker: interaction.member,
      },
      expect.objectContaining({ updateCard: expect.any(Function) }),
    );
  });

  it("routes Cancel buttons to the service", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    await capability.handleInteraction(
      asInteraction(buttonInteraction(`sadm:cancel:${ACTION_ID}`)),
    );
    expect(service.handleCancel).toHaveBeenCalledTimes(1);
    expect(service.handleConfirm).not.toHaveBeenCalled();
  });

  it("routes modal submits with the typed text", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    await capability.handleInteraction(
      asInteraction(modalInteraction(`sadm:modal:${ACTION_ID}`, "CONFIRM")),
    );
    expect(service.handleConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: ACTION_ID, modalText: "CONFIRM" }),
      expect.any(Object),
    );
  });

  it("ignores interactions without the sadm prefix", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction("role_btn:panel:role");
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).not.toHaveBeenCalled();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it("replies ephemerally to malformed sadm ids", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction("sadm:confirm:bad id");
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ flags: expect.anything() }),
    );
  });

  it("rejects modal ids on buttons", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:modal:${ACTION_ID}`);
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalled();
  });

  it("refuses outside a cached guild", async () => {
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:confirm:${ACTION_ID}`, {
      inCachedGuild: () => false,
    });
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalled();
  });

  it("does nothing but reply when the kill switch is set", async () => {
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    const service = fakeService();
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:confirm:${ACTION_ID}`);
    await capability.handleInteraction(asInteraction(interaction));
    expect(service.handleConfirm).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalled();
  });

  it("never throws when the service fails", async () => {
    const service = fakeService();
    service.handleConfirm.mockRejectedValueOnce(new Error("boom"));
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:confirm:${ACTION_ID}`);
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await expect(
      capability.handleInteraction(asInteraction(interaction)),
    ).resolves.toBeUndefined();
    expect(interaction.reply).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("maps responder calls onto the interaction", async () => {
    const service = fakeService();
    service.handleConfirm.mockImplementationOnce(
      async (_input: unknown, responder: unknown) => {
        const r = responder as {
          deferUpdate(): Promise<void>;
          updateCard(card: unknown): Promise<void>;
        };
        await r.deferUpdate();
        await r.updateCard({ embeds: [], components: [] });
      },
    );
    const capability = new ServerAdminCapability(
      service as unknown as ServerAdminService,
    );
    const interaction = buttonInteraction(`sadm:confirm:${ACTION_ID}`);
    interaction.deferUpdate.mockImplementation(async () => {
      interaction.deferred = true;
    });
    await capability.handleInteraction(asInteraction(interaction));
    expect(interaction.deferUpdate).toHaveBeenCalledTimes(1);
    expect(interaction.editReply).toHaveBeenCalledWith({
      embeds: [],
      components: [],
    });
    expect(interaction.update).not.toHaveBeenCalled();
  });

  it("creates and shares a service on init, and disposes it on destroy", () => {
    const capability = new ServerAdminCapability();
    capability.init({} as Client, {} as Config);
    const shared = getServerAdminService();
    expect(shared).not.toBeNull();
    capability.destroy();
    expect(getServerAdminService()).toBeNull();
  });

  it("reuses an existing shared service on init", () => {
    const existing = fakeService() as unknown as ServerAdminService;
    setServerAdminService(existing);
    const capability = new ServerAdminCapability();
    capability.init({} as Client, {} as Config);
    expect(getServerAdminService()).toBe(existing);
    capability.destroy();
    expect(getServerAdminService()).toBe(existing);
  });
});
