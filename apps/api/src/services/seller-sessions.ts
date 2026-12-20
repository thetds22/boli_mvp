import crypto from "node:crypto";
import {
  and,
  type BoliDb,
  buyers,
  desc,
  eq,
  inArray,
  items,
  liveSessions,
  orders,
} from "@boli/db";
import type {
  CreateItemInput,
  CreateLiveSessionInput,
  LiveSessionDetailDto,
  LiveSessionSummaryDto,
  SessionItemDto,
  SessionOrderDto,
} from "@boli/shared";

export class SellerSessionError extends Error {
  constructor(
    public readonly code:
      | "SESSION_NOT_FOUND"
      | "SESSION_ENDED"
      | "ITEM_NOT_FOUND"
      | "DUPLICATE_ITEM_CODE",
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "SellerSessionError";
  }
}

export interface SellerSessionRepository {
  createSession(
    sellerId: string,
    input: CreateLiveSessionInput,
  ): Promise<LiveSessionSummaryDto>;
  listSessions(sellerId: string): Promise<LiveSessionSummaryDto[]>;
  getSessionDetail(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionDetailDto | null>;
  addItem(
    sellerId: string,
    sessionId: string,
    input: CreateItemInput,
  ): Promise<SessionItemDto>;
  setActiveItem(
    sellerId: string,
    sessionId: string,
    itemId: string | null,
  ): Promise<LiveSessionSummaryDto>;
  endSession(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionSummaryDto>;
}

function toSessionSummary(row: {
  id: string;
  sellerId: string;
  title: string;
  status: "LIVE" | "ENDED";
  activeItemId: string | null;
  startedAt: Date;
  endedAt: Date | null;
}): LiveSessionSummaryDto {
  return {
    id: row.id,
    sellerId: row.sellerId,
    title: row.title,
    status: row.status,
    activeItemId: row.activeItemId,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
  };
}

export class DrizzleSellerSessionRepository implements SellerSessionRepository {
  constructor(private readonly db: BoliDb) {}

  async createSession(
    sellerId: string,
    input: CreateLiveSessionInput,
  ): Promise<LiveSessionSummaryDto> {
    const [created] = await this.db
      .insert(liveSessions)
      .values({
        sellerId,
        title: input.title,
        status: "LIVE",
      })
      .returning();

    if (!created) {
      throw new Error("Failed to create live session");
    }

    return toSessionSummary(created);
  }

  async listSessions(sellerId: string): Promise<LiveSessionSummaryDto[]> {
    const rows = await this.db
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.sellerId, sellerId))
      .orderBy(desc(liveSessions.startedAt));

    return rows.map(toSessionSummary);
  }

