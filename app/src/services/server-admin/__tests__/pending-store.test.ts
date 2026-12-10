import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_EXECUTING_TIMEOUT_MS,
  DEFAULT_TERMINAL_RETENTION_MS,
  generatePendingActionId,
  PendingAdminActionStore,
} from "../pending-store";
import type { NewPendingAdminAction, PendingAdminAction } from "../types";

const TTL_SECONDS = 90;
const TTL_MS = TTL_SECONDS * 1000;

function newAction(
  overrides: Partial<NewPendingAdminAction> = {},
): NewPendingAdminAction {
  return {
    guildId: "guild-1",
    channelId: "channel-1",
    requestedByUserId: "mod",
    source: "chat",
    kind: {
      type: "member.timeout",
      targetUserId: "spammer",
      durationMs: 600_000,
      reason: "flooding",
    },
    risk: "low",
    summary: "Timeout @spammer for 10 minutes",
    preview: [{ label: "Timeout", before: "none", after: "10 minutes" }],
    ...overrides,
  };
}

function createStore(onExpired?: (action: PendingAdminAction) => void): {
  store: PendingAdminActionStore;
  clock: { now: number };
} {
  const clock = { now: 1_000_000 };
  const store = new PendingAdminActionStore({
    now: () => clock.now,
    sweepIntervalMs: 0,
    onExpired,
  });
  return { store, clock };
}

