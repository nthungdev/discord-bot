import { AuditLogEvent, PermissionFlagsBits } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BotGuildConfig,
  ServerAdminCapabilityConfig,
} from "../../../../config/types";
import { fakeMember } from "../../../../services/server-admin/__tests__/fixtures";
import {
  type ServerAdminDiscordGateway,
  ServerAdminService,
  setServerAdminService,
  type TimeoutTargetMemberLike,
} from "../../../../services/server-admin/service";
import type { PendingAdminAction } from "../../../../services/server-admin/types";
import type { ToolExecutionContext } from "../../../types";
import { MAX_PENDING_ADMIN_ACTIONS_PER_TURN } from "../access";
import { discordGetAuditLogsTool } from "../audit-logs";
import { discordGetMyCapabilitiesTool } from "../capabilities";
import { discordAdminMemberManageTool } from "../member-manage";

const GUILD_ID = "guild-1";
const OWNER_ID = "100000000000000001";
const MOD_ID = "100000000000000002";
const RANDO_ID = "100000000000000003";
const TARGET_ID = "100000000000000004";
const MOD_ROLE = "mod-role";

function guildConfigWith(
  serverAdmin: ServerAdminCapabilityConfig | undefined,
): BotGuildConfig {
  return {
    replyChannelIds: [],
    ignoredChannelIds: [],
    respondToMentions: true,
    serverAdmin,
  };
}

const ENABLED: ServerAdminCapabilityConfig = {
  enabled: true,
  allowedRoleIds: [MOD_ROLE],
  auditLogChannelId: "channel-1",
  scopes: { memberModeration: true },
};

function botMember(permissions: bigint[] = [PermissionFlagsBits.ViewAuditLog]) {
  return fakeMember({
    id: "bot",
    highestPosition: 20,
    highestName: "Bot",
    permissions: [PermissionFlagsBits.ModerateMembers, ...permissions],
  });
}

function makeGuild(me = botMember()) {
  return {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    name: "Test Guild",
    members: { me },
    fetchAuditLogs: vi.fn(),
  };
}

type FakeGuild = ReturnType<typeof makeGuild>;

function requester(guild: FakeGuild, id: string, roleIds: string[] = []) {
  return {
    ...fakeMember({ id, roleIds, highestPosition: 10, displayName: id }),
    guild,
    user: { tag: `${id}#0001` },
  };
}

function targetMember(): TimeoutTargetMemberLike & {
  timeout: ReturnType<typeof vi.fn>;
} {
  return {
    ...fakeMember({
      id: TARGET_ID,
      highestPosition: 1,
      displayName: "Spammer",
    }),
    user: { tag: "spammer#0002" },
    communicationDisabledUntilTimestamp: null,
    timeout: vi.fn(async () => undefined),
  };
}

interface Setup {
  guild: FakeGuild;
  ctx: ToolExecutionContext;
  target: ReturnType<typeof targetMember>;
  gateway: ServerAdminDiscordGateway & {
    editMessage: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
  };
  service: ServerAdminService;
}

