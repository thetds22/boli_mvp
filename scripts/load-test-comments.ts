import { createHmac } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { IgCommentJobData, OrderStatus } from "@boli/shared";
import { buildApp } from "../apps/api/src/app";
import { InventoryLockService } from "../apps/api/src/services/inventory-lock";
import {
  type ActiveSessionContext,
  type CreateLockedOrderInput,
  type ItemWithSellerContext,
  OrderCoordinator,
  type OrderRepository,
  type OrderSnapshot,
} from "../apps/api/src/services/order-coordinator";
import { InMemoryRedisLockClient } from "../apps/api/src/services/redis";

const CONCURRENT_BUYERS = 60;
const META_SECRET = process.env.META_APP_SECRET ?? "load_test_meta_secret";
const SELLER_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";
const ITEM_ID = "33333333-3333-4333-8333-333333333333";

class LoadTestOrderRepo implements OrderRepository {
  public readonly orders = new Map<string, OrderSnapshot>();
  private readonly buyers = new Map<string, { id: string }>();

  async findLiveSessionByIgUserId(
    igUserId: string,
  ): Promise<ActiveSessionContext | null> {
    if (igUserId !== "ig_seller_load") return null;
    return {
      seller: {
        id: SELLER_ID,
        igUserId: "ig_seller_load",
        igAccessTokenEnc: "load_test_token",
      },
      session: { id: SESSION_ID, activeItemId: ITEM_ID },
      items: [
        {
          id: ITEM_ID,
          code: "101",
          title: "1-of-1 Vintage Denim Jacket",
          pricePaise: 199900,
          stockAvailable: 1,
        },
      ],
    };
  }

  async findItemContextById(
    itemId: string,
  ): Promise<ItemWithSellerContext | null> {
    if (itemId !== ITEM_ID) return null;
    return {
      seller: {
        id: SELLER_ID,
        igUserId: "ig_seller_load",
        igAccessTokenEnc: "load_test_token",
      },
      session: { id: SESSION_ID, status: "LIVE" },
      item: {
        id: ITEM_ID,
        code: "101",
        title: "1-of-1 Vintage Denim Jacket",
        pricePaise: 199900,
        stockAvailable: 1,
      },
    };
  }

  async upsertBuyerByIgScopedId(
    igScopedId: string,
    _username: string,
  ): Promise<{ id: string }> {
    const existing = this.buyers.get(igScopedId);
    if (existing) return existing;
    const created = { id: `buyer-${this.buyers.size + 1}` };
    this.buyers.set(igScopedId, created);
    return created;
  }

  async createLockedOrder(
    input: CreateLockedOrderInput,
  ): Promise<OrderSnapshot> {
    const snap: OrderSnapshot = {
      id: input.id,
      referenceId: input.referenceId,
      sellerId: input.sellerId,
      itemId: input.itemId,
      buyerId: input.buyerId,
      amountPaise: input.amountPaise,
      status: "LOCKED",
    };
    this.orders.set(snap.id, snap);
    return snap;
  }

  async findOrderById(orderId: string): Promise<OrderSnapshot | null> {
    return this.orders.get(orderId) ?? null;
  }

  async markOrderExpiredIfLocked(orderId: string): Promise<boolean> {
    const existing = this.orders.get(orderId);
    if (!existing || existing.status !== "LOCKED") return false;
    this.orders.set(orderId, { ...existing, status: "EXPIRED" as OrderStatus });
    return true;
  }
}

