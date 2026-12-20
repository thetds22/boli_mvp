import type { OrderStatus, WhatsappOutboundJobData } from "@boli/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { InMemoryIdempotencyStore } from "../services/idempotency";
import { InventoryLockService } from "../services/inventory-lock";
import {
  calculatePlatformFeePaise,
  type MarkOrderPaidInput,
  type MarkOrderPaidTxResult,
  type RazorpayReconciliationRepository,
  RazorpayReconciliationService,
} from "../services/razorpay-reconciliation";
import { InMemoryRedisLockClient } from "../services/redis";
import {
  computeRazorpayHmacSignature,
  verifyRazorpayHmacSignature,
} from "../services/webhook-signature";

class InMemoryRazorpayRepo implements RazorpayReconciliationRepository {
  public order = {
    id: "order-uuid-1",
    referenceId: "BOLI_9X82K",
    itemId: "item-uuid-1",
    amountPaise: 149900,
    platformFeePaise: 0,
    status: "LOCKED" as OrderStatus,
    razorpayPaymentId: null as string | null,
    buyerWhatsAppPhone: "919876543210",
  };
  public stockAvailable = 1;

  async markOrderPaidAndDecrementStock(
    input: MarkOrderPaidInput,
  ): Promise<MarkOrderPaidTxResult> {
    if (input.referenceId !== this.order.referenceId) {
      return { outcome: "ORDER_NOT_FOUND" };
    }
    if (this.order.status === "PAID") {
      return { outcome: "ALREADY_PAID", orderId: this.order.id };
    }
    if (this.order.status !== "LOCKED") {
      return { outcome: "INVALID_STATUS", status: this.order.status };
    }
    if (this.order.amountPaise !== input.paidAmountPaise) {
      return {
        outcome: "AMOUNT_MISMATCH",
        expectedPaise: this.order.amountPaise,
        receivedPaise: input.paidAmountPaise,
      };
    }
    if (this.stockAvailable <= 0) {
      return { outcome: "OUT_OF_STOCK", itemId: this.order.itemId };
    }

    this.order.status = "PAID";
    this.order.razorpayPaymentId = input.razorpayPaymentId;
    this.order.platformFeePaise = input.platformFeePaise;
    this.stockAvailable -= 1;

    return {
      outcome: "PAID",
      orderId: this.order.id,
      itemId: this.order.itemId,
      referenceId: this.order.referenceId,
      buyerWhatsAppPhone: this.order.buyerWhatsAppPhone,
      remainingStock: this.stockAvailable,
    };
  }
}

describe("Razorpay Webhook & Transactional Reconciliation", () => {
  it("verifies x-razorpay-signature HMAC correctly and rejects tampered payloads", () => {
    const secret = "rzp_whsec_test_123";
    const body = JSON.stringify({ event: "payment.captured" });
    const sig = computeRazorpayHmacSignature(body, secret);

    expect(verifyRazorpayHmacSignature(body, sig, secret)).toBe(true);
    expect(verifyRazorpayHmacSignature(`${body} `, sig, secret)).toBe(false);
    expect(verifyRazorpayHmacSignature(body, "deadbeef", secret)).toBe(false);
    expect(verifyRazorpayHmacSignature(body, undefined, secret)).toBe(false);
  });

  it("calculates platform fee in integer paise without floating-point drift", () => {
    expect(calculatePlatformFeePaise(100_000, 500)).toBe(5_000);
    expect(calculatePlatformFeePaise(149_900, 500)).toBe(7_495);
    expect(calculatePlatformFeePaise(99_900, 700)).toBe(6_993);
  });

  it("marks LOCKED -> PAID, decrements stock, releases Redis lock, and deduplicates retries", async () => {
    const razorpaySecret = "rzp_whsec_test_123";
    const repo = new InMemoryRazorpayRepo();
    const lockService = new InventoryLockService(new InMemoryRedisLockClient());
    const outboundJobs: WhatsappOutboundJobData[] = [];

    // Seed active Redis lock held by order-uuid-1
    await lockService.acquireLock(repo.order.itemId, repo.order.id, 300);
    expect(await lockService.getLockOwner(repo.order.itemId)).toBe(
      repo.order.id,
    );

    const reconciliation = new RazorpayReconciliationService({
      repo,
      lockService,
      enqueueWhatsAppOutbound: async (job) => {
        outboundJobs.push(job);
      },
      platformFeeBps: 500,
    });

    const app = buildApp({
      metaAppSecret: "meta_secret",
      metaWebhookVerifyToken: "verify_token",
      idempotencyStore: new InMemoryIdempotencyStore(),
      razorpayWebhookSecret: razorpaySecret,
      onRazorpayPaymentCaptured: async (payment) => {
        await reconciliation.handlePaymentCaptured(payment);
      },
      logger: false,
    });

    const payload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_RzpTest001",
            amount: 149900,
            currency: "INR",
            status: "captured",
            notes: { reference_id: "BOLI_9X82K" },
          },
        },
      },
    });

    // Invalid signature -> 401
    const badRes = await app.inject({
      method: "POST",
      url: "/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": "invalid_sig",
      },
      payload,
    });
    expect(badRes.statusCode).toBe(401);
    expect(repo.order.status).toBe("LOCKED");
    expect(repo.stockAvailable).toBe(1);

    const validSig = computeRazorpayHmacSignature(payload, razorpaySecret);

    // Valid webhook -> 200, PAID, stock decremented, lock released, WhatsApp order_status enqueued
    const okRes = await app.inject({
      method: "POST",
      url: "/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": validSig,
        "x-razorpay-event-id": "evt_1001",
      },
      payload,
    });
    expect(okRes.statusCode).toBe(200);
    expect(repo.order.status).toBe("PAID");
    expect(repo.order.razorpayPaymentId).toBe("pay_RzpTest001");
    expect(repo.order.platformFeePaise).toBe(7495);
    expect(repo.stockAvailable).toBe(0);
    expect(await lockService.getLockOwner(repo.order.itemId)).toBeNull();
    expect(outboundJobs).toHaveLength(1);
    expect(outboundJobs[0]?.kind).toBe("ORDER_STATUS");

    // Duplicate webhook retry -> 200 duplicate:true, stock NOT decremented again
    const dupRes = await app.inject({
      method: "POST",
      url: "/webhooks/razorpay",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": validSig,
        "x-razorpay-event-id": "evt_1001",
      },
      payload,
    });
    expect(dupRes.statusCode).toBe(200);
    expect(dupRes.json()).toEqual({ received: true, duplicate: true });
    expect(repo.stockAvailable).toBe(0);
    expect(outboundJobs).toHaveLength(1);

    await app.close();
  });
});