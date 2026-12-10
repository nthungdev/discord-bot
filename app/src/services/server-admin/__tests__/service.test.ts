import { DiscordAPIError, PermissionFlagsBits } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BotGuildConfig,
  ServerAdminCapabilityConfig,
} from "../../../config/types";
import type { AdminMemberLike } from "../authorization";
import {
  SERVER_ADMIN_COLORS,
  type ServerAdminCardPayload,
} from "../card-builder";
import {
  buildAuditReason,
  type ProposeMemberTimeoutInput,
  type ServerAdminDiscordGateway,
  type ServerAdminInteractionResponder,
  type ServerAdminOperatorLike,
  ServerAdminService,
  type TimeoutTargetMemberLike,
} from "../service";
import type { PendingAdminAction } from "../types";
import { fakeGuild, fakeMember, GUILD_ID } from "./fixtures";

const START = 1_700_000_000_000;
const MOD_ROLE = "mod-role";

function operator(
  id: string,
  options: { roleIds?: string[]; highestPosition?: number } = {},
): ServerAdminOperatorLike {
  return {
    ...fakeMember({
      id,
      roleIds: options.roleIds ?? [MOD_ROLE],
      highestPosition: options.highestPosition ?? 10,
    }),
    user: { tag: `${id}#0001` },
  };
}

function targetMember(
  id: string,
  options: {
    highestPosition?: number;
    permissions?: bigint[];
    timedOutUntil?: number | null;
    timeout?: TimeoutTargetMemberLike["timeout"];
  } = {},
): TimeoutTargetMemberLike & { timeout: ReturnType<typeof vi.fn> } {
  return {
    ...fakeMember({
      id,
      highestPosition: options.highestPosition ?? 5,
      permissions: options.permissions,
      displayName: `Name-${id}`,
    }),
    user: { tag: `${id}#0002` },
    communicationDisabledUntilTimestamp: options.timedOutUntil ?? null,
    timeout: vi.fn(options.timeout ?? (async () => undefined)),
  };
}

function cardEmbed(card: ServerAdminCardPayload) {
  return card.embeds[0].toJSON();
}

function cardButtonsDisabled(card: ServerAdminCardPayload): boolean {
  return (
    card.components[0].toJSON().components as Array<{ disabled?: boolean }>
  ).every((button) => button.disabled === true);
}

interface Harness {
  service: ServerAdminService;
  clock: { now: number };
  guildConfig: { current: BotGuildConfig };
  gateway: ServerAdminDiscordGateway & {
    editMessage: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
  };
  members: Map<string, TimeoutTargetMemberLike>;
  botMember: { current: AdminMemberLike | null };
  metrics: { emitActivity: ReturnType<typeof vi.fn> };
}

function makeGuildConfig(
  serverAdmin: ServerAdminCapabilityConfig,
): BotGuildConfig {
  return {
    replyChannelIds: [],
    ignoredChannelIds: [],
    respondToMentions: false,
    serverAdmin,
  };
}

const BASE_ADMIN: ServerAdminCapabilityConfig = {
  enabled: true,
  allowedRoleIds: [MOD_ROLE],
  scopes: { memberModeration: true },
};

