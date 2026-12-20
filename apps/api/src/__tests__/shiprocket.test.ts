import type {
  LogisticsDispatchJobData,
  OrderStatus,
  ShiprocketTrackingEvent,
} from "@boli/shared";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { shiprocketWebhookRoutes } from "../routes/webhooks-shiprocket";
import { InMemoryIdempotencyStore } from "../services/idempotency";
import {
  type DispatchOrderRecord,
  type LogisticsDispatchRepository,
  LogisticsDispatchService,
  type OrderShippedNotification,
} from "../services/logistics-dispatch";
import { ShiprocketClient } from "../services/shiprocket";

class InMemoryLogisticsRepo implements LogisticsDispatchRepository {
  public readonly records = new Map<string, DispatchOrderRecord>();

  seed(record: DispatchOrderRecord): void {
    this.records.set(record.orderId, record);
  }

  async findOrderForDispatch(
    lookup: LogisticsDispatchJobData,
  ): Promise<DispatchOrderRecord | null> {
    for (const rec of this.records.values()) {
      if (lookup.orderId && rec.orderId === lookup.orderId) return rec;
      if (lookup.referenceId && rec.referenceId === lookup.referenceId) return rec;
    }
    return null;
  }

  async markOrderShipped(orderId: string, awbCode: string): Promise<boolean> {
    const rec = this.records.get(orderId);
    if (!rec) return false;
    this.records.set(orderId, { ...rec, status: "SHIPPED", awbCode });
    return true;
  }

  async findOrderByAwbOrReference(
    awbCode: string,
    referenceId?: string,
  ): Promise<{
    orderId: string;
    referenceId: string;
    status: OrderStatus;
    awbCode: string | null;
  } | null> {
    for (const rec of this.records.values()) {
      if (rec.awbCode === awbCode || (referenceId && rec.referenceId === referenceId)) {
        return {
          orderId: rec.orderId,
          referenceId: rec.referenceId,
          status: rec.status,
          awbCode: rec.awbCode,
        };
      }
    }
    return null;
  }

  async updateOrderStatusFromTracking(
    orderId: string,
    status: OrderStatus,
    awbCode?: string,
  ): Promise<void> {
    const rec = this.records.get(orderId);
    if (!rec) return;
    this.records.set(orderId, {
      ...rec,
      status,
      awbCode: awbCode ?? rec.awbCode,
    });
  }
}

const ORDER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function makePaidOrder(): DispatchOrderRecord {
  return {
    orderId: ORDER_ID,
    referenceId: "BOLI_9X82K",
    status: "PAID",
    amountPaise: 149900,
    awbCode: null,
    createdAtIso: "2026-12-20T10:00:00.000Z",
    sellerPickupPincode: "400050",
    itemCode: "101",
    itemTitle: "Handloom Silk Dupatta",
    buyerName: "Ananya Sharma",
    buyerPhone: "919876543210",
    buyerAddress: {
      fullName: "Ananya Sharma",
      phone: "9876543210",
      line1: "14 Pali Hill",
      city: "Mumbai",
      state: "Maharashtra",
      pincode: "400051",
    },
  };
}

