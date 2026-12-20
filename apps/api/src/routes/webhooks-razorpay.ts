import {
  type RazorpayPaymentEntity,
  razorpayWebhookPayloadSchema,
} from "@boli/shared";
import type { FastifyPluginAsync } from "fastify";
import type { IdempotencyStore } from "../services/idempotency";
import { verifyRazorpayHmacSignature } from "../services/webhook-signature";

export interface RazorpayWebhookRoutesOptions {
  razorpayWebhookSecret: string;
  idempotencyStore: IdempotencyStore;
  onPaymentCaptured?: (payment: RazorpayPaymentEntity) => Promise<void>;
}

export const razorpayWebhookRoutes: FastifyPluginAsync<RazorpayWebhookRoutesOptions> =
  async (app, opts) => {
    app.addContentTypeParser(
      "application/json",
      { parseAs: "buffer" },
      (req, body: Buffer, done) => {
        req.rawBody = body;
        done(null, body);
      },
    );

    app.post(
      "/webhooks/razorpay",
      { config: { rateLimit: { max: 300, timeWindow: "1 minute" } } },
      async (req, reply) => {
        if (!req.rawBody) {
          return reply.code(401).send({ error: "Missing raw body" });
        }

        const signatureHeader =
          typeof req.headers["x-razorpay-signature"] === "string"
            ? req.headers["x-razorpay-signature"]
            : undefined;

        if (
          !verifyRazorpayHmacSignature(
            req.rawBody,
            signatureHeader,
            opts.razorpayWebhookSecret,
          )
        ) {
          return reply.code(401).send({ error: "Invalid Razorpay signature" });
        }

        let bodyJson: unknown = {};
        if (req.rawBody.length > 0) {
          try {
            bodyJson = JSON.parse(req.rawBody.toString("utf8"));
          } catch {
            return reply.code(400).send({ error: "Invalid JSON payload" });
          }
        }

        const parsed = razorpayWebhookPayloadSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return reply.code(400).send({ error: "Invalid Razorpay payload" });
        }

        if (
          parsed.data.event !== "payment.captured" ||
          !parsed.data.payload.payment?.entity
        ) {
          return reply.code(200).send({ received: true, ignored: true });
        }

        const payment = parsed.data.payload.payment.entity;
        const headerEventId =
          typeof req.headers["x-razorpay-event-id"] === "string"
            ? req.headers["x-razorpay-event-id"]
            : undefined;
        const eventId = headerEventId
          ? `rzp:${headerEventId}`
          : `rzp:payment.captured:${payment.id}`;

        const isNew = await opts.idempotencyStore.claim("RAZORPAY", eventId);
        if (!isNew) {
          return reply.code(200).send({ received: true, duplicate: true });
        }

        if (opts.onPaymentCaptured) {
          await opts.onPaymentCaptured(payment);
        }

        return reply.code(200).send({ received: true });
      },
    );
  };