function signMetaPayload(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

function buildCommentWebhookBody(index: number): string {
  return JSON.stringify({
    object: "instagram",
    entry: [
      {
        id: "ig_seller_load",
        time: Math.floor(Date.now() / 1000),
        changes: [
          {
            field: "live_comments",
            value: {
              id: `load_comment_${index}`,
              text: index % 2 === 0 ? "BOOK 101" : "MINE",
              from: {
                id: `ig_buyer_${index}`,
                username: `buyer_${index}`,
              },
            },
          },
        ],
      },
    ],
  });
}

async function main(): Promise<void> {
  const repo = new LoadTestOrderRepo();
  const lockService = new InventoryLockService(new InMemoryRedisLockClient());
  const queuedJobs: IgCommentJobData[] = [];

  const coordinator = new OrderCoordinator({
    repo,
    lockService,
    igPrivateReply: {
      sendPrivateReply: async () => ({ messageId: "mock_ig_msg" }),
    },
    scheduleOrderExpiry: async () => undefined,
    whatsappCheckoutNumber: "919876543210",
  });

  const app = buildApp({
    metaAppSecret: META_SECRET,
    metaWebhookVerifyToken: "load_verify_token",
    logger: false,
    onLiveComment: async (comment) => {
      queuedJobs.push(comment);
    },
  });

  await app.ready();

  // Warm up Fastify router once before measuring burst latency
  const warmupBody = buildCommentWebhookBody(0);
  await app.inject({
    method: "POST",
    url: "/webhooks/meta",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signMetaPayload(warmupBody, META_SECRET),
    },
    payload: warmupBody,
  });
  queuedJobs.length = 0;

  const latenciesMs: number[] = [];

  const responses = await Promise.all(
    Array.from({ length: CONCURRENT_BUYERS }, async (_, i) => {
      const body = buildCommentWebhookBody(i + 1);
      const start = performance.now();
      const res = await app.inject({
        method: "POST",
        url: "/webhooks/meta",
        headers: {
          "content-type": "application/json",
          "x-hub-signature-256": signMetaPayload(body, META_SECRET),
        },
        payload: body,
      });
      latenciesMs.push(performance.now() - start);
      return res.statusCode;
    }),
  );

  // Process all enqueued jobs concurrently to stress-test Redis SETNX lock contention
  const outcomes = await Promise.all(
    queuedJobs.map((job) => coordinator.handleLiveComment(job)),
  );

  const lockedCount = outcomes.filter((o) => o.outcome === "LOCKED").length;
  const waitlistedCount = outcomes.filter((o) => o.outcome === "WAITLISTED").length;
  const waitlistLen = await lockService.getWaitlistLength(ITEM_ID);

  const sortedLatencies = [...latenciesMs].sort((a, b) => a - b);
  const p95 = sortedLatencies[Math.floor(sortedLatencies.length * 0.95)] ?? 0;
  const max = sortedLatencies[sortedLatencies.length - 1] ?? 0;
  const avg =
    sortedLatencies.reduce((sum, val) => sum + val, 0) /
    Math.max(1, sortedLatencies.length);

  console.log("=== Boli Concurrency Load Test Report ===");
  console.log(`Concurrent webhooks fired : ${CONCURRENT_BUYERS}`);
  console.log(
    `HTTP 200 acknowledgments  : ${responses.filter((s) => s === 200).length}/${CONCURRENT_BUYERS}`,
  );
  console.log(
    `Webhook Ack Latency (ms)  : avg=${avg.toFixed(2)}ms | p95=${p95.toFixed(2)}ms | max=${max.toFixed(2)}ms`,
  );
  console.log(`Locked Orders (1-unit SKU): ${lockedCount} (expected: 1)`);
  console.log(
    `Waitlisted Buyers         : ${waitlistedCount} (Redis list length: ${waitlistLen})`,
  );
  console.log(`DB Orders Created         : ${repo.orders.size} (expected: 1)`);

  await app.close();

  const all200 = responses.every((s) => s === 200);
  if (!all200 || lockedCount !== 1 || repo.orders.size !== 1 || waitlistLen !== CONCURRENT_BUYERS - 1) {
    console.error("LOAD TEST FAILED: Oversell or dropped webhook detected.");
    process.exit(1);
  }
  if (p95 >= 50) {
    console.error(`LOAD TEST FAILED: p95 webhook latency ${p95.toFixed(2)}ms exceeded 50ms budget.`);
    process.exit(1);
  }

  console.log("LOAD TEST PASSED: Zero overselling & <50ms webhook acknowledgment verified.");
}

main().catch((err: unknown) => {
  console.error("Load test crashed:", err);
  process.exit(1);
});