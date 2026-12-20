import {
  extractPayReferenceId,
  type IgCommentJobData,
  type IncomingWhatsAppEvent,
  parseWhatsAppFlowAddressReply,
  whatsappWebhookPayloadSchema,
} from "@boli/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { IdempotencyStore } from "../services/idempotency";
import {
  timingSafeStringEqual,
  verifyMetaHmacSignature,
} from "../services/webhook-signature";

const metaVerifyQuerySchema = z.object({
  "hub.mode": z.string().optional(),
  "hub.verify_token": z.string().optional(),
  "hub.challenge": z.string().optional(),
});

const igLiveCommentsPayloadSchema = z.object({
  object: z.literal("instagram"),
  entry: z
    .array(
      z.object({
        id: z.string().min(1),
        time: z.number().optional(),
        changes: z
          .array(
            z.object({
              field: z.string(),
              value: z.object({
                id: z.string().min(1),
                text: z.string(),
                from: z.object({
                  id: z.string().min(1),
                  username: z.string().min(1),
                }),
                media: z.object({ id: z.string().min(1).optional() }).optional(),
              }),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

export interface MetaWebhookRoutesOptions {
  metaAppSecret: string;
  metaWebhookVerifyToken: string;
  idempotencyStore: IdempotencyStore;
  onLiveComment?: (comment: IgCommentJobData) => Promise<void>;
  onWhatsAppMessage?: (event: IncomingWhatsAppEvent) => Promise<void>;
}

export const metaWebhookRoutes: FastifyPluginAsync<MetaWebhookRoutesOptions> =
  async (app, opts) => {
    app.addContentTypeParser(
      "application/json",
      { parseAs: "buffer" },
      (req, body: Buffer, done) => {
        req.rawBody = body;
        done(null, body);
      },
    );

    app.get(
      "/webhooks/meta",
      { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
      async (req, reply) => {
        const parsed = metaVerifyQuerySchema.safeParse(req.query);
        if (!parsed.success) {
          return reply.code(400).send({ error: "Invalid verification query" });
        }

        const mode = parsed.data["hub.mode"];
        const token = parsed.data["hub.verify_token"];
        const challenge = parsed.data["hub.challenge"];

        if (
          mode === "subscribe" &&
          typeof token === "string" &&
          timingSafeStringEqual(opts.metaWebhookVerifyToken, token) &&
          challenge
        ) {
          return reply.code(200).type("text/plain").send(challenge);
        }

        return reply.code(403).send({ error: "Verification failed" });
      },
    );

    app.post(
      "/webhooks/meta",
      { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } },
      async (req, reply) => {
        if (!req.rawBody) {
          return reply.code(401).send({ error: "Missing raw body" });
        }

        const signatureHeader =
          typeof req.headers["x-hub-signature-256"] === "string"
            ? req.headers["x-hub-signature-256"]
            : undefined;

        if (
          !verifyMetaHmacSignature(req.rawBody, signatureHeader, opts.metaAppSecret)
        ) {
          return reply.code(401).send({ error: "Invalid signature" });
        }

        let bodyJson: unknown = {};
        if (req.rawBody.length > 0) {
          try {
            bodyJson = JSON.parse(req.rawBody.toString("utf8"));
          } catch {
            return reply.code(400).send({ error: "Invalid JSON payload" });
          }
        }

        const igParsed = igLiveCommentsPayloadSchema.safeParse(bodyJson);
        if (igParsed.success) {
          for (const entry of igParsed.data.entry) {
            for (const change of entry.changes) {
              if (change.field !== "live_comments") {
                continue;
              }
              const eventId = `ig_live_comment:${change.value.id}`;
              const isNew = await opts.idempotencyStore.claim("META", eventId);
              if (!isNew) {
                continue;
              }

              if (opts.onLiveComment) {
                await opts.onLiveComment({
                  eventId,
                  igUserId: entry.id,
                  commentId: change.value.id,
                  igScopedId: change.value.from.id,
                  username: change.value.from.username,
                  text: change.value.text,
                  mediaId: change.value.media?.id,
                  receivedAtMs: Date.now(),
                });
              }
            }
          }
          return reply.code(200).send({ received: true });
        }

        const waParsed = whatsappWebhookPayloadSchema.safeParse(bodyJson);
        if (waParsed.success) {
          for (const entry of waParsed.data.entry) {
            for (const change of entry.changes) {
              if (change.field !== "messages") {
                continue;
              }
              const messages = change.value.messages ?? [];
              const profileName = change.value.contacts?.[0]?.profile?.name;

              for (const msg of messages) {
                const eventId = `wa_msg:${msg.id}`;
                const isNew = await opts.idempotencyStore.claim(
                  "WHATSAPP",
                  eventId,
                );
                if (!isNew) {
                  continue;
                }

                if (msg.type === "text" && msg.text?.body) {
                  const referenceId = extractPayReferenceId(msg.text.body);
                  if (referenceId && opts.onWhatsAppMessage) {
                    await opts.onWhatsAppMessage({
                      kind: "PAY_LINK",
                      eventId,
                      messageId: msg.id,
                      whatsappPhone: msg.from,
                      profileName,
                      referenceId,
                      receivedAtMs: Date.now(),
                    });
                  }
                  continue;
                }

                if (
                  msg.type === "interactive" &&
                  msg.interactive?.type === "nfm_reply" &&
                  msg.interactive.nfm_reply?.response_json
                ) {
                  const parsedAddress = parseWhatsAppFlowAddressReply(
                    msg.interactive.nfm_reply.response_json,
                    msg.from,
                  );
                  if (parsedAddress && opts.onWhatsAppMessage) {
                    await opts.onWhatsAppMessage({
                      kind: "ADDRESS_SUBMISSION",
                      eventId,
                      messageId: msg.id,
                      whatsappPhone: msg.from,
                      profileName,
                      referenceId: parsedAddress.referenceId,
                      address: parsedAddress.address,
                      receivedAtMs: Date.now(),
                    });
                  }
                }
              }
            }
          }
          return reply.code(200).send({ received: true });
        }

        return reply.code(200).send({ received: true });
      },
    );
  };