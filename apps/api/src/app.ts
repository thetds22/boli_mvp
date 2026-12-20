import type { NormalizedIgLiveComment } from "@boli/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { healthRoutes } from "./routes/health";
import { metaWebhookRoutes } from "./routes/webhooks-meta";
import {
  type IdempotencyStore,
  InMemoryIdempotencyStore,
} from "./services/idempotency";

export interface BuildAppOptions {
  metaAppSecret: string;
  metaWebhookVerifyToken: string;
  idempotencyStore?: IdempotencyStore;
  onLiveComment?: (comment: NormalizedIgLiveComment) => Promise<void>;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger:
      options.logger === false
        ? false
        : {
            level: process.env.NODE_ENV === "production" ? "info" : "debug",
            redact: {
              paths: [
                "req.headers.authorization",
                'req.headers["x-hub-signature-256"]',
                "*.accessToken",
                "*.access_token",
                "*.igAccessTokenEnc",
              ],
              censor: "[REDACTED]",
            },
          },
  });

  const idempotencyStore =
    options.idempotencyStore ?? new InMemoryIdempotencyStore();

  void app.register(healthRoutes);
  void app.register(metaWebhookRoutes, {
    appSecret: options.metaAppSecret,
    verifyToken: options.metaWebhookVerifyToken,
    idempotencyStore,
    onLiveComment: options.onLiveComment,
  });

  return app;
}