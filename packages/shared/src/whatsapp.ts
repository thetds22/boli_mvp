import { z } from "zod";
import { type BuyerAddress, buyerAddressSchema, paiseSchema, phoneSchema } from "./schemas";

const PAY_TRIGGER_REGEX = /\bPAY_(BOLI_[A-Z0-9_-]{4,32})\b/i;

export function extractPayReferenceId(text: string): string | null {
  const match = PAY_TRIGGER_REGEX.exec(text.trim());
  return match?.[1] ? match[1].toUpperCase() : null;
}

const rawFlowAddressSchema = z.object({
  flow_token: z.string().min(1).optional(),
  reference_id: z.string().min(1).optional(),
  referenceId: z.string().min(1).optional(),
  full_name: z.string().optional(),
  fullName: z.string().optional(),
  phone: z.string().optional(),
  line1: z.string().optional(),
  address_line1: z.string().optional(),
  line2: z.string().optional(),
  address_line2: z.string().optional(),
  landmark: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
});

export interface ParsedWhatsAppFlowAddress {
  referenceId: string;
  address: BuyerAddress;
}

export function parseWhatsAppFlowAddressReply(
  responseJson: string,
  fallbackPhone: string,
): ParsedWhatsAppFlowAddress | null {
  let rawObj: unknown;
  try {
    rawObj = JSON.parse(responseJson);
  } catch {
    return null;
  }

  const parsedRaw = rawFlowAddressSchema.safeParse(rawObj);
  if (!parsedRaw.success) {
    return null;
  }

  const d = parsedRaw.data;
  const referenceId = (d.referenceId ?? d.reference_id ?? d.flow_token ?? "")
    .trim()
    .toUpperCase();

  if (!referenceId.startsWith("BOLI_")) {
    return null;
  }

  const validatedAddress = buyerAddressSchema.safeParse({
    fullName: d.fullName ?? d.full_name ?? "",
    phone: d.phone ?? fallbackPhone,
    line1: d.line1 ?? d.address_line1 ?? "",
    line2: d.line2 ?? d.address_line2,
    landmark: d.landmark,
    city: d.city ?? "",
    state: d.state ?? "",
    pincode: d.pincode ?? "",
  });

  if (!validatedAddress.success) {
    return null;
  }

  return {
    referenceId,
    address: validatedAddress.data,
  };
}

const waMessageSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  timestamp: z.string().optional(),
  type: z.string().min(1),
  text: z.object({ body: z.string() }).optional(),
  interactive: z
    .object({
      type: z.string().min(1),
      nfm_reply: z
        .object({
          name: z.string().optional(),
          body: z.string().optional(),
          response_json: z.string(),
        })
        .optional(),
    })
    .optional(),
});

export const whatsappWebhookPayloadSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z
    .array(
      z.object({
        id: z.string().min(1),
        changes: z
          .array(
            z.object({
              field: z.string(),
              value: z.object({
                metadata: z
                  .object({
                    phone_number_id: z.string().optional(),
                  })
                  .optional(),
                contacts: z
                  .array(
                    z.object({
                      wa_id: z.string().optional(),
                      profile: z.object({ name: z.string().optional() }).optional(),
                    }),
                  )
                  .optional(),
                messages: z.array(waMessageSchema).optional(),
              }),
            }),
          )
          .default([]),
      }),
    )
    .default([]),
});

export type WhatsAppWebhookPayload = z.infer<typeof whatsappWebhookPayloadSchema>;

export const incomingWhatsAppEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("PAY_LINK"),
    eventId: z.string().min(1),
    messageId: z.string().min(1),
    whatsappPhone: phoneSchema,
    profileName: z.string().optional(),
    referenceId: z.string().min(1),
    receivedAtMs: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("ADDRESS_SUBMISSION"),
    eventId: z.string().min(1),
    messageId: z.string().min(1),
    whatsappPhone: phoneSchema,
    profileName: z.string().optional(),
    referenceId: z.string().min(1),
    address: buyerAddressSchema,
    receivedAtMs: z.number().int().nonnegative(),
  }),
]);

export type IncomingWhatsAppEvent = z.infer<typeof incomingWhatsAppEventSchema>;

export const whatsappOrderDetailsInputSchema = z.object({
  toPhone: phoneSchema,
  referenceId: z.string().min(1),
  paymentConfigName: z.string().min(1),
  itemCode: z.string().min(1),
  itemTitle: z.string().min(1),
  amountPaise: paiseSchema.positive(),
  expiresAtUnixSec: z.number().int().positive().optional(),
});

export type WhatsAppOrderDetailsInput = z.infer<typeof whatsappOrderDetailsInputSchema>;

export const whatsappAddressFlowInputSchema = z.object({
  toPhone: phoneSchema,
  referenceId: z.string().min(1),
  flowId: z.string().min(1),
  itemTitle: z.string().min(1),
  amountPaise: paiseSchema.positive(),
});

export type WhatsAppAddressFlowInput = z.infer<typeof whatsappAddressFlowInputSchema>;

export const whatsappOrderStatusInputSchema = z.object({
  toPhone: phoneSchema,
  referenceId: z.string().min(1),
  status: z.enum(["processing", "completed", "canceled"]),
  description: z.string().min(1).max(120),
});

export type WhatsAppOrderStatusInput = z.infer<typeof whatsappOrderStatusInputSchema>;