describe("ShiprocketClient & LogisticsDispatchService", () => {
  it("caches auth token, checks serviceability, generates AWB, marks SHIPPED, and notifies WhatsApp", async () => {
    let loginCalls = 0;
    const mockFetch = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith("/auth/login")) {
        loginCalls += 1;
        return new Response(JSON.stringify({ token: "sr_jwt_cached_token" }), {
          status: 200,
        });
      }
      if (target.includes("/courier/serviceability/")) {
        return new Response(
          JSON.stringify({
            status: 200,
            data: {
              available_courier_companies: [
                {
                  courier_company_id: 24,
                  courier_name: "Delhivery Air",
                  rate: 72.5,
                  estimated_delivery_days: "3",
                },
                {
                  courier_company_id: 19,
                  courier_name: "Bluedart Surface",
                  rate: 95,
                  estimated_delivery_days: "4",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (target.endsWith("/orders/create/adhoc")) {
        return new Response(
          JSON.stringify({ order_id: 991001, shipment_id: 882002 }),
          { status: 200 },
        );
      }
      if (target.endsWith("/courier/assign/awb")) {
        return new Response(
          JSON.stringify({
            awb_assign_status: 1,
            response: {
              data: {
                awb_code: "AWB_DEL_778899",
                courier_name: "Delhivery Air",
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const client = new ShiprocketClient({
      email: "ops@boli.in",
      password: "secret_password",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const repo = new InMemoryLogisticsRepo();
    repo.seed(makePaidOrder());
    const notifications: OrderShippedNotification[] = [];

    const service = new LogisticsDispatchService({
      repo,
      shiprocket: client,
      notifyOrderShipped: async (n) => {
        notifications.push(n);
      },
    });

    const result = await service.dispatchOrder({ orderId: ORDER_ID });

    expect(result).toEqual({
      outcome: "SHIPPED",
      orderId: ORDER_ID,
      referenceId: "BOLI_9X82K",
      awbCode: "AWB_DEL_778899",
      courierName: "Delhivery Air",
    });
    expect(loginCalls).toBe(1);
    expect(repo.records.get(ORDER_ID)?.status).toBe("SHIPPED");
    expect(repo.records.get(ORDER_ID)?.awbCode).toBe("AWB_DEL_778899");
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.awbCode).toBe("AWB_DEL_778899");
  });

  it("falls back cleanly without marking SHIPPED when delivery pincode is unserviceable", async () => {
    const repo = new InMemoryLogisticsRepo();
    repo.seed(makePaidOrder());

    const createOrderSpy = vi.fn();
    const service = new LogisticsDispatchService({
      repo,
      shiprocket: {
        checkServiceability: vi.fn(async () => ({
          serviceable: false,
          reason: "Remote pincode currently unserviceable",
        })),
        createOrderAndAssignAwb: createOrderSpy,
      },
    });

    const result = await service.dispatchOrder({ orderId: ORDER_ID });

    expect(result).toEqual({
      outcome: "UNSERVICEABLE_FALLBACK",
      orderId: ORDER_ID,
      reason: "Remote pincode currently unserviceable",
    });
    expect(createOrderSpy).not.toHaveBeenCalled();
    expect(repo.records.get(ORDER_ID)?.status).toBe("PAID");
    expect(repo.records.get(ORDER_ID)?.awbCode).toBeNull();
  });

  it("validates POST /webhooks/shiprocket token guard and enforces SHIPROCKET idempotency", async () => {
    const app = Fastify({ logger: false });
    const receivedEvents: ShiprocketTrackingEvent[] = [];

    app.register(shiprocketWebhookRoutes, {
      webhookToken: "sr_secret_token_123",
      idempotencyStore: new InMemoryIdempotencyStore(),
      onTrackingEvent: async (evt) => {
        receivedEvents.push(evt);
      },
    });

    const payload = {
      awb: "AWB_DEL_778899",
      courier_name: "Delhivery Air",
      current_status: "IN TRANSIT",
      current_status_id: 18,
      current_timestamp: "2026-12-20 14:30:00",
      order_id: "BOLI_9X82K",
    };

    const unauth = await app.inject({
      method: "POST",
      url: "/webhooks/shiprocket",
      headers: { "x-api-key": "wrong_token" },
      payload,
    });
    expect(unauth.statusCode).toBe(401);

    const first = await app.inject({
      method: "POST",
      url: "/webhooks/shiprocket",
      headers: { "x-api-key": "sr_secret_token_123" },
      payload,
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ received: true, duplicate: false });

    const retry = await app.inject({
      method: "POST",
      url: "/webhooks/shiprocket",
      headers: { "x-api-key": "sr_secret_token_123" },
      payload,
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toMatchObject({ received: true, duplicate: true });
    expect(receivedEvents).toHaveLength(1);
    expect(receivedEvents[0]?.awbCode).toBe("AWB_DEL_778899");

    await app.close();
  });
});