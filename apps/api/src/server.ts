import path from "node:path";
import { createDbClient } from "@boli/db";
import { type ApiEnv, LOCK_EXPIRY_DELAY_MS, parseApiEnv } from "@boli/shared";
import { config as loadEnv } from "dotenv";
import { buildApp } from "./app";
import {
  createBoliQueues,
  enqueueIgComment,
  enqueueLogisticsDispatch,
  enqueueWhatsAppOutbound,
  scheduleOrderExpiryJob,
} from "./queues";
import { shiprocketWebhookRoutes } from "./routes/webhooks-shiprocket";
import { decryptSecret } from "./services/crypto";
import { PostgresIdempotencyStore } from "./services/idempotency";
import { IgPrivateReplyService } from "./services/ig-private-reply";
import { InventoryLockService } from "./services/inventory-lock";
import {
  DrizzleLogisticsDispatchRepository,
  LogisticsDispatchService,
  sendWhatsAppShippedOrderStatus,
} from "./services/logistics-dispatch";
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
import { ShiprocketClient } from "./services/shiprocket";
import {
  DrizzleWhatsAppCheckoutRepository,
  WhatsAppCheckoutService,
} from "./services/whatsapp-checkout";
import { WhatsAppCloudService } from "./services/whatsapp-cloud";
import { createIgCommentsWorker } from "./workers/ig-comments.worker";
import { createLogisticsDispatchWorker } from "./workers/logistics-dispatch.worker";
import { createOrderExpiryWorker } from "./workers/order-expiry.worker";
import { createWhatsAppOutboundWorker } from "./workers/whatsapp-outbound.worker";

loadEnv({ path: path.resolve(process.cwd(), "../../.env") });
loadEnv();

const EXPIRY_GRACE_BUFFER_MS = 30_000;

