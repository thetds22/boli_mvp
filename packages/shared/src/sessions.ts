import { z } from "zod";
import { liveSessionStatusSchema, orderStatusSchema } from "./enums";
import { paiseSchema } from "./schemas";

export const sessionIdParamSchema = z.object({
  sessionId: z.string().uuid(),
});

export type SessionIdParam = z.infer<typeof sessionIdParamSchema>;

export const sessionItemDtoSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  code: z.string().min(1),
  title: z.string().min(1),
  pricePaise: paiseSchema,
  stockTotal: z.number().int().nonnegative(),
  stockAvailable: z.number().int().nonnegative(),
  imageUrl: z.string().url().nullable(),
});

export type SessionItemDto = z.infer<typeof sessionItemDtoSchema>;

export const sessionOrderDtoSchema = z.object({
  id: z.string().uuid(),
  referenceId: z.string().min(1),
  itemId: z.string().uuid(),
  itemCode: z.string().min(1),
  itemTitle: z.string().min(1),
  buyerName: z.string().nullable(),
  buyerIgScopedId: z.string().min(1),
  amountPaise: paiseSchema,
  platformFeePaise: paiseSchema,
  status: orderStatusSchema,
  awbCode: z.string().nullable(),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
});

export type SessionOrderDto = z.infer<typeof sessionOrderDtoSchema>;

export const liveSessionSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  sellerId: z.string().uuid(),
  title: z.string().min(1),
  status: liveSessionStatusSchema,
  activeItemId: z.string().uuid().nullable(),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().nullable(),
});

export type LiveSessionSummaryDto = z.infer<typeof liveSessionSummaryDtoSchema>;

export const liveSessionDetailDtoSchema = z.object({
  session: liveSessionSummaryDtoSchema,
  items: z.array(sessionItemDtoSchema),
  orders: z.array(sessionOrderDtoSchema),
});

export type LiveSessionDetailDto = z.infer<typeof liveSessionDetailDtoSchema>;