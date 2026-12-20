import { type BoliDb, buyers, eq, items, orders, sellers } from "@boli/db";
import type {
  BuyerAddress,
  LogisticsDispatchJobData,
  OrderStatus,
  ShiprocketTrackingEvent,
} from "@boli/shared";
import type { ShiprocketService } from "./shiprocket";

export interface DispatchOrderRecord {
  orderId: string;
  referenceId: string;
  status: OrderStatus;
  amountPaise: number;
  awbCode: string | null;
  createdAtIso: string;
  sellerPickupPincode: string | null;
  itemCode: string;
  itemTitle: string;
  buyerName: string | null;
  buyerPhone: string | null;
  buyerAddress: BuyerAddress | null;
}

export interface LogisticsDispatchRepository {
  findOrderForDispatch(
    lookup: LogisticsDispatchJobData,
  ): Promise<DispatchOrderRecord | null>;
  markOrderShipped(orderId: string, awbCode: string): Promise<boolean>;
  findOrderByAwbOrReference(
    awbCode: string,
    referenceId?: string,
  ): Promise<{ orderId: string; referenceId: string; status: OrderStatus; awbCode: string | null } | null>;
  updateOrderStatusFromTracking(
    orderId: string,
    status: OrderStatus,
    awbCode?: string,
  ): Promise<void>;
}

export interface OrderShippedNotification {
  orderId: string;
  referenceId: string;
  buyerPhone: string;
  awbCode: string;
  courierName: string;
}

export interface LogisticsDispatchLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
}

export type DispatchOutcome =
  | { outcome: "ORDER_NOT_FOUND" }
  | { outcome: "ALREADY_DISPATCHED"; orderId: string; awbCode: string }
  | { outcome: "SKIPPED_NOT_PAID"; orderId: string; status: OrderStatus }
  | { outcome: "MISSING_ADDRESS_FALLBACK"; orderId: string; reason: string }
  | { outcome: "UNSERVICEABLE_FALLBACK"; orderId: string; reason: string }
  | {
      outcome: "SHIPPED";
      orderId: string;
      referenceId: string;
      awbCode: string;
      courierName: string;
    };

export type TrackingSyncOutcome =
  | { outcome: "ORDER_NOT_FOUND"; awbCode: string }
  | {
      outcome: "SYNCED";
      orderId: string;
      awbCode: string;
      carrierStatus: string;
      orderStatus: OrderStatus;
    };

export interface LogisticsDispatchServiceOptions {
  repo: LogisticsDispatchRepository;
  shiprocket: ShiprocketService;
  defaultPickupLocation?: string;
  notifyOrderShipped?: (notification: OrderShippedNotification) => Promise<void>;
  logger?: LogisticsDispatchLogger;
}

export class LogisticsDispatchService {
  private readonly defaultPickupLocation: string;

  constructor(private readonly options: LogisticsDispatchServiceOptions) {
    this.defaultPickupLocation = options.defaultPickupLocation ?? "Primary";
  }

