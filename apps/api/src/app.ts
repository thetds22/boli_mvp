import type {
  IgCommentJobData,
  IncomingWhatsAppEvent,
  RazorpayPaymentEntity,
} from "@boli/shared";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { registerCorsHooks } from "./plugins/cors";
import { healthRoutes } from "./routes/health";
import { sellerSessionRoutes } from "./routes/sessions";
import { metaWebhookRoutes } from "./routes/webhooks-meta";
import { razorpayWebhookRoutes } from "./routes/webhooks-razorpay";
import {
  type IdempotencyStore,
  InMemoryIdempotencyStore,
} from "./services/idempotency";
import type { SellerAuthenticator } from "./services/seller-auth";
import type { SellerSessionRepository } from "./services/seller-sessions";

export interface BuildAppOptions {
  metaAppSecret: string;
  metaWebhookVerifyToken: string;
  idempotencyStore?: IdempotencyStore;
  onLiveComment?: (comment: IgCommentJobData) => Promise<void>;
  onWhatsAppMessage?: (event: IncomingWhatsAppEvent) => Promise<void>;
  razorpayWebhookSecret?: string;
  onRazorpayPaymentCaptured?: (payment: RazorpayPaymentEntity) => Promise<void>;
  webUrl?: string;
  sellerSessionRepo?: SellerSessionRepository;
  authenticateSeller?: SellerAuthenticator;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    trustProxy: true,
    bodyLimit: 256 * 1024,
    logger:
      options.logger === false
        ? false
        : {
            redact: {
              paths: [
                "req.headers.authorization",
                "req.headers.cookie",
                "req.headers['x-hub-signature-256']",
                "req.headers['x-razorpay-signature']",
                "req.headers['x-api-key']",
                "req.headers['x-shiprocket-signature']",
                "*.accessToken",
                "*.access_token",
                "*.password",
                "*.igAccessTokenEnc",
                "*.whatsappPhone",
                "*.address",
              ],
              censor: "[REDACTED]",
            },
            serializers: {
              req(request) {
                const rawUrl = request.url ?? "";
                const safeUrl = rawUrl.startsWith("/webhooks/meta")
                  ? rawUrl.split("?")[0]
                  : rawUrl;
                return {
                  method: request.method,
                  url: safeUrl,
                  remoteAddress: request.ip,
                };
              },
            },
          },
  });

  app.register(rateLimit, {
    global: true,
    max: 120,
    timeWindow: "1 minute",
  });

  registerCorsHooks(app, {
    allowedOrigin: options.webUrl ?? "http://localhost:3000",
  });

  const idempotencyStore =
    options.idempotencyStore ?? new InMemoryIdempotencyStore();

  app.register(healthRoutes);

  app.register(metaWebhookRoutes, {
    metaAppSecret: options.metaAppSecret,
    metaWebhookVerifyToken: options.metaWebhookVerifyToken,
    idempotencyStore,
    onLiveComment: options.onLiveComment,
    onWhatsAppMessage: options.onWhatsAppMessage,
  });

  if (options.razorpayWebhookSecret) {
    app.register(razorpayWebhookRoutes, {
      razorpayWebhookSecret: options.razorpayWebhookSecret,
      idempotencyStore,
      onPaymentCaptured: options.onRazorpayPaymentCaptured,
    });
  }

  if (options.sellerSessionRepo && options.authenticateSeller) {
    app.register(sellerSessionRoutes, {
      repo: options.sellerSessionRepo,
      authenticateSeller: options.authenticateSeller,
    });
  }

  return app;
}