function createHarness(
  serverAdmin: ServerAdminCapabilityConfig = BASE_ADMIN,
): Harness {
  const clock = { now: START };
  const guildConfig = { current: makeGuildConfig(serverAdmin) };
  const members = new Map<string, TimeoutTargetMemberLike>();
  const botMember = {
    current: fakeMember({
      id: "bot",
      highestPosition: 20,
      permissions: [PermissionFlagsBits.ModerateMembers],
    }) as AdminMemberLike | null,
  };
  let counter = 0;
  const gateway = {
    fetchMember: vi.fn(async (_guildId: string, userId: string) => {
      return members.get(userId) ?? null;
    }),
    fetchBotMember: vi.fn(async () => botMember.current),
    editMessage: vi.fn(async () => undefined),
    sendMessage: vi.fn(async () => undefined),
  };
  const metrics = { emitActivity: vi.fn() };
  const service = new ServerAdminService({
    gateway,
    getGuildConfig: () => guildConfig.current,
    storeOptions: {
      now: () => clock.now,
      sweepIntervalMs: 0,
      generateId: () => {
        counter += 1;
        return `action-${String(counter).padStart(6, "0")}`;
      },
    },
    metrics,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  return { service, clock, guildConfig, gateway, members, botMember, metrics };
}

function createResponder(): ServerAdminInteractionResponder & {
  replyEphemeral: ReturnType<typeof vi.fn>;
  showModal: ReturnType<typeof vi.fn>;
  deferUpdate: ReturnType<typeof vi.fn>;
  updateCard: ReturnType<typeof vi.fn>;
} {
  return {
    replyEphemeral: vi.fn(async () => undefined),
    showModal: vi.fn(async () => undefined),
    deferUpdate: vi.fn(async () => undefined),
    updateCard: vi.fn(async () => undefined),
  };
}

const guild = fakeGuild(null);
const mod = operator("mod");

function proposeInput(
  overrides: Partial<ProposeMemberTimeoutInput> = {},
): ProposeMemberTimeoutInput {
  return {
    guild,
    channelId: "channel-1",
    requester: mod,
    targetUserId: "spammer",
    durationMinutes: 10,
    reason: "flooding",
    source: "chat",
    ...overrides,
  };
}

async function proposeOk(h: Harness): Promise<PendingAdminAction> {
  const result = await h.service.proposeMemberTimeout(proposeInput());
  if (result.status !== "pending_confirmation") {
    throw new Error(`expected pending, got ${result.code}`);
  }
  return result.action;
}

describe("ServerAdminService", () => {
  let h: Harness;
  let spammer: ReturnType<typeof targetMember>;

  beforeEach(() => {
    vi.unstubAllEnvs();
    h = createHarness();
    spammer = targetMember("spammer");
    h.members.set("spammer", spammer);
  });

  afterEach(() => {
    h.service.dispose();
    vi.unstubAllEnvs();
  });

  describe("proposeMemberTimeout", () => {
    it("stages a pending action and returns a card", async () => {
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result.status).toBe("pending_confirmation");
      if (result.status !== "pending_confirmation") return;
      expect(result.action).toMatchObject({
        guildId: GUILD_ID,
        channelId: "channel-1",
        requestedByUserId: "mod",
        requestedByTag: "mod#0001",
        risk: "low",
        status: "pending",
        kind: {
          type: "member.timeout",
          targetUserId: "spammer",
          durationMs: 600_000,
          reason: "flooding",
        },
        expiresAt: START + 90_000,
      });
      expect(result.action.summary).toBe(
        "Timeout Name-spammer (spammer#0002) for 10 minutes",
      );
      expect(cardEmbed(result.card).color).toBe(SERVER_ADMIN_COLORS.low);
      expect(h.service.store.get(result.action.id)?.status).toBe("pending");
    });

    it("stages a clear-timeout action for a timed-out member", async () => {
      h.members.set(
        "spammer",
        targetMember("spammer", { timedOutUntil: START + 60_000 }),
      );
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ durationMinutes: null }),
      );
      expect(result.status).toBe("pending_confirmation");
      if (result.status !== "pending_confirmation") return;
      expect(result.action.kind.durationMs).toBeNull();
      expect(result.action.summary).toContain("Clear timeout");
    });

    it("denies when the member moderation scope is off", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        scopes: { memberModeration: false },
      });
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "scope_disabled",
      });
    });

    it("denies when server admin is disabled for the guild", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        enabled: false,
      });
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "scope_disabled",
      });
    });

    it("denies under the env kill switch", async () => {
      vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "scope_disabled",
      });
    });

    it("denies an unauthorized requester", async () => {
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ requester: operator("rando", { roleIds: [] }) }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "not_authorized",
      });
    });

    it("denies requests from voice", async () => {
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ source: "voice" }),
      );
      expect(result).toMatchObject({ status: "denied", code: "voice_source" });
    });

    it("denies a target at or above the requester", async () => {
      h.members.set(
        "spammer",
        targetMember("spammer", { highestPosition: 10 }),
      );
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "target_above_caller",
      });
    });

    it("denies a target at or above the bot", async () => {
      const owner = operator("owner", { roleIds: [] });
      h.members.set(
        "spammer",
        targetMember("spammer", { highestPosition: 25 }),
      );
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ requester: owner }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "target_above_bot",
      });
    });

    it("denies targeting yourself", async () => {
      h.members.set("mod", targetMember("mod", { highestPosition: 1 }));
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ targetUserId: "mod" }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "target_is_self",
      });
    });

    it("denies an administrator target", async () => {
      h.members.set(
        "spammer",
        targetMember("spammer", {
          permissions: [PermissionFlagsBits.Administrator],
        }),
      );
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "target_is_administrator",
      });
    });

    it("denies when the bot lacks Moderate Members", async () => {
      h.botMember.current = fakeMember({ id: "bot", highestPosition: 20 });
      const result = await h.service.proposeMemberTimeout(proposeInput());
      expect(result).toMatchObject({
        status: "denied",
        code: "bot_missing_permission",
      });
    });

    it("denies an unknown target", async () => {
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ targetUserId: "ghost" }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "target_not_found",
      });
    });

    it("denies a duration above the configured limit", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        limits: { maxTimeoutMinutes: 60 },
      });
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ durationMinutes: 61 }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "invalid_duration",
      });
    });

    it.each([0, -5, 1.5, Number.NaN])(
      "denies an invalid duration %s",
      async (durationMinutes) => {
        const result = await h.service.proposeMemberTimeout(
          proposeInput({ durationMinutes }),
        );
        expect(result).toMatchObject({
          status: "denied",
          code: "invalid_duration",
        });
      },
    );

    it("denies a missing reason when reasons are required", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        confirmation: { requireReason: true },
      });
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ reason: "   " }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "reason_required",
      });
    });

    it("denies clearing a timeout on a member who is not timed out", async () => {
      const result = await h.service.proposeMemberTimeout(
        proposeInput({ durationMinutes: null }),
      );
      expect(result).toMatchObject({
        status: "denied",
        code: "target_not_timed_out",
      });
    });

    it("stages nothing on denial", async () => {
      await h.service.proposeMemberTimeout(proposeInput({ source: "voice" }));
      expect(h.service.store.size).toBe(0);
    });
  });

  describe("handleConfirm", () => {
    it("executes once for the requester and updates the card", async () => {
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );

      expect(spammer.timeout).toHaveBeenCalledTimes(1);
      const [ms, reason] = spammer.timeout.mock.calls[0];
      expect(ms).toBe(600_000);
      expect(reason).toContain("flooding");
      expect(reason).toContain("mod#0001 (mod)");
      expect(responder.deferUpdate).toHaveBeenCalledTimes(1);
      const card = responder.updateCard.mock.calls[0][0];
      expect(cardEmbed(card).color).toBe(SERVER_ADMIN_COLORS.executed);
      expect(cardButtonsDisabled(card)).toBe(true);
      expect(h.service.store.get(action.id)?.status).toBe("executed");
      expect(h.metrics.emitActivity).toHaveBeenCalledWith(
        expect.objectContaining({ type: "moderation_action" }),
      );
    });

    it("executes only once under a concurrent double click", async () => {
      const action = await proposeOk(h);
      const first = createResponder();
      const second = createResponder();
      await Promise.all([
        h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod },
          first,
        ),
        h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod },
          second,
        ),
      ]);
      expect(spammer.timeout).toHaveBeenCalledTimes(1);
      expect(second.replyEphemeral).toHaveBeenCalledTimes(1);
      expect(second.deferUpdate).not.toHaveBeenCalled();
      expect(first.deferUpdate).toHaveBeenCalledTimes(1);
    });

    it("shows the executed card on a late second click", async () => {
      const action = await proposeOk(h);
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        createResponder(),
      );
      const late = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        late,
      );
      expect(spammer.timeout).toHaveBeenCalledTimes(1);
      expect(cardEmbed(late.updateCard.mock.calls[0][0]).color).toBe(
        SERVER_ADMIN_COLORS.executed,
      );
    });

    it("rejects another operator by default", async () => {
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: operator("mod2") },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalledWith(
        expect.stringContaining("Only the moderator who requested"),
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
      expect(h.service.store.get(action.id)?.status).toBe("pending");
    });

    it("lets another operator confirm when allowOtherAuthorizedModToConfirm is on", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        confirmation: { allowOtherAuthorizedModToConfirm: true },
      });
      const action = await proposeOk(h);
      const mod2 = operator("mod2");
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod2 },
        createResponder(),
      );
      expect(spammer.timeout).toHaveBeenCalledTimes(1);
      expect(spammer.timeout.mock.calls[0][1]).toContain(
        "confirmed by mod2#0001 (mod2)",
      );
    });

    it("rejects a non-operator clicker", async () => {
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleConfirm(
        {
          actionId: action.id,
          guild,
          clicker: operator("rando", { roleIds: [] }),
        },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalledWith(
        expect.stringContaining("not an authorized"),
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
    });

    it("rejects the requester after their mod role was removed", async () => {
      const action = await proposeOk(h);
      const demoted = operator("mod", { roleIds: [] });
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: demoted },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalledWith(
        expect.stringContaining("not an authorized"),
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
    });

    it("rejects when the scope was switched off after proposal", async () => {
      const action = await proposeOk(h);
      h.guildConfig.current = makeGuildConfig({ ...BASE_ADMIN, scopes: {} });
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalledWith(
        expect.stringContaining("no longer enabled"),
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
    });

    it("rejects an expired action and updates the card", async () => {
      const action = await proposeOk(h);
      h.service.attachCardMessage(action.id, "card-msg");
      h.clock.now = START + 91_000;
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
      const card = responder.updateCard.mock.calls[0][0];
      expect(cardEmbed(card).title).toBe("Admin action expired");
      expect(cardButtonsDisabled(card)).toBe(true);
      expect(h.gateway.editMessage).toHaveBeenCalledWith(
        "channel-1",
        "card-msg",
        expect.objectContaining({ embeds: expect.any(Array) }),
      );
    });

    it("edits the attached card when the sweep expires an action", async () => {
      const action = await proposeOk(h);
      h.service.attachCardMessage(action.id, "card-msg");
      h.clock.now = START + 91_000;
      expect(h.service.store.sweep()).toBe(1);
      await vi.waitFor(() =>
        expect(h.gateway.editMessage).toHaveBeenCalledTimes(1),
      );
      const [, , card] = h.gateway.editMessage.mock.calls[0];
      expect(cardEmbed(card).title).toBe("Admin action expired");
    });

    it("disables a card attached after the action expires", async () => {
      const action = await proposeOk(h);
      h.clock.now = START + 91_000;
      expect(h.service.store.sweep()).toBe(1);
      expect(h.gateway.editMessage).not.toHaveBeenCalled();

      expect(h.service.attachCardMessage(action.id, "late-card")).toBe(true);

      const [, messageId, card] = h.gateway.editMessage.mock.calls[0];
      expect(messageId).toBe("late-card");
      expect(cardEmbed(card).title).toBe("Admin action expired");
      expect(cardButtonsDisabled(card)).toBe(true);
    });

    it("marks the action failed on a Discord API error", async () => {
      spammer.timeout.mockRejectedValueOnce(
        new DiscordAPIError(
          { code: 50013, message: "Missing Permissions" },
          50013,
          403,
          "PATCH",
          "/guilds/1/members/2",
          {},
        ),
      );
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      const stored = h.service.store.get(action.id);
      expect(stored?.status).toBe("failed");
      expect(stored?.resultMessage).toContain("Discord error 50013");
      const card = responder.updateCard.mock.calls[0][0];
      expect(cardEmbed(card).color).toBe(SERVER_ADMIN_COLORS.failed);
    });

    it("does not leak raw non-Discord error text", async () => {
      spammer.timeout.mockRejectedValueOnce(
        new Error("secret internal detail"),
      );
      const action = await proposeOk(h);
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        createResponder(),
      );
      const stored = h.service.store.get(action.id);
      expect(stored?.status).toBe("failed");
      expect(stored?.resultMessage).not.toContain("secret");
    });

    it("re-checks the target ceiling at execution time", async () => {
      const action = await proposeOk(h);
      h.members.set(
        "spammer",
        targetMember("spammer", { highestPosition: 15 }),
      );
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
      expect(h.service.store.get(action.id)?.status).toBe("failed");
    });

    it("posts to the audit log channel when configured", async () => {
      h.guildConfig.current = makeGuildConfig({
        ...BASE_ADMIN,
        auditLogChannelId: "audit-1",
      });
      const action = await proposeOk(h);
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        createResponder(),
      );
      expect(h.gateway.sendMessage).toHaveBeenCalledWith(
        guild.id,
        "audit-1",
        expect.objectContaining({ allowedMentions: { parse: [] } }),
      );
    });

    it("falls back to editing the message when the interaction update fails", async () => {
      const action = await proposeOk(h);
      h.service.attachCardMessage(action.id, "card-msg");
      const responder = createResponder();
      responder.updateCard.mockRejectedValueOnce(
        new Error("unknown interaction"),
      );
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(h.gateway.editMessage).toHaveBeenCalledWith(
        "channel-1",
        "card-msg",
        expect.any(Object),
      );
    });

    it("replies when the action does not exist", async () => {
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: "missing-action", guild, clicker: mod },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalledWith(
        "This admin action no longer exists.",
      );
    });

    describe("high-risk modal path", () => {
      function stageHighRisk(): PendingAdminAction {
        return h.service.store.create(
          {
            guildId: GUILD_ID,
            channelId: "channel-1",
            requestedByUserId: "mod",
            requestedByTag: "mod#0001",
            source: "slash",
            kind: {
              type: "member.timeout",
              targetUserId: "spammer",
              durationMs: 600_000,
              reason: "raid",
            },
            risk: "high",
            summary: "Synthetic high-risk action",
            preview: [],
          },
          90,
        );
      }

      it("demands the modal on a button click", async () => {
        const action = stageHighRisk();
        const responder = createResponder();
        await h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod },
          responder,
        );
        expect(responder.showModal).toHaveBeenCalledTimes(1);
        expect(responder.showModal.mock.calls[0][0].toJSON().custom_id).toBe(
          `sadm:modal:${action.id}`,
        );
        expect(spammer.timeout).not.toHaveBeenCalled();
        expect(h.service.store.get(action.id)?.status).toBe("pending");
      });

      it("rejects wrong modal text", async () => {
        const action = stageHighRisk();
        const responder = createResponder();
        await h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod, modalText: "yes" },
          responder,
        );
        expect(responder.replyEphemeral).toHaveBeenCalledWith(
          expect.stringContaining("did not match"),
        );
        expect(spammer.timeout).not.toHaveBeenCalled();
      });

      it("executes with CONFIRM typed", async () => {
        const action = stageHighRisk();
        await h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod, modalText: "CONFIRM" },
          createResponder(),
        );
        expect(spammer.timeout).toHaveBeenCalledTimes(1);
      });

      it("skips the modal when requireModalForHighRisk is false", async () => {
        h.guildConfig.current = makeGuildConfig({
          ...BASE_ADMIN,
          confirmation: { requireModalForHighRisk: false },
        });
        const action = stageHighRisk();
        const responder = createResponder();
        await h.service.handleConfirm(
          { actionId: action.id, guild, clicker: mod },
          responder,
        );
        expect(responder.showModal).not.toHaveBeenCalled();
        expect(spammer.timeout).toHaveBeenCalledTimes(1);
      });

      it("does not show the modal to an unauthorized clicker", async () => {
        const action = stageHighRisk();
        const responder = createResponder();
        await h.service.handleConfirm(
          { actionId: action.id, guild, clicker: operator("mod2") },
          responder,
        );
        expect(responder.showModal).not.toHaveBeenCalled();
        expect(responder.replyEphemeral).toHaveBeenCalled();
      });
    });
  });

  describe("handleCancel", () => {
    it("cancels for the requester and shows the cancelled card", async () => {
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleCancel(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(h.service.store.get(action.id)?.status).toBe("cancelled");
      expect(cardEmbed(responder.updateCard.mock.calls[0][0]).title).toBe(
        "Admin action cancelled",
      );
    });

    it("rejects another operator by default", async () => {
      const action = await proposeOk(h);
      const responder = createResponder();
      await h.service.handleCancel(
        { actionId: action.id, guild, clicker: operator("mod2") },
        responder,
      );
      expect(responder.replyEphemeral).toHaveBeenCalled();
      expect(h.service.store.get(action.id)?.status).toBe("pending");
    });

    it("blocks a confirm after cancel", async () => {
      const action = await proposeOk(h);
      await h.service.handleCancel(
        { actionId: action.id, guild, clicker: mod },
        createResponder(),
      );
      const responder = createResponder();
      await h.service.handleConfirm(
        { actionId: action.id, guild, clicker: mod },
        responder,
      );
      expect(spammer.timeout).not.toHaveBeenCalled();
      expect(cardEmbed(responder.updateCard.mock.calls[0][0]).title).toBe(
        "Admin action cancelled",
      );
    });
  });

  describe("buildAuditReason", () => {
    it("caps the reason at 512 characters", () => {
      const action = {
        requestedByUserId: "mod",
        requestedByTag: "mod#0001",
        kind: {
          type: "member.timeout",
          targetUserId: "x",
          durationMs: 1,
          reason: "r".repeat(600),
        },
      } as PendingAdminAction;
      expect(buildAuditReason(action, mod).length).toBe(512);
    });
  });
});
