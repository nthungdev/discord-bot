import { describe, expect, it } from "vitest";
import type { AppConfigData } from "../../../config";
import type { BotGuildConfig } from "../../../config/types";
import { resolveServerAdminConfig } from "../../../config/types";
import {
  mapBotGuildConfigToDirectusPayload,
  mapDirectusRowToBotGuildConfig,
  mapDirectusToAppConfig,
  mapPartialBotGuildConfigToDirectusPayload,
} from "../config-mapper";
import type { DirectusGuildConfigRaw } from "../types";

const BASE_ROW: DirectusGuildConfigRaw = {
  id: "row-1",
  bot_id: "chatBot",
  guild_id: "guild-1",
} as DirectusGuildConfigRaw;

const FULL_GUILD: BotGuildConfig = {
  replyChannelIds: [],
  ignoredChannelIds: [],
  respondToMentions: true,
  serverAdmin: {
    enabled: true,
    allowedUserIds: ["u1", "u2"],
    allowedRoleIds: ["r1"],
    allowGuildOwner: false,
    allowDiscordAdministrators: true,
    protectedRoleIds: ["pr1"],
    protectedChannelIds: ["pc1"],
    auditLogChannelId: "audit-1",
    scopes: { memberModeration: true, destructiveActions: false },
    confirmation: {
      timeoutSeconds: 45,
      requireReason: true,
      requireModalForHighRisk: false,
      allowOtherAuthorizedModToConfirm: true,
    },
    limits: { maxTimeoutMinutes: 60, maxBulkDeleteCount: 20, maxPlanSteps: 4 },
  },
};

describe("Directus config mapper: serverAdmin", () => {
  it("flattens serverAdmin into server_admin_* columns", () => {
    const payload = mapBotGuildConfigToDirectusPayload(
      "chatBot",
      "guild-1",
      FULL_GUILD,
    );
    expect(payload).toMatchObject({
      server_admin_enabled: true,
      server_admin_allowed_user_ids: ["u1", "u2"],
      server_admin_allowed_role_ids: ["r1"],
      server_admin_allow_guild_owner: false,
      server_admin_allow_discord_admins: true,
      server_admin_protected_role_ids: ["pr1"],
      server_admin_protected_channel_ids: ["pc1"],
      server_admin_audit_channel_id: "audit-1",
      server_admin_scopes: {
        memberModeration: true,
        destructiveActions: false,
      },
      server_admin_confirmation: {
        timeoutSeconds: 45,
        requireReason: true,
        requireModalForHighRisk: false,
        allowOtherAuthorizedModToConfirm: true,
      },
      server_admin_limits: {
        maxTimeoutMinutes: 60,
        maxBulkDeleteCount: 20,
        maxPlanSteps: 4,
      },
    });
    expect(payload.server_admin_allowed_user_ids).not.toBe(
      FULL_GUILD.serverAdmin?.allowedUserIds,
    );
  });

  it("round-trips serverAdmin through a Directus row", () => {
    const payload = mapBotGuildConfigToDirectusPayload(
      "chatBot",
      "guild-1",
      FULL_GUILD,
    );
    const mapped = mapDirectusRowToBotGuildConfig({
      ...BASE_ROW,
      ...payload,
    } as DirectusGuildConfigRaw);
    expect(mapped.serverAdmin).toEqual(FULL_GUILD.serverAdmin);
  });

  it("leaves serverAdmin undefined for an empty row so resolved defaults fail closed", () => {
    const mapped = mapDirectusRowToBotGuildConfig(BASE_ROW);
    expect(mapped.serverAdmin).toBeUndefined();

    const resolved = resolveServerAdminConfig(mapped);
    expect(resolved.enabled).toBe(false);
    expect(resolved.allowGuildOwner).toBe(true);
    expect(resolved.allowDiscordAdministrators).toBe(false);
    expect(resolved.confirmation.timeoutSeconds).toBe(90);
    expect(resolved.confirmation.requireModalForHighRisk).toBe(true);
    expect(resolved.confirmation.allowOtherAuthorizedModToConfirm).toBe(false);
    expect(resolved.limits.maxBulkDeleteCount).toBe(50);
    expect(resolved.limits.maxPlanSteps).toBe(10);
    expect(Object.values(resolved.scopes).every((v) => v === false)).toBe(true);
  });

  it("treats null columns as unset", () => {
    const mapped = mapDirectusRowToBotGuildConfig({
      ...BASE_ROW,
      server_admin_enabled: null,
      server_admin_allowed_user_ids: null,
      server_admin_scopes: null,
      server_admin_confirmation: null,
      server_admin_limits: null,
      server_admin_audit_channel_id: null,
    });
    expect(mapped.serverAdmin).toBeUndefined();
  });

  it("drops malformed values instead of granting access", () => {
    const mapped = mapDirectusRowToBotGuildConfig({
      ...BASE_ROW,
      server_admin_enabled: "true",
      server_admin_allowed_user_ids: ["u1", 42, null],
      server_admin_allow_discord_admins: 1,
      server_admin_audit_channel_id: "",
      server_admin_scopes: {
        memberModeration: "yes",
        roleManagement: true,
        __proto__: { serverSettings: true },
        unknownScope: true,
      },
      server_admin_confirmation: { timeoutSeconds: -1, requireReason: "no" },
      server_admin_limits: [1, 2, 3],
    } as unknown as DirectusGuildConfigRaw);

    expect(mapped.serverAdmin).toEqual({
      allowedUserIds: ["u1"],
      scopes: { roleManagement: true },
    });
  });

  it("maps a partial serverAdmin without inventing defaults", () => {
    const payload = mapPartialBotGuildConfigToDirectusPayload({
      serverAdmin: { enabled: false },
    });
    expect(payload).toEqual({ server_admin_enabled: false });
  });

  it("merges a partial Directus row over fallback serverAdmin config", () => {
    const fallback: AppConfigData = {
      guildEmojis: {},
      guildMembers: {},
      bots: {
        chatBot: { guilds: { "guild-1": FULL_GUILD } },
        policeBot: { guilds: {} },
      },
      checkInLeaderboard: "",
      aiSafetySettings: { safetySettings: [] },
      aiProjectId: "p",
      aiModelId: "gemini-3.6-flash",
      aiMaxOutputTokens: 1,
      aiLocationId: "l",
      aiProvider: "google-genai",
      aiApiEndpoint: "e",
      aiMaxConversationHistory: 1,
      memoryStoreType: "local",
    };
    const result = mapDirectusToAppConfig(
      null,
      [
        {
          ...BASE_ROW,
          server_admin_enabled: false,
          server_admin_scopes: { roleManagement: true },
          server_admin_limits: { maxPlanSteps: 2 },
        },
      ],
      fallback,
    );
    const serverAdmin = result.bots.chatBot.guilds["guild-1"].serverAdmin;
    expect(serverAdmin?.enabled).toBe(false);
    expect(serverAdmin?.allowedUserIds).toEqual(["u1", "u2"]);
    expect(serverAdmin?.scopes).toEqual({
      memberModeration: true,
      destructiveActions: false,
      roleManagement: true,
    });
    expect(serverAdmin?.limits).toEqual({
      maxTimeoutMinutes: 60,
      maxBulkDeleteCount: 20,
      maxPlanSteps: 2,
    });
    expect(serverAdmin?.confirmation?.timeoutSeconds).toBe(45);
  });
});
