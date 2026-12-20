import { z } from "zod";

/**
 * Currency is always stored and transmitted as non-negative integer paise.
 * Example: ₹999.00 = 99900
 */
export const paiseSchema = z.number().int().nonnegative();

/**
 * Standard 6-digit Indian PIN code (first digit 1-9).
 */
export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, "Must be a valid 6-digit Indian pincode");

/**
 * E.164 or 10-15 digit WhatsApp phone number (digits only or leading +).
 */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[1-9][0-9]{9,14}$/, "Must be a valid phone number");

export const buyerAddressSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: pincodeSchema,
});

export type BuyerAddress = z.infer<typeof buyerAddressSchema>;

export const waitlistEntrySchema = z.object({
  igScopedId: z.string().min(1),
  commentId: z.string().min(1),
  username: z.string().min(1),
});

export type WaitlistEntry = z.infer<typeof waitlistEntrySchema>;

export const createLiveSessionSchema = z.object({
  title: z.string().trim().min(1).max(150),
});

export type CreateLiveSessionInput = z.infer<typeof createLiveSessionSchema>;

export const createItemSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .transform((val) => val.toUpperCase()),
  title: z.string().trim().min(1).max(160),
  pricePaise: paiseSchema.positive("Price must be greater than 0 paise"),
  stockTotal: z.number().int().positive().default(1),
  imageUrl: z.string().url().optional(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;

export const setActiveItemSchema = z.object({
  itemId: z.string().uuid().nullable(),
});

export type SetActiveItemInput = z.infer<typeof setActiveItemSchema>;

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});