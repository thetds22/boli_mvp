import {
  LOCK_EXPIRY_DELAY_MS,
  type OrderExpiryJobData,
  type OrderStatus,
} from "@boli/shared";
import { describe, expect, it, vi } from "vitest";
import {
  IgPrivateReplyError,
  type SendPrivateReplyInput,
} from "../services/ig-private-reply";
import { InventoryLockService } from "../services/inventory-lock";
import {
  type ActiveSessionContext,
  type CreateLockedOrderInput,
  type ItemWithSellerContext,
  OrderCoordinator,
  type OrderRepository,
  type OrderSnapshot,
} from "../services/order-coordinator";
import { InMemoryRedisLockClient } from "../services/redis";

const SELLER_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";

class InMemoryOrderRepository implements OrderRepository {
  public readonly orders = new Map<string, OrderSnapshot>();
  private readonly buyers = new Map<string, { id: string }>();
  public stockAvailable = 1;

  async findLiveSessionByIgUserId(
    igUserId: string,
  ): Promise<ActiveSessionContext | null> {
    if (igUserId !== "ig_seller_1") {
      return null;
    }

    return {
      seller: {
        id: SELLER_ID,
        igUserId: "ig_seller_1",
        igAccessTokenEnc: "test_ig_access_token",
      },
      session: {
        id: SESSION_ID,
        activeItemId: ITEM_ID,
      },
      items: [
        {
          id: ITEM_ID,
          code: "101",
          title: "Banarasi Silk Dupatta",
          pricePaise: 149900,
          stockAvailable: this.stockAvailable,
        },
      ],
    };
  }

  async findItemContextById(
    itemId: string,
  ): Promise<ItemWithSellerContext | null> {
    if (itemId !== ITEM_ID) {
      return null;
    }

    return {
      seller: {
        id: SELLER_ID,
        igUserId: "ig_seller_1",
        igAccessTokenEnc: "test_ig_access_token",
      },
      session: {
        id: SESSION_ID,
        status: "LIVE",
      },
      item: {
        id: ITEM_ID,
        code: "101",
        title: "Banarasi Silk Dupatta",
        pricePaise: 149900,
        stockAvailable: this.stockAvailable,
      },
    };
  }

  async upsertBuyerByIgScopedId(
    igScopedId: string,
    _username: string,
  ): Promise<{ id: string }> {
    const existing = this.buyers.get(igScopedId);
    if (existing) {
      return existing;
    }
    const created = { id: `buyer-${this.buyers.size + 1}` };
    this.buyers.set(igScopedId, created);
    return created;
  }

  async createLockedOrder(
    input: CreateLockedOrderInput,
  ): Promise<OrderSnapshot> {
    const snapshot: OrderSnapshot = {
      id: input.id,
      referenceId: input.referenceId,
      sellerId: input.sellerId,
      itemId: input.itemId,
      buyerId: input.buyerId,
      amountPaise: input.amountPaise,
      status: "LOCKED",
    };
    this.orders.set(snapshot.id, snapshot);
    return snapshot;
  }

  async findOrderById(orderId: string): Promise<OrderSnapshot | null> {
    return this.orders.get(orderId) ?? null;
  }

  async markOrderExpiredIfLocked(orderId: string): Promise<boolean> {
    const existing = this.orders.get(orderId);
    if (!existing || existing.status !== "LOCKED") {
      return false;
    }
    this.orders.set(orderId, { ...existing, status: "EXPIRED" });
    return true;
  }

  setOrderStatus(orderId: string, status: OrderStatus): void {
    const existing = this.orders.get(orderId);
    if (existing) {
      this.orders.set(orderId, { ...existing, status });
    }
  }
}

