import { describe, expect, it } from "vitest";
import { InventoryLockService } from "../services/inventory-lock";
import { InMemoryRedisLockClient } from "../services/redis";

describe("InventoryLockService (Atomic SETNX Lock & FIFO Waitlist)", () => {
  it("prevents overselling: strictly 1 of 50 concurrent buyers acquires the lock", async () => {
    const redis = new InMemoryRedisLockClient();
    const lockService = new InventoryLockService(redis);
    const itemId = "item-thrift-jacket-101";

    const attempts = Array.from({ length: 50 }, (_, idx) =>
      lockService.acquireLock(itemId, `order-${idx + 1}`, 300),
    );

    const results = await Promise.all(attempts);
    const winners = results.filter(Boolean);
    const losers = results.filter((r) => !r);

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(49);
    expect(await lockService.getLockOwner(itemId)).toBe("order-1");
  });

  it("enforces owner-checked lock release so a stale job cannot delete a newer buyer lock", async () => {
    const redis = new InMemoryRedisLockClient();
    const lockService = new InventoryLockService(redis);
    const itemId = "item-102";

    expect(await lockService.acquireLock(itemId, "order-A", 300)).toBe(true);

    expect(await lockService.releaseLock(itemId, "order-STALE")).toBe(false);
    expect(await lockService.getLockOwner(itemId)).toBe("order-A");

    expect(await lockService.releaseLock(itemId, "order-A")).toBe(true);
    expect(await lockService.getLockOwner(itemId)).toBeNull();
    expect(await lockService.acquireLock(itemId, "order-B", 300)).toBe(true);
  });

  it("allows lock re-acquisition once TTL expires", async () => {
    let fakeNow = 1_700_000_000_000;
    const redis = new InMemoryRedisLockClient(() => fakeNow);
    const lockService = new InventoryLockService(redis);
    const itemId = "item-103";

    expect(await lockService.acquireLock(itemId, "order-1", 300)).toBe(true);
    expect(await lockService.acquireLock(itemId, "order-2", 300)).toBe(false);

    fakeNow += 301_000;

    expect(await lockService.acquireLock(itemId, "order-2", 300)).toBe(true);
    expect(await lockService.getLockOwner(itemId)).toBe("order-2");
  });

  it("maintains strict FIFO ordering on the item waitlist (LPUSH / RPOP)", async () => {
    const redis = new InMemoryRedisLockClient();
    const lockService = new InventoryLockService(redis);
    const itemId = "item-104";

    const pos1 = await lockService.enqueueWaitlist(itemId, {
      igScopedId: "ig_buyer_1",
      commentId: "c_1",
      username: "ananya",
    });
    const pos2 = await lockService.enqueueWaitlist(itemId, {
      igScopedId: "ig_buyer_2",
      commentId: "c_2",
      username: "rohan",
    });
    const pos3 = await lockService.enqueueWaitlist(itemId, {
      igScopedId: "ig_buyer_3",
      commentId: "c_3",
      username: "meera",
    });

    expect([pos1, pos2, pos3]).toEqual([1, 2, 3]);
    expect(await lockService.getWaitlistLength(itemId)).toBe(3);

    const first = await lockService.popNextWaitlisted(itemId);
    const second = await lockService.popNextWaitlisted(itemId);
    const third = await lockService.popNextWaitlisted(itemId);
    const empty = await lockService.popNextWaitlisted(itemId);

    expect(first?.username).toBe("ananya");
    expect(second?.username).toBe("rohan");
    expect(third?.username).toBe("meera");
    expect(empty).toBeNull();
  });
});