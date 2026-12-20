import path from "node:path";
import { createDbClient } from "@boli/db";
import { parseApiEnv } from "@boli/shared";
import { config as loadEnv } from "dotenv";
import { buildApp } from "./app";
import {
  createBoliQueues,
  enqueueIgComment,
  scheduleOrderExpiryJob,
} from "./queues";
import { PostgresIdempotencyStore } from "./services/idempotency";
import { IgPrivateReplyService } from "./services/ig-private-reply";
import { InventoryLockService } from "./services/inventory-lock";
import {
  DrizzleOrderRepository,
  OrderCoordinator,
} from "./services/order-coordinator";
import { createRedisClient, IoRedisLockClient } from "./services/redis";
import { createIgCommentsWorker } from "./workers/ig-comments.worker";
import { createOrderExpiryWorker } from "./workers/order-expiry.worker";

loadEnv({ path: path.resolve(process.cwd(), "../../.env") });
loadEnv();

async function main(): Promise<void> {
  const env = parseApiEnv();

  const metaAppSecret = env.META_APP_SECRET;
  const metaWebhookVerifyToken = env.META_WEBHOOK_VERIFY_TOKEN;
  const redisUrl = env.REDIS_URL;

  if (!metaAppSecret || !metaWebhookVerifyToken) {
    throw new Error(
      "META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN are required to start @boli/api.",
    );
  }

  if (!redisUrl) {
    throw new Error(
      "REDIS_URL is required to start @boli/api (Upstash rediss:// URI).",
    );
  }

  const { db, client } = createDbClient(env.DATABASE_URL);
  const redis = createRedisClient(redisUrl);
  const queues = createBoliQueues(redisUrl);
  const idempotencyStore = new PostgresIdempotencyStore(db);

  const app = buildApp({
    metaAppSecret,
    metaWebhookVerifyToken,
    idempotencyStore,
    onLiveComment: async (comment) => {
      await enqueueIgComment(queues.igComments, comment);
    },
  });

  const lockService = new InventoryLockService(new IoRedisLockClient(redis));
  const repo = new DrizzleOrderRepository(db);
  const igPrivateReply = new IgPrivateReplyService();

  const coordinator = new OrderCoordinator({
    repo,
    lockService,
    igPrivateReply,
    scheduleOrderExpiry: (data, delayMs) =>
      scheduleOrderExpiryJob(queues.orderExpiry, data, delayMs),
    whatsappCheckoutNumber: env.WHATSAPP_PHONE_NUMBER_ID ?? "910000000000",
    logger: app.log,
  });

  const igCommentsWorker = createIgCommentsWorker({
    redisUrl,
    coordinator,
    logger: app.log,
  });

  const orderExpiryWorker = createOrderExpiryWorker({
    redisUrl,
    coordinator,
    logger: app.log,
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down @boli/api");
    await app.close();
    await Promise.all([igCommentsWorker.close(), orderExpiryWorker.close()]);
    await queues.close();
    await redis.quit();
    await client.end({ timeout: 5 });
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await app.listen({
    host: "0.0.0.0",
    port: env.API_PORT,
  });
}

main().catch((err: unknown) => {
  console.error("Fatal error starting @boli/api:", err);
  process.exit(1);
});