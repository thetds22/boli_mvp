import { z } from "zod";
import {
  whatsappAddressFlowInputSchema,
  whatsappOrderDetailsInputSchema,
  whatsappOrderStatusInputSchema,
} from "./whatsapp";

export const igCommentJobSchema = z.object({
  eventId: z.string().min(1),
  igUserId: z.string().min(1),
  commentId: z.string().min(1),
  igScopedId: z.string().min(1),
  username: z.string().min(1),
  text: z.string(),
  mediaId: z.string().min(1).optional(),
  receivedAtMs: z.number().int().nonnegative(),
});

export type IgCommentJobData = z.infer<typeof igCommentJobSchema>;

export const orderExpiryJobSchema = z.object({
  orderId: z.string().uuid(),
  itemId: z.string().uuid(),
  sellerId: z.string().uuid(),
  sessionId: z.string().uuid(),
});

export type OrderExpiryJobData = z.infer<typeof orderExpiryJobSchema>;

export const whatsappOutboundJobSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ADDRESS_FLOW"),
    payload: whatsappAddressFlowInputSchema,
  }),
  z.object({
    kind: z.literal("ORDER_DETAILS"),
    payload: whatsappOrderDetailsInputSchema,
  }),
  z.object({
    kind: z.literal("ORDER_STATUS"),
    payload: whatsappOrderStatusInputSchema,
  }),
]);

export type WhatsappOutboundJobData = z.infer<typeof whatsappOutboundJobSchema>;