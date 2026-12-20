import { z } from "zod";

export const LIVE_SESSION_STATUSES = ["LIVE", "ENDED"] as const;
export const liveSessionStatusSchema = z.enum(LIVE_SESSION_STATUSES);
export type LiveSessionStatus = z.infer<typeof liveSessionStatusSchema>;

export const ORDER_STATUSES = [
  "LOCKED",
  "PAID",
  "EXPIRED",
  "SHIPPED",
  "CANCELLED",
] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const WEBHOOK_SOURCES = [
  "META",
  "WHATSAPP",
  "RAZORPAY",
  "SHIPROCKET",
] as const;
export const webhookSourceSchema = z.enum(WEBHOOK_SOURCES);
export type WebhookSource = z.infer<typeof webhookSourceSchema>;

export const QUEUE_NAMES = {
  IG_COMMENTS: "ig-comments",
  ORDER_EXPIRY: "order-expiry",
  WHATSAPP_OUTBOUND: "whatsapp-outbound",
  LOGISTICS_DISPATCH: "logistics-dispatch",
} as const;

export const LOCK_TTL_SECONDS = 300;
export const LOCK_EXPIRY_DELAY_MS = 300_000;
export const IDEMPOTENCY_TTL_SECONDS = 86_400;

export const REDIS_KEYS = {
  inventoryLock: (itemId: string): string => `lock:item:${itemId}`,
  itemWaitlist: (itemId: string): string => `waitlist:item:${itemId}`,
  webhookIdempotency: (source: WebhookSource, eventId: string): string =>
    `idem:${source}:${eventId}`,
} as const;