function setup(
  options: {
    serverAdmin?: ServerAdminCapabilityConfig;
    memberId?: string;
    roleIds?: string[];
    source?: ToolExecutionContext["source"];
    withMember?: boolean;
    me?: ReturnType<typeof botMember>;
  } = {},
): Setup {
  const {
    serverAdmin = ENABLED,
    memberId = MOD_ID,
    roleIds = [MOD_ROLE],
    source = "chat",
    withMember = true,
    me,
  } = options;
  const guild = makeGuild(me);
  const guildConfig = guildConfigWith(serverAdmin);
  const target = targetMember();
  const gateway = {
    fetchMember: vi.fn(async () => target),
    fetchBotMember: vi.fn(async () => guild.members.me),
    editMessage: vi.fn(async () => undefined),
    sendMessage: vi.fn(async () => undefined),
  };
  const service = new ServerAdminService({
    gateway,
    getGuildConfig: () => guildConfig,
    metrics: { emitActivity: vi.fn() },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  setServerAdminService(service);
  const ctx = {
    botId: "bot",
    guild,
    channel: { id: "channel-1" },
    author: { id: memberId, username: memberId, displayName: memberId },
    member: withMember ? requester(guild, memberId, roleIds) : null,
    guildConfig,
    source,
    pendingAdminActions: [] as PendingAdminAction[],
  } as unknown as ToolExecutionContext;
  return { guild, ctx, target, gateway, service };
}

let active: Setup | null = null;

function use(options?: Parameters<typeof setup>[0]): Setup {
  active = setup(options);
  return active;
}

afterEach(() => {
  active?.service.dispose();
  active = null;
  setServerAdminService(null);
});

describe("admin tool availability matrix", () => {
  const tools = {
    capabilities: discordGetMyCapabilitiesTool,
    auditLogs: discordGetAuditLogsTool,
    memberManage: discordAdminMemberManageTool,
  };

  async function availability(ctx: ToolExecutionContext) {
    return {
      capabilities: await tools.capabilities.isAvailable?.(ctx),
      auditLogs: await tools.auditLogs.isAvailable?.(ctx),
      memberManage: await tools.memberManage.isAvailable?.(ctx),
    };
  }

  it("hides every admin tool when server admin is disabled", async () => {
    const { ctx } = use({ serverAdmin: { ...ENABLED, enabled: false } });
    expect(await availability(ctx)).toEqual({
      capabilities: false,
      auditLogs: false,
      memberManage: false,
    });
  });

  it("hides every admin tool when guild config is missing", async () => {
    const { ctx } = use();
    expect(await availability({ ...ctx, guildConfig: undefined })).toEqual({
      capabilities: false,
      auditLogs: false,
      memberManage: false,
    });
  });

  it("hides every admin tool when the env kill switch is set", async () => {
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    try {
      const { ctx } = use();
      expect(await availability(ctx)).toEqual({
        capabilities: false,
        auditLogs: false,
        memberManage: false,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("shows only capabilities to an unauthorized caller", async () => {
    const { ctx } = use({ memberId: RANDO_ID, roleIds: [] });
    expect(await availability(ctx)).toEqual({
      capabilities: true,
      auditLogs: false,
      memberManage: false,
    });
  });

  it("treats an allowlisted id without a live member as unauthorized", async () => {
    const { ctx } = use({
      serverAdmin: { ...ENABLED, allowedUserIds: [MOD_ID] },
      withMember: false,
    });
    expect(await availability(ctx)).toEqual({
      capabilities: true,
      auditLogs: false,
      memberManage: false,
    });
  });

  it("hides operator tools for the voice source even for an authorized member", async () => {
    const { ctx } = use({ source: "voice" });
    expect(await availability(ctx)).toEqual({
      capabilities: true,
      auditLogs: false,
      memberManage: false,
    });
  });

  it("hides operator tools when the source is missing", async () => {
    const { ctx } = use();
    expect(await availability({ ...ctx, source: undefined })).toMatchObject({
      auditLogs: false,
      memberManage: false,
    });
  });

  it("shows every admin tool to an authorized chat operator", async () => {
    const { ctx } = use();
    expect(await availability(ctx)).toEqual({
      capabilities: true,
      auditLogs: true,
      memberManage: true,
    });
  });

  it("hides member manage when the memberModeration scope is off", async () => {
    const { ctx } = use({ serverAdmin: { ...ENABLED, scopes: {} } });
    expect(await availability(ctx)).toMatchObject({
      auditLogs: true,
      memberManage: false,
    });
  });

  it("hides member manage without a collector or service", async () => {
    const { ctx } = use();
    expect(
      await tools.memberManage.isAvailable?.({
        ...ctx,
        pendingAdminActions: undefined,
      }),
    ).toBe(false);
    setServerAdminService(null);
    expect(await tools.memberManage.isAvailable?.(ctx)).toBe(false);
  });

  it("hides audit logs when the bot lacks ViewAuditLog", async () => {
    const { ctx } = use({ me: botMember([]) });
    expect(await tools.auditLogs.isAvailable?.(ctx)).toBe(false);
  });

  it("hides audit logs without a configured audit channel", async () => {
    const { ctx } = use({
      serverAdmin: { ...ENABLED, auditLogChannelId: undefined },
    });
    expect(await tools.auditLogs.isAvailable?.(ctx)).toBe(false);
  });

  it("allows the guild owner by default", async () => {
    const { ctx } = use({ memberId: OWNER_ID, roleIds: [] });
    expect(await tools.memberManage.isAvailable?.(ctx)).toBe(true);
  });
});

describe("discord_get_my_capabilities", () => {
  it("returns the snapshot and authorization for an operator", async () => {
    const { ctx } = use();
    const result = await discordGetMyCapabilitiesTool.execute({}, ctx);
    expect(result).toMatchObject({
      guildId: GUILD_ID,
      enabledScopes: ["memberModeration"],
      requester: { id: MOD_ID, authorized: true },
      canStageAdminActions: true,
      bot: { highestRoleName: "Bot", highestRolePosition: 20 },
    });
  });

  it("reports an unauthorized requester", async () => {
    const { ctx } = use({ memberId: RANDO_ID, roleIds: [] });
    const result = await discordGetMyCapabilitiesTool.execute({}, ctx);
    expect(result).toMatchObject({
      requester: { id: RANDO_ID, authorized: false },
      canStageAdminActions: false,
    });
  });
});

describe("discord_get_audit_logs", () => {
  function auditEntry() {
    return {
      action: AuditLogEvent.WebhookCreate,
      executorId: MOD_ID,
      executor: { tag: "mod#0001" },
      targetId: "webhook-1",
      targetType: "Webhook",
      target: { token: "secret-webhook-token" },
      changes: [{ key: "token", new: "secret-webhook-token" }],
      reason: "setup https://discord.com/api/webhooks/123/secret-webhook-token",
      createdAt: new Date("2026-12-01T00:00:00Z"),
    };
  }

  it("passes filters, caps the limit, and returns compact entries without secrets", async () => {
    const { ctx, guild } = use();
    guild.fetchAuditLogs.mockResolvedValue({
      entries: { map: (fn: (e: unknown) => unknown) => [fn(auditEntry())] },
    });

    const result = await discordGetAuditLogsTool.execute(
      { type: "WebhookCreate", user_id: MOD_ID, limit: 500 },
      ctx,
    );

    expect(guild.fetchAuditLogs).toHaveBeenCalledWith({
      type: AuditLogEvent.WebhookCreate,
      user: MOD_ID,
      limit: 25,
    });
    expect(ctx.auditLogUserIds).toEqual(new Set([MOD_ID]));
    expect(result).toEqual({
      entries: [
        {
          action: "WebhookCreate",
          executorId: MOD_ID,
          executorTag: "mod#0001",
          targetId: "webhook-1",
          targetType: "Webhook",
          reason: "setup [webhook URL removed]",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("secret-webhook-token");
  });

  it("refuses to fetch audit logs from a different channel", async () => {
    const { ctx, guild } = use({
      serverAdmin: { ...ENABLED, auditLogChannelId: "audit-channel" },
    });
    expect(await discordGetAuditLogsTool.isAvailable?.(ctx)).toBe(false);
    expect(await discordGetAuditLogsTool.execute({}, ctx)).toHaveProperty(
      "error",
    );
    expect(guild.fetchAuditLogs).not.toHaveBeenCalled();
  });

  it("rejects unknown types and refuses unauthorized callers", async () => {
    const { ctx, guild } = use();
    expect(
      await discordGetAuditLogsTool.execute({ type: "Nope" }, ctx),
    ).toEqual({ error: 'Unsupported audit log type "Nope".' });

    const denied = await discordGetAuditLogsTool.execute(
      {},
      { ...ctx, source: "voice" },
    );
    expect(denied).toHaveProperty("error");
    expect(guild.fetchAuditLogs).not.toHaveBeenCalled();
  });
});

describe("discord_admin_member_manage", () => {
  it("stages a timeout, fills the collector, and never mutates Discord", async () => {
    const { ctx, target, gateway } = use();

    const result = await discordAdminMemberManageTool.execute(
      {
        action: "timeout",
        user_id: `<@${TARGET_ID}>`,
        duration_minutes: 10,
        reason: "spam",
      },
      ctx,
    );

    expect(result).toMatchObject({ status: "pending_confirmation" });
    expect(ctx.pendingAdminActions).toHaveLength(1);
    const staged = ctx.pendingAdminActions?.[0];
    expect(staged).toMatchObject({
      status: "pending",
      requestedByUserId: MOD_ID,
      source: "chat",
      kind: { type: "member.timeout", targetUserId: TARGET_ID },
    });
    if (result.status === "pending_confirmation") {
      expect(result.actionId).toBe(staged?.id);
    }
    expect(target.timeout).not.toHaveBeenCalled();
    expect(gateway.sendMessage).not.toHaveBeenCalled();
    expect(gateway.editMessage).not.toHaveBeenCalled();
  });

  it("stages a clear timeout with a null duration", async () => {
    const { ctx, target } = use();
    target.communicationDisabledUntilTimestamp = Date.now() + 60_000;
    const result = await discordAdminMemberManageTool.execute(
      { action: "clear_timeout", user_id: TARGET_ID },
      ctx,
    );
    expect(result).toMatchObject({ status: "pending_confirmation" });
    expect(ctx.pendingAdminActions?.[0]?.kind).toMatchObject({
      durationMs: null,
    });
    expect(target.timeout).not.toHaveBeenCalled();
  });

  it("returns a denial for an unauthorized caller even if execute is reached", async () => {
    const { ctx, gateway } = use({ memberId: RANDO_ID, roleIds: [] });
    const result = await discordAdminMemberManageTool.execute(
      { action: "timeout", user_id: TARGET_ID, duration_minutes: 5 },
      ctx,
    );
    expect(result).toMatchObject({ status: "denied", code: "not_authorized" });
    expect(ctx.pendingAdminActions).toHaveLength(0);
    expect(gateway.fetchMember).not.toHaveBeenCalled();
  });

  it("denies voice-sourced execution", async () => {
    const { ctx } = use({ source: "voice" });
    const result = await discordAdminMemberManageTool.execute(
      { action: "timeout", user_id: TARGET_ID, duration_minutes: 5 },
      ctx,
    );
    expect(result).toMatchObject({ status: "denied" });
    expect(ctx.pendingAdminActions).toHaveLength(0);
  });

  it("validates arguments before calling the service", async () => {
    const { ctx, gateway } = use();
    expect(
      await discordAdminMemberManageTool.execute(
        { action: "ban", user_id: TARGET_ID },
        ctx,
      ),
    ).toMatchObject({ code: "invalid_action" });
    expect(
      await discordAdminMemberManageTool.execute(
        { action: "timeout", user_id: "alice" },
        ctx,
      ),
    ).toMatchObject({ code: "invalid_user" });
    expect(
      await discordAdminMemberManageTool.execute(
        { action: "timeout", user_id: TARGET_ID },
        ctx,
      ),
    ).toMatchObject({ code: "invalid_duration" });
    expect(gateway.fetchMember).not.toHaveBeenCalled();
  });

  it("passes service denials through without staging", async () => {
    const { ctx } = use();
    const result = await discordAdminMemberManageTool.execute(
      { action: "clear_timeout", user_id: TARGET_ID },
      ctx,
    );
    expect(result).toMatchObject({
      status: "denied",
      code: "target_not_timed_out",
    });
    expect(ctx.pendingAdminActions).toHaveLength(0);
  });

  it("caps staged actions per turn", async () => {
    const { ctx } = use();
    for (let i = 0; i < MAX_PENDING_ADMIN_ACTIONS_PER_TURN; i += 1) {
      await discordAdminMemberManageTool.execute(
        { action: "timeout", user_id: TARGET_ID, duration_minutes: 5 },
        ctx,
      );
    }
    const result = await discordAdminMemberManageTool.execute(
      { action: "timeout", user_id: TARGET_ID, duration_minutes: 5 },
      ctx,
    );
    expect(result).toMatchObject({ status: "denied", code: "turn_limit" });
    expect(ctx.pendingAdminActions).toHaveLength(
      MAX_PENDING_ADMIN_ACTIONS_PER_TURN,
    );
  });
});

beforeEach(() => {
  vi.clearAllMocks();
});
