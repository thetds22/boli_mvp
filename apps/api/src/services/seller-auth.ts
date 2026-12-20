import crypto from "node:crypto";
import { type BoliDb, eq, sellers } from "@boli/db";
import { z } from "zod";
import type { AuthenticatedSeller } from "../types/fastify";
import { timingSafeStringEqual } from "./webhook-signature";

const jwtHeaderSchema = z.object({
  alg: z.literal("HS256"),
  typ: z.string().optional(),
});

const jwtPayloadSchema = z.object({
  sub: z.string().uuid(),
  exp: z.number().int(),
  email: z.string().optional(),
  user_metadata: z
    .object({
      business_name: z.string().optional(),
      full_name: z.string().optional(),
    })
    .optional(),
});

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padding =
    normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, "base64");
}

function base64UrlEncode(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string,
): string {
  const headerB64 = base64UrlEncode(
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8"),
  );
  const payloadB64 = base64UrlEncode(
    Buffer.from(JSON.stringify(payload), "utf8"),
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export function verifySupabaseJwt(
  token: string,
  jwtSecret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): { authUserId: string; businessNameHint: string } | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const headerSeg = parts[0];
  const payloadSeg = parts[1];
  const signatureSeg = parts[2];
  if (!headerSeg || !payloadSeg || !signatureSeg) {
    return null;
  }

  let parsedHeader: unknown;
  try {
    parsedHeader = JSON.parse(base64UrlDecode(headerSeg).toString("utf8"));
  } catch {
    return null;
  }
  if (!jwtHeaderSchema.safeParse(parsedHeader).success) {
    return null;
  }

  const signingInput = `${headerSeg}.${payloadSeg}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", jwtSecret).update(signingInput).digest(),
  );

  if (!timingSafeStringEqual(expectedSig, signatureSeg)) {
    return null;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(base64UrlDecode(payloadSeg).toString("utf8"));
  } catch {
    return null;
  }

  const parsed = jwtPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return null;
  }

  if (parsed.data.exp <= nowSec) {
    return null;
  }

  const businessNameHint =
    parsed.data.user_metadata?.business_name ??
    parsed.data.user_metadata?.full_name ??
    parsed.data.email?.split("@")[0] ??
    "Boli Seller";

  return {
    authUserId: parsed.data.sub,
    businessNameHint,
  };
}

export interface SellerLookupStore {
  findOrCreateByAuthUserId(
    authUserId: string,
    defaultBusinessName: string,
  ): Promise<AuthenticatedSeller>;
}

export class DrizzleSellerLookupStore implements SellerLookupStore {
  constructor(private readonly db: BoliDb) {}

  async findOrCreateByAuthUserId(
    authUserId: string,
    defaultBusinessName: string,
  ): Promise<AuthenticatedSeller> {
    const [existing] = await this.db
      .select({
        id: sellers.id,
        authUserId: sellers.authUserId,
        businessName: sellers.businessName,
      })
      .from(sellers)
      .where(eq(sellers.authUserId, authUserId))
      .limit(1);

    if (existing) {
      return {
        sellerId: existing.id,
        authUserId: existing.authUserId,
        businessName: existing.businessName,
      };
    }

    const [created] = await this.db
      .insert(sellers)
      .values({
        authUserId,
        businessName: defaultBusinessName,
      })
      .onConflictDoNothing({ target: sellers.authUserId })
      .returning({
        id: sellers.id,
        authUserId: sellers.authUserId,
        businessName: sellers.businessName,
      });

    if (created) {
      return {
        sellerId: created.id,
        authUserId: created.authUserId,
        businessName: created.businessName,
      };
    }

    const [raced] = await this.db
      .select({
        id: sellers.id,
        authUserId: sellers.authUserId,
        businessName: sellers.businessName,
      })
      .from(sellers)
      .where(eq(sellers.authUserId, authUserId))
      .limit(1);

    if (!raced) {
      throw new Error(`Failed to resolve seller for authUserId=${authUserId}`);
    }

    return {
      sellerId: raced.id,
      authUserId: raced.authUserId,
      businessName: raced.businessName,
    };
  }
}

export type SellerAuthenticator = (
  authorizationHeader: string | undefined,
) => Promise<AuthenticatedSeller | null>;

export interface CreateSellerAuthenticatorOptions {
  sellerStore: SellerLookupStore;
  supabaseJwtSecret?: string;
  devSellerToken?: string;
  devSellerAuthUserId?: string;
  allowDevFallback?: boolean;
}

const DEFAULT_DEV_AUTH_USER_ID = "00000000-0000-4000-8000-000000000001";

export function createSellerAuthenticator(
  options: CreateSellerAuthenticatorOptions,
): SellerAuthenticator {
  const allowDev = options.allowDevFallback ?? false;
  const devAuthUserId = options.devSellerAuthUserId ?? DEFAULT_DEV_AUTH_USER_ID;

  return async (authorizationHeader: string | undefined) => {
    if (!authorizationHeader) {
      return null;
    }

    const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
    const token = match?.[1]?.trim();
    if (!token) {
      return null;
    }

    if (
      allowDev &&
      options.devSellerToken &&
      timingSafeStringEqual(options.devSellerToken, token)
    ) {
      return options.sellerStore.findOrCreateByAuthUserId(
        devAuthUserId,
        "Boli Dev Studio",
      );
    }

    if (options.supabaseJwtSecret) {
      const verified = verifySupabaseJwt(token, options.supabaseJwtSecret);
      if (verified) {
        return options.sellerStore.findOrCreateByAuthUserId(
          verified.authUserId,
          verified.businessNameHint,
        );
      }
    }

    return null;
  };
}