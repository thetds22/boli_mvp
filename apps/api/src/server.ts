import path from "node:path";
import { createDbClient } from "@boli/db";
import { parseApiEnv } from "@boli/shared";
import { config as loadEnv } from "dotenv";
import { buildApp } from "./app";
import {
  createBoliQueues,
  enqueueIgComment,
  enqueueWhatsAppOutbound,
  scheduleOrderExpiryJob,
} from "./queues";
import { PostgresIdempotencyStore } from "./services/idempotency";
import { IgPrivateReplyService } from "./services/ig-private-reply";
import { InventoryLockService } from "./services/inventory-lock";
import {
  DrizzleOrderRepository,
  OrderCoordinator,
} from "./services/order-coordinator";
import {
  DrizzleRazorpayReconciliationRepository,
  RazorpayReconciliationService,
} from "./services/razorpay-reconciliation";
import { createRedisClient, IoRedisLockClient } from "./services/redis";
import {
  DrizzleWhatsAppCheckoutRepository,
  WhatsAppCheckoutService,
} from "./services/whatsapp-checkout";
import { WhatsAppCloudService } from "./services/whatsapp-cloud";
import { createIgCommentsWorker } from "./workers/ig-comments.worker";
import { createOrderExpiryWorker } from "./workers/order-expiry.worker";
import { createWhatsAppOutboundWorker } from "./workers/whatsapp-outbound.worker";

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
  const lockService = new InventoryLockService(new IoRedisLockClient(redis));

  const whatsappCheckoutService = new WhatsAppCheckoutService({
    repo: new DrizzleWhatsAppCheckoutRepository(db),
    enqueueWhatsAppOutbound: (job) =>
      enqueueWhatsAppOutbound(queues.whatsappOutbound, job),
    paymentConfigName: env.WHATSAPP_PAYMENT_CONFIG_NAME ?? "boli_razorpay_upi",
    addressFlowId: process.env["WHATSAPP_ADDRESS_FLOW_ID"] ?? "boli_address_flow",
  });

  const razorpayReconciliationService = new RazorpayReconciliationService({
    repo: new DrizzleRazorpayReconciliationRepository(db),
    lockService,
    enqueueWhatsAppOutbound: (job) =>
      enqueueWhatsAppOutbound(queues.whatsappOutbound, job),
  });

  const app = buildApp({
    metaAppSecret,
    metaWebhookVerifyToken,
    idempotencyStore,
    onLiveComment: async (comment) => {
      await enqueueIgComment(queues.igComments, comment);
    },
    onWhatsAppMessage: async (event) => {
      const result = await whatsappCheckoutService.handleIncomingEvent(event);
      app.log.info(
        { kind: event.kind, referenceId: event.referenceId, outcome: result.outcome },
        "Processed WhatsApp checkout event",
      );
    },
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    onRazorpayPaymentCaptured: async (payment) => {
      const result =
        await razorpayReconciliationService.handlePaymentCaptured(payment);
      app.log.info(
        { paymentId: payment.id, outcome: result.outcome },
        "Processed Razorpay payment.captured",
      );
    },
  });

  const coordinator = new OrderCoordinator({
    repo: new DrizzleOrderRepository(db),
    lockService,
    igPrivateReply: new IgPrivateReplyService(),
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

  const whatsappOutboundWorker =
    env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN
      ? createWhatsAppOutboundWorker({
          redisUrl,
          whatsappCloud: new WhatsAppCloudService({
            phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
            accessToken: env.WHATSAPP_ACCESS_TOKEN,
          }),
          logger: app.log,
        })
      : null;

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down @boli/api");
    await app.close();
    await Promise.all([
      igCommentsWorker.close(),
      orderExpiryWorker.close(),
      ...(whatsappOutboundWorker ? [whatsappOutboundWorker.close()] : []),
    ]);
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