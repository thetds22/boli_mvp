import crypto from "node:crypto";
import {
  and,
  type BoliDb,
  buyers,
  desc,
  eq,
  items,
  liveSessions,
  orders,
  sellers,
} from "@boli/db";
import {
  type IgCommentJobData,
  LOCK_EXPIRY_DELAY_MS,
  LOCK_TTL_SECONDS,
  type OrderExpiryJobData,
  type OrderStatus,
} from "@boli/shared";
import { parseLiveComment } from "./comment-parser";
import {
  buildCheckoutPrivateReplyText,
  buildWaitlistPrivateReplyText,
  IgPrivateReplyError,
  type IgPrivateReplyService,
} from "./ig-private-reply";
import type { InventoryLockService } from "./inventory-lock";

export interface ActiveSessionContext {
  seller: {
    id: string;
    igUserId: string;
    igAccessTokenEnc: string | null;
  };
  session: {
    id: string;
    activeItemId: string | null;
  };
  items: Array<{
    id: string;
    code: string;
    title: string;
    pricePaise: number;
    stockAvailable: number;
  }>;
}

export interface OrderSnapshot {
  id: string;
  referenceId: string;
  sellerId: string;
  itemId: string;
  buyerId: string;
  amountPaise: number;
  status: OrderStatus;
}

export interface ItemWithSellerContext {
  seller: {
    id: string;
    igUserId: string;
    igAccessTokenEnc: string | null;
  };
  session: {
    id: string;
    status: "LIVE" | "ENDED";
  };
  item: {
    id: string;
    code: string;
    title: string;
    pricePaise: number;
    stockAvailable: number;
  };
}

export interface CreateLockedOrderInput {
  id: string;
  referenceId: string;
  sellerId: string;
  itemId: string;
  buyerId: string;
  amountPaise: number;
  expiresAt: Date;
}

export interface OrderRepository {
  findLiveSessionByIgUserId(
    igUserId: string,
  ): Promise<ActiveSessionContext | null>;
  findItemContextById(itemId: string): Promise<ItemWithSellerContext | null>;
  upsertBuyerByIgScopedId(
    igScopedId: string,
    username: string,
  ): Promise<{ id: string }>;
  createLockedOrder(input: CreateLockedOrderInput): Promise<OrderSnapshot>;
  findOrderById(orderId: string): Promise<OrderSnapshot | null>;
  markOrderExpiredIfLocked(orderId: string): Promise<boolean>;
}

export class DrizzleOrderRepository implements OrderRepository {
  constructor(private readonly db: BoliDb) {}

  async findLiveSessionByIgUserId(
    igUserId: string,
  ): Promise<ActiveSessionContext | null> {
    const [seller] = await this.db
      .select({
        id: sellers.id,
        igUserId: sellers.igUserId,
        igAccessTokenEnc: sellers.igAccessTokenEnc,
      })
      .from(sellers)
      .where(eq(sellers.igUserId, igUserId))
      .limit(1);

    if (!seller || !seller.igUserId) {
      return null;
    }

    const [session] = await this.db
      .select({
        id: liveSessions.id,
        activeItemId: liveSessions.activeItemId,
      })
      .from(liveSessions)
      .where(
        and(
          eq(liveSessions.sellerId, seller.id),
          eq(liveSessions.status, "LIVE"),
        ),
      )
      .orderBy(desc(liveSessions.startedAt))
      .limit(1);

    if (!session) {
      return null;
    }

    const sessionItems = await this.db
      .select({
        id: items.id,
        code: items.code,
        title: items.title,
        pricePaise: items.pricePaise,
        stockAvailable: items.stockAvailable,
      })
      .from(items)
      .where(eq(items.sessionId, session.id));

    return {
      seller: {
        id: seller.id,
        igUserId: seller.igUserId,
        igAccessTokenEnc: seller.igAccessTokenEnc,
      },
      session,
      items: sessionItems,
    };
  }

  async findItemContextById(
    itemId: string,
  ): Promise<ItemWithSellerContext | null> {
    const [row] = await this.db
      .select({
        itemId: items.id,
        itemCode: items.code,
        itemTitle: items.title,
        itemPricePaise: items.pricePaise,
        itemStockAvailable: items.stockAvailable,
        sessionId: liveSessions.id,
        sessionStatus: liveSessions.status,
        sellerId: sellers.id,
        sellerIgUserId: sellers.igUserId,
        sellerIgAccessTokenEnc: sellers.igAccessTokenEnc,
      })
      .from(items)
      .innerJoin(liveSessions, eq(items.sessionId, liveSessions.id))
      .innerJoin(sellers, eq(liveSessions.sellerId, sellers.id))
      .where(eq(items.id, itemId))
      .limit(1);

    if (!row || !row.sellerIgUserId) {
      return null;
    }

    return {
      seller: {
        id: row.sellerId,
        igUserId: row.sellerIgUserId,
        igAccessTokenEnc: row.sellerIgAccessTokenEnc,
      },
      session: {
        id: row.sessionId,
        status: row.sessionStatus,
      },
      item: {
        id: row.itemId,
        code: row.itemCode,
        title: row.itemTitle,
        pricePaise: row.itemPricePaise,
        stockAvailable: row.itemStockAvailable,
      },
    };
  }