function assertProductionEnv(env: ApiEnv): void {
  if (env.NODE_ENV !== "production") {
    return;
  }

  const required: Array<[keyof ApiEnv, string | undefined]> = [
    ["META_APP_SECRET", env.META_APP_SECRET],
    ["META_WEBHOOK_VERIFY_TOKEN", env.META_WEBHOOK_VERIFY_TOKEN],
    ["SUPABASE_JWT_SECRET", env.SUPABASE_JWT_SECRET],
    ["REDIS_URL", env.REDIS_URL],
    ["RAZORPAY_WEBHOOK_SECRET", env.RAZORPAY_WEBHOOK_SECRET],
    ["WHATSAPP_CHECKOUT_NUMBER", env.WHATSAPP_CHECKOUT_NUMBER],
    ["ENCRYPTION_KEY", env.ENCRYPTION_KEY],
  ];

  const missing = required
    .filter(([, val]) => !val || val.trim().length === 0)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Missing required production environment variables: ${missing.join(", ")}`,
    );
  }

  if (env.WEB_URL.includes("localhost")) {
    throw new Error("WEB_URL must not point to localhost in production");
  }
}

async function main(): Promise<void> {
  const env = parseApiEnv();
  assertProductionEnv(env);

  const { db, client } = createDbClient(env.DATABASE_URL);
  const idempotencyStore = new PostgresIdempotencyStore(db);

  const sellerSessionRepo = new DrizzleSellerSessionRepository(db);
  const authenticateSeller = createSellerAuthenticator({
    sellerStore: new DrizzleSellerLookupStore(db),
    supabaseJwtSecret: env.SUPABASE_JWT_SECRET,
    devSellerToken:
      env.NODE_ENV === "production"
        ? undefined
        : (env.DEV_SELLER_TOKEN ?? "boli_dev_token"),
    devSellerAuthUserId: env.DEV_SELLER_AUTH_USER_ID,
    allowDevFallback: env.NODE_ENV !== "production",
  });

  const redisUrl = env.REDIS_URL;
  const redis = redisUrl ? createRedisClient(redisUrl) : null;
  const queues = redisUrl ? createBoliQueues(redisUrl, redis ?? undefined) : null;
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
          if (result.outcome === "INVALID_STATUS") {
            app.log.error(
              {
                paymentId: payment.id,
                orderStatus: result.status,
              },
              "CRITICAL: Razorpay payment.captured received for non-LOCKED order; manual refund/reconciliation required",
            );
          } else {
            app.log.info(
              { paymentId: payment.id, outcome: result.outcome },
              "Processed Razorpay payment.captured",
            );
          }
          if (queues && result.outcome === "PAID") {
            await enqueueLogisticsDispatch(queues.logisticsDispatch, {
              orderId: result.orderId,
              referenceId: result.referenceId,
              razorpayPaymentId: payment.id,
            });
          }
        }
      : undefined,
    webUrl: env.WEB_URL,
    sellerSessionRepo,
    authenticateSeller,
  });

  if (redis) {
    redis.on("error", (err) => {
      app.log.error({ err }, "Shared Redis client error");
    });
  }

  const logisticsRepo = new DrizzleLogisticsDispatchRepository(db);
  const shiprocketClient =
    env.SHIPROCKET_EMAIL && env.SHIPROCKET_PASSWORD
      ? new ShiprocketClient({
          email: env.SHIPROCKET_EMAIL,
          password: env.SHIPROCKET_PASSWORD,
          baseUrl: env.SHIPROCKET_BASE_URL,
        })
      : null;

  const logisticsDispatchService = shiprocketClient
    ? new LogisticsDispatchService({
        repo: logisticsRepo,
        shiprocket: shiprocketClient,
        defaultPickupLocation: env.SHIPROCKET_PICKUP_LOCATION ?? "Primary",
        notifyOrderShipped:
          env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN
            ? async (notification) => {
                await sendWhatsAppShippedOrderStatus({
                  phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID!,
                  accessToken: env.WHATSAPP_ACCESS_TOKEN!,
                  notification,
                });
              }
            : undefined,
        logger: app.log,
      })
    : null;

  if (env.SHIPROCKET_WEBHOOK_TOKEN) {
    app.register(shiprocketWebhookRoutes, {
      webhookToken: env.SHIPROCKET_WEBHOOK_TOKEN,
      idempotencyStore,
      onTrackingEvent: async (event) => {
        if (logisticsDispatchService) {
          await logisticsDispatchService.handleTrackingEvent(event);
          return;
        }
        const existing = await logisticsRepo.findOrderByAwbOrReference(
          event.awbCode,
          event.referenceId,
        );
        if (existing && (existing.status === "PAID" || !existing.awbCode)) {
          await logisticsRepo.updateOrderStatusFromTracking(
            existing.orderId,
            "SHIPPED",
            event.awbCode,
          );
        }
      },
    });
  }

  const closers: Array<() => Promise<void>> = [];

  if (redisUrl && queues && lockService && redis) {
    const coordinator = new OrderCoordinator({
      repo: new DrizzleOrderRepository(db),
      lockService,
      igPrivateReply: new IgPrivateReplyService(),
      scheduleOrderExpiry: (data, delayMs) =>
        scheduleOrderExpiryJob(
          queues.orderExpiry,
          data,
          delayMs + EXPIRY_GRACE_BUFFER_MS,
        ),
      whatsappCheckoutNumber:
        env.WHATSAPP_CHECKOUT_NUMBER ??
        env.WHATSAPP_PHONE_NUMBER_ID ??
        "910000000000",
      decryptAccessToken: env.ENCRYPTION_KEY
        ? (stored) => decryptSecret(stored, env.ENCRYPTION_KEY!)
        : undefined,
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

    if (logisticsDispatchService) {
      const logisticsWorker = createLogisticsDispatchWorker({
        redisUrl,
        dispatchService: logisticsDispatchService,
        logger: app.log,
      });
      closers.push(async () => {
        await logisticsWorker.close();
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

  const listenPort = Number(process.env.PORT ?? env.API_PORT);
  await app.listen({
    host: "0.0.0.0",
    port: Number.isFinite(listenPort) ? listenPort : env.API_PORT,
  });
}

main().catch((err: unknown) => {
  console.error("Fatal error starting @boli/api:", err);
  process.exit(1);
});