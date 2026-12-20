import {
  normalizeShiprocketWebhook,
  type ShiprocketTrackingEvent,
  shiprocketWebhookPayloadSchema,
} from "@boli/shared";
import type { FastifyPluginAsync } from "fastify";
import type { IdempotencyStore } from "../services/idempotency";
import { timingSafeStringEqual } from "../services/webhook-signature";

export interface ShiprocketWebhookRouteOptions {
  webhookToken: string;
  idempotencyStore: IdempotencyStore;
  onTrackingEvent?: (event: ShiprocketTrackingEvent) => Promise<void>;
}

export const shiprocketWebhookRoutes: FastifyPluginAsync<
  ShiprocketWebhookRouteOptions
> = async (fastify, options) => {
  fastify.post(
    "/webhooks/shiprocket",
    { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const apiKeyHeader =
        typeof request.headers["x-api-key"] === "string"
          ? request.headers["x-api-key"]
          : undefined;
      const sigHeader =
        typeof request.headers["x-shiprocket-signature"] === "string"
          ? request.headers["x-shiprocket-signature"]
          : undefined;
      const tokenHeader = apiKeyHeader ?? sigHeader;

      if (
        !tokenHeader ||
        !timingSafeStringEqual(options.webhookToken, tokenHeader.trim())
      ) {
        return reply
          .code(401)
          .send({ error: "Invalid Shiprocket webhook token" });
      }

      const parsed = shiprocketWebhookPayloadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "Invalid Shiprocket webhook payload",
        });
      }

      const event = normalizeShiprocketWebhook(parsed.data);
      const claimed = await options.idempotencyStore.claim(
        "SHIPROCKET",
        event.eventId,
      );

      if (!claimed) {
        return reply.code(200).send({
          received: true,
          duplicate: true,
          eventId: event.eventId,
        });
      }

      if (options.onTrackingEvent) {
        await options.onTrackingEvent(event);
      }

      return reply.code(200).send({
        received: true,
        duplicate: false,
        eventId: event.eventId,
      });
    },
  );
};