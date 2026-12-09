import { ButtonStyle, type ComponentType } from "discord.js";
import { describe, expect, it } from "vitest";
import {
  buildAuditLogEmbed,
  buildCancelCustomId,
  buildConfirmCustomId,
  buildHighRiskConfirmModal,
  buildModalCustomId,
  buildPendingCard,
  buildResolvedCard,
  isModalConfirmationValid,
  isServerAdminCustomId,
  parseServerAdminCustomId,
  SERVER_ADMIN_COLORS,
  SERVER_ADMIN_MODAL_INPUT_ID,
  type ServerAdminCardPayload,
} from "../card-builder";
import type { PendingAdminAction, ServerAdminRiskTier } from "../types";

const ACTION_ID = "Abc123_-xyz0987654321Q";
const CREATED_AT = 1_700_000_000_000;

function pendingAction(
  overrides: Partial<PendingAdminAction> = {},
): PendingAdminAction {
  return {
    id: ACTION_ID,
    guildId: "guild-1",
    channelId: "channel-1",
    requestedByUserId: "mod",
    requestedByTag: "mod#0001",
    source: "chat",
    kind: {
      type: "member.timeout",
      targetUserId: "spammer",
      durationMs: 600_000,
      reason: "flooding",
    },
    risk: "low",
    summary: "Timeout Spammer (spammer#0001) for 10 minutes",
    preview: [
      { label: "Member", after: "Spammer (spammer#0001)" },
      {
        label: "Timeout",
        before: "Not timed out",
        after: "Timed out for 10 minutes",
      },
    ],
    status: "pending",
    createdAt: CREATED_AT,
    expiresAt: CREATED_AT + 90_000,
    ...overrides,
  };
}

function embedOf(card: ServerAdminCardPayload) {
  return card.embeds[0].toJSON();
}

function buttonsOf(card: ServerAdminCardPayload) {
  return card.components[0].toJSON().components as Array<{
    type: ComponentType;
    custom_id: string;
    disabled?: boolean;
    style: ButtonStyle;
    label: string;
  }>;
}

function fieldValue(
  card: ServerAdminCardPayload,
  name: string,
): string | undefined {
  return embedOf(card).fields?.find((field) => field.name === name)?.value;
}

describe("server admin custom ids", () => {
  it("builds prefixed ids carrying only the action id", () => {
    expect(buildConfirmCustomId(ACTION_ID)).toBe(`sadm:confirm:${ACTION_ID}`);
    expect(buildCancelCustomId(ACTION_ID)).toBe(`sadm:cancel:${ACTION_ID}`);
    expect(buildModalCustomId(ACTION_ID)).toBe(`sadm:modal:${ACTION_ID}`);
  });

  it("refuses to build ids from text outside the id alphabet", () => {
    expect(() => buildConfirmCustomId("bad id with spaces")).toThrow();
    expect(() => buildConfirmCustomId("a:b:c:defgh")).toThrow();
  });

  it("parses well-formed ids", () => {
    expect(parseServerAdminCustomId(`sadm:confirm:${ACTION_ID}`)).toEqual({
      kind: "confirm",
      actionId: ACTION_ID,
    });
    expect(parseServerAdminCustomId(`sadm:modal:${ACTION_ID}`)).toEqual({
      kind: "modal",
      actionId: ACTION_ID,
    });
  });

  it.each([
    "",
    "sadm",
    "sadm:confirm",
    `sadm:confirm:${ACTION_ID}:extra`,
    `sadm:execute:${ACTION_ID}`,
    `role_btn:confirm:${ACTION_ID}`,
    "sadm:confirm:short",
    "sadm:confirm:has spaces in it",
    "sadm:confirm:<@123456789>",
    `sadm:confirm:${"a".repeat(65)}`,
  ])("rejects malformed id %j", (customId) => {
    expect(parseServerAdminCustomId(customId)).toBeNull();
  });

  it("detects the prefix", () => {
    expect(isServerAdminCustomId(`sadm:confirm:${ACTION_ID}`)).toBe(true);
    expect(isServerAdminCustomId("sadmin:confirm:x")).toBe(false);
    expect(isServerAdminCustomId("role_btn:a:b")).toBe(false);
  });
});