describe("PendingAdminActionStore", () => {
  const stores: PendingAdminActionStore[] = [];

  function track(
    created: ReturnType<typeof createStore>,
  ): ReturnType<typeof createStore> {
    stores.push(created.store);
    return created;
  }

  afterEach(() => {
    for (const store of stores.splice(0)) {
      store.dispose();
    }
    vi.useRealTimers();
  });

  it("creates pending actions with random ids and TTL-based expiry", () => {
    const { store, clock } = track(createStore());
    const a = store.create(newAction(), TTL_SECONDS);
    const b = store.create(newAction(), TTL_SECONDS);

    expect(a.id).not.toBe(b.id);
    expect(a.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(a.status).toBe("pending");
    expect(a.createdAt).toBe(clock.now);
    expect(a.expiresAt).toBe(clock.now + TTL_MS);
  });

  it("returns frozen copies that cannot change stored state", () => {
    const { store } = track(createStore());
    const created = store.create(newAction(), TTL_SECONDS);
    expect(Object.isFrozen(created)).toBe(true);
    (created.kind as { targetUserId: string }).targetUserId = "victim";
    expect(store.get(created.id)?.kind.targetUserId).toBe("spammer");
  });

  it("executes at most once when acquired twice", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);

    const first = store.acquire(id, "mod");
    const second = store.acquire(id, "mod");

    expect(first).toMatchObject({ ok: true });
    expect(first.ok && first.action.status).toBe("executing");
    expect(first.ok && first.action.resolvedByUserId).toBe("mod");
    expect(second).toMatchObject({ ok: false, code: "already_taken" });
  });

  it("rejects acquiring after the action finished executing", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.acquire(id);
    store.markResult(id, { status: "executed", message: "Done" });
    expect(store.acquire(id)).toMatchObject({
      ok: false,
      code: "already_taken",
    });
  });

  it("rejects unknown ids", () => {
    const { store } = track(createStore());
    expect(store.acquire("missing")).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(store.cancel("missing").ok).toBe(false);
    expect(store.markResult("missing", { status: "failed" }).ok).toBe(false);
    expect(store.get("missing")).toBeUndefined();
  });

  it("rejects acquiring once the TTL passes, at the exact deadline", () => {
    const expired: PendingAdminAction[] = [];
    const { store, clock } = track(createStore((a) => expired.push(a)));
    const { id } = store.create(newAction(), TTL_SECONDS);

    clock.now += TTL_MS - 1;
    expect(store.get(id)?.status).toBe("pending");

    clock.now += 1;
    expect(store.acquire(id)).toMatchObject({ ok: false, code: "expired" });
    expect(store.get(id)?.status).toBe("expired");
    expect(expired).toHaveLength(1);
  });

  it("cancels pending actions and then rejects acquire", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);

    const cancelled = store.cancel(id, "mod");
    expect(cancelled.ok && cancelled.action.status).toBe("cancelled");
    expect(store.acquire(id)).toMatchObject({ ok: false, code: "cancelled" });
    expect(store.cancel(id)).toMatchObject({ ok: false, code: "cancelled" });
  });

  it("refuses to cancel an action that is already executing", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.acquire(id);
    expect(store.cancel(id)).toMatchObject({
      ok: false,
      code: "already_taken",
    });
  });

  it("refuses to cancel an expired action", () => {
    const { store, clock } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    clock.now += TTL_MS;
    expect(store.cancel(id)).toMatchObject({ ok: false, code: "expired" });
  });

  it("records results only for executing actions", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);

    expect(store.markResult(id, { status: "executed" })).toMatchObject({
      ok: false,
      code: "not_executing",
    });

    store.acquire(id);
    const failed = store.markResult(id, {
      status: "failed",
      message: "Missing Permissions",
    });
    expect(failed.ok && failed.action.status).toBe("failed");
    expect(failed.ok && failed.action.resultMessage).toBe(
      "Missing Permissions",
    );
    expect(store.markResult(id, { status: "executed" }).ok).toBe(false);
  });

  it("attaches the confirmation card message id", () => {
    const { store } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.attachCardMessage(id, "msg-1");
    expect(store.get(id)?.cardMessageId).toBe("msg-1");
  });

  it("sweep expires overdue pending actions once and keeps others", () => {
    const expired: PendingAdminAction[] = [];
    const { store, clock } = track(createStore((a) => expired.push(a)));
    const old = store.create(newAction(), TTL_SECONDS);
    clock.now += 60_000;
    const fresh = store.create(newAction(), TTL_SECONDS);

    clock.now += 30_000;
    expect(store.sweep()).toBe(1);
    expect(store.get(old.id)?.status).toBe("expired");
    expect(store.get(fresh.id)?.status).toBe("pending");
    expect(store.sweep()).toBe(0);
    expect(expired.map((a) => a.id)).toEqual([old.id]);
  });

  it("sweep deletes finished actions after the retention window", () => {
    const { store, clock } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.cancel(id);

    clock.now += DEFAULT_TERMINAL_RETENTION_MS - 1;
    store.sweep();
    expect(store.get(id)).toBeDefined();

    clock.now += 1;
    store.sweep();
    expect(store.get(id)).toBeUndefined();
    expect(store.size).toBe(0);
  });

  it("fails stuck executing actions instead of leaving them indefinitely", () => {
    const { store, clock } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.acquire(id);
    clock.now += DEFAULT_TERMINAL_RETENTION_MS * 2;
    store.sweep();
    expect(store.get(id)?.status).toBe("failed");
  });

  it("moves a stuck executing action to failed after the deadline", () => {
    const { store, clock } = track(createStore());
    const { id } = store.create(newAction(), TTL_SECONDS);
    store.acquire(id);
    clock.now += DEFAULT_EXECUTING_TIMEOUT_MS - 1;
    store.sweep();
    expect(store.get(id)?.status).toBe("executing");
    clock.now += 1;
    store.sweep();
    expect(store.get(id)?.status).toBe("failed");
    expect(store.get(id)?.resultMessage).toBe(
      "Admin action execution timed out.",
    );
  });

  it("runs the periodic sweep on a timer and dispose clears it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const store = new PendingAdminActionStore({ sweepIntervalMs: 1000 });
    stores.push(store);
    const sweepSpy = vi.spyOn(store, "sweep");

    vi.advanceTimersByTime(3000);
    expect(sweepSpy).toHaveBeenCalledTimes(3);

    store.dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(3000);
    expect(sweepSpy).toHaveBeenCalledTimes(3);
  });

  it("regenerates an id on collision", () => {
    const ids = ["dup", "dup", "unique"];
    const store = new PendingAdminActionStore({
      sweepIntervalMs: 0,
      generateId: () => ids.shift() ?? "fallback",
    });
    stores.push(store);
    const first = store.create(newAction(), TTL_SECONDS);
    const second = store.create(newAction(), TTL_SECONDS);
    expect(first.id).toBe("dup");
    expect(second.id).toBe("unique");
  });
});

describe("generatePendingActionId", () => {
  it("produces distinct URL-safe ids", () => {
    const ids = new Set(
      Array.from({ length: 200 }, () => generatePendingActionId()),
    );
    expect(ids.size).toBe(200);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });
});