  async getSessionDetail(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionDetailDto | null> {
    const [sessionRow] = await this.db
      .select()
      .from(liveSessions)
      .where(
        and(eq(liveSessions.id, sessionId), eq(liveSessions.sellerId, sellerId)),
      )
      .limit(1);

    if (!sessionRow) {
      return null;
    }

    const sessionItems = await this.db
      .select()
      .from(items)
      .where(eq(items.sessionId, sessionRow.id));

    const itemIds = sessionItems.map((i) => i.id);
    const sessionOrders: SessionOrderDto[] =
      itemIds.length === 0
        ? []
        : (
            await this.db
              .select({
                id: orders.id,
                referenceId: orders.referenceId,
                itemId: orders.itemId,
                itemCode: items.code,
                itemTitle: items.title,
                buyerName: buyers.name,
                buyerIgScopedId: buyers.igScopedId,
                amountPaise: orders.amountPaise,
                platformFeePaise: orders.platformFeePaise,
                status: orders.status,
                awbCode: orders.awbCode,
                expiresAt: orders.expiresAt,
                createdAt: orders.createdAt,
              })
              .from(orders)
              .innerJoin(items, eq(orders.itemId, items.id))
              .innerJoin(buyers, eq(orders.buyerId, buyers.id))
              .where(
                and(
                  eq(orders.sellerId, sellerId),
                  inArray(orders.itemId, itemIds),
                ),
              )
              .orderBy(desc(orders.createdAt))
          ).map((o) => ({
            id: o.id,
            referenceId: o.referenceId,
            itemId: o.itemId,
            itemCode: o.itemCode,
            itemTitle: o.itemTitle,
            buyerName: o.buyerName,
            buyerIgScopedId: o.buyerIgScopedId,
            amountPaise: o.amountPaise,
            platformFeePaise: o.platformFeePaise,
            status: o.status,
            awbCode: o.awbCode,
            expiresAt: o.expiresAt.toISOString(),
            createdAt: o.createdAt.toISOString(),
          }));

    return {
      session: toSessionSummary(sessionRow),
      items: sessionItems.map((i) => ({
        id: i.id,
        sessionId: i.sessionId,
        code: i.code,
        title: i.title,
        pricePaise: i.pricePaise,
        stockTotal: i.stockTotal,
        stockAvailable: i.stockAvailable,
        imageUrl: i.imageUrl,
      })),
      orders: sessionOrders,
    };
  }

  async addItem(
    sellerId: string,
    sessionId: string,
    input: CreateItemInput,
  ): Promise<SessionItemDto> {
    const [sessionRow] = await this.db
      .select()
      .from(liveSessions)
      .where(
        and(eq(liveSessions.id, sessionId), eq(liveSessions.sellerId, sellerId)),
      )
      .limit(1);

    if (!sessionRow) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    if (sessionRow.status !== "LIVE") {
      throw new SellerSessionError(
        "SESSION_ENDED",
        409,
        "Cannot add items to an ended live session",
      );
    }

    const [existingCode] = await this.db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.sessionId, sessionId), eq(items.code, input.code)))
      .limit(1);

    if (existingCode) {
      throw new SellerSessionError(
        "DUPLICATE_ITEM_CODE",
        409,
        `Item code "${input.code}" already exists in this session`,
      );
    }

    const [created] = await this.db
      .insert(items)
      .values({
        sessionId,
        code: input.code,
        title: input.title,
        pricePaise: input.pricePaise,
        stockTotal: input.stockTotal,
        stockAvailable: input.stockTotal,
        imageUrl: input.imageUrl ?? null,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to insert item");
    }

    return {
      id: created.id,
      sessionId: created.sessionId,
      code: created.code,
      title: created.title,
      pricePaise: created.pricePaise,
      stockTotal: created.stockTotal,
      stockAvailable: created.stockAvailable,
      imageUrl: created.imageUrl,
    };
  }

  async setActiveItem(
    sellerId: string,
    sessionId: string,
    itemId: string | null,
  ): Promise<LiveSessionSummaryDto> {
    const [sessionRow] = await this.db
      .select()
      .from(liveSessions)
      .where(
        and(eq(liveSessions.id, sessionId), eq(liveSessions.sellerId, sellerId)),
      )
      .limit(1);

    if (!sessionRow) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    if (sessionRow.status !== "LIVE") {
      throw new SellerSessionError(
        "SESSION_ENDED",
        409,
        "Cannot change active item on an ended session",
      );
    }

    if (itemId !== null) {
      const [itemRow] = await this.db
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.id, itemId), eq(items.sessionId, sessionId)))
        .limit(1);

      if (!itemRow) {
        throw new SellerSessionError(
          "ITEM_NOT_FOUND",
          404,
          "Item not found in this session",
        );
      }
    }

    const [updated] = await this.db
      .update(liveSessions)
      .set({ activeItemId: itemId })
      .where(eq(liveSessions.id, sessionId))
      .returning();

    if (!updated) {
      throw new Error("Failed to update active item");
    }

    return toSessionSummary(updated);
  }

  async endSession(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionSummaryDto> {
    const [sessionRow] = await this.db
      .select()
      .from(liveSessions)
      .where(
        and(eq(liveSessions.id, sessionId), eq(liveSessions.sellerId, sellerId)),
      )
      .limit(1);

    if (!sessionRow) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    const [updated] = await this.db
      .update(liveSessions)
      .set({
        status: "ENDED",
        activeItemId: null,
        endedAt: sessionRow.endedAt ?? new Date(),
      })
      .where(eq(liveSessions.id, sessionId))
      .returning();

    if (!updated) {
      throw new Error("Failed to end session");
    }

    return toSessionSummary(updated);
  }
}