describe("OrderCoordinator (Lock, Waitlist & 300_000ms Expiry Auto-Cascade)", () => {
  it("locks for Buyer 1, waitlists Buyers 2 & 3 in FIFO order, and auto-cascades on expiry", async () => {
    const repo = new InMemoryOrderRepository();
    const lockService = new InventoryLockService(new InMemoryRedisLockClient());
    const scheduledExpiries: Array<{ data: OrderExpiryJobData; delayMs: number }> = [];
    const sentReplies: SendPrivateReplyInput[] = [];

    const coordinator = new OrderCoordinator({
      repo,
      lockService,
      igPrivateReply: {
        sendPrivateReply: vi.fn(async (input: SendPrivateReplyInput) => {
          sentReplies.push(input);
          return { messageId: `msg_${sentReplies.length}` };
        }),
      },
      scheduleOrderExpiry: vi.fn(async (data, delayMs) => {
        scheduledExpiries.push({ data, delayMs });
      }),
      whatsappCheckoutNumber: "+919876543210",
    });

    const res1 = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:c1",
      igUserId: "ig_seller_1",
      commentId: "c1",
      igScopedId: "ig_buyer_1",
      username: "priya",
      text: "BOOK 101",
      receivedAtMs: Date.now(),
    });

    expect(res1.outcome).toBe("LOCKED");
    if (res1.outcome !== "LOCKED") {
      throw new Error("Expected LOCKED outcome");
    }

    expect(scheduledExpiries).toHaveLength(1);
    expect(scheduledExpiries[0]?.delayMs).toBe(LOCK_EXPIRY_DELAY_MS);
    expect(scheduledExpiries[0]?.data.orderId).toBe(res1.orderId);
    expect(sentReplies[0]?.commentId).toBe("c1");
    expect(sentReplies[0]?.messageText).toContain("wa.me/919876543210");

    const res2 = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:c2",
      igUserId: "ig_seller_1",
      commentId: "c2",
      igScopedId: "ig_buyer_2",
      username: "neha",
      text: "MINE",
      receivedAtMs: Date.now(),
    });
    expect(res2).toEqual({ outcome: "WAITLISTED", itemId: ITEM_ID, position: 1 });
    expect(sentReplies[1]?.messageText).toContain("#1 on the waitlist");

    const res3 = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:c3",
      igUserId: "ig_seller_1",
      commentId: "c3",
      igScopedId: "ig_buyer_3",
      username: "kavya",
      text: "#101",
      receivedAtMs: Date.now(),
    });
    expect(res3).toEqual({ outcome: "WAITLISTED", itemId: ITEM_ID, position: 2 });

    const expiryRes = await coordinator.handleOrderExpiry({
      orderId: res1.orderId,
      itemId: ITEM_ID,
      sellerId: SELLER_ID,
      sessionId: SESSION_ID,
    });

    expect(expiryRes.outcome).toBe("CASCADED");
    if (expiryRes.outcome !== "CASCADED") {
      throw new Error("Expected CASCADED outcome");
    }

    expect((await repo.findOrderById(res1.orderId))?.status).toBe("EXPIRED");
    expect((await repo.findOrderById(expiryRes.newOrderId))?.status).toBe("LOCKED");
    expect(expiryRes.nextBuyerIgScopedId).toBe("ig_buyer_2");
    expect(await lockService.getLockOwner(ITEM_ID)).toBe(expiryRes.newOrderId);

    expect(scheduledExpiries).toHaveLength(2);
    expect(scheduledExpiries[1]?.data.orderId).toBe(expiryRes.newOrderId);
    expect(scheduledExpiries[1]?.delayMs).toBe(LOCK_EXPIRY_DELAY_MS);

    const cascadeReply = sentReplies[sentReplies.length - 1];
    expect(cascadeReply?.commentId).toBe("c2");
    expect(cascadeReply?.messageText).toContain(expiryRes.newReferenceId);

    expect(await lockService.getWaitlistLength(ITEM_ID)).toBe(1);
  });

  it("does NOT expire or cascade if the order was already marked PAID", async () => {
    const repo = new InMemoryOrderRepository();
    const lockService = new InventoryLockService(new InMemoryRedisLockClient());

    const coordinator = new OrderCoordinator({
      repo,
      lockService,
      igPrivateReply: {
        sendPrivateReply: vi.fn(async () => ({ messageId: "m1" })),
      },
      scheduleOrderExpiry: vi.fn(async () => undefined),
      whatsappCheckoutNumber: "+919876543210",
    });

    const res1 = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:c1",
      igUserId: "ig_seller_1",
      commentId: "c1",
      igScopedId: "ig_buyer_1",
      username: "priya",
      text: "BOOK 101",
      receivedAtMs: Date.now(),
    });
    if (res1.outcome !== "LOCKED") {
      throw new Error("Expected LOCKED");
    }

    await lockService.enqueueWaitlist(ITEM_ID, {
      igScopedId: "ig_buyer_2",
      commentId: "c2",
      username: "neha",
    });

    repo.setOrderStatus(res1.orderId, "PAID");

    const expiryRes = await coordinator.handleOrderExpiry({
      orderId: res1.orderId,
      itemId: ITEM_ID,
      sellerId: SELLER_ID,
      sessionId: SESSION_ID,
    });

    expect(expiryRes).toEqual({ outcome: "SKIPPED_NOT_LOCKED", status: "PAID" });
    expect((await repo.findOrderById(res1.orderId))?.status).toBe("PAID");
    expect(await lockService.getWaitlistLength(ITEM_ID)).toBe(1);
  });

  it("ignores price inquiries without acquiring any lock and handles LIVE_WINDOW_EXPIRED gracefully", async () => {
    const repo = new InMemoryOrderRepository();
    const lockService = new InventoryLockService(new InMemoryRedisLockClient());

    const coordinator = new OrderCoordinator({
      repo,
      lockService,
      igPrivateReply: {
        sendPrivateReply: vi.fn(async () => {
          throw new IgPrivateReplyError(
            "Broadcast has ended",
            "LIVE_WINDOW_EXPIRED",
            400,
            100,
            2534037,
          );
        }),
      },
      scheduleOrderExpiry: vi.fn(async () => undefined),
      whatsappCheckoutNumber: "+919876543210",
    });

    const ppRes = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:pp",
      igUserId: "ig_seller_1",
      commentId: "pp",
      igScopedId: "ig_buyer_pp",
      username: "curious",
      text: "price 101?",
      receivedAtMs: Date.now(),
    });

    expect(ppRes).toEqual({ outcome: "PRICE_INQUIRY", code: "101" });
    expect(await lockService.getLockOwner(ITEM_ID)).toBeNull();

    const lockRes = await coordinator.handleLiveComment({
      eventId: "ig_live_comment:late",
      igUserId: "ig_seller_1",
      commentId: "late",
      igScopedId: "ig_buyer_late",
      username: "late_buyer",
      text: "BOOK 101",
      receivedAtMs: Date.now(),
    });

    expect(lockRes.outcome).toBe("LOCKED");
  });
});