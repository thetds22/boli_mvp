import {
  igLiveCommentValueSchema,
  metaWebhookPayloadSchema,
  metaWebhookVerifyQuerySchema,
  type NormalizedIgLiveComment,
} from "@boli/shared";
import type { FastifyInstance } from "fastify";
import type { IdempotencyStore } from "../services/idempotency";
import {
  timingSafeEqualString,
  verifyMetaSignature,
} from "../services/meta-signature";

export interface MetaWebhookRouteOptions {
  appSecret: string;
  verifyToken: string;
  idempotencyStore: IdempotencyStore;
  /**
   * Async handler invoked for each unique, deduplicated IG live comment.
   * In Session 3 this will enqueue into BullMQ `ig-comments`.
   */
  onLiveComment?: (comment: NormalizedIgLiveComment) => Promise<void>;
}

function extractLiveComments(
  payload: ReturnType<typeof metaWebhookPayloadSchema.parse>,
): NormalizedIgLiveComment[] {
  if (payload.object !== "instagram") {
    return [];
  }

  const results: NormalizedIgLiveComment[] = [];
  const receivedAtMs = Date.now();

  for (const entry of payload.entry) {
    const changes = entry.changes ?? [];
    for (const change of changes) {
      if (change.field !== "live_comments") {
        continue;
      }

      const parsed = igLiveCommentValueSchema.safeParse(change.value);
      if (!parsed.success) {
        continue;
      }

      results.push({
        eventId: `ig_live_comment:${parsed.data.id}`,
        igUserId: entry.id,
        commentId: parsed.data.id,
        igScopedId: parsed.data.from.id,
        username: parsed.data.from.username,
        text: parsed.data.text,
        mediaId: parsed.data.media?.id,
        receivedAtMs,
      });
    }
  }

  return results;
}

export async function metaWebhookRoutes(
  app: FastifyInstance,
  options: MetaWebhookRouteOptions,
): Promise<void> {
  // Capture exact raw Buffer before JSON parsing for HMAC X-Hub-Signature-256 verification
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body, done) => {
      const rawBuffer = Buffer.isBuffer(body) ? body : Buffer.from(body);
      req.rawBody = rawBuffer;

      if (rawBuffer.length === 0) {
        done(null, {});
        return;
      }

      try {
        const parsed: unknown = JSON.parse(rawBuffer.toString("utf8"));
        done(null, parsed);
      } catch (err) {
        const parseError =
          err instanceof Error ? err : new Error("Invalid JSON body");
        done(parseError, undefined);
      }
    },
  );

  // Meta Webhook Verification Challenge
  app.get("/webhooks/meta", async (request, reply) => {
    const parsed = metaWebhookVerifyQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid verification parameters" });
    }

    const tokenMatches = timingSafeEqualString(
      parsed.data["hub.verify_token"],
      options.verifyToken,
    );

    if (!tokenMatches) {
      request.log.warn("Meta webhook verification failed: token mismatch");
      return reply.code(403).send({ error: "Verification token mismatch" });
    }

    return reply
      .code(200)
      .type("text/plain; charset=utf-8")
      .send(parsed.data["hub.challenge"]);
  });

  // Meta Webhook Ingestion (<50ms 200 OK + async idempotent processing)
  app.post("/webhooks/meta", async (request, reply) => {
    const rawBody = request.rawBody;
    const signatureHeader = request.headers["x-hub-signature-256"];
    const signature =
      typeof signatureHeader === "string" ? signatureHeader : undefined;

    if (
      !rawBody ||
      !verifyMetaSignature(rawBody, signature, options.appSecret)
    ) {
      request.log.warn("Meta webhook rejected: invalid X-Hub-Signature-256");
      return reply.code(401).send({ error: "Invalid webhook signature" });
    }

    const parsedPayload = metaWebhookPayloadSchema.safeParse(request.body);
    if (!parsedPayload.success) {
      request.log.warn(
        { issues: parsedPayload.error.issues },
        "Meta webhook rejected: invalid payload schema",
      );
      return reply.code(400).send({ error: "Invalid webhook payload" });
    }

    const comments = extractLiveComments(parsedPayload.data);

    // Offload idempotency + downstream dispatch so HTTP 200 returns in <50ms
    if (comments.length > 0) {
      const log = request.log;
      setImmediate(() => {
        void (async () => {
          for (const comment of comments) {
            try {
              const claimed = await options.idempotencyStore.claim(
                "META",
                comment.eventId,
              );

              if (!claimed) {
                log.info(
                  { commentId: comment.commentId },
                  "Duplicate Meta live_comment ignored",
                );
                continue;
              }

              if (options.onLiveComment) {
                await options.onLiveComment(comment);
              }
            } catch (err) {
              log.error(
                { err, commentId: comment.commentId },
                "Failed to process Meta live_comment",
              );
            }
          }
        })();
      });
    }

    return reply.code(200).send({ received: true });
  });
}