  async upsertBuyerByIgScopedId(
    igScopedId: string,
    username: string,
  ): Promise<{ id: string }> {
    const [existing] = await this.db
      .select({ id: buyers.id })
      .from(buyers)
      .where(eq(buyers.igScopedId, igScopedId))
      .limit(1);

    if (existing) {
      return existing;
    }

    const [inserted] = await this.db
      .insert(buyers)
      .values({
        igScopedId,
        name: username,
      })
      .onConflictDoNothing({ target: buyers.igScopedId })
      .returning({ id: buyers.id });

    if (inserted) {
      return inserted;
    }

    const [raced] = await this.db
      .select({ id: buyers.id })
      .from(buyers)
      .where(eq(buyers.igScopedId, igScopedId))
      .limit(1);

    if (!raced) {
      throw new Error(`Failed to upsert buyer for igScopedId=${igScopedId}`);
    }

    return raced;
  }

  async createLockedOrder(
    input: CreateLockedOrderInput,
  ): Promise<OrderSnapshot> {
    const [created] = await this.db
      .insert(orders)
      .values({
        id: input.id,
        referenceId: input.referenceId,
        sellerId: input.sellerId,
        itemId: input.itemId,
        buyerId: input.buyerId,
        amountPaise: input.amountPaise,
        platformFeePaise: 0,
        status: "LOCKED",
        expiresAt: input.expiresAt,
      })
      .returning({
        id: orders.id,
        referenceId: orders.referenceId,
        sellerId: orders.sellerId,
        itemId: orders.itemId,
        buyerId: orders.buyerId,
        amountPaise: orders.amountPaise,
        status: orders.status,
      });

    if (!created) {
      throw new Error("Failed to insert LOCKED order");
    }

    return created;
  }

  async findOrderById(orderId: string): Promise<OrderSnapshot | null> {
    const [order] = await this.db
      .select({
        id: orders.id,
        referenceId: orders.referenceId,
        sellerId: orders.sellerId,
        itemId: orders.itemId,
        buyerId: orders.buyerId,
        amountPaise: orders.amountPaise,
        status: orders.status,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    return order ?? null;
  }

  async markOrderExpiredIfLocked(orderId: string): Promise<boolean> {
    const updated = await this.db
      .update(orders)
      .set({ status: "EXPIRED" })
      .where(and(eq(orders.id, orderId), eq(orders.status, "LOCKED")))
      .returning({ id: orders.id });

    return updated.length > 0;
  }
}

export interface OrderCoordinatorLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
}

export interface OrderCoordinatorDeps {
  repo: OrderRepository;
  lockService: InventoryLockService;
  igPrivateReply: Pick<IgPrivateReplyService, "sendPrivateReply">;
  scheduleOrderExpiry: (
    data: OrderExpiryJobData,
    delayMs: number,
  ) => Promise<void>;
  whatsappCheckoutNumber: string;
  decryptAccessToken?: (encrypted: string) => string;
  logger?: OrderCoordinatorLogger;
  nowFn?: () => number;
}

export type HandleCommentOutcome =
  | { outcome: "NO_LIVE_SESSION" }
  | { outcome: "IGNORED"; reason: string }
  | { outcome: "PRICE_INQUIRY"; code: string | null }
  | { outcome: "ITEM_NOT_FOUND"; code: string }
  | { outcome: "OUT_OF_STOCK"; itemId: string }
  | { outcome: "LOCKED"; orderId: string; referenceId: string; itemId: string }
  | { outcome: "WAITLISTED"; itemId: string; position: number };

export type HandleExpiryOutcome =
  | { outcome: "ORDER_NOT_FOUND" }
  | { outcome: "SKIPPED_NOT_LOCKED"; status: OrderStatus }
  | { outcome: "EXPIRED_NO_WAITLIST" }
  | { outcome: "EXPIRED_ITEM_UNAVAILABLE" }
  | { outcome: "EXPIRED_LOCK_CONTENDED" }
  | {
      outcome: "CASCADED";
      expiredOrderId: string;
      newOrderId: string;
      newReferenceId: string;
      nextBuyerIgScopedId: string;
    };

export function generateOrderReferenceId(): string {
  const randomSuffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `BOLI_${randomSuffix}`;
}

export class OrderCoordinator {
  private readonly decryptToken: (encrypted: string) => string;
  private readonly nowFn: () => number;

