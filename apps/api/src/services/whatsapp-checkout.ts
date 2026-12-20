import { type BoliDb, buyers, eq, items, orders } from "@boli/db";
import type {
  BuyerAddress,
  IncomingWhatsAppEvent,
  OrderStatus,
  WhatsappOutboundJobData,
} from "@boli/shared";

export interface CheckoutOrderContext {
  order: {
    id: string;
    referenceId: string;
    amountPaise: number;
    status: OrderStatus;
    expiresAt: Date;
  };
  item: {
    id: string;
    code: string;
    title: string;
  };
  buyer: {
    id: string;
    whatsappPhone: string | null;
    defaultAddressJson: BuyerAddress | null;
  };
}

export interface WhatsAppCheckoutRepository {
  findCheckoutContextByReferenceId(
    referenceId: string,
  ): Promise<CheckoutOrderContext | null>;
  attachBuyerWhatsAppPhone(buyerId: string, whatsappPhone: string): Promise<void>;
  saveBuyerAddressAndPhone(
    buyerId: string,
    whatsappPhone: string,
    address: BuyerAddress,
  ): Promise<void>;
}

export class DrizzleWhatsAppCheckoutRepository
  implements WhatsAppCheckoutRepository
{
  constructor(private readonly db: BoliDb) {}

  async findCheckoutContextByReferenceId(
    referenceId: string,
  ): Promise<CheckoutOrderContext | null> {
    const [row] = await this.db
      .select({
        orderId: orders.id,
        referenceId: orders.referenceId,
        amountPaise: orders.amountPaise,
        status: orders.status,
        expiresAt: orders.expiresAt,
        itemId: items.id,
        itemCode: items.code,
        itemTitle: items.title,
        buyerId: buyers.id,
        buyerPhone: buyers.whatsappPhone,
        buyerAddress: buyers.defaultAddressJson,
      })
      .from(orders)
      .innerJoin(items, eq(orders.itemId, items.id))
      .innerJoin(buyers, eq(orders.buyerId, buyers.id))
      .where(eq(orders.referenceId, referenceId))
      .limit(1);

    if (!row) {
      return null;
    }

    return {
      order: {
        id: row.orderId,
        referenceId: row.referenceId,
        amountPaise: row.amountPaise,
        status: row.status,
        expiresAt: row.expiresAt,
      },
      item: {
        id: row.itemId,
        code: row.itemCode,
        title: row.itemTitle,
      },
      buyer: {
        id: row.buyerId,
        whatsappPhone: row.buyerPhone,
        defaultAddressJson: row.buyerAddress,
      },
    };
  }

  async attachBuyerWhatsAppPhone(
    buyerId: string,
    whatsappPhone: string,
  ): Promise<void> {
    await this.db
      .update(buyers)
      .set({ whatsappPhone })
      .where(eq(buyers.id, buyerId));
  }

  async saveBuyerAddressAndPhone(
    buyerId: string,
    whatsappPhone: string,
    address: BuyerAddress,
  ): Promise<void> {
    await this.db
      .update(buyers)
      .set({
        whatsappPhone,
        defaultAddressJson: address,
      })
      .where(eq(buyers.id, buyerId));
  }
}

export type WhatsAppCheckoutOutcome =
  | { outcome: "ORDER_NOT_FOUND"; referenceId: string }
  | { outcome: "ORDER_NOT_LOCKED"; status: OrderStatus }
  | { outcome: "ORDER_EXPIRED"; referenceId: string }
  | { outcome: "SENT_ADDRESS_FLOW"; referenceId: string }
  | { outcome: "SENT_ORDER_DETAILS"; referenceId: string };

export interface WhatsAppCheckoutServiceDeps {
  repo: WhatsAppCheckoutRepository;
  enqueueWhatsAppOutbound: (job: WhatsappOutboundJobData) => Promise<void>;
  paymentConfigName: string;
  addressFlowId: string;
  nowFn?: () => number;
}

export class WhatsAppCheckoutService {
  private readonly nowFn: () => number;

  constructor(private readonly deps: WhatsAppCheckoutServiceDeps) {
    this.nowFn = deps.nowFn ?? (() => Date.now());
  }

  async handleIncomingEvent(
    event: IncomingWhatsAppEvent,
  ): Promise<WhatsAppCheckoutOutcome> {
    const ctx = await this.deps.repo.findCheckoutContextByReferenceId(
      event.referenceId,
    );

    if (!ctx) {
      return { outcome: "ORDER_NOT_FOUND", referenceId: event.referenceId };
    }

    if (ctx.order.status !== "LOCKED") {
      return { outcome: "ORDER_NOT_LOCKED", status: ctx.order.status };
    }

    if (ctx.order.expiresAt.getTime() <= this.nowFn()) {
      return { outcome: "ORDER_EXPIRED", referenceId: event.referenceId };
    }

    if (event.kind === "ADDRESS_SUBMISSION") {
      await this.deps.repo.saveBuyerAddressAndPhone(
        ctx.buyer.id,
        event.whatsappPhone,
        event.address,
      );

      await this.enqueueOrderDetails(ctx, event.whatsappPhone);
      return { outcome: "SENT_ORDER_DETAILS", referenceId: ctx.order.referenceId };
    }

    await this.deps.repo.attachBuyerWhatsAppPhone(
      ctx.buyer.id,
      event.whatsappPhone,
    );

    if (!ctx.buyer.defaultAddressJson) {
      await this.deps.enqueueWhatsAppOutbound({
        kind: "ADDRESS_FLOW",
        payload: {
          toPhone: event.whatsappPhone,
          referenceId: ctx.order.referenceId,
          flowId: this.deps.addressFlowId,
          itemTitle: ctx.item.title,
          amountPaise: ctx.order.amountPaise,
        },
      });
      return { outcome: "SENT_ADDRESS_FLOW", referenceId: ctx.order.referenceId };
    }

    await this.enqueueOrderDetails(ctx, event.whatsappPhone);
    return { outcome: "SENT_ORDER_DETAILS", referenceId: ctx.order.referenceId };
  }

  private async enqueueOrderDetails(
    ctx: CheckoutOrderContext,
    toPhone: string,
  ): Promise<void> {
    await this.deps.enqueueWhatsAppOutbound({
      kind: "ORDER_DETAILS",
      payload: {
        toPhone,
        referenceId: ctx.order.referenceId,
        paymentConfigName: this.deps.paymentConfigName,
        itemCode: ctx.item.code,
        itemTitle: ctx.item.title,
        amountPaise: ctx.order.amountPaise,
        expiresAtUnixSec: Math.floor(ctx.order.expiresAt.getTime() / 1000),
      },
    });
  }
}