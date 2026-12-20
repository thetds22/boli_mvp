import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../app";
import {
  createSellerAuthenticator,
  type SellerLookupStore,
  signHs256Jwt,
} from "../services/seller-auth";
import { InMemorySellerSessionRepository } from "../services/seller-sessions";
import type { AuthenticatedSeller } from "../types/fastify";

class InMemorySellerLookupStore implements SellerLookupStore {
  private readonly sellers = new Map<string, AuthenticatedSeller>();

  async findOrCreateByAuthUserId(
    authUserId: string,
    defaultBusinessName: string,
  ): Promise<AuthenticatedSeller> {
    const existing = this.sellers.get(authUserId);
    if (existing) {
      return existing;
    }
    const created: AuthenticatedSeller = {
      sellerId: crypto.randomUUID(),
      authUserId,
      businessName: defaultBusinessName,
    };
    this.sellers.set(authUserId, created);
    return created;
  }
}

const JWT_SECRET = "super-secret-supabase-jwt-key-for-tests";
const DEV_TOKEN = "boli_local_dev_token";
const WEB_URL = "http://localhost:3000";

function createTestServer() {
  const sellerStore = new InMemorySellerLookupStore();
  const repo = new InMemorySellerSessionRepository();
  const authenticateSeller = createSellerAuthenticator({
    sellerStore,
    supabaseJwtSecret: JWT_SECRET,
    devSellerToken: DEV_TOKEN,
    allowDevFallback: true,
  });

  const app = buildApp({
    metaAppSecret: "test_meta_secret",
    metaWebhookVerifyToken: "test_verify_token",
    webUrl: WEB_URL,
    sellerSessionRepo: repo,
    authenticateSeller,
    logger: false,
  });

  return { app, repo };
}

describe("Seller Sessions API (/api/v1/sessions/*)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { app } = createTestServer();

    const res = await app.inject({
      method: "GET",
      url: "/api/v1/sessions",
    });

    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("handles CORS preflight for configured WEB_URL", async () => {
    const { app } = createTestServer();

    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/v1/sessions",
      headers: {
        origin: WEB_URL,
      },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_URL);
    await app.close();
  });

  it("supports full session CRUD, integer-paise item quick-add, active-item toggle, and ending session via Supabase JWT", async () => {
    const { app, repo } = createTestServer();
    const authUserId = crypto.randomUUID();
    const token = signHs256Jwt(
      {
        sub: authUserId,
        exp: Math.floor(Date.now() / 1000) + 3600,
        user_metadata: { business_name: "Bandra Thrift Co" },
      },
      JWT_SECRET,
    );
    const authHeader = { authorization: `Bearer ${token}` };

    // 1. Create live session
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/sessions",
      headers: authHeader,
      payload: { title: "Sunday Vintage Drop" },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json<{
      session: {
        id: string;
        sellerId: string;
        title: string;
        status: string;
        activeItemId: string | null;
      };
    }>();
    const sessionId = createdBody.session.id;
    expect(createdBody.session.status).toBe("LIVE");
    expect(createdBody.session.activeItemId).toBeNull();

    // 2. Quick-add item with integer paise
    const addItemRes = await app.inject({
      method: "POST",
      url: `/api/v1/sessions/${sessionId}/items`,
      headers: authHeader,
      payload: {
        code: "101",
        title: "90s Oversized Denim Jacket",
        pricePaise: 149900,
        stockTotal: 2,
      },
    });
    expect(addItemRes.statusCode).toBe(201);
    const itemBody = addItemRes.json<{
      item: {
        id: string;
        code: string;
        pricePaise: number;
        stockAvailable: number;
      };
    }>();
    expect(itemBody.item.pricePaise).toBe(149900);
    expect(itemBody.item.stockAvailable).toBe(2);

    // 3. Reject non-integer paise with 400
    const badPriceRes = await app.inject({
      method: "POST",
      url: `/api/v1/sessions/${sessionId}/items`,
      headers: authHeader,
      payload: {
        code: "102",
        title: "Float Price Item",
        pricePaise: 999.5,
        stockTotal: 1,
      },
    });
    expect(badPriceRes.statusCode).toBe(400);

    // 4. Reject duplicate item code with 409
    const dupRes = await app.inject({
      method: "POST",
      url: `/api/v1/sessions/${sessionId}/items`,
      headers: authHeader,
      payload: {
        code: "101",
        title: "Duplicate Code",
        pricePaise: 50000,
        stockTotal: 1,
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // 5. Toggle active item ON
    const activeOnRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/sessions/${sessionId}/active-item`,
      headers: authHeader,
      payload: { itemId: itemBody.item.id },
    });
    expect(activeOnRes.statusCode).toBe(200);
    expect(activeOnRes.json<{ session: { activeItemId: string } }>().session.activeItemId).toBe(
      itemBody.item.id,
    );

    // 6. Seed an order and verify GET /api/v1/sessions/:sessionId
    repo.seedOrder({
      id: crypto.randomUUID(),
      sellerId: createdBody.session.sellerId,
      sessionId,
      referenceId: "BOLI_A1B2C3D4",
      itemId: itemBody.item.id,
      itemCode: "101",
      itemTitle: "90s Oversized Denim Jacket",
      buyerName: "ananya_k",
      buyerIgScopedId: "ig_buyer_1",
      amountPaise: 149900,
      platformFeePaise: 0,
      status: "LOCKED",
      awbCode: null,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      createdAt: new Date().toISOString(),
    });

    const detailRes = await app.inject({
      method: "GET",
      url: `/api/v1/sessions/${sessionId}`,
      headers: authHeader,
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json<{
      items: Array<{ id: string }>;
      orders: Array<{ referenceId: string; amountPaise: number; status: string }>;
    }>();
    expect(detail.items).toHaveLength(1);
    expect(detail.orders).toHaveLength(1);
    expect(detail.orders[0]?.amountPaise).toBe(149900);

    // 7. Tenant isolation: another seller using dev token cannot read this session
    const otherSellerRes = await app.inject({
      method: "GET",
      url: `/api/v1/sessions/${sessionId}`,
      headers: { authorization: `Bearer ${DEV_TOKEN}` },
    });
    expect(otherSellerRes.statusCode).toBe(404);

    // 8. End live session clears activeItemId and sets ENDED
    const endRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/sessions/${sessionId}/end`,
      headers: authHeader,
    });
    expect(endRes.statusCode).toBe(200);
    const ended = endRes.json<{
      session: { status: string; activeItemId: string | null; endedAt: string | null };
    }>();
    expect(ended.session.status).toBe("ENDED");
    expect(ended.session.activeItemId).toBeNull();
    expect(ended.session.endedAt).not.toBeNull();

    await app.close();
  });
});