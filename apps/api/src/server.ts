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
  createSellerAuthenticator,
  DrizzleSellerLookupStore,
} from "./services/seller-auth";
import { DrizzleSellerSessionRepository } from "./services/seller-sessions";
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
  const { db, client } = createDbClient(env.DATABASE_URL);
  const idempotencyStore = new PostgresIdempotencyStore(db);

  const sellerSessionRepo = new DrizzleSellerSessionRepository(db);
  const authenticateSeller = createSellerAuthenticator({
    sellerStore: new DrizzleSellerLookupStore(db),
    supabaseJwtSecret: env.SUPABASE_JWT_SECRET,
    devSellerToken: env.DEV_SELLER_TOKEN ?? "boli_dev_token",
    devSellerAuthUserId: env.DEV_SELLER_AUTH_USER_ID,
    allowDevFallback: env.NODE_ENV !== "production",
  });

  const redisUrl = env.REDIS_URL;
  const redis = redisUrl ? createRedisClient(redisUrl) : null;
  const queues = redisUrl ? createBoliQueues(redisUrl) : null;
  const lockService = redis
    ? new InventoryLockService(new IoRedisLockClient(redis))
    : null;

  const whatsappCheckoutService = queues
    ? new WhatsAppCheckoutService({
        repo: new DrizzleWhatsAppCheckoutRepository(db),
        enqueueWhatsAppOutbound: (job) =>
          enqueueWhatsAppOutbound(queues.whatsappOutbound, job),
        paymentConfigName:
          env.WHATSAPP_PAYMENT_CONFIG_NAME ?? "boli_razorpay_upi",
        addressFlowId: env.WHATSAPP_ADDRESS_FLOW_ID ?? "boli_address_flow",
      })
    : null;

  const razorpayReconciliationService =
    queues && lockService
      ? new RazorpayReconciliationService({
          repo: new DrizzleRazorpayReconciliationRepository(db),
          lockService,
          enqueueWhatsAppOutbound: (job) =>
            enqueueWhatsAppOutbound(queues.whatsappOutbound, job),
        })
      : null;

  const app = buildApp({
    metaAppSecret: env.META_APP_SECRET ?? "dev_meta_secret",
    metaWebhookVerifyToken:
      env.META_WEBHOOK_VERIFY_TOKEN ?? "boli_verify_token",
    idempotencyStore,
    onLiveComment: queues
      ? async (comment) => {
          await enqueueIgComment(queues.igComments, comment);
        }
      : undefined,
    onWhatsAppMessage: whatsappCheckoutService
      ? async (event) => {
          const result =
            await whatsappCheckoutService.handleIncomingEvent(event);
          app.log.info(
            {
              kind: event.kind,
              referenceId: event.referenceId,
              outcome: result.outcome,
            },
            "Processed WhatsApp checkout event",
          );
        }
      : undefined,
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
    onRazorpayPaymentCaptured: razorpayReconciliationService
      ? async (payment) => {
          const result =
            await razorpayReconciliationService.handlePaymentCaptured(payment);
          app.log.info(
            { paymentId: payment.id, outcome: result.outcome },
            "Processed Razorpay payment.captured",
          );
        }
      : undefined,
    webUrl: env.WEB_URL,
    sellerSessionRepo,
    authenticateSeller,
  });

  const closers: Array<() => Promise<void>> = [];

  if (redisUrl && queues && lockService && redis) {
    const coordinator = new OrderCoordinator({
      repo: new DrizzleOrderRepository(db),
      lockService,
      igPrivateReply: new IgPrivateReplyService(),
      scheduleOrderExpiry: (data, delayMs) =>
        scheduleOrderExpiryJob(queues.orderExpiry, data, delayMs),
      whatsappCheckoutNumber:
        env.WHATSAPP_CHECKOUT_NUMBER ??
        env.WHATSAPP_PHONE_NUMBER_ID ??
        "910000000000",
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

    closers.push(async () => {
      await Promise.all([igCommentsWorker.close(), orderExpiryWorker.close()]);
    });

    if (env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN) {
      const whatsappOutboundWorker = createWhatsAppOutboundWorker({
        redisUrl,
        whatsappCloud: new WhatsAppCloudService({
          phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
          accessToken: env.WHATSAPP_ACCESS_TOKEN,
        }),
        logger: app.log,
      });
      closers.push(async () => {
        await whatsappOutboundWorker.close();
      });
    }

    closers.push(async () => {
      await queues.close();
      await redis.quit();
    });
  }

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down @boli/api");
    await app.close();
    for (const close of closers) {
      await close();
    }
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