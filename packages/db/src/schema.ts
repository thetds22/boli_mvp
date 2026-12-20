import {
  LIVE_SESSION_STATUSES,
  ORDER_STATUSES,
  WEBHOOK_SOURCES,
  type BuyerAddress,
} from "@boli/shared";
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// ============================================================================
// Enums
// ============================================================================

export const liveSessionStatusEnum = pgEnum(
  "live_session_status",
  LIVE_SESSION_STATUSES,
);

export const orderStatusEnum = pgEnum("order_status", ORDER_STATUSES);

export const webhookSourceEnum = pgEnum("webhook_source", WEBHOOK_SOURCES);

// ============================================================================
// 1. sellers
// ============================================================================

export const sellers = pgTable("sellers", {
  id: uuid("id").defaultRandom().primaryKey(),
  authUserId: uuid("auth_user_id").notNull().unique(),
  businessName: text("business_name").notNull(),
  igUserId: text("ig_user_id").unique(),
  igAccessTokenEnc: text("ig_access_token_enc"),
  razorpayAccountId: text("razorpay_account_id"),
  pickupPincode: varchar("pickup_pincode", { length: 6 }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ============================================================================
// 2. live_sessions
// ============================================================================

export const liveSessions = pgTable(
  "live_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sellerId: uuid("seller_id")
      .notNull()
      .references(() => sellers.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: liveSessionStatusEnum("status").default("LIVE").notNull(),
    activeItemId: uuid("active_item_id").references(
      (): AnyPgColumn => items.id,
      { onDelete: "set null" },
    ),
    startedAt: timestamp("started_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    index("live_sessions_seller_status_idx").on(table.sellerId, table.status),
  ],
);

// ============================================================================
// 3. items
// ============================================================================

export const items = pgTable(
  "items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => liveSessions.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    title: text("title").notNull(),
    pricePaise: integer("price_paise").notNull(),
    stockTotal: integer("stock_total").default(1).notNull(),
    stockAvailable: integer("stock_available").default(1).notNull(),
    imageUrl: text("image_url"),
  },
  (table) => [
    uniqueIndex("items_session_code_uq").on(table.sessionId, table.code),
    check("items_price_paise_nonneg", sql`${table.pricePaise} >= 0`),
    check("items_stock_total_nonneg", sql`${table.stockTotal} >= 0`),
    check(
      "items_stock_available_bounds",
      sql`${table.stockAvailable} >= 0 AND ${table.stockAvailable} <= ${table.stockTotal}`,
    ),
  ],
);

// ============================================================================
// 4. buyers
// ============================================================================

export const buyers = pgTable("buyers", {
  id: uuid("id").defaultRandom().primaryKey(),
  igScopedId: text("ig_scoped_id").notNull().unique(),
  whatsappPhone: varchar("whatsapp_phone", { length: 20 }).unique(),
  name: text("name"),
  defaultAddressJson: jsonb("default_address_json").$type<BuyerAddress | null>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ============================================================================
// 5. orders
// ============================================================================

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    referenceId: varchar("reference_id", { length: 32 }).notNull().unique(),
    sellerId: uuid("seller_id")
      .notNull()
      .references(() => sellers.id, { onDelete: "restrict" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => buyers.id, { onDelete: "restrict" }),
    amountPaise: integer("amount_paise").notNull(),
    platformFeePaise: integer("platform_fee_paise").default(0).notNull(),
    status: orderStatusEnum("status").default("LOCKED").notNull(),
    razorpayPaymentId: text("razorpay_payment_id").unique(),
    awbCode: text("awb_code"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("orders_seller_created_idx").on(table.sellerId, table.createdAt),
    index("orders_item_status_idx").on(table.itemId, table.status),
    index("orders_status_expires_idx").on(table.status, table.expiresAt),
    check("orders_amount_paise_nonneg", sql`${table.amountPaise} >= 0`),
    check(
      "orders_platform_fee_paise_nonneg",
      sql`${table.platformFeePaise} >= 0`,
    ),
  ],
);

// ============================================================================
// 6. webhook_events
// ============================================================================

export const webhookEvents = pgTable("webhook_events", {
  eventId: text("event_id").primaryKey(),
  source: webhookSourceEnum("source").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// ============================================================================
// Relations
// ============================================================================

export const sellersRelations = relations(sellers, ({ many }) => ({
  liveSessions: many(liveSessions),
  orders: many(orders),
}));

export const liveSessionsRelations = relations(
  liveSessions,
  ({ one, many }) => ({
    seller: one(sellers, {
      fields: [liveSessions.sellerId],
      references: [sellers.id],
    }),
    activeItem: one(items, {
      fields: [liveSessions.activeItemId],
      references: [items.id],
      relationName: "activeSessionItem",
    }),
    items: many(items),
  }),
);

export const itemsRelations = relations(items, ({ one, many }) => ({
  session: one(liveSessions, {
    fields: [items.sessionId],
    references: [liveSessions.id],
  }),
  orders: many(orders),
}));

export const buyersRelations = relations(buyers, ({ many }) => ({
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one }) => ({
  seller: one(sellers, {
    fields: [orders.sellerId],
    references: [sellers.id],
  }),
  item: one(items, {
    fields: [orders.itemId],
    references: [items.id],
  }),
  buyer: one(buyers, {
    fields: [orders.buyerId],
    references: [buyers.id],
  }),
}));

// ============================================================================
// Inferred Row Types
// ============================================================================

export type Seller = typeof sellers.$inferSelect;
export type NewSeller = typeof sellers.$inferInsert;

export type LiveSession = typeof liveSessions.$inferSelect;
export type NewLiveSession = typeof liveSessions.$inferInsert;

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;

export type Buyer = typeof buyers.$inferSelect;
export type NewBuyer = typeof buyers.$inferInsert;

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type NewWebhookEvent = typeof webhookEvents.$inferInsert;