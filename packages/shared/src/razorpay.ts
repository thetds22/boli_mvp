import { z } from "zod";
import { paiseSchema } from "./schemas";

const BOLI_REF_REGEX = /\b(BOLI_[A-Z0-9_-]{4,32})\b/i;

export const razorpayPaymentEntitySchema = z.object({
  id: z.string().min(1),
  amount: paiseSchema.positive(),
  currency: z.string().min(3),
  status: z.string().min(1),
  order_id: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  notes: z.record(z.string(), z.unknown()).optional(),
});

export type RazorpayPaymentEntity = z.infer<typeof razorpayPaymentEntitySchema>;

export const razorpayWebhookPayloadSchema = z.object({
  entity: z.string().optional(),
  account_id: z.string().optional(),
  event: z.string().min(1),
  created_at: z.number().int().optional(),
  payload: z.object({
    payment: z
      .object({
        entity: razorpayPaymentEntitySchema,
      })
      .optional(),
  }),
});

export type RazorpayWebhookPayload = z.infer<typeof razorpayWebhookPayloadSchema>;

export function extractOrderReferenceIdFromRazorpayPayment(
  entity: RazorpayPaymentEntity,
): string | null {
  const candidates: unknown[] = [
    entity.notes?.["reference_id"],
    entity.notes?.["order_reference_id"],
    entity.notes?.["boli_reference_id"],
    entity.description,
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      continue;
    }
    const match = BOLI_REF_REGEX.exec(candidate.trim());
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }

  return null;
}