  async dispatchOrder(
    lookup: LogisticsDispatchJobData,
  ): Promise<DispatchOutcome> {
    const order = await this.options.repo.findOrderForDispatch(lookup);
    if (!order) {
      return { outcome: "ORDER_NOT_FOUND" };
    }

    if (order.awbCode) {
      return {
        outcome: "ALREADY_DISPATCHED",
        orderId: order.orderId,
        awbCode: order.awbCode,
      };
    }

    if (order.status !== "PAID") {
      return {
        outcome: "SKIPPED_NOT_PAID",
        orderId: order.orderId,
        status: order.status,
      };
    }

    if (!order.buyerAddress || !/^\d{6}$/.test(order.buyerAddress.pincode)) {
      this.options.logger?.warn(
        { orderId: order.orderId, referenceId: order.referenceId },
        "Skipping Shiprocket dispatch: buyer address or pincode missing",
      );
      return {
        outcome: "MISSING_ADDRESS_FALLBACK",
        orderId: order.orderId,
        reason: "Buyer shipping address or 6-digit pincode is missing",
      };
    }

    if (!order.sellerPickupPincode || !/^\d{6}$/.test(order.sellerPickupPincode)) {
      this.options.logger?.warn(
        { orderId: order.orderId, referenceId: order.referenceId },
        "Skipping Shiprocket dispatch: seller pickup pincode missing",
      );
      return {
        outcome: "MISSING_ADDRESS_FALLBACK",
        orderId: order.orderId,
        reason: "Seller pickup pincode is not configured",
      };
    }

    const serviceability = await this.options.shiprocket.checkServiceability({
      pickupPincode: order.sellerPickupPincode,
      deliveryPincode: order.buyerAddress.pincode,
      weightKg: 0.5,
      cod: false,
    });

    if (!serviceability.serviceable) {
      this.options.logger?.warn(
        {
          orderId: order.orderId,
          referenceId: order.referenceId,
          deliveryPincode: order.buyerAddress.pincode,
          reason: serviceability.reason,
        },
        "Shiprocket pincode unserviceable; leaving order PAID for manual fallback",
      );
      return {
        outcome: "UNSERVICEABLE_FALLBACK",
        orderId: order.orderId,
        reason: serviceability.reason ?? "Delivery pincode is not serviceable",
      };
    }

    const shipment = await this.options.shiprocket.createOrderAndAssignAwb({
      referenceId: order.referenceId,
      orderDateIso: order.createdAtIso,
      pickupLocation: this.defaultPickupLocation,
      buyerName: order.buyerName ?? order.buyerAddress.fullName ?? "Buyer",
      buyerPhone: order.buyerPhone ?? order.buyerAddress.phone ?? "9999999999",
      buyerAddress: order.buyerAddress,
      itemCode: order.itemCode,
      itemTitle: order.itemTitle,
      amountPaise: order.amountPaise,
      courierCompanyId: serviceability.courierCompanyId,
      weightKg: 0.5,
    });

    await this.options.repo.markOrderShipped(order.orderId, shipment.awbCode);

    if (this.options.notifyOrderShipped && order.buyerPhone) {
      try {
        await this.options.notifyOrderShipped({
          orderId: order.orderId,
          referenceId: order.referenceId,
          buyerPhone: order.buyerPhone,
          awbCode: shipment.awbCode,
          courierName: shipment.courierName,
        });
      } catch (err) {
        this.options.logger?.error(
          { orderId: order.orderId, awbCode: shipment.awbCode, err },
          "Failed to send WhatsApp shipped order_status notification",
        );
      }
    }

    this.options.logger?.info(
      {
        orderId: order.orderId,
        referenceId: order.referenceId,
        awbCode: shipment.awbCode,
        courierName: shipment.courierName,
      },
      "Dispatched order via Shiprocket and updated status to SHIPPED",
    );

    return {
      outcome: "SHIPPED",
      orderId: order.orderId,
      referenceId: order.referenceId,
      awbCode: shipment.awbCode,
      courierName: shipment.courierName,
    };
  }

  async handleTrackingEvent(
    event: ShiprocketTrackingEvent,
  ): Promise<TrackingSyncOutcome> {
    const existing = await this.options.repo.findOrderByAwbOrReference(
      event.awbCode,
      event.referenceId,
    );
    if (!existing) {
      return { outcome: "ORDER_NOT_FOUND", awbCode: event.awbCode };
    }

    let nextStatus: OrderStatus = existing.status;
    if (
      event.currentStatus.includes("CANCEL") ||
      event.currentStatus.includes("RTO")
    ) {
      nextStatus = "CANCELLED";
    } else if (existing.status === "PAID" || !existing.awbCode) {
      nextStatus = "SHIPPED";
    }

    if (nextStatus !== existing.status || !existing.awbCode) {
      await this.options.repo.updateOrderStatusFromTracking(
        existing.orderId,
        nextStatus,
        event.awbCode,
      );
    }

    this.options.logger?.info(
      {
        orderId: existing.orderId,
        awbCode: event.awbCode,
        carrierStatus: event.currentStatus,
        orderStatus: nextStatus,
      },
      "Synced Shiprocket tracking scan",
    );

    return {
      outcome: "SYNCED",
      orderId: existing.orderId,
      awbCode: event.awbCode,
      carrierStatus: event.currentStatus,
      orderStatus: nextStatus,
    };
  }
}