describe("buildPendingCard", () => {
  it.each<[ServerAdminRiskTier, number]>([
    ["low", SERVER_ADMIN_COLORS.low],
    ["medium", SERVER_ADMIN_COLORS.medium],
    ["high", SERVER_ADMIN_COLORS.high],
  ])("colors a %s risk card", (risk, color) => {
    const card = buildPendingCard(pendingAction({ risk }));
    expect(embedOf(card).color).toBe(color);
  });

  it("uses distinct blue, amber and red colors", () => {
    expect(
      new Set([
        SERVER_ADMIN_COLORS.low,
        SERVER_ADMIN_COLORS.medium,
        SERVER_ADMIN_COLORS.high,
      ]).size,
    ).toBe(3);
  });

  it("shows target, preview, reason, requester and relative expiry", () => {
    const card = buildPendingCard(pendingAction());
    const embed = embedOf(card);
    expect(embed.description).toContain("Timeout Spammer");
    expect(fieldValue(card, "Target")).toBe("<@spammer> (`spammer`)");
    expect(fieldValue(card, "Member")).toBe("Spammer (spammer#0001)");
    expect(fieldValue(card, "Timeout")).toBe(
      "Not timed out → Timed out for 10 minutes",
    );
    expect(fieldValue(card, "Reason")).toBe("flooding");
    expect(fieldValue(card, "Requested by")).toBe("<@mod> mod#0001 (`mod`)");
    expect(fieldValue(card, "Expires")).toBe(
      `<t:${Math.floor((CREATED_AT + 90_000) / 1000)}:R>`,
    );
  });

  it("falls back to a placeholder when no reason is given", () => {
    const action = pendingAction();
    const card = buildPendingCard({
      ...action,
      kind: { ...action.kind, reason: null },
    });
    expect(fieldValue(card, "Reason")).toBe("No reason given");
  });

  it("renders enabled Confirm and Cancel buttons with fixed custom ids", () => {
    const buttons = buttonsOf(buildPendingCard(pendingAction()));
    expect(buttons.map((b) => b.label)).toEqual(["Confirm", "Cancel"]);
    expect(buttons.map((b) => b.custom_id)).toEqual([
      `sadm:confirm:${ACTION_ID}`,
      `sadm:cancel:${ACTION_ID}`,
    ]);
    expect(buttons.every((b) => !b.disabled)).toBe(true);
  });

  it("uses a danger Confirm button for high risk", () => {
    const [confirm] = buttonsOf(
      buildPendingCard(pendingAction({ risk: "high" })),
    );
    expect(confirm.style).toBe(ButtonStyle.Danger);
  });

  it("truncates long user-supplied text to Discord limits", () => {
    const action = pendingAction();
    const card = buildPendingCard({
      ...action,
      kind: { ...action.kind, reason: "x".repeat(5000) },
    });
    expect(fieldValue(card, "Reason")?.length).toBe(1024);
  });
});

describe("buildResolvedCard", () => {
  it("renders executed in green with disabled buttons", () => {
    const card = buildResolvedCard(
      pendingAction({
        status: "executed",
        resolvedByUserId: "mod",
        resolvedAt: CREATED_AT + 5000,
        resultMessage: "Timed out spammer#0001 for 10 minutes.",
      }),
    );
    expect(embedOf(card).color).toBe(SERVER_ADMIN_COLORS.executed);
    expect(embedOf(card).title).toBe("Admin action executed");
    expect(fieldValue(card, "Outcome")).toContain("Executed by <@mod>");
    expect(buttonsOf(card).every((b) => b.disabled)).toBe(true);
  });

  it("renders failed in red with the Discord error code", () => {
    const card = buildResolvedCard(
      pendingAction({
        status: "failed",
        resolvedAt: CREATED_AT + 5000,
        resultMessage:
          "Discord error 50013: The bot is missing permissions for this action.",
      }),
    );
    expect(embedOf(card).color).toBe(SERVER_ADMIN_COLORS.failed);
    expect(fieldValue(card, "Outcome")).toContain("Discord error 50013");
    expect(buttonsOf(card).every((b) => b.disabled)).toBe(true);
  });

  it.each(["cancelled", "expired"] as const)(
    "renders %s with disabled buttons",
    (status) => {
      const card = buildResolvedCard(
        pendingAction({ status, resolvedAt: CREATED_AT + 90_000 }),
      );
      expect(embedOf(card).color).toBe(SERVER_ADMIN_COLORS[status]);
      expect(embedOf(card).title?.toLowerCase()).toContain(status);
      expect(buttonsOf(card).every((b) => b.disabled)).toBe(true);
      expect(fieldValue(card, "Expires")).toBeUndefined();
    },
  );
});

describe("buildAuditLogEmbed", () => {
  it("includes source, outcome and action id", () => {
    const embed = buildAuditLogEmbed(
      pendingAction({
        status: "executed",
        resolvedByUserId: "mod",
        resolvedAt: CREATED_AT,
      }),
    ).toJSON();
    expect(embed.color).toBe(SERVER_ADMIN_COLORS.executed);
    expect(embed.fields?.find((f) => f.name === "Source")?.value).toBe("chat");
    expect(embed.footer?.text).toContain(ACTION_ID);
  });
});

function firstModalInput(modal: { components: unknown[] }): unknown {
  const row = modal.components[0] as { components: unknown[] };
  return row.components[0];
}

describe("high-risk confirmation modal", () => {
  it("asks for CONFIRM by default", () => {
    const modal = buildHighRiskConfirmModal(
      pendingAction({ risk: "high" }),
    ).toJSON();
    expect(modal.custom_id).toBe(`sadm:modal:${ACTION_ID}`);
    expect(modal.title.length).toBeLessThanOrEqual(45);
    const input = firstModalInput(modal) as {
      custom_id: string;
      label: string;
    };
    expect(input.custom_id).toBe(SERVER_ADMIN_MODAL_INPUT_ID);
    expect(input.label).toBe("Type CONFIRM to proceed");
  });

  it("can ask for the target name instead", () => {
    const modal = buildHighRiskConfirmModal(pendingAction({ risk: "high" }), {
      expectedText: "Spammer",
    }).toJSON();
    const input = firstModalInput(modal) as { label: string };
    expect(input.label).toBe("Type Spammer to proceed");
  });

  it("validates typed text exactly, ignoring surrounding whitespace", () => {
    expect(isModalConfirmationValid("CONFIRM")).toBe(true);
    expect(isModalConfirmationValid("  CONFIRM ")).toBe(true);
    expect(isModalConfirmationValid("confirm")).toBe(false);
    expect(isModalConfirmationValid("")).toBe(false);
    expect(isModalConfirmationValid("Spammer", "Spammer")).toBe(true);
  });
});
