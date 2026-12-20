import { and, type BoliDb, buyers, eq, items, orders } from "@boli/db";
import type {
  OrderStatus,
  RazorpayPaymentEntity,
  WhatsappOutboundJobData,
} from "@boli/shared";
import { extractOrderReferenceIdFromRazorpayPayment } from "@boli/shared";
import type { InventoryLockService } from "./inventory-lock";

/**
 * Pure integer basis-points calculation in paise (default 500 bps = 5%).
 */
export function calculatePlatformFeePaise(
  amountPaise: number,
  feeBps: number = 500,
): number {
  return Math.floor((amountPaise * feeBps + 5_000) / 10_000);
}

export interface MarkOrderPaidInput {
  referenceId: string;
  razorpayPaymentId: string;
  paidAmountPaise: number;
  platformFeePaise: number;
}

export type MarkOrderPaidTxResult =
  | { outcome: "ORDER_NOT_FOUND" }
  | { outcome: "ALREADY_PAID"; orderId: string }
  | { outcome: "INVALID_STATUS"; status: OrderStatus }
  | { outcome: "AMOUNT_MISMATCH"; expectedPaise: number; receivedPaise: number }
  | { outcome: "OUT_OF_STOCK"; itemId: string }
  | {
      outcome: "PAID";
      orderId: string;
      itemId: string;
      referenceId: string;
      buyerWhatsAppPhone: string | null;
      remainingStock: number;
    };

export interface RazorpayReconciliationRepository {
  markOrderPaidAndDecrementStock(
    input: MarkOrderPaidInput,
  ): Promise<MarkOrderPaidTxResult>;
}

export class DrizzleRazorpayReconciliationRepository
  implements RazorpayReconciliationRepository
{
  constructor(private readonly db: BoliDb) {}

  async markOrderPaidAndDecrementStock(
    input: MarkOrderPaidInput,
  ): Promise<MarkOrderPaidTxResult> {
    return this.db.transaction(async (tx) => {
      const [order] = await tx
        .select({
          id: orders.id,
          referenceId: orders.referenceId,
          itemId: orders.itemId,
          buyerId: orders.buyerId,
          amountPaise: orders.amountPaise,
          status: orders.status,
        })
        .from(orders)
        .where(eq(orders.referenceId, input.referenceId))
        .limit(1);

      if (!order) {
        return { outcome: "ORDER_NOT_FOUND" };
      }

      if (order.status === "PAID") {
        return { outcome: "ALREADY_PAID", orderId: order.id };
      }

      if (order.status !== "LOCKED") {
        return { outcome: "INVALID_STATUS", status: order.status };
      }

      if (order.amountPaise !== input.paidAmountPaise) {
        return {
          outcome: "AMOUNT_MISMATCH",
          expectedPaise: order.amountPaise,
          receivedPaise: input.paidAmountPaise,
        };
      }

      const [item] = await tx
        .select({
          id: items.id,
          stockAvailable: items.stockAvailable,
        })
        .from(items)
        .where(eq(items.id, order.itemId))
        .limit(1);

      if (!item || item.stockAvailable <= 0) {
        return { outcome: "OUT_OF_STOCK", itemId: order.itemId };
      }

      const updatedOrders = await tx
        .update(orders)
        .set({
          status: "PAID",
          razorpayPaymentId: input.razorpayPaymentId,
          platformFeePaise: input.platformFeePaise,
        })
        .where(and(eq(orders.id, order.id), eq(orders.status, "LOCKED")))
        .returning({ id: orders.id });

      if (updatedOrders.length === 0) {
        return { outcome: "ALREADY_PAID", orderId: order.id };
      }

      const nextStock = item.stockAvailable - 1;
      const updatedItems = await tx
        .update(items)
        .set({ stockAvailable: nextStock })
        .where(
          and(
            eq(items.id, item.id),
            eq(items.stockAvailable, item.stockAvailable),
          ),
        )
        .returning({ stockAvailable: items.stockAvailable });

      if (updatedItems.length === 0) {
        throw new Error(`Concurrent stock modification for item=${item.id}`);
      }

      const [buyer] = await tx
        .select({ whatsappPhone: buyers.whatsappPhone })
        .from(buyers)
        .where(eq(buyers.id, order.buyerId))
        .limit(1);

      return {
        outcome: "PAID",
        orderId: order.id,
        itemId: order.itemId,
        referenceId: order.referenceId,
        buyerWhatsAppPhone: buyer?.whatsappPhone ?? null,
        remainingStock: nextStock,
      };
    });
  }
}

export type RazorpayReconciliationOutcome =
  | { outcome: "MISSING_REFERENCE_ID"; paymentId: string }
  | MarkOrderPaidTxResult;

export interface RazorpayReconciliationServiceDeps {
  repo: RazorpayReconciliationRepository;
  lockService: Pick<InventoryLockService, "releaseLock">;
  enqueueWhatsAppOutbound: (job: WhatsappOutboundJobData) => Promise<void>;
  platformFeeBps?: number;
}

export class RazorpayReconciliationService {
  private readonly platformFeeBps: number;

  constructor(private readonly deps: RazorpayReconciliationServiceDeps) {
    this.platformFeeBps = deps.platformFeeBps ?? 500;
  }

  async handlePaymentCaptured(
    payment: RazorpayPaymentEntity,
  ): Promise<RazorpayReconciliationOutcome> {
    const referenceId = extractOrderReferenceIdFromRazorpayPayment(payment);
    if (!referenceId) {
      return { outcome: "MISSING_REFERENCE_ID", paymentId: payment.id };
    }

    const platformFeePaise = calculatePlatformFeePaise(
      payment.amount,
      this.platformFeeBps,
    );

    const txResult = await this.deps.repo.markOrderPaidAndDecrementStock({
      referenceId,
      razorpayPaymentId: payment.id,
      paidAmountPaise: payment.amount,
      platformFeePaise,
    });

    if (txResult.outcome !== "PAID") {
      return txResult;
    }

    await this.deps.lockService.releaseLock(txResult.itemId, txResult.orderId);

    if (txResult.buyerWhatsAppPhone) {
      await this.deps.enqueueWhatsAppOutbound({
        kind: "ORDER_STATUS",
        payload: {
          toPhone: txResult.buyerWhatsAppPhone,
          referenceId: txResult.referenceId,
          status: "processing",
          description: `Payment received! Order ${txResult.referenceId} is confirmed and being prepared for dispatch.`,
        },
      });
    }

    return txResult;
  }
}