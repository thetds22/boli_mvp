import type {
  BuyerAddress,
  IncomingWhatsAppEvent,
  WhatsappOutboundJobData,
} from "@boli/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { InMemoryIdempotencyStore } from "../services/idempotency";
import { computeMetaHmacSignature } from "../services/webhook-signature";
import {
  type CheckoutOrderContext,
  type WhatsAppCheckoutRepository,
  WhatsAppCheckoutService,
} from "../services/whatsapp-checkout";
import {
  buildWhatsAppAddressFlowPayload,
  buildWhatsAppOrderDetailsPayload,
  buildWhatsAppOrderStatusPayload,
} from "../services/whatsapp-cloud";

const SAMPLE_ADDRESS: BuyerAddress = {
  fullName: "Priya Sharma",
  phone: "919876543210",
  line1: "42 Linking Road, Bandra West",
  city: "Mumbai",
  state: "Maharashtra",
  pincode: "400050",
};

class InMemoryWhatsAppCheckoutRepo implements WhatsAppCheckoutRepository {
  public context: CheckoutOrderContext = {
    order: {
      id: "order-1",
      referenceId: "BOLI_9X82K",
      amountPaise: 149900,
      status: "LOCKED",
      expiresAt: new Date(Date.now() + 300_000),
    },
    item: {
      id: "item-1",
      code: "101",
      title: "Banarasi Silk Dupatta",
    },
    buyer: {
      id: "buyer-1",
      whatsappPhone: null,
      defaultAddressJson: null,
    },
  };

  async findCheckoutContextByReferenceId(
    referenceId: string,
  ): Promise<CheckoutOrderContext | null> {
    return referenceId === this.context.order.referenceId ? this.context : null;
  }

  async attachBuyerWhatsAppPhone(
    _buyerId: string,
    whatsappPhone: string,
  ): Promise<void> {
    this.context.buyer.whatsappPhone = whatsappPhone;
  }

  async saveBuyerAddressAndPhone(
    _buyerId: string,
    whatsappPhone: string,
    address: BuyerAddress,
  ): Promise<void> {
    this.context.buyer.whatsappPhone = whatsappPhone;
    this.context.buyer.defaultAddressJson = address;
  }
}