  constructor(private readonly deps: OrderCoordinatorDeps) {
    this.decryptToken = deps.decryptAccessToken ?? ((token) => token);
    this.nowFn = deps.nowFn ?? (() => Date.now());
  }

  async handleLiveComment(
    comment: IgCommentJobData,
  ): Promise<HandleCommentOutcome> {
    const context = await this.deps.repo.findLiveSessionByIgUserId(
      comment.igUserId,
    );

    if (!context) {
      return { outcome: "NO_LIVE_SESSION" };
    }

    const activeItem = context.session.activeItemId
      ? context.items.find((i) => i.id === context.session.activeItemId)
      : undefined;

    const parsed = parseLiveComment(comment.text, {
      activeItemCode: activeItem?.code ?? null,
      availableCodes: context.items.map((i) => i.code),
    });

    if (parsed.type === "IGNORE") {
      return { outcome: "IGNORED", reason: parsed.reason };
    }

    if (parsed.type === "PRICE_INQUIRY") {
      return { outcome: "PRICE_INQUIRY", code: parsed.code };
    }

    const matchedItem = context.items.find(
      (i) => i.code.toUpperCase() === parsed.code.toUpperCase(),
    );

    if (!matchedItem) {
      return { outcome: "ITEM_NOT_FOUND", code: parsed.code };
    }

    if (matchedItem.stockAvailable <= 0) {
      return { outcome: "OUT_OF_STOCK", itemId: matchedItem.id };
    }

    const orderId = crypto.randomUUID();
    const referenceId = generateOrderReferenceId();
    const acquired = await this.deps.lockService.acquireLock(
      matchedItem.id,
      orderId,
      LOCK_TTL_SECONDS,
    );

    if (!acquired) {
      const position = await this.deps.lockService.enqueueWaitlist(
        matchedItem.id,
        {
          igScopedId: comment.igScopedId,
          commentId: comment.commentId,
          username: comment.username,
        },
      );

      await this.trySendPrivateReply({
        igUserId: context.seller.igUserId,
        igAccessTokenEnc: context.seller.igAccessTokenEnc,
        commentId: comment.commentId,
        messageText: buildWaitlistPrivateReplyText({
          itemCode: matchedItem.code,
          position,
        }),
      });

      return { outcome: "WAITLISTED", itemId: matchedItem.id, position };
    }

    let orderCreated = false;
    try {
      const buyer = await this.deps.repo.upsertBuyerByIgScopedId(
        comment.igScopedId,
        comment.username,
      );

      const expiresAt = new Date(this.nowFn() + LOCK_EXPIRY_DELAY_MS);
      await this.deps.repo.createLockedOrder({
        id: orderId,
        referenceId,
        sellerId: context.seller.id,
        itemId: matchedItem.id,
        buyerId: buyer.id,
        amountPaise: matchedItem.pricePaise,
        expiresAt,
      });
      orderCreated = true;

      await this.deps.scheduleOrderExpiry(
        {
          orderId,
          itemId: matchedItem.id,
          sellerId: context.seller.id,
          sessionId: context.session.id,
        },
        LOCK_EXPIRY_DELAY_MS,
      );
    } catch (err) {
      if (orderCreated) {
        await this.deps.repo
          .markOrderExpiredIfLocked(orderId)
          .catch(() => undefined);
      }
      await this.deps.lockService.releaseLock(matchedItem.id, orderId);
      throw err;
    }

    await this.trySendPrivateReply({
      igUserId: context.seller.igUserId,
      igAccessTokenEnc: context.seller.igAccessTokenEnc,
      commentId: comment.commentId,
      messageText: buildCheckoutPrivateReplyText({
        itemCode: matchedItem.code,
        itemTitle: matchedItem.title,
        pricePaise: matchedItem.pricePaise,
        whatsappNumber: this.deps.whatsappCheckoutNumber,
        orderReferenceId: referenceId,
      }),
    });

    return {
      outcome: "LOCKED",
      orderId,
      referenceId,
      itemId: matchedItem.id,
    };
  }

