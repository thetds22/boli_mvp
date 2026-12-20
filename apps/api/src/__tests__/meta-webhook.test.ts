import type { NormalizedIgLiveComment } from "@boli/shared";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../app";
import { InMemoryIdempotencyStore } from "../services/idempotency";
import { computeMetaSignature } from "../services/meta-signature";

const TEST_APP_SECRET = "test_meta_app_secret_123";
const TEST_VERIFY_TOKEN = "boli_verify_token_test";

function flushImmediate(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("Health & Meta Webhook Routes", () => {
  it("GET /health returns { status: 'ok' }", async () => {
    const app = buildApp({
      metaAppSecret: TEST_APP_SECRET,
      metaWebhookVerifyToken: TEST_VERIFY_TOKEN,
      logger: false,
    });

    const res = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("GET /webhooks/meta echoes hub.challenge when verify token matches", async () => {
    const app = buildApp({
      metaAppSecret: TEST_APP_SECRET,
      metaWebhookVerifyToken: TEST_VERIFY_TOKEN,
      logger: false,
    });

    const res = await app.inject({
      method: "GET",
      url: `/webhooks/meta?hub.mode=subscribe&hub.verify_token=${TEST_VERIFY_TOKEN}&hub.challenge=challenge_98765`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("challenge_98765");
    await app.close();
  });

  it("GET /webhooks/meta returns 403 on wrong verify token", async () => {
    const app = buildApp({
      metaAppSecret: TEST_APP_SECRET,
      metaWebhookVerifyToken: TEST_VERIFY_TOKEN,
      logger: false,
    });

    const res = await app.inject({
      method: "GET",
      url: "/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=123",
    });

    expect(res.statusCode).toBe(403);
    await app.close();
  });

  it("POST /webhooks/meta rejects missing or invalid HMAC signature with 401", async () => {
    const app = buildApp({
      metaAppSecret: TEST_APP_SECRET,
      metaWebhookVerifyToken: TEST_VERIFY_TOKEN,
      logger: false,
    });

    const payload = JSON.stringify({ object: "instagram", entry: [] });

    const missingSig = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: { "content-type": "application/json" },
      payload,
    });
    expect(missingSig.statusCode).toBe(401);

    const badSig = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": "sha256=deadbeef",
      },
      payload,
    });
    expect(badSig.statusCode).toBe(401);

    await app.close();
  });

  it("POST /webhooks/meta verifies HMAC, responds 200 fast, and deduplicates retries", async () => {
    const received: NormalizedIgLiveComment[] = [];
    const onLiveComment = vi.fn(async (comment: NormalizedIgLiveComment) => {
      received.push(comment);
    });

    const app = buildApp({
      metaAppSecret: TEST_APP_SECRET,
      metaWebhookVerifyToken: TEST_VERIFY_TOKEN,
      idempotencyStore: new InMemoryIdempotencyStore(),
      onLiveComment,
      logger: false,
    });

    const rawBody = JSON.stringify({
      object: "instagram",
      entry: [
        {
          id: "ig_seller_1001",
          time: 1734700000,
          changes: [
            {
              field: "live_comments",
              value: {
                id: "comment_abc_001",
                text: "BOOK 101",
                from: {
                  id: "buyer_ig_scoped_42",
                  username: "priya_shops",
                },
                media: {
                  id: "live_media_555",
                  media_product_type: "LIVE",
                },
              },
            },
          ],
        },
      ],
    });

    const signature = computeMetaSignature(rawBody, TEST_APP_SECRET);

    // First delivery
    const first = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": signature,
      },
      payload: rawBody,
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ received: true });

    // Simulated Meta webhook retry with the exact same comment_id
    const retry = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": signature,
      },
      payload: rawBody,
    });
    expect(retry.statusCode).toBe(200);

    await flushImmediate();
    await flushImmediate();

    expect(onLiveComment).toHaveBeenCalledTimes(1);
    expect(received[0]).toMatchObject({
      igUserId: "ig_seller_1001",
      commentId: "comment_abc_001",
      igScopedId: "buyer_ig_scoped_42",
      username: "priya_shops",
      text: "BOOK 101",
    });

    await app.close();
  });
});