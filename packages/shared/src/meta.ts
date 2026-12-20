import { z } from "zod";

export const metaWebhookVerifyQuerySchema = z.object({
  "hub.mode": z.literal("subscribe"),
  "hub.verify_token": z.string().min(1),
  "hub.challenge": z.string().min(1),
});

export type MetaWebhookVerifyQuery = z.infer<
  typeof metaWebhookVerifyQuerySchema
>;

export const igLiveCommentValueSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  from: z.object({
    id: z.string().min(1),
    username: z.string().min(1),
  }),
  media: z
    .object({
      id: z.string().min(1),
      media_product_type: z.string().optional(),
    })
    .optional(),
});

export type IgLiveCommentValue = z.infer<typeof igLiveCommentValueSchema>;

export const metaWebhookChangeSchema = z.object({
  field: z.string().min(1),
  value: z.unknown(),
});

export const metaWebhookEntrySchema = z.object({
  id: z.string().min(1),
  time: z.number().optional(),
  changes: z.array(metaWebhookChangeSchema).optional(),
});

export const metaWebhookPayloadSchema = z.object({
  object: z.enum(["instagram", "whatsapp_business_account", "page"]),
  entry: z.array(metaWebhookEntrySchema).default([]),
});

export type MetaWebhookPayload = z.infer<typeof metaWebhookPayloadSchema>;

export interface NormalizedIgLiveComment {
  eventId: string;
  igUserId: string;
  commentId: string;
  igScopedId: string;
  username: string;
  text: string;
  mediaId?: string;
  receivedAtMs: number;
}