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
        if (body.length === 0) {
          done(null, {});
          return;
        }
        try {
          const parsed: unknown = JSON.parse(body.toString("utf8"));
          done(null, parsed);
        } catch (err) {
          done(err as Error, undefined);
        }
      },
    );

    app.post("/webhooks/razorpay", async (req, reply) => {
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      const signatureHeader =
        typeof req.headers["x-razorpay-signature"] === "string"
          ? req.headers["x-razorpay-signature"]
          : undefined;

      if (
        !verifyRazorpayHmacSignature(
          rawBody,
          signatureHeader,
          opts.razorpayWebhookSecret,
        )
      ) {
        return reply.code(401).send({ error: "Invalid Razorpay signature" });
      }

      const parsed = razorpayWebhookPayloadSchema.safeParse(req.body);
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
    });
  };