  async handleOrderExpiry(
    job: OrderExpiryJobData,
  ): Promise<HandleExpiryOutcome> {
    const order = await this.deps.repo.findOrderById(job.orderId);
    if (!order) {
      return { outcome: "ORDER_NOT_FOUND" };
    }

    if (order.status !== "LOCKED") {
      return { outcome: "SKIPPED_NOT_LOCKED", status: order.status };
    }

    const transitioned = await this.deps.repo.markOrderExpiredIfLocked(
      job.orderId,
    );
    if (!transitioned) {
      const latest = await this.deps.repo.findOrderById(job.orderId);
      return {
        outcome: "SKIPPED_NOT_LOCKED",
        status: latest?.status ?? order.status,
      };
    }

    await this.deps.lockService.releaseLock(job.itemId, job.orderId);

    const itemContext = await this.deps.repo.findItemContextById(job.itemId);
    if (!itemContext || itemContext.item.stockAvailable <= 0) {
      return { outcome: "EXPIRED_ITEM_UNAVAILABLE" };
    }

    const nextWaitlisted = await this.deps.lockService.popNextWaitlisted(
      job.itemId,
    );
    if (!nextWaitlisted) {
      return { outcome: "EXPIRED_NO_WAITLIST" };
    }

    const newOrderId = crypto.randomUUID();
    const newReferenceId = generateOrderReferenceId();
    const acquired = await this.deps.lockService.acquireLock(
      job.itemId,
      newOrderId,
      LOCK_TTL_SECONDS,
    );

    if (!acquired) {
      await this.deps.lockService.requeueWaitlistFront(
        job.itemId,
        nextWaitlisted,
      );
      return { outcome: "EXPIRED_LOCK_CONTENDED" };
    }

    let cascadedOrderCreated = false;
    try {
      const buyer = await this.deps.repo.upsertBuyerByIgScopedId(
        nextWaitlisted.igScopedId,
        nextWaitlisted.username,
      );

      const expiresAt = new Date(this.nowFn() + LOCK_EXPIRY_DELAY_MS);
      await this.deps.repo.createLockedOrder({
        id: newOrderId,
        referenceId: newReferenceId,
        sellerId: itemContext.seller.id,
        itemId: itemContext.item.id,
        buyerId: buyer.id,
        amountPaise: itemContext.item.pricePaise,
        expiresAt,
      });
      cascadedOrderCreated = true;

      await this.deps.scheduleOrderExpiry(
        {
          orderId: newOrderId,
          itemId: itemContext.item.id,
          sellerId: itemContext.seller.id,
          sessionId: itemContext.session.id,
        },
        LOCK_EXPIRY_DELAY_MS,
      );
    } catch (err) {
      if (cascadedOrderCreated) {
        await this.deps.repo
          .markOrderExpiredIfLocked(newOrderId)
          .catch(() => undefined);
      }
      await this.deps.lockService.releaseLock(job.itemId, newOrderId);
      await this.deps.lockService.requeueWaitlistFront(
        job.itemId,
        nextWaitlisted,
      );
      throw err;
    }

    await this.trySendPrivateReply({
      igUserId: itemContext.seller.igUserId,
      igAccessTokenEnc: itemContext.seller.igAccessTokenEnc,
      commentId: nextWaitlisted.commentId,
      messageText: buildCheckoutPrivateReplyText({
        itemCode: itemContext.item.code,
        itemTitle: itemContext.item.title,
        pricePaise: itemContext.item.pricePaise,
        whatsappNumber: this.deps.whatsappCheckoutNumber,
        orderReferenceId: newReferenceId,
      }),
    });

    return {
      outcome: "CASCADED",
      expiredOrderId: job.orderId,
      newOrderId,
      newReferenceId,
      nextBuyerIgScopedId: nextWaitlisted.igScopedId,
    };
  }

  private async trySendPrivateReply(params: {
    igUserId: string;
    igAccessTokenEnc: string | null;
    commentId: string;
    messageText: string;
  }): Promise<void> {
    if (!params.igAccessTokenEnc) {
      this.deps.logger?.warn(
        { igUserId: params.igUserId, commentId: params.commentId },
        "Skipping IG Private Reply: seller IG access token not configured",
      );
      return;
    }

    const accessToken = this.decryptToken(params.igAccessTokenEnc);

    try {
      await this.deps.igPrivateReply.sendPrivateReply({
        igUserId: params.igUserId,
        accessToken,
        commentId: params.commentId,
        messageText: params.messageText,
      });
    } catch (err) {
      if (err instanceof IgPrivateReplyError && !err.isRetryable) {
        this.deps.logger?.warn(
          {
            code: err.code,
            commentId: params.commentId,
            igUserId: params.igUserId,
          },
          "Non-retryable IG Private Reply error; lock/order state preserved",
        );
        return;
      }

      // Do not rethrow after lock/order state is committed so BullMQ does not
      // re-run lock acquisition and waitlist the winning buyer.
      this.deps.logger?.error(
        { err, commentId: params.commentId, igUserId: params.igUserId },
        "IG Private Reply failed after lock commit; preserving order state",
      );
    }
  }
}