describe("WhatsApp Checkout Pipeline & Payload Builders", () => {
  it("builds native India order_details UPI card strictly in integer paise", () => {
    const payload = buildWhatsAppOrderDetailsPayload({
      toPhone: "+919876543210",
      referenceId: "BOLI_9X82K",
      paymentConfigName: "boli_razorpay_upi",
      itemCode: "101",
      itemTitle: "Banarasi Silk Dupatta",
      amountPaise: 149900,
      expiresAtUnixSec: 1_760_000_000,
    });

    expect(payload["to"]).toBe("919876543210");
    const interactive = payload["interactive"] as {
      type: string;
      action: {
        name: string;
        parameters: {
          reference_id: string;
          currency: string;
          payment_configuration: string;
          total_amount: { value: number; offset: number };
          order: { subtotal: { value: number; offset: number } };
        };
      };
    };

    expect(interactive.type).toBe("order_details");
    expect(interactive.action.name).toBe("review_and_pay");
    expect(interactive.action.parameters.reference_id).toBe("BOLI_9X82K");
    expect(interactive.action.parameters.currency).toBe("INR");
    expect(interactive.action.parameters.total_amount).toEqual({
      value: 149900,
      offset: 100,
    });
    expect(interactive.action.parameters.order.subtotal).toEqual({
      value: 149900,
      offset: 100,
    });
  });

  it("builds WhatsApp Flow address capture and order_status payloads", () => {
    const flowPayload = buildWhatsAppAddressFlowPayload({
      toPhone: "919876543210",
      referenceId: "BOLI_9X82K",
      flowId: "flow_addr_1",
      itemTitle: "Banarasi Silk Dupatta",
      amountPaise: 149900,
    });
    expect((flowPayload["interactive"] as { type: string }).type).toBe("flow");

    const statusPayload = buildWhatsAppOrderStatusPayload({
      toPhone: "919876543210",
      referenceId: "BOLI_9X82K",
      status: "processing",
      description: "Payment received!",
    });
    expect((statusPayload["interactive"] as { type: string }).type).toBe(
      "order_status",
    );
  });

  it("triggers Address Flow for new buyer, then sends UPI order_details after nfm_reply", async () => {
    const repo = new InMemoryWhatsAppCheckoutRepo();
    const enqueued: WhatsappOutboundJobData[] = [];

    const service = new WhatsAppCheckoutService({
      repo,
      enqueueWhatsAppOutbound: async (job) => {
        enqueued.push(job);
      },
      paymentConfigName: "boli_razorpay_upi",
      addressFlowId: "flow_addr_1",
    });

    // Step 1: Buyer clicks wa.me link -> no saved address -> receives ADDRESS_FLOW
    const first = await service.handleIncomingEvent({
      kind: "PAY_LINK",
      eventId: "wa_msg:wamid.1",
      messageId: "wamid.1",
      whatsappPhone: "919876543210",
      referenceId: "BOLI_9X82K",
      receivedAtMs: Date.now(),
    });

    expect(first).toEqual({
      outcome: "SENT_ADDRESS_FLOW",
      referenceId: "BOLI_9X82K",
    });
    expect(enqueued[0]?.kind).toBe("ADDRESS_FLOW");

    // Step 2: Buyer submits WhatsApp Flow address -> saved + receives ORDER_DETAILS
    const second = await service.handleIncomingEvent({
      kind: "ADDRESS_SUBMISSION",
      eventId: "wa_msg:wamid.2",
      messageId: "wamid.2",
      whatsappPhone: "919876543210",
      referenceId: "BOLI_9X82K",
      address: SAMPLE_ADDRESS,
      receivedAtMs: Date.now(),
    });

    expect(second).toEqual({
      outcome: "SENT_ORDER_DETAILS",
      referenceId: "BOLI_9X82K",
    });
    expect(repo.context.buyer.defaultAddressJson?.pincode).toBe("400050");
    expect(enqueued[1]?.kind).toBe("ORDER_DETAILS");

    // Step 3: Returning buyer with saved address skips Flow and gets ORDER_DETAILS directly
    const third = await service.handleIncomingEvent({
      kind: "PAY_LINK",
      eventId: "wa_msg:wamid.3",
      messageId: "wamid.3",
      whatsappPhone: "919876543210",
      referenceId: "BOLI_9X82K",
      receivedAtMs: Date.now(),
    });
    expect(third).toEqual({
      outcome: "SENT_ORDER_DETAILS",
      referenceId: "BOLI_9X82K",
    });
    expect(enqueued[2]?.kind).toBe("ORDER_DETAILS");
  });

  it("ingests WhatsApp PAY_BOLI_... and nfm_reply via POST /webhooks/meta with idempotency", async () => {
    const secret = "test_meta_secret";
    const received: IncomingWhatsAppEvent[] = [];

    const app = buildApp({
      metaAppSecret: secret,
      metaWebhookVerifyToken: "verify_123",
      idempotencyStore: new InMemoryIdempotencyStore(),
      onWhatsAppMessage: async (ev) => {
        received.push(ev);
      },
      logger: false,
    });

    const payPayload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba_1",
          changes: [
            {
              field: "messages",
              value: {
                contacts: [{ wa_id: "919876543210", profile: { name: "Priya" } }],
                messages: [
                  {
                    id: "wamid.pay1",
                    from: "919876543210",
                    type: "text",
                    text: { body: "PAY_BOLI_9X82K" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const sig = computeMetaHmacSignature(payPayload, secret);

    const res1 = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sig,
      },
      payload: payPayload,
    });
    expect(res1.statusCode).toBe(200);

    // Duplicate delivery of wamid.pay1 must be ignored
    const resDup = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sig,
      },
      payload: payPayload,
    });
    expect(resDup.statusCode).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0]?.kind).toBe("PAY_LINK");
    expect(received[0]?.referenceId).toBe("BOLI_9X82K");

    // Flow nfm_reply submission
    const flowPayload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba_1",
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    id: "wamid.flow1",
                    from: "919876543210",
                    type: "interactive",
                    interactive: {
                      type: "nfm_reply",
                      nfm_reply: {
                        response_json: JSON.stringify({
                          flow_token: "BOLI_9X82K",
                          full_name: "Priya Sharma",
                          address_line1: "42 Linking Road",
                          city: "Mumbai",
                          state: "Maharashtra",
                          pincode: "400050",
                        }),
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const resFlow = await app.inject({
      method: "POST",
      url: "/webhooks/meta",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": computeMetaHmacSignature(flowPayload, secret),
      },
      payload: flowPayload,
    });
    expect(resFlow.statusCode).toBe(200);
    expect(received).toHaveLength(2);
    expect(received[1]?.kind).toBe("ADDRESS_SUBMISSION");

    await app.close();
  });
});