export class InMemorySellerSessionRepository implements SellerSessionRepository {
  private readonly sessions = new Map<string, LiveSessionSummaryDto>();
  private readonly items = new Map<string, SessionItemDto>();
  private readonly orders: Array<SessionOrderDto & { sellerId: string; sessionId: string }> = [];

  seedOrder(order: SessionOrderDto & { sellerId: string; sessionId: string }): void {
    this.orders.push(order);
  }

  async createSession(
    sellerId: string,
    input: CreateLiveSessionInput,
  ): Promise<LiveSessionSummaryDto> {
    const session: LiveSessionSummaryDto = {
      id: crypto.randomUUID(),
      sellerId,
      title: input.title,
      status: "LIVE",
      activeItemId: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async listSessions(sellerId: string): Promise<LiveSessionSummaryDto[]> {
    return Array.from(this.sessions.values())
      .filter((s) => s.sellerId === sellerId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async getSessionDetail(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionDetailDto | null> {
    const session = this.sessions.get(sessionId);
    if (!session || session.sellerId !== sellerId) {
      return null;
    }

    const sessionItems = Array.from(this.items.values()).filter(
      (i) => i.sessionId === sessionId,
    );

    const sessionOrders: SessionOrderDto[] = this.orders
      .filter((o) => o.sellerId === sellerId && o.sessionId === sessionId)
      .map(({ sellerId: _s, sessionId: _sid, ...dto }) => dto);

    return {
      session,
      items: sessionItems,
      orders: sessionOrders,
    };
  }

  async addItem(
    sellerId: string,
    sessionId: string,
    input: CreateItemInput,
  ): Promise<SessionItemDto> {
    const session = this.sessions.get(sessionId);
    if (!session || session.sellerId !== sellerId) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    if (session.status !== "LIVE") {
      throw new SellerSessionError(
        "SESSION_ENDED",
        409,
        "Cannot add items to an ended live session",
      );
    }

    const duplicate = Array.from(this.items.values()).some(
      (i) => i.sessionId === sessionId && i.code === input.code,
    );
    if (duplicate) {
      throw new SellerSessionError(
        "DUPLICATE_ITEM_CODE",
        409,
        `Item code "${input.code}" already exists in this session`,
      );
    }

    const item: SessionItemDto = {
      id: crypto.randomUUID(),
      sessionId,
      code: input.code,
      title: input.title,
      pricePaise: input.pricePaise,
      stockTotal: input.stockTotal,
      stockAvailable: input.stockTotal,
      imageUrl: input.imageUrl ?? null,
    };
    this.items.set(item.id, item);
    return item;
  }

  async setActiveItem(
    sellerId: string,
    sessionId: string,
    itemId: string | null,
  ): Promise<LiveSessionSummaryDto> {
    const session = this.sessions.get(sessionId);
    if (!session || session.sellerId !== sellerId) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    if (session.status !== "LIVE") {
      throw new SellerSessionError(
        "SESSION_ENDED",
        409,
        "Cannot change active item on an ended session",
      );
    }

    if (itemId !== null) {
      const item = this.items.get(itemId);
      if (!item || item.sessionId !== sessionId) {
        throw new SellerSessionError(
          "ITEM_NOT_FOUND",
          404,
          "Item not found in this session",
        );
      }
    }

    const updated: LiveSessionSummaryDto = {
      ...session,
      activeItemId: itemId,
    };
    this.sessions.set(sessionId, updated);
    return updated;
  }

  async endSession(
    sellerId: string,
    sessionId: string,
  ): Promise<LiveSessionSummaryDto> {
    const session = this.sessions.get(sessionId);
    if (!session || session.sellerId !== sellerId) {
      throw new SellerSessionError(
        "SESSION_NOT_FOUND",
        404,
        "Live session not found",
      );
    }

    const updated: LiveSessionSummaryDto = {
      ...session,
      status: "ENDED",
      activeItemId: null,
      endedAt: session.endedAt ?? new Date().toISOString(),
    };
    this.sessions.set(sessionId, updated);
    return updated;
  }
}