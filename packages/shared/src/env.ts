import { z } from "zod";

const optionalString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().min(1).optional(),
);

export const dbEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine(
      (val) =>
        val.startsWith("postgres://") || val.startsWith("postgresql://"),
      "DATABASE_URL must be a valid PostgreSQL connection string",
    ),
});

export type DbEnv = z.infer<typeof dbEnvSchema>;

export const apiEnvSchema = dbEnvSchema.extend({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_URL: z.string().url().default("http://localhost:3000"),
  API_URL: z.string().url().default("http://localhost:4000"),

  // Seller Auth (Supabase JWT + optional local dev bypass)
  SUPABASE_JWT_SECRET: optionalString,
  DEV_SELLER_TOKEN: optionalString,
  DEV_SELLER_AUTH_USER_ID: optionalString,

  // Redis (Required from Session 3+)
  REDIS_URL: optionalString,

  // Meta / Instagram API (Required from Session 2+)
  META_APP_ID: optionalString,
  META_APP_SECRET: optionalString,
  META_WEBHOOK_VERIFY_TOKEN: optionalString,

  // WhatsApp Cloud API (Required from Session 4+)
  WHATSAPP_PHONE_NUMBER_ID: optionalString,
  WHATSAPP_ACCESS_TOKEN: optionalString,
  WHATSAPP_BUSINESS_ACCOUNT_ID: optionalString,
  WHATSAPP_PAYMENT_CONFIG_NAME: optionalString,
  WHATSAPP_ADDRESS_FLOW_ID: optionalString,
  WHATSAPP_CHECKOUT_NUMBER: optionalString,

  // Razorpay & Route (Required from Session 4+)
  RAZORPAY_KEY_ID: optionalString,
  RAZORPAY_KEY_SECRET: optionalString,
  RAZORPAY_WEBHOOK_SECRET: optionalString,

  // Shiprocket (Required from Session 6+)
  SHIPROCKET_EMAIL: optionalString,
  SHIPROCKET_PASSWORD: optionalString,

  // 32-byte hex key (64 hex chars) for encrypting seller IG tokens
  ENCRYPTION_KEY: z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be a 64-character hex string")
      .optional(),
  ),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function parseDbEnv(
  env: Record<string, string | undefined> = process.env,
): DbEnv {
  const result = dbEnvSchema.safeParse(env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid database environment configuration: ${formatted}`);
  }
  return result.data;
}

export function parseApiEnv(
  env: Record<string, string | undefined> = process.env,
): ApiEnv {
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${formatted}`);
  }
  return result.data;
}