export async function sendWhatsAppShippedOrderStatus(params: {
  phoneNumberId: string;
  accessToken: string;
  notification: OrderShippedNotification;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? fetch;
  const res = await fetchFn(
    `https://graph.facebook.com/v22.0/${params.phoneNumberId}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: params.notification.buyerPhone,
        type: "interactive",
        interactive: {
          type: "order_status",
          body: {
            text: `Your order ${params.notification.referenceId} has shipped via ${params.notification.courierName}. Tracking AWB: ${params.notification.awbCode}`,
          },
          action: {
            name: "review_order",
            parameters: {
              reference_id: params.notification.referenceId,
              order: {
                status: "shipped",
                description: `AWB ${params.notification.awbCode} (${params.notification.courierName})`,
              },
            },
          },
        },
      }),
    },
  );

  if (!res.ok) {
    throw new Error(`WhatsApp order_status API returned HTTP ${res.status}`);
  }
}

export class DrizzleLogisticsDispatchRepository
  implements LogisticsDispatchRepository
{
  constructor(private readonly db: BoliDb) {}

  async findOrderForDispatch(
    lookup: LogisticsDispatchJobData,
  ): Promise<DispatchOrderRecord | null> {
    const condition = lookup.orderId
      ? eq(orders.id, lookup.orderId)
      : lookup.referenceId
        ? eq(orders.referenceId, lookup.referenceId)
        : lookup.razorpayPaymentId
          ? eq(orders.razorpayPaymentId, lookup.razorpayPaymentId)
          : null;

    if (!condition) return null;

    const rows = await this.db
      .select({
        orderId: orders.id,
        referenceId: orders.referenceId,
        status: orders.status,
        amountPaise: orders.amountPaise,
        awbCode: orders.awbCode,
        createdAt: orders.createdAt,
        sellerPickupPincode: sellers.pickupPincode,
        itemCode: items.code,
        itemTitle: items.title,
        buyerName: buyers.name,
        buyerPhone: buyers.whatsappPhone,
        buyerAddress: buyers.defaultAddressJson,
      })
      .from(orders)
      .innerJoin(sellers, eq(orders.sellerId, sellers.id))
      .innerJoin(items, eq(orders.itemId, items.id))
      .innerJoin(buyers, eq(orders.buyerId, buyers.id))
      .where(condition)
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      orderId: row.orderId,
      referenceId: row.referenceId,
      status: row.status,
      amountPaise: row.amountPaise,
      awbCode: row.awbCode,
      createdAtIso: row.createdAt.toISOString(),
      sellerPickupPincode: row.sellerPickupPincode,
      itemCode: row.itemCode,
      itemTitle: row.itemTitle,
      buyerName: row.buyerName,
      buyerPhone: row.buyerPhone,
      buyerAddress: row.buyerAddress,
    };
  }

  async markOrderShipped(orderId: string, awbCode: string): Promise<boolean> {
    const updated = await this.db
      .update(orders)
      .set({ status: "SHIPPED", awbCode })
      .where(eq(orders.id, orderId))
      .returning({ id: orders.id });

    return updated.length > 0;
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
    const byAwb = await this.db
      .select({
        orderId: orders.id,
        referenceId: orders.referenceId,
        status: orders.status,
        awbCode: orders.awbCode,
      })
      .from(orders)
      .where(eq(orders.awbCode, awbCode))
      .limit(1);

    if (byAwb[0]) return byAwb[0];

    if (!referenceId) return null;

    const byRef = await this.db
      .select({
        orderId: orders.id,
        referenceId: orders.referenceId,
        status: orders.status,
        awbCode: orders.awbCode,
      })
      .from(orders)
      .where(eq(orders.referenceId, referenceId))
      .limit(1);

    return byRef[0] ?? null;
  }

  async updateOrderStatusFromTracking(
    orderId: string,
    status: OrderStatus,
    awbCode?: string,
  ): Promise<void> {
    await this.db
      .update(orders)
      .set(awbCode ? { status, awbCode } : { status })
      .where(eq(orders.id, orderId));
  }
}