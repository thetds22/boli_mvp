import { timingSafeEqual } from "node:crypto";
import {
  normalizeShiprocketWebhook,
  type ShiprocketTrackingEvent,
  shiprocketWebhookPayloadSchema,
} from "@boli/shared";
import type { FastifyPluginAsync } from "fastify";
import type { IdempotencyStore } from "../services/idempotency";

export interface ShiprocketWebhookRouteOptions {
  webhookToken: string;
  idempotencyStore: IdempotencyStore;
  onTrackingEvent?: (event: ShiprocketTrackingEvent) => Promise<void>;
}

function safeTokenMatches(provided: string | undefined, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const shiprocketWebhookRoutes: FastifyPluginAsync<
  ShiprocketWebhookRouteOptions
> = async (fastify, options) => {
  fastify.post("/webhooks/shiprocket", async (request, reply) => {
    const tokenHeader =
      (request.headers["x-api-key"] as string | undefined) ??
      (request.headers["x-shiprocket-signature"] as string | undefined);

    if (!safeTokenMatches(tokenHeader, options.webhookToken)) {
      return reply.code(401).send({ error: "Invalid Shiprocket webhook token" });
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
  });
};