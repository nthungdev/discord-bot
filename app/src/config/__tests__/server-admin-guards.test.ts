import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotGuildConfig, ServerAdminCapabilityConfig } from "../types";
import {
  isServerAdminEnabled,
  isServerAdminScopeEnabled,
  resolveServerAdminConfig,
  SERVER_ADMIN_SCOPE_NAMES,
} from "../types";

function guildWith(serverAdmin?: ServerAdminCapabilityConfig): BotGuildConfig {
  return {
    replyChannelIds: [],
    ignoredChannelIds: [],
    respondToMentions: false,
    serverAdmin,
  };
}

describe("isServerAdminScopeEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when guild config is undefined", () => {
    expect(isServerAdminEnabled(undefined)).toBe(false);
    for (const scope of SERVER_ADMIN_SCOPE_NAMES) {
      expect(isServerAdminScopeEnabled(undefined, scope)).toBe(false);
    }
  });

  it("fails closed when serverAdmin is missing or enabled is not exactly true", () => {
    expect(isServerAdminScopeEnabled(guildWith(), "memberModeration")).toBe(
      false,
    );
    expect(
      isServerAdminScopeEnabled(
        guildWith({ scopes: { memberModeration: true } }),
        "memberModeration",
      ),
    ).toBe(false);
    expect(
      isServerAdminScopeEnabled(
        guildWith({
          enabled: "true" as unknown as boolean,
          scopes: { memberModeration: true },
        }),
        "memberModeration",
      ),
    ).toBe(false);
  });

  it("fails closed when the scope is unset or not exactly true", () => {
    const config = guildWith({
      enabled: true,
      scopes: { voiceModeration: 1 as unknown as boolean },
    });
    expect(isServerAdminEnabled(config)).toBe(true);
    expect(isServerAdminScopeEnabled(config, "memberModeration")).toBe(false);
    expect(isServerAdminScopeEnabled(config, "voiceModeration")).toBe(false);
  });

  it("enables only the scopes that are explicitly true", () => {
    const config = guildWith({
      enabled: true,
      scopes: { memberModeration: true },
    });
    expect(isServerAdminScopeEnabled(config, "memberModeration")).toBe(true);
    expect(isServerAdminScopeEnabled(config, "channelManagement")).toBe(false);
    expect(isServerAdminScopeEnabled(config, "serverSettings")).toBe(false);
  });

  it("requires destructiveActions for destructive operations", () => {
    const withoutDestructive = guildWith({
      enabled: true,
      scopes: { channelManagement: true },
    });
    expect(
      isServerAdminScopeEnabled(withoutDestructive, "channelManagement", {
        destructive: true,
      }),
    ).toBe(false);

    const withDestructive = guildWith({
      enabled: true,
      scopes: { channelManagement: true, destructiveActions: true },
    });
    expect(
      isServerAdminScopeEnabled(withDestructive, "channelManagement", {
        destructive: true,
      }),
    ).toBe(true);
  });

  it("does not let destructiveActions alone enable a domain scope", () => {
    const config = guildWith({
      enabled: true,
      scopes: { destructiveActions: true },
    });
    expect(
      isServerAdminScopeEnabled(config, "channelManagement", {
        destructive: true,
      }),
    ).toBe(false);
  });

  it("honors the ENABLE_SERVER_ADMIN_CAPABILITY=false kill switch", () => {
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    const config = guildWith({
      enabled: true,
      scopes: { memberModeration: true },
    });
    expect(isServerAdminEnabled(config)).toBe(false);
    expect(isServerAdminScopeEnabled(config, "memberModeration")).toBe(false);
  });

  it("stays enabled when the env var is unset or any other value", () => {
    const config = guildWith({
      enabled: true,
      scopes: { memberModeration: true },
    });
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "true");
    expect(isServerAdminScopeEnabled(config, "memberModeration")).toBe(true);
  });
});

describe("resolveServerAdminConfig", () => {
  it("applies owner-decided defaults when serverAdmin is absent", () => {
    const resolved = resolveServerAdminConfig(undefined);
    expect(resolved).toEqual({
      enabled: false,
      allowedUserIds: [],
      allowedRoleIds: [],
      allowGuildOwner: true,
      allowDiscordAdministrators: false,
      protectedRoleIds: [],
      protectedChannelIds: [],
      auditLogChannelId: null,
      scopes: {
        memberModeration: false,
        voiceModeration: false,
        messageModeration: false,
        roleManagement: false,
        channelManagement: false,
        serverSettings: false,
        automodAndEvents: false,
        destructiveActions: false,
      },
      confirmation: {
        timeoutSeconds: 90,
        requireReason: false,
        requireModalForHighRisk: true,
        allowOtherAuthorizedModToConfirm: false,
      },
      limits: {
        maxTimeoutMinutes: 40320,
        maxBulkDeleteCount: 50,
        maxPlanSteps: 10,
      },
    });
  });

  it("keeps explicit overrides", () => {
    const resolved = resolveServerAdminConfig(
      guildWith({
        enabled: true,
        allowedUserIds: ["u1"],
        allowedRoleIds: ["r1"],
        allowGuildOwner: false,
        allowDiscordAdministrators: true,
        protectedRoleIds: ["pr"],
        protectedChannelIds: ["pc"],
        auditLogChannelId: "audit",
        scopes: { memberModeration: true },
        confirmation: {
          timeoutSeconds: 30,
          requireReason: true,
          requireModalForHighRisk: false,
          allowOtherAuthorizedModToConfirm: true,
        },
        limits: {
          maxTimeoutMinutes: 60,
          maxBulkDeleteCount: 5,
          maxPlanSteps: 3,
        },
      }),
    );
    expect(resolved.enabled).toBe(true);
    expect(resolved.allowedUserIds).toEqual(["u1"]);
    expect(resolved.allowedRoleIds).toEqual(["r1"]);
    expect(resolved.allowGuildOwner).toBe(false);
    expect(resolved.allowDiscordAdministrators).toBe(true);
    expect(resolved.protectedRoleIds).toEqual(["pr"]);
    expect(resolved.protectedChannelIds).toEqual(["pc"]);
    expect(resolved.auditLogChannelId).toBe("audit");
    expect(resolved.scopes.memberModeration).toBe(true);
    expect(resolved.scopes.roleManagement).toBe(false);
    expect(resolved.confirmation).toEqual({
      timeoutSeconds: 30,
      requireReason: true,
      requireModalForHighRisk: false,
      allowOtherAuthorizedModToConfirm: true,
    });
    expect(resolved.limits).toEqual({
      maxTimeoutMinutes: 60,
      maxBulkDeleteCount: 5,
      maxPlanSteps: 3,
    });
  });

  it("falls back to defaults for invalid numbers and caps timeouts at 28 days", () => {
    const resolved = resolveServerAdminConfig(
      guildWith({
        confirmation: { timeoutSeconds: -5 },
        limits: {
          maxTimeoutMinutes: 999_999,
          maxBulkDeleteCount: 0,
          maxPlanSteps: Number.NaN,
        },
      }),
    );
    expect(resolved.confirmation.timeoutSeconds).toBe(90);
    expect(resolved.limits.maxTimeoutMinutes).toBe(40320);
    expect(resolved.limits.maxBulkDeleteCount).toBe(50);
    expect(resolved.limits.maxPlanSteps).toBe(10);
  });

  it("reports enabled false while the env kill switch is active", () => {
    vi.stubEnv("ENABLE_SERVER_ADMIN_CAPABILITY", "false");
    const resolved = resolveServerAdminConfig(guildWith({ enabled: true }));
    expect(resolved.enabled).toBe(false);
    vi.unstubAllEnvs();
  });

  it("does not share array references with the source config", () => {
    const source = guildWith({ allowedUserIds: ["u1"] });
    const resolved = resolveServerAdminConfig(source);
    expect(resolved.allowedUserIds).not.toBe(
      source.serverAdmin?.allowedUserIds